// Pre-parse HTML clean-up for GitHub-sourced text — pure string transform, no DOM, no `node:` import.
// Runs before the block parser so the resulting string is ordinary markdown with no HTML artefacts.

// Strips HTML comments and details/summary tags; leaves <br> and autolinks for the inline parser.
export function stripGitHubHtml(src: string): string {
  // Remove HTML comments first so their content cannot be mistaken for tags.
  let result = src.replace(/<!--[\s\S]*?-->/g, '')
  // Strip only the structural collapse tags, not their content.
  result = result.replace(/<\/?details[^>]*>/gi, '')
  result = result.replace(/<\/?summary[^>]*>/gi, '')
  return result
}
