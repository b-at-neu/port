import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { root, readJson } from '#lib/files.ts';
import type { Reporter } from '#lib/report.ts';

type Run = (bin: string, args: string[]) => { status: number | null; stdout: string; stderr: string };

// The vendor-neutral tracker CLI and the /port:scope skill that calls it.
export default async function ({ expect }: Reporter) {
  const cliRel = 'plugins/port/tools/tracker.mjs';
  const cliText = readFileSync(join(root, cliRel), 'utf8');

  expect(!/\bexecSync\b/.test(cliText), 'tracker-template', `${cliRel} uses execSync — every child process must use spawnSync with an explicit argv array`);
  expect(!/shell:\s*true/.test(cliText), 'tracker-template', `${cliRel} passes shell: true to a child process`);
  expect(!/['"]--jq['"]/.test(cliText), 'tracker-template', `${cliRel} passes --jq to gh — parse the JSON in Node instead`);

  const mod = await import(pathToFileURL(join(root, cliRel)).href);
  const { parseKey, renderKey, issueNumberFromUrl, graphqlFailure, backendFor, createGithubBackend, createLinearBackend, execute } = mod;

  const keyCases: [string, number | null][] = [['#12', 12], ['12', 12], ['ENG-1', null], ['#0', null], ['', null], ['12a', null], ['#-1', null]];
  for (const [input, want] of keyCases) {
    expect(parseKey(input) === want, 'tracker-parse-key', `parseKey(${JSON.stringify(input)}) should be ${want}, got ${parseKey(input)}`);
  }
  const engCases: [string, number | null][] = [['ENG-3', 3], ['eng-3', 3], ['3', 3], ['#3', null], ['ENG-0', null], ['OPS-3', null]];
  for (const [input, want] of engCases) {
    expect(parseKey(input, 'ENG') === want, 'tracker-parse-key', `parseKey(${JSON.stringify(input)}, 'ENG') should be ${want}, got ${parseKey(input, 'ENG')}`);
  }
  const renderCases: [string, number, string][] = [['#', 1, '#1'], ['#', 12, '#12'], ['#', 4096, '#4096'], ['ENG', 1, 'ENG-1'], ['ENG', 12, 'ENG-12'], ['ENG', 4096, 'ENG-4096']];
  for (const [prefix, n, want] of renderCases) {
    expect(renderKey(prefix, n) === want, 'tracker-render-key', `renderKey(${prefix}, ${n}) should be ${want}, got ${renderKey(prefix, n)}`);
  }

  expect(issueNumberFromUrl('https://github.com/o/r/issues/42\n') === 42, 'tracker-issue-number', 'issueNumberFromUrl must read the number past a trailing newline');
  expect(issueNumberFromUrl('no url here') === null, 'tracker-issue-number', 'issueNumberFromUrl must return null when there is no issue URL');

  const gqlCases: [string, string, string | null][] = [
    ['errors beside data', JSON.stringify({ data: { addBlockedBy: { clientMutationId: null } }, errors: [{ message: 'boom' }] }), 'boom'],
    ['null data', JSON.stringify({ data: { addBlockedBy: null } }), 'no data'],
    ['success', JSON.stringify({ data: { addBlockedBy: { clientMutationId: null } } }), null],
    ['unparsable', 'not json', 'unparsable response'],
  ];
  for (const [name, stdout, want] of gqlCases) {
    expect(graphqlFailure(stdout) === want, 'tracker-graphql-failure', `graphqlFailure (${name}) should be ${want}, got ${graphqlFailure(stdout)}`);
  }

  const noIo = { run: () => null, fetch: () => null, env: {} };
  expect(/no backend/.test(backendFor({ tracker: 'jira', repo: 'o/r' }, noIo).error ?? ''), 'tracker-backend', "backendFor({ tracker: 'jira' }) must return the no-backend error");
  expect(backendFor({ tracker: 'linear', ticketPrefix: 'ENG' }, noIo).backend !== undefined, 'tracker-backend', "backendFor({ tracker: 'linear' }) must resolve to the linear backend");
  expect(backendFor({ repo: 'o/r' }, noIo).backend !== undefined, 'tracker-backend', 'backendFor({}) must resolve to the github backend');

  // The three identifier kinds: the database id for sub_issues, node ids for blocked-by.
  {
    const calls: string[][] = [];
    const run: Run = (_bin, args) => {
      calls.push(args);
      if (args[0] === 'api' && args[1]?.startsWith('repos/o/r/issues/') && args.length === 2) return { status: 0, stdout: JSON.stringify({ id: 9001, node_id: 'I_x' }), stderr: '' };
      if (args[1] === 'graphql') return { status: 0, stdout: JSON.stringify({ data: { addBlockedBy: { clientMutationId: null } } }), stderr: '' };
      return { status: 0, stdout: '', stderr: '' };
    };
    const backend = createGithubBackend({ repo: 'o/r', run });
    backend.linkChild({ parent: 1, child: 2 });
    expect(calls.some((a) => a.includes('sub_issue_id=9001')), 'tracker-identifiers', 'linkChild must post the database id as sub_issue_id, not the issue number');
    calls.length = 0;
    backend.addBlockedBy({ blocked: 3, by: 2 });
    const gql = calls.find((a) => a[1] === 'graphql') ?? [];
    expect(gql.includes('issueId=I_x') && gql.includes('blockingIssueId=I_x'), 'tracker-identifiers', 'addBlockedBy must pass both node ids as -f variables');
    expect(!gql.some((a) => a.startsWith('query=') && a.includes('I_x')), 'tracker-identifiers', 'addBlockedBy must not splice an id into the query text');

    calls.length = 0;
    const create: Run = (_bin, args) => {
      calls.push(args);
      return { status: 0, stdout: 'https://github.com/o/r/issues/7\n', stderr: '' };
    };
    createGithubBackend({ repo: 'o/r', run: create }).createIssue({ title: 't', bodyFile: 'b.md' });
    expect(calls.length === 1 && !calls[0].includes('--label') && !calls[0].includes('--assignee'), 'tracker-create', 'createIssue must pass no --label and no --assignee');
  }

  // --- Linear backend ---
  {
    const KEY = 'lin_api_SECRET';
    const dir = mkdtempSync(join(tmpdir(), 'tracker-'));
    const bodyFile = join(dir, 'body.md');
    writeFileSync(bodyFile, '# Epic body\n');
    type Req = { headers: Record<string, string>; query: string; variables: Record<string, string> };
    const reply = (body: unknown, status = 200) => ({ status, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) });
    const fakeFetch = (requests: Req[], respond?: (req: Req) => unknown) => async (_url: string, init: { headers: Record<string, string>; body: string }) => {
      const { query, variables } = JSON.parse(init.body);
      const req = { headers: init.headers, query, variables };
      requests.push(req);
      const custom = respond?.(req);
      if (custom !== undefined) return custom;
      if (query.includes('teams(')) return reply({ data: { teams: { nodes: [{ id: 'team-1', key: 'ENG' }] } } });
      if (query.includes('issue(id')) return reply({ data: { issue: { id: `uuid-${variables.id}` } } });
      if (query.includes('issueCreate')) return reply({ data: { issueCreate: { success: true, issue: { identifier: 'ENG-7', url: 'https://linear.app/x/issue/ENG-7' } } } });
      if (query.includes('issueUpdate')) return reply({ data: { issueUpdate: { success: true } } });
      return reply({ data: { issueRelationCreate: { success: true } } });
    };
    const make = (requests: Req[], respond?: (req: Req) => unknown, env: Record<string, string> = { LINEAR_API_KEY: ` ${KEY} ` }) =>
      createLinearBackend({ prefix: 'ENG', env, fetch: fakeFetch(requests, respond) });
    const failure = async (run: () => Promise<unknown>): Promise<string | null> => {
      try {
        await run();
        return null;
      } catch (e) {
        return (e as Error).message;
      }
    };

    let requests: Req[] = [];
    const made = await make(requests).createIssue({ title: 'T', bodyFile });
    const createReq = requests.find((r) => r.query.includes('issueCreate'));
    expect(made.key === 'ENG-7' && createReq?.variables.teamId === 'team-1' && createReq.variables.description === '# Epic body\n', 'tracker-linear', 'create must send the looked-up team id and the body file text, and return the identifier');
    expect(!/labelIds|assigneeId/.test(createReq?.query ?? ''), 'tracker-linear', 'create must send no labels and no assignee');
    expect(requests.every((r) => r.headers.Authorization === KEY), 'tracker-linear', 'Authorization must equal the bare key, with no Bearer');
    expect(requests.every((r) => Object.values(r.variables).every((v) => !r.query.includes(String(v)))), 'tracker-linear', 'no variable value may appear in a query text');

    requests = [];
    await make(requests).linkChild({ parent: 1, child: 2 });
    const link = requests.find((r) => r.query.includes('issueUpdate'));
    expect(link?.variables.id === 'uuid-ENG-2' && link.variables.parentId === 'uuid-ENG-1', 'tracker-linear', 'link-child must send the child as id and the parent as parentId');

    requests = [];
    await make(requests).addBlockedBy({ blocked: 3, by: 2 });
    const rel = requests.find((r) => r.query.includes('issueRelationCreate'));
    expect(rel?.variables.issueId === 'uuid-ENG-2' && rel.variables.relatedIssueId === 'uuid-ENG-3' && rel.query.includes('type: blocks'), 'tracker-linear', 'block must send issueId = blocker, relatedIssueId = blocked, type blocks');

    requests = [];
    const missing = await failure(() => make(requests, undefined, {}).createIssue({ title: 'T', bodyFile }));
    expect(/LINEAR_API_KEY is not set/.test(missing ?? '') && requests.length === 0, 'tracker-linear', 'a missing key must give the named error and make no request');

    const echoed = await failure(() => make([], () => reply(`rejected ${KEY}`, 401)).createIssue({ title: 'T', bodyFile }));
    expect(echoed !== null && !echoed.includes(KEY), 'tracker-linear-redaction', 'a 401 message must not contain the key');
    const thrown = await failure(() =>
      createLinearBackend({ prefix: 'ENG', env: { LINEAR_API_KEY: KEY }, fetch: async () => { throw new Error(`connect failed for ${KEY}`); } }).linkChild({ parent: 1, child: 2 }),
    );
    expect(thrown !== null && !thrown.includes(KEY) && thrown.includes('[redacted]'), 'tracker-linear-redaction', 'a thrown fetch error must have the key replaced with [redacted]');

    const both = await failure(() => make([], (r) => (r.query.includes('issue(id') ? reply({ data: { issue: { id: 'u' } }, errors: [{ message: 'partial' }] }) : undefined)).linkChild({ parent: 1, child: 2 }));
    expect(/partial/.test(both ?? ''), 'tracker-linear', 'errors beside data must fail');
    const unsuccessful = await failure(() => make([], (r) => (r.query.includes('issueUpdate') ? reply({ data: { issueUpdate: { success: false } } }) : undefined)).linkChild({ parent: 1, child: 2 }));
    expect(/issueUpdate returned success: false/.test(unsuccessful ?? ''), 'tracker-linear', 'success: false must fail');
    const noTeam = await failure(() => make([], (r) => (r.query.includes('teams(') ? reply({ data: { teams: { nodes: [] } } }) : undefined)).createIssue({ title: 'T', bodyFile }));
    expect(/no team with key ENG/.test(noTeam ?? ''), 'tracker-linear', 'an unknown team must give its named error');
    const noIssue = await failure(() => make([], (r) => (r.query.includes('issue(id') ? reply({ data: { issue: null } }) : undefined)).linkChild({ parent: 1, child: 2 }));
    expect(/no issue ENG-2/.test(noIssue ?? ''), 'tracker-linear', 'an unknown issue must give its named error');
    const timedOut = await failure(() =>
      make([], (r) => {
        if (!r.query.includes('issueCreate')) return undefined;
        throw Object.assign(new Error('timeout'), { name: 'TimeoutError' });
      }).createIssue({ title: 'T', bodyFile }),
    );
    expect(/did not answer in time/.test(timedOut ?? '') && /duplicate/.test(timedOut ?? ''), 'tracker-linear', 'a timeout on create must carry the duplicate warning');

    requests = [];
    const io = { run: () => null, fetch: fakeFetch(requests), env: { LINEAR_API_KEY: KEY } };
    const cfg = { repo: 'o/r', tracker: 'linear', ticketPrefix: 'ENG' };
    const lines = [
      await execute(['create', '--title', 'T', '--body-file', bodyFile], cfg, io),
      await execute(['link-child', '--parent', 'ENG-7', '--child', 'eng-8'], cfg, io),
      await execute(['block', '--blocked', '8', '--by', 'ENG-7'], cfg, io),
    ];
    const want = ['ok    created ENG-7 https://linear.app/x/issue/ENG-7', 'ok    linked ENG-8 under ENG-7', 'ok    ENG-8 blocked by ENG-7'];
    expect(JSON.stringify(lines) === JSON.stringify(want), 'tracker-linear', `execute on a Linear repository printed ${JSON.stringify(lines)}`);
  }

  // --- Skill pins ---
  const scopeText = readFileSync(join(root, 'plugins/port/skills/scope/SKILL.md'), 'utf8');
  const scopeFront = /^---\n([\s\S]*?)\n---/.exec(scopeText)?.[1] ?? '';
  expect(!/(^|[\s`])gh /m.test(scopeText), 'tracker-skill', 'skills/scope/SKILL.md must not invoke gh — tickets go through commands.tracker');
  expect(!scopeText.includes('api.github.com'), 'tracker-skill', 'skills/scope/SKILL.md must not name api.github.com');
  expect(!scopeFront.includes('Bash(gh'), 'tracker-skill', "skills/scope/SKILL.md's frontmatter must not grant Bash(gh …)");
  expect(scopeText.includes('commands.tracker'), 'tracker-skill', 'skills/scope/SKILL.md must name commands.tracker');
  const initText = readFileSync(join(root, 'plugins/port/skills/init/SKILL.md'), 'utf8');
  expect(initText.includes('tools/tracker.mjs') && initText.includes('Bash(node scripts/port-tracker.mjs *)'), 'tracker-install', 'skills/init/SKILL.md must install tools/tracker.mjs and add Bash(node scripts/port-tracker.mjs *)');

  // --- Schema and template ---
  const schema = readJson('schema/port.config.schema.json');
  const prop = schema.properties?.commands?.properties?.tracker;
  expect(JSON.stringify(prop?.type) === JSON.stringify(['string', 'null']) && prop?.default === null, 'tracker-schema', 'commands.tracker must be string|null defaulting to null in the generated schema');
  const template = readJson('plugins/port/templates/port.config.json');
  expect(template.commands?.tracker === null, 'tracker-schema', "plugins/port/templates/port.config.json's commands.tracker must be null");
}
