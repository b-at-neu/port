import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { root, pipelineSkillText } from '#lib/files.ts';
import type { Reporter } from '#lib/report.ts';

const BEGIN = '<!-- port-overrides:begin -->';
const END = '<!-- port-overrides:end -->';
const OVERRIDABLE_CATEGORIES = ['checks', 'labels', 'branches', 'models', 'modules', 'reviewCycleCap', 'concurrency', 'sessionRequiredPaths'];
const PERMISSION_SURFACE = ['commands.*', 'extraAllow'];

export default async function ({ expect }: Reporter) {
  // pin: `plugins/port/docs/PIPELINE.md`'s "CLAUDE.md overrides" section names the markers, every overridable category and the permission surface
  {
    const pipelineText = readFileSync(join(root, 'plugins/port/docs/PIPELINE.md'), 'utf8');
    expect(pipelineText.includes('## CLAUDE.md overrides'), 'overrides-docs', "plugins/port/docs/PIPELINE.md carries no '## CLAUDE.md overrides' section");
    for (const literal of [BEGIN, END]) {
      expect(pipelineText.includes(literal), 'overrides-docs', `plugins/port/docs/PIPELINE.md never states the literal marker '${literal}'`);
    }
    for (const key of OVERRIDABLE_CATEGORIES) {
      expect(pipelineText.includes(key), 'overrides-docs', `plugins/port/docs/PIPELINE.md's CLAUDE.md overrides section never names the overridable category '${key}'`);
    }
    for (const key of PERMISSION_SURFACE) {
      expect(pipelineText.includes(key), 'overrides-docs', `plugins/port/docs/PIPELINE.md never names '${key}' as the non-overridable permission surface`);
    }
  }

  // --- /port:init still carries the reconciliation step — must never silently drop, leaving every override undiscovered and undocumented. ---
  {
    const initText = readFileSync(join(root, 'plugins/port/skills/init/SKILL.md'), 'utf8');
    for (const phrase of ['port-overrides', 'Reconcile']) {
      expect(initText.includes(phrase), 'overrides-init', `plugins/port/skills/init/SKILL.md never names '${phrase}' — the import-time reconciliation step`);
    }
  }

  // --- The cockpit reports overrides once at startup and names dispositions in the merge-ready line. ---
  {
    const skillText = pipelineSkillText();
    expect(skillText.includes('overrides'), 'overrides-cockpit', 'plugins/port/skills/pipeline/*.md never mentions CLAUDE.md overrides');
  }
}
