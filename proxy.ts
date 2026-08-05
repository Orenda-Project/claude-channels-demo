#!/usr/bin/env bun
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from '@modelcontextprotocol/sdk/types.js'
import { z } from 'zod'
import { connect } from 'node:net'
import { basename } from 'node:path'
import { randomUUID } from 'node:crypto'
import {
  LineParser,
  SOCKET_PATH,
  encodeFrame,
  type HubFrame,
} from './src/frames.ts'

function getArg(name: string): string | undefined {
  const prefix = `--${name}=`
  const match = process.argv.slice(2).find((a) => a.startsWith(prefix))
  return match?.slice(prefix.length)
}

const session_id = randomUUID()
const cwd = process.cwd()
const workstream =
  process.env.CHANNEL_WORKSTREAM ??
  getArg('workstream') ??
  basename(cwd) ??
  'default'

const mcp = new Server(
  { name: 'webhook', version: '0.1.0' },
  {
    capabilities: {
      experimental: {
        'claude/channel': {},
        'claude/channel/permission': {},
      },
      tools: {},
    },
    instructions:
      'Messages arrive as <channel source="webhook" chat_id="..."> tags. ' +
      'To answer the sender, call the reply tool with the chat_id from the ' +
      'tag and your response text. Do not describe the reply in the terminal; ' +
      'the user sees the outbound message on their side of the channel.',
  },
)

const socket = connect(SOCKET_PATH)

socket.on('error', (err) => {
  console.error(
    `proxy: failed to connect to hub socket at ${SOCKET_PATH}: ${err.message}`,
  )
  console.error('       start the hub first with: bun ./hub.ts')
  process.exit(1)
})

socket.on('connect', () => {
  socket.write(encodeFrame({ type: 'hello', session_id, cwd, workstream }))
  console.error(
    `proxy: connected as ${session_id.slice(0, 8)} · workstream=${workstream}`,
  )
})

socket.on('close', () => process.exit(0))

const parser = new LineParser<HubFrame>(async (frame) => {
  if (frame.type === 'inbound') {
    await mcp.notification({
      method: 'notifications/claude/channel',
      params: { content: frame.content, meta: frame.meta },
    })
    return
  }
  if (frame.type === 'verdict') {
    await mcp.notification({
      method: 'notifications/claude/channel/permission',
      params: { request_id: frame.request_id, behavior: frame.behavior },
    })
    return
  }
})

socket.on('data', (chunk) => parser.feed(chunk))

mcp.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    {
      name: 'reply',
      description: 'Send a message back over this channel to the browser client.',
      inputSchema: {
        type: 'object',
        properties: {
          chat_id: {
            type: 'string',
            description: 'The chat_id copied from the inbound <channel> tag.',
          },
          text: {
            type: 'string',
            description: 'Message body to send back to the browser.',
          },
        },
        required: ['chat_id', 'text'],
      },
    },
  ],
}))

mcp.setRequestHandler(CallToolRequestSchema, async (req) => {
  if (req.params.name !== 'reply') {
    throw new Error(`unknown tool: ${req.params.name}`)
  }
  const { chat_id, text } = req.params.arguments as {
    chat_id: string
    text: string
  }
  socket.write(encodeFrame({ type: 'reply', chat_id, text }))
  return { content: [{ type: 'text', text: 'sent' }] }
})

const PermissionRequestSchema = z.object({
  method: z.literal('notifications/claude/channel/permission_request'),
  params: z.object({
    request_id: z.string(),
    tool_name: z.string(),
    description: z.string(),
    input_preview: z.string(),
  }),
})

mcp.setNotificationHandler(PermissionRequestSchema, async ({ params }) => {
  socket.write(encodeFrame({ type: 'verdict_needed', ...params }))
})

await mcp.connect(new StdioServerTransport())
