// The static pre-write check for a generated skill: a malformed one is absent from the inventory rather than reported, so it must never be committed.
import type { SkillProposal } from '@/types/analyze'

const ALLOWED: Record<SkillProposal['archetype'], readonly string[]> = {
  scaffolder: ['Read', 'Grep', 'Glob', 'Write', 'Edit'],
  auditor: ['Read', 'Grep', 'Glob'],
}

const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/

function fieldOf(frontmatter: string, key: string): string | null {
  const match = new RegExp(`^${key}:[ \\t]*(.*)$`, 'm').exec(frontmatter)
  return match?.[1] === undefined ? null : match[1].trim().replace(/^(['"])(.*)\1$/, '$2')
}

/** What is wrong with a proposed skill's file, one line each; empty means it may be written. */
export function checkSkill(proposal: Pick<SkillProposal, 'name' | 'archetype' | 'content'>): readonly string[] {
  const match = FRONTMATTER.exec(proposal.content)
  if (match?.[1] === undefined) return ['The frontmatter is missing or its --- delimiters do not parse.']
  const problems: string[] = []
  const name = fieldOf(match[1], 'name')
  if (name !== proposal.name) problems.push(`The frontmatter name is ${name === null ? 'missing' : `"${name}"`}; it must equal the directory name "${proposal.name}".`)
  const description = fieldOf(match[1], 'description')
  if (description === null || description === '') problems.push('The frontmatter description is missing or empty.')
  const tools = fieldOf(match[1], 'allowed-tools')
  if (tools === null || tools === '') problems.push('The frontmatter allowed-tools is missing or empty.')
  else {
    const wider = tools.split(',').map((tool) => tool.trim()).filter((tool) => !ALLOWED[proposal.archetype].includes(tool))
    if (wider.length > 0) problems.push(`allowed-tools is wider than a ${proposal.archetype} may have: ${wider.join(', ')}.`)
  }
  return problems
}
