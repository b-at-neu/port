// The analyze flow's skill tools: a read-only check the agent runs while drafting, and a pausing proposal the operator approves before the file is committed to the analyze branch.
import type { AppContext } from '@/main/app/context'
import { commitToAnalyzePr } from '@/main/features/analyze/branch'
import { text } from '@/main/features/analyze/result'
import type { FlowRun } from '@/main/features/flow/definitions'
import type { FlowTool } from '@/types/flow'
import { checkSkill } from '@/utils/analyze/skills'
import { skillProposal } from '@/utils/analyze/schemas'

const skillPath = (name: string): string => `.claude/skills/${name}/SKILL.md`

function checkSkillTool(): FlowTool {
  return {
    name: 'check_skill',
    description: 'Check a drafted skill file before proposing it: frontmatter, name, description and allowed-tools. Returns the problems, or that it is clean.',
    shape: skillProposal.shape,
    handler: (args) => {
      const parsed = skillProposal.safeParse(args)
      if (!parsed.success) return Promise.resolve(text('The skill was not in the expected shape.', true))
      const problems = checkSkill(parsed.data)
      return Promise.resolve(text(problems.length === 0 ? 'The skill is clean.' : problems.join('\n')))
    },
  }
}

function proposeSkill(ctx: AppContext, run: FlowRun): FlowTool {
  return {
    name: 'propose_skill',
    description: "Propose one generated skill. The operator reviews it first; once approved the app commits it to .claude/skills/<name>/SKILL.md on the analyze branch. Run check_skill first.",
    shape: skillProposal.shape,
    pause: true,
    handler: async (args) => {
      const parsed = skillProposal.safeParse(args)
      if (!parsed.success) return text('The skill was not in the expected shape.', true)
      const proposal = parsed.data
      const problems = checkSkill(proposal)
      if (problems.length > 0) return text(`The skill was not committed:\n${problems.join('\n')}`, true)
      const path = skillPath(proposal.name)
      return text(
        await commitToAnalyzePr(ctx, run, {
          step: 'skill',
          paths: [path],
          decide: (texts) => {
            const existing = texts[path] ?? null
            if (existing === proposal.content) return { ok: false, text: `${path} already holds this skill; nothing was committed.` }
            return {
              ok: true,
              plan: {
                files: [{ path, content: proposal.content }],
                extras: [{ kind: 'skill', name: proposal.name, archetype: proposal.archetype, replaced: existing !== null }],
                message: `#0 ${existing === null ? 'add' : 'update'} ${proposal.name} skill from analyze`,
                title: 'Add analyze plugins and skills',
              },
            }
          },
        }),
      )
    },
  }
}

export function skillTools(ctx: AppContext, run: FlowRun): readonly FlowTool[] {
  return [checkSkillTool(), proposeSkill(ctx, run)]
}
