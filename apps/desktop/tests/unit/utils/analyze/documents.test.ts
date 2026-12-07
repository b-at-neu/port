import { describe, expect, it } from 'vitest'
import { countTiers, docTargets, isSafeDocPath, pickAnalyzeBranch, previewTiers, stripTiers } from '@/utils/analyze/documents'
import { commitMessage, prBody, prTitle, PR_FOOTER, withDocs } from '@/utils/analyze/pr'

const sample = ['# Title', '- Observed rule. {observed}', '- Decided rule. {decided}', '- Proposed rule. {proposed}', '- Not a marker {observed} in the middle', '- Plain rule.'].join('\n')

describe('isSafeDocPath', () => {
  it.each(['docs/ENGINEERING.md', 'ENGINEERING.md', 'a/b/c.md'])('accepts %s', (path) => {
    expect(isSafeDocPath(path)).toBe(true)
  })

  it.each(['', '/etc/x.md', 'docs\\x.md', 'docs/x.txt', '../x.md', 'docs/../x.md', './x.md', 'docs//x.md', '.claude/x.md', '.git/x.md'])('rejects %j', (path) => {
    expect(isSafeDocPath(path)).toBe(false)
  })
})

describe('docTargets', () => {
  it('defaults both paths', () => {
    expect(docTargets(undefined)).toEqual({ engineering: 'docs/ENGINEERING.md', design: 'docs/DESIGN.md' })
  })

  it('puts the design document beside a configured engineering one', () => {
    expect(docTargets({ engineering: 'handbook/ENG.md', design: null })).toEqual({ engineering: 'handbook/ENG.md', design: 'handbook/DESIGN.md' })
  })

  it('keeps a configured design path', () => {
    expect(docTargets({ engineering: 'ENG.md', design: 'ui/D.md' })).toEqual({ engineering: 'ENG.md', design: 'ui/D.md' })
  })
})

describe('tier markers', () => {
  it('counts only trailing markers', () => {
    expect(countTiers(sample)).toEqual({ observed: 1, decided: 1, proposed: 1 })
  })

  it('strips trailing markers and nothing else', () => {
    expect(stripTiers(sample)).toBe(['# Title', '- Observed rule.', '- Decided rule.', '- Proposed rule.', '- Not a marker {observed} in the middle', '- Plain rule.'].join('\n'))
  })

  it('previews a marker as a code span', () => {
    expect(previewTiers('- Rule. {decided}')).toBe('- Rule. `decided`')
  })
})

describe('pickAnalyzeBranch', () => {
  it('uses the dated name when it is free', () => {
    expect(pickAnalyzeBranch('2026-12-07', [])).toBe('port/analyze-2026-12-07')
  })

  it('suffixes until the name is free', () => {
    expect(pickAnalyzeBranch('2026-12-07', ['port/analyze-2026-12-07', 'port/analyze-2026-12-07-2'])).toBe('port/analyze-2026-12-07-3')
  })
})

describe('pull request text', () => {
  it('titles by kind and run', () => {
    expect(prTitle(['engineering'], false)).toBe('Add engineering standards')
    expect(prTitle(['design'], true)).toBe('Update design standards')
    expect(prTitle(['engineering', 'design'], false)).toBe('Add engineering and design standards')
  })

  it('words the commit by run', () => {
    expect(commitMessage(false)).toBe('#0 add engineering standards from analyze')
    expect(commitMessage(true)).toBe('#0 update engineering standards from analyze')
  })

  it('ends the body with the footer', () => {
    expect(prBody('Report.\n\n')).toBe(`Report.${PR_FOOTER}\n`)
  })
})

describe('withDocs', () => {
  it('sets only the docs keys', () => {
    const result = withDocs('{"repo":"a/b","docs":{"engineering":null,"design":null}}', { engineering: 'docs/ENGINEERING.md', design: null })
    expect(result.ok && JSON.parse(result.text)).toEqual({ repo: 'a/b', docs: { engineering: 'docs/ENGINEERING.md', design: null } })
  })

  it('adds a design path when given', () => {
    const result = withDocs('{"repo":"a/b"}', { engineering: 'E.md', design: 'D.md' })
    expect(result.ok && JSON.parse(result.text)).toEqual({ repo: 'a/b', docs: { engineering: 'E.md', design: 'D.md' } })
  })

  it.each(['not json', '[]', '"x"'])('refuses %s', (text) => {
    expect(withDocs(text, { engineering: 'E.md', design: null }).ok).toBe(false)
  })
})
