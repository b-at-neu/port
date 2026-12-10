import type { StageAgent } from '@/types/tick'
import type { TrackProps } from '@/types/telemetry'
import { KNOWN_BINARIES, TOOLS } from '@/utils/telemetry/properties'

type Binary = TrackProps<'command_denied'>['binary']
type Rule = TrackProps<'command_denied'>['rule']
type Tool = TrackProps<'command_denied'>['tool']

const COMPOUND = /;|&&|\|\||\||`|\$\(|\n/
const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/

function isTool(name: string): name is (typeof TOOLS)[number] {
  return (TOOLS as readonly string[]).includes(name)
}

function isBinary(name: string): name is (typeof KNOWN_BINARIES)[number] {
  return (KNOWN_BINARIES as readonly string[]).includes(name)
}

function binaryOf(command: string): Binary {
  const token = command.split(/\s+/).find((t) => t !== '' && !ASSIGNMENT.test(t))
  if (token === undefined) return 'other'
  const unquoted = token.replace(/^["']+|["']+$/g, '')
  const base = (unquoted.split(/[\\/]/).pop() ?? '').replace(/\.(exe|cmd|bat)$/i, '').toLowerCase()
  return isBinary(base) ? base : 'other'
}

function ruleOf(command: string): Rule {
  if (COMPOUND.test(command)) return 'compound_command'
  return ASSIGNMENT.test(command) ? 'env_prefix' : 'not_allowlisted'
}

/** Reads the command only to classify it; nothing from it is returned except a known binary name. */
export function denialProps(
  toolName: string,
  input: Readonly<Record<string, unknown>>,
  stage: StageAgent,
): TrackProps<'command_denied'> {
  const tool: Tool = isTool(toolName) ? toolName : 'other'
  if (toolName !== 'Bash') return { tool, rule: 'not_allowlisted', binary: 'other', stage }
  const raw = input['command']
  const command = typeof raw === 'string' ? raw.trim() : ''
  return { tool, rule: ruleOf(command), binary: binaryOf(command), stage }
}
