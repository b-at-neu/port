// Pure classifier for a Bash command line: allowed only when every command in it is a known read-only search or read command with no write or exec flag. Anything it does not model is denied.
export type ShellVerdict = { readonly ok: true } | { readonly ok: false; readonly reason: string }

const UNPARSEABLE = 'the command could not be parsed'
const SUBSTITUTION = 'command substitution and variables are not allowed'
const SUBSHELL = 'subshells and background jobs are not allowed'
const REDIRECTION = 'redirection is not allowed'

const ALLOWED_REDIRECTS: readonly string[] = ['2>/dev/null', '2>&1']
const TOKEN_END = new Set([' ', '\t', '|', '&', ';', '\n'])

const READ_COMMANDS: ReadonlySet<string> = new Set(['grep', 'rg', 'find', 'ls', 'cat', 'head', 'tail', 'wc', 'tree', 'sort', 'uniq', 'git'])
const GIT_SUBCOMMANDS: ReadonlySet<string> = new Set(['log', 'show', 'diff', 'grep', 'status', 'blame', 'ls-files'])
const FIND_WRITE_FLAGS: ReadonlySet<string> = new Set(['-exec', '-execdir', '-ok', '-okdir', '-delete', '-fprint', '-fprint0', '-fprintf', '-fls'])
const GIT_UNSAFE_FLAGS: readonly string[] = ['--output', '--ext-diff', '--textconv']

class Denied extends Error {}

const deny = (reason: string): never => {
  throw new Denied(reason)
}

// GNU getopt accepts any unambiguous prefix of a long option, so `--out=f` means `--output=f`.
const isFlagWithValue = (token: string, flag: string): boolean => {
  if (!token.startsWith('--')) return false
  const name = token.split('=')[0] as string
  return name.length >= 3 && flag.startsWith(name)
}

function tokenize(line: string): string[][] {
  const segments: string[][] = []
  let tokens: string[] = []
  let token = ''
  let inToken = false
  const endToken = (): void => {
    if (!inToken) return
    tokens.push(token)
    token = ''
    inToken = false
  }
  const endSegment = (): void => {
    endToken()
    if (tokens.length === 0) deny(UNPARSEABLE)
    segments.push(tokens)
    tokens = []
  }
  let i = 0
  while (i < line.length) {
    const ch = line[i] as string
    if (ch === "'") {
      const close = line.indexOf("'", i + 1)
      if (close === -1) deny(UNPARSEABLE)
      token += line.slice(i + 1, close)
      inToken = true
      i = close + 1
    } else if (ch === '"') {
      i += 1
      for (;;) {
        const inner = line[i]
        if (inner === undefined) deny(UNPARSEABLE)
        if (inner === '"') break
        if (inner === '$' || inner === '`') deny(SUBSTITUTION)
        if (inner === '\\') {
          i += 1
          if (line[i] === undefined) deny(UNPARSEABLE)
        }
        token += line[i]
        i += 1
      }
      inToken = true
      i += 1
    } else if (ch === '\\') {
      if (i + 1 >= line.length) deny(UNPARSEABLE)
      token += line[i + 1]
      inToken = true
      i += 2
    } else if (ch === '$' || ch === '`') {
      deny(SUBSTITUTION)
    } else if (ch === '>' || ch === '<') {
      deny(REDIRECTION)
    } else if (ch === '(' || ch === ')' || (!inToken && (ch === '{' || ch === '}'))) {
      deny(SUBSHELL)
    } else if (ch === ' ' || ch === '\t') {
      endToken()
      i += 1
    } else if (ch === '|' || ch === ';' || ch === '\n') {
      endSegment()
      i += ch === '|' && line[i + 1] === '|' ? 2 : 1
    } else if (ch === '&') {
      if (line[i + 1] !== '&') deny(SUBSHELL)
      endSegment()
      i += 2
    } else {
      const redirect = inToken ? undefined : ALLOWED_REDIRECTS.find((allowed) => line.startsWith(allowed, i))
      const after = redirect === undefined ? undefined : line[i + redirect.length]
      if (redirect !== undefined && (after === undefined || TOKEN_END.has(after))) {
        i += redirect.length
      } else {
        token += ch
        inToken = true
        i += 1
      }
    }
  }
  endSegment()
  return segments
}

function checkFlags(command: string, args: readonly string[]): void {
  const flagsOnly = args.filter((arg) => arg !== '--')
  const unsafe = (reason: string): never => deny(`\`${command}\` ${reason}`)
  switch (command) {
    case 'find':
      for (const arg of flagsOnly) if (FIND_WRITE_FLAGS.has(arg)) unsafe(`${arg} can write or run programs`)
      return
    case 'rg':
      for (const arg of flagsOnly) if (isFlagWithValue(arg, '--pre') || isFlagWithValue(arg, '--hostname-bin')) unsafe(`${arg.split('=')[0]} runs a program`)
      return
    case 'sort':
      for (const arg of flagsOnly) {
        if (isFlagWithValue(arg, '--output') || isFlagWithValue(arg, '--compress-program') || /^-[a-zA-Z]*o/.test(arg)) unsafe(`${arg} can write a file or run a program`)
      }
      return
    case 'uniq':
      if (flagsOnly.filter((arg) => !arg.startsWith('-')).length > 1) unsafe('with an output file writes it')
      return
    case 'tree':
      for (const arg of flagsOnly) if (/^-[a-zA-Z]*o/.test(arg)) unsafe(`${arg} writes a file`)
      return
    case 'tail':
      for (const arg of flagsOnly) if (isFlagWithValue(arg, '--follow') || /^-[a-zA-Z]*[fF]/.test(arg)) unsafe(`${arg} never ends`)
      return
    default:
  }
}

function checkGit(args: readonly string[]): void {
  const sub = args[0]
  if (sub === undefined) deny('`git` needs a subcommand')
  if (sub?.startsWith('-')) deny(`\`git ${sub}\` before the subcommand is not read-only`)
  if (sub === undefined || !GIT_SUBCOMMANDS.has(sub)) deny(`\`git ${sub}\` is not read-only`)
  for (const arg of args.slice(1)) {
    if (GIT_UNSAFE_FLAGS.some((flag) => isFlagWithValue(arg, flag))) deny(`\`git ${sub} ${arg}\` can write a file or run a program`)
    if (sub === 'grep' && (/^-[a-zA-Z0-9]*O/.test(arg) || isFlagWithValue(arg, '--open-files-in-pager'))) deny(`\`git grep ${arg}\` runs a program`)
  }
}

function checkSegment(tokens: readonly string[]): void {
  const [command, ...args] = tokens as [string, ...string[]]
  if (!READ_COMMANDS.has(command)) deny(`\`${command}\` is not a read-only command`)
  if (command === 'git') checkGit(args)
  else checkFlags(command, args)
}

export function readOnlyShell(command: unknown): ShellVerdict {
  if (typeof command !== 'string' || command.trim() === '') return { ok: false, reason: UNPARSEABLE }
  try {
    for (const segment of tokenize(command.trim())) checkSegment(segment)
    return { ok: true }
  } catch (error) {
    if (error instanceof Denied) return { ok: false, reason: error.message }
    throw error
  }
}
