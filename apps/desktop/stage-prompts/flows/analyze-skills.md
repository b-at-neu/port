# Skill generation — the derivation recipe

Read this from analyze step 7. The app owns the two archetype templates, this recipe and a static check that a generated skill parses. It does not ship finished, stack-specific skills: a skill is the repository's own file the moment it is committed.

## The two archetypes

**Scaffolder** creates a unit of work the way this repository does. It applies when the repeated evidence is structural: the same kind of file, created the same way, more than once. `allowed-tools: Read, Grep, Glob, Write, Edit`.

**Auditor** checks an existing area against a standard. It applies when the evidence is a rule already approved in the engineering or design document that nothing mechanical enforces yet. `allowed-tools: Read, Grep, Glob`. It reports and never edits, which is why `Write` and `Edit` are absent.

A candidate that is neither, a one-off or something already enforced mechanically, is not a skill. Saying so with the reason is a correct outcome.

## Evidence thresholds

**Scaffolder:** the unit exists at least three times and the three most recent instances agree on structure. Fewer, or three that disagree, is not a skill; a disagreement is a flagged inconsistency for the report.

**Auditor:** an approved rule that is not already enforced by the repository's checks, a linter or the type-checker, and that shows up in the churn data or in the existing document's own warnings.

## The five rejection gates

Apply them in this order to every candidate and record the reason of each rejection in the wrap-up summary.

1. Covered by a plugin you recommended or the operator already declared. A real plugin beats a generated skill.
2. Already enforced mechanically by the repository's checks, a linter or the type-checker.
3. Under the evidence threshold.
4. Name collision with an existing entry in the repository's `.claude/skills/`. Read the directory; never work from a remembered list.
5. The generic test, the central gate. If the body would still be true, word for word, in another repository on the same framework, it is stack documentation and is dropped. Apply it last.

## Filling a template

Every rule you write cites the file it came from. A rule with no citation is dropped, not softened into a guess.

For a scaffolder, cite the three instances in the provenance line and cite each rule the examples do not show to the document section that states it. For an auditor, cite the approved rule's section under "What to check" and name under "What this does not check" whatever the repository's checks already cover.

Delete every section either template has nothing true to say about, and delete the template's own instructional comment block.

## The frontmatter contract

`name` equals the skill's directory name and `description` is non-empty and states the trigger condition in one sentence: a malformed skill is absent from the inventory, never reported. `allowed-tools` is present and no wider than the archetype's default. Omit `disable-model-invocation` unless the skill carries side effects a model should never start itself.

## Proposing

Run `mcp__port_flow__check_skill` on the draft until it is clean, then call `mcp__port_flow__propose_skill` once per skill with the `name`, `archetype`, the `evidence` files, a one-line `coverage` saying what nothing else covers, and the full `content`. The operator reviews each one. On feedback, revise and propose again.

Nothing to generate is a correct outcome. Say so plainly: a skill written from one example is boilerplate that carries authority it has not earned.
