# Releasing

How this repository writes and publishes a release.

## Notes

- Bullets only, each short and in plain language.
- Only what a user would care about: features and fixes they can see.
- Leave out dependency bumps, CI, docs, refactors and chores.
- No ticket numbers.
- When unsure whether a change matters to a user, leave it out.
- The last bullet is always exactly `- Minor enhancements and bug fixes`.
- No heading; the release title is the version.
- If nothing is user-facing, that single bullet stands alone.

## Before publishing

- The versions in `plugins/port/.claude-plugin/plugin.json` and `apps/desktop/package.json` match the tag.
- The root marketplace entry's `ref` names the tag.
- `portVersion` in `.claude/port.config.json`, `plugins/port/templates/port.config.json` and every eval scaffold equals the tag's `major.minor` (`scripts/bump-version.ts` writes them).
- The release bump resolves `next` and the release PR's check confirms it: `scripts/bump-version.ts` re-keys each `next` migration (the app table, its keys JSON and the plugin's table) to the tag's `major.minor`, and `scripts/release-check.ts` (CI, pull requests into `main` only) fails on any leftover `next`.
- The `desktop-release` workflow is expected to run once the release is published.
