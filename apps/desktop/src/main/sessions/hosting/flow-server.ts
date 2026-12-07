// Serves a flow's declared tools to its session as one in-process MCP server; `null` when the flow declares none.
import type { McpSdkServerConfigWithInstance, SdkModule } from '@/main/platform/sdk'
import type { FlowTool } from '@/types/flow'
import { FLOW_MCP_SERVER } from '@/main/sessions/hosting/flow-policy'

export function createFlowServer(sdk: Pick<SdkModule, 'createSdkMcpServer' | 'tool'>, declared: readonly FlowTool[]): McpSdkServerConfigWithInstance | null {
  if (declared.length === 0) return null
  const tools = declared.map((tool) => sdk.tool(tool.name, tool.description, tool.shape, async (args) => ({ ...(await tool.handler(args as Record<string, unknown>)) })))
  return sdk.createSdkMcpServer({ name: FLOW_MCP_SERVER, tools })
}
