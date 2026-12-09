import { McpServer } from '@modelcontextprotocol/server'
import { serveStdio } from '@modelcontextprotocol/server/stdio'
import { z } from 'zod'
import { ringOnsiteAgent } from './httpTenant'
import { fallbackDefaultAgentConnectionBlob, skimAgentConnection } from './connectionBlob'
import {
  agentToolSchemas,
  agentToolDescriptions,
  legacyAgentToolNames,
  type AgentToolLabel,
} from '../../src/shared/contracts/agent'

declare const __APP_VERSION__: string
const args = process.argv.slice(2)
if (args.length && (args.length !== 2 || args[0] !== '--connection-file'))
  throw Error('用法：node balong-mcp.cjs [--connection-file 完整连接文件路径]')
const connectionPath = args.length ? args[1]! : fallbackDefaultAgentConnectionBlob()

async function summon(tool: AgentToolLabel, input: unknown) {
  try {
    const connection = skimAgentConnection(connectionPath)
    const response = await ringOnsiteAgent(connection, {
      tool: legacyAgentToolNames[tool],
      args: input,
    })
    const envelope = z
      .object({
        ok: z.boolean().optional(),
        data: z.unknown().optional(),
        error: z.string().max(4000).optional(),
      })
      .parse(response.body)
    if (response.status !== 200 || !envelope.ok)
      return {
        isError: true,
        content: [
          {
            type: 'text' as const,
            text: envelope.error || '接口请求未完成，请查看当前任务后再操作；不要自动重试写入',
          },
        ],
      }
    return {
      content: [{ type: 'text' as const, text: JSON.stringify(envelope.data) }],
      structuredContent: { data: envelope.data },
    }
  } catch {
    return {
      isError: true,
      content: [
        {
          type: 'text' as const,
          text: '巴龙AI未运行、连接已失效或请求结果未知。请打开最新版软件；写操作先查询任务或知识，不要自动重试。',
        },
      ],
    }
  }
}
serveStdio(() => {
  const server = new McpServer({ name: 'balong-ai', version: __APP_VERSION__ })
  function register(name: AgentToolLabel, publicLabel: string) {
    const schema = agentToolSchemas[name]
    const readOnly = ![
      'balongSimulateQuestion',
      'balongOpenStore',
      'balongStartCollection',
      'balongSaveDraft',
      'balongApplyConfig',
    ].includes(name)
    server.registerTool(
      publicLabel,
      {
        description: agentToolDescriptions[name],
        inputSchema: schema,
        annotations: {
          readOnlyHint: readOnly,
          // Replacing saved configuration is the only destructive action here;
          // apply still uses native version CAS and requestId deduplication.
          destructiveHint: name === 'balongApplyConfig',
          idempotentHint: name !== 'balongSimulateQuestion',
          openWorldHint:
            name === 'balongSimulateQuestion' ||
            name === 'balongOpenStore' ||
            name === 'balongReadCatalog' ||
            name === 'balongStartCollection',
        },
      },
      async (input: unknown) => summon(name, input),
    )
  }
  for (const name of Object.keys(agentToolSchemas) as AgentToolLabel[]) {
    register(name, name)
    register(name, legacyAgentToolNames[name])
  }
  return server
})
