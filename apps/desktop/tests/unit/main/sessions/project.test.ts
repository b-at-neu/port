import { describe, expect, it } from 'vitest'
import { createSessionProjector } from '@/main/sessions/hosting/project'

const AT = '2026-01-01T00:00:00.000Z'

function streamEvent(event: unknown): unknown {
  return { type: 'stream_event', parent_tool_use_id: null, event }
}

function openTextBlock(projector: ReturnType<typeof createSessionProjector>): void {
  projector.push(streamEvent({ type: 'message_start', message: { id: 'msg_1' } }), AT)
  projector.push(streamEvent({ type: 'content_block_start', index: 0, content_block: { type: 'text' } }), AT)
  projector.push(streamEvent({ type: 'content_block_delta', delta: { type: 'text_delta', text: 'hi' } }), AT)
}

function assistantFrame(id: string, content: unknown[]): unknown {
  return { type: 'assistant', uuid: `u-${id}`, parent_tool_use_id: null, message: { id, role: 'assistant', content } }
}

describe('live partial clearing', () => {
  it('clears the partial in the delta that commits the block, assistant before stop', () => {
    const projector = createSessionProjector({ cwd: '/work' })
    openTextBlock(projector)
    const delta = projector.push(assistantFrame('msg_1', [{ type: 'text', text: 'hi' }]), AT)
    expect(delta?.appended).toHaveLength(1)
    expect(delta?.partial).toEqual({ op: 'clear' })
    expect(projector.push(streamEvent({ type: 'content_block_stop', index: 0 }), AT)).toBeNull()
  })

  it('clears the partial when the stop came first', () => {
    const projector = createSessionProjector({ cwd: '/work' })
    openTextBlock(projector)
    projector.push(streamEvent({ type: 'content_block_stop', index: 0 }), AT)
    const delta = projector.push(assistantFrame('msg_1', [{ type: 'text', text: 'hi' }]), AT)
    expect(delta?.partial).toEqual({ op: 'clear' })
  })

  it('keeps a live text block when the assistant frame is another message or only a tool call', () => {
    const projector = createSessionProjector({ cwd: '/work' })
    openTextBlock(projector)
    const toolOnly = projector.push(assistantFrame('msg_1', [{ type: 'tool_use', id: 't1', name: 'Read', input: {} }]), AT)
    expect(toolOnly?.partial).toBeNull()
    const other = projector.push(assistantFrame('msg_2', [{ type: 'text', text: 'x' }]), AT)
    expect(other?.partial).toBeNull()
  })
})
