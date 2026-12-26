// Pure: recognises a Bash command that pushes with git. No imports, like `label-guard.ts`.

export const PUSH_GUARD_MESSAGE = 'port pushes for you, so GitHub signs the commits as the bot. Call the `push` tool with the branch name. It handles a rebased branch, so no force flag is needed. If this session has no `push` tool, it does not push.'

// One quoted run, escape, command separator, blank or plain run at a time.
const LEXEME = /'[^']*'|"(?:\\.|[^"\\])*"|\\\r?\n|\\.|[;&|()`\r\n]+|[ \t]+|[^'"\\;&|()` \t\r\n]+|./gs
const SEPARATOR = /^[;&|()`\r\n]/
const ASSIGNMENT = /^[A-Za-z_]\w*=/
const PREFIXES: ReadonlySet<string> = new Set(['env', 'command', 'exec', 'sudo', 'nohup', 'time', 'timeout', 'if', 'then', 'else', 'elif', 'while', 'until', 'do', '!', '{'])
const VALUE_OPTIONS: ReadonlySet<string> = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--config-env'])
const SHELLS: ReadonlySet<string> = new Set(['bash', 'sh', 'zsh', 'dash'])

function segments(command: string): readonly (readonly string[])[] {
  const found: string[][] = [[]]
  let word: string | null = null
  const end = () => {
    if (word !== null) found.at(-1)?.push(word)
    word = null
  }
  for (const [lexeme] of command.matchAll(LEXEME)) {
    if (SEPARATOR.test(lexeme)) {
      end()
      found.push([])
    } else if (/^\s|^\\\r?\n/.test(lexeme)) end()
    else if (lexeme.startsWith('\\')) word = (word ?? '') + lexeme.slice(1)
    else word = (word ?? '') + (/^(['"]).*\1$/s.test(lexeme) ? lexeme.slice(1, -1) : lexeme)
  }
  end()
  return found
}

const programOf = (word: string): string => word.replace(/^.*[\\/]/, '').replace(/\.exe$/i, '')

function pushes(words: readonly string[]): boolean {
  let start = 0
  // A prefix's own flags and durations are skipped with it.
  while (start < words.length && (ASSIGNMENT.test(words[start] ?? '') || PREFIXES.has(words[start] ?? '') || (start > 0 && /^(-|\d)/.test(words[start] ?? '')))) start += 1
  const [program = '', ...args] = words.slice(start)
  const name = programOf(program)
  if (name === 'eval') return gitPushOf(args.join(' '))
  if (SHELLS.has(name)) {
    const flag = args.findIndex((arg) => /^-[a-z]*c$/.test(arg))
    return flag !== -1 && gitPushOf(args[flag + 1] ?? '')
  }
  if (name !== 'git') return false
  let index = 0
  while (args[index]?.startsWith('-') === true) index += VALUE_OPTIONS.has(args[index] ?? '') ? 2 : 1
  return args[index] === 'push' || args[index] === 'send-pack'
}

/** Whether a command runs `git push` or `git send-pack`; quoted text such as a comment body never matches. */
export function gitPushOf(command: string): boolean {
  return segments(command).some(pushes)
}
