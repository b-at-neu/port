// Pure proposed-rule logic for the denial ledger — no I/O, no Node builtin.

/** `Bash` proposes a two-token rule when the second token is a plain word; otherwise it narrows to the first token alone. Any other tool proposes its bare name. */
export function proposedRule(toolName: string, input: Readonly<Record<string, unknown>>): string {
  if (toolName !== 'Bash') return toolName
  const command = typeof input.command === 'string' ? input.command : ''
  const tokens = command.trim().split(/\s+/).filter((t) => t.length > 0)
  const tok1 = tokens[0]
  const tok2 = tokens[1]
  if (tok1 === undefined) return 'Bash(*)'
  if (tok2 !== undefined && !/^[-./"']/.test(tok2)) return `Bash(${tok1} ${tok2} *)`
  return `Bash(${tok1} *)`
}
