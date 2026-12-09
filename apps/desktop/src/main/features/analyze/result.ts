import type { FlowToolResult } from '@/types/flow'

export const text = (value: string, isError = false): FlowToolResult => ({ content: [{ type: 'text', text: value }], ...(isError ? { isError } : {}) })
