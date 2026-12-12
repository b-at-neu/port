import { describe, expect, it } from 'vitest'
import { editDiffOf, relativeToRoot } from '@/renderer/session/permission/edit-diff'

const ROOT = '/work/tree'
const FILE = '/work/tree/src/a.ts'

function lines(toolName: string, input: Record<string, unknown>): string[] | null {
  const diff = editDiffOf(toolName, input, ROOT)
  return diff === null ? null : diff.hunks.flatMap((hunk) => hunk.lines.map((line) => line.text))
}

describe('relativeToRoot', () => {
  it.each([
    ['inside the root', '/a/b', '/a/b/src/x.ts', 'src/x.ts'],
    ['equal to the root', '/a/b', '/a/b', '.'],
    ['outside the root', '/a/b', '/etc/hosts', '/etc/hosts'],
    ['a sibling sharing the prefix', '/a/b', '/a/b-2/x.ts', '/a/b-2/x.ts'],
    ['Windows separators', 'C:\\a\\b', 'C:\\a\\b\\src\\x.ts', 'src/x.ts'],
    ['a trailing slash on the root', '/a/b/', '/a/b/x.ts', 'x.ts'],
  ])('%s', (_name, root, path, expected) => {
    expect(relativeToRoot(root, path)).toBe(expected)
  })
})

describe('editDiffOf', () => {
  it.each([
    ['Write lines are all additions, dropping the trailing newline', 'Write', { file_path: FILE, content: 'a\nb\n' }, ['+a', '+b']],
    ['Write handles CRLF', 'Write', { file_path: FILE, content: 'a\r\nb' }, ['+a', '+b']],
    ['Write of empty content has no hunks', 'Write', { file_path: FILE, content: '' }, []],
    ['Edit trims the common prefix and suffix', 'Edit', { file_path: FILE, old_string: 'top\nold\nend', new_string: 'top\nnew1\nnew2\nend' }, ['-old', '+new1', '+new2']],
    ['Edit pure insertion has only additions', 'Edit', { file_path: FILE, old_string: 'a\nc', new_string: 'a\nb\nc' }, ['+b']],
    ['Edit identical strings change nothing', 'Edit', { file_path: FILE, old_string: 'a\nb', new_string: 'a\nb' }, null],
    ['Edit with a missing field', 'Edit', { file_path: FILE, old_string: 'a' }, null],
    ['MultiEdit gives one hunk per changed edit', 'MultiEdit', { file_path: FILE, edits: [{ old_string: 'a', new_string: 'b' }, { old_string: 'same', new_string: 'same' }, { old_string: 'c', new_string: 'd' }] }, ['-a', '+b', '-c', '+d']],
    ['MultiEdit with a malformed element', 'MultiEdit', { file_path: FILE, edits: [{ old_string: 'a', new_string: 'b' }, { old_string: 1 }] }, null],
    ['MultiEdit where nothing changes', 'MultiEdit', { file_path: FILE, edits: [{ old_string: 'a', new_string: 'a' }] }, null],
    ['an unknown tool', 'Bash', { file_path: FILE, command: 'ls' }, null],
    ['a missing file_path', 'Write', { content: 'a' }, null],
  ] as const)('%s', (_name, toolName, input, expected) => {
    expect(lines(toolName, input)).toEqual(expected)
  })

  it('counts changes, marks the file existing and shows a root-relative path', () => {
    expect(editDiffOf('Edit', { file_path: FILE, old_string: 'a\nb', new_string: 'c' }, ROOT)).toMatchObject({ path: 'src/a.ts', isNewFile: false, additions: 1, deletions: 2 })
  })

  it('gives every MultiEdit hunk its own block', () => {
    const diff = editDiffOf('MultiEdit', { file_path: FILE, edits: [{ old_string: 'a', new_string: 'b' }, { old_string: 'c', new_string: 'd' }] }, ROOT)
    expect(diff?.hunks).toHaveLength(2)
  })
})
