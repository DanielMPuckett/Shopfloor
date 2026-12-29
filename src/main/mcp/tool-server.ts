import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import type { McpServerDefinition, McpTool, McpToolResult } from '../../shared/provider-types'
import { commandToText } from '../../shared/tool-servers'

/** The first start of a server may download it, as `npx` does. */
const START_TIMEOUT_MS = 120_000
const CALL_TIMEOUT_MS = 10 * 60_000

export interface ToolServer {
  tools: McpTool[]
  close: () => Promise<void>
}

/** Starts a tool server in `cwd` and asks what tools it has. Says what went wrong if it can't. */
export async function startToolServer(
  name: string,
  definition: McpServerDefinition,
  cwd: string,
  signal?: AbortSignal
): Promise<ToolServer> {
  const [{ Client }, { StdioClientTransport }] = await Promise.all([
    import('@modelcontextprotocol/sdk/client/index.js'),
    import('@modelcontextprotocol/sdk/client/stdio.js')
  ])
  const transport = new StdioClientTransport({ command: definition.command, args: definition.args, cwd, stderr: 'pipe' })
  let printed = ''
  transport.stderr?.on('data', (chunk: Buffer) => (printed = (printed + chunk.toString()).slice(-2000)))
  const client = new Client({ name: 'shopfloor', version: '1.0.0' })
  // Windows only says that a program does not exist after it seemed to start
  let missing = false
  client.onerror = (err) => (missing ||= isMissing(err))
  const close = (): Promise<void> => client.close()

  try {
    await client.connect(transport, { signal, timeout: START_TIMEOUT_MS })
    const tools: McpTool[] = []
    let cursor: string | undefined
    do {
      const page = await client.listTools({ cursor }, { signal })
      for (const tool of page.tools) {
        tools.push({
          name: tool.name,
          description: tool.description,
          inputSchema: tool.inputSchema,
          call: async (args, callSignal) => {
            const options = { signal: callSignal ?? signal, timeout: CALL_TIMEOUT_MS }
            return toResult((await client.callTool({ name: tool.name, arguments: args }, undefined, options)) as CallToolResult)
          }
        })
      }
      cursor = page.nextCursor
    } while (cursor != null)
    return { tools, close }
  } catch (err) {
    await close().catch(() => undefined)
    signal?.throwIfAborted()
    throw new Error(`The tool server "${name}" did not start (${commandToText(definition)}). ${missing || isMissing(err) ? 'The program was not found on this computer.' : reasonOf(err, printed)}`, { cause: err })
  }
}

const isMissing = (err: unknown): boolean => (err as { code?: unknown }).code === 'ENOENT'

function reasonOf(err: unknown, printed: string): string {
  const lastWords = printed.trim().split('\n').slice(-5).join('\n')
  return lastWords !== '' ? lastWords : err instanceof Error ? err.message : String(err)
}

/** The answer of a tool as text and pictures. */
export function toResult({ content, structuredContent, isError }: Pick<CallToolResult, 'content' | 'structuredContent' | 'isError'>): McpToolResult {
  const images: NonNullable<McpToolResult['images']> = []
  const texts = content.flatMap((part) => {
    if (part.type === 'text') return [part.text]
    if (part.type === 'image') {
      const type = part.mimeType.split('/')[1] ?? 'png'
      images.push({ name: `image-${images.length + 1}.${type}`, dataUrl: `data:${part.mimeType};base64,${part.data}` })
      return []
    }
    if (part.type === 'resource' && 'text' in part.resource) return [part.resource.text]
    if (part.type === 'resource_link') return [part.uri]
    return [`(${part.type} that can't be shown)`]
  })
  if (texts.length === 0 && structuredContent != null) texts.push(JSON.stringify(structuredContent))
  if (texts.length === 0 && images.length > 0) texts.push(`(${images.length === 1 ? 'an image' : `${images.length} images`})`)
  const text = texts.join('\n')
  return { content: isError === true ? `Error: ${text}` : text, ...(images.length > 0 ? { images } : {}) }
}

/** Starts the named servers of a step together. If one fails, the others end again. */
export async function startToolServers(
  names: string[],
  definitions: Record<string, McpServerDefinition>,
  cwd: string,
  signal?: AbortSignal
): Promise<{ tools: Map<string, McpTool>; close: () => Promise<void> }> {
  const unknown = names.find((name) => !Object.hasOwn(definitions, name))
  if (unknown != null) {
    throw new Error(`This step uses the tool server "${unknown}", which this project doesn't have. Add it, or remove it from the step.`)
  }
  const started = await Promise.allSettled(names.map((name) => startToolServer(name, definitions[name], cwd, signal)))
  const servers = started.map((result) => (result.status === 'fulfilled' ? result.value : null))
  const close = async (): Promise<void> => {
    await Promise.allSettled(servers.flatMap((server) => (server != null ? [server.close()] : [])))
  }
  const failed = started.find((result) => result.status === 'rejected')
  if (failed != null) {
    await close()
    throw failed.reason
  }
  const tools = new Map<string, McpTool>()
  for (const [index, server] of servers.entries()) {
    for (const tool of server?.tools ?? []) {
      // Two servers may each have a "search"
      const name = tools.has(tool.name) ? `${names[index]}_${tool.name}` : tool.name
      tools.set(name, { ...tool, name })
    }
  }
  return { tools, close }
}
