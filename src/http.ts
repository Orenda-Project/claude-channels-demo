import {
  addUiListener,
  emitUi,
  getSession,
  listSessions,
} from './state.ts'
import { checkToken, getToken } from './sender.ts'

const PERMISSION_REPLY_RE = /^\s*(y|yes|n|no)\s+([a-km-z]{5})\s*$/i
let nextChatId = 1

async function renderIndex(): Promise<Response> {
  const html = await Bun.file('./public/index.html').text()
  return new Response(html.replace('__TOKEN__', getToken()), {
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  })
}

function streamEvents(req: Request): Response {
  const stream = new ReadableStream({
    start(ctrl) {
      const write = (obj: object) =>
        ctrl.enqueue(`data: ${JSON.stringify(obj)}\n\n`)
      ctrl.enqueue(': connected\n\n')
      write({ type: 'snapshot', sessions: listSessions() })
      const remove = addUiListener(write)
      req.signal.addEventListener('abort', remove)
    },
  })
  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
    },
  })
}

async function handleInbound(
  session_id: string,
  body: string,
): Promise<Response> {
  const session = getSession(session_id)
  if (!session) return new Response('session not found', { status: 404 })

  const verdict = PERMISSION_REPLY_RE.exec(body)
  if (verdict) {
    const request_id = verdict[2].toLowerCase()
    const behavior = verdict[1].toLowerCase().startsWith('y') ? 'allow' : 'deny'
    session.send({ type: 'verdict', request_id, behavior })
    emitUi({ type: 'verdict_sent', session_id, request_id, behavior })
    return new Response('verdict recorded')
  }

  const chat_id = String(nextChatId++)
  session.send({ type: 'inbound', content: body, meta: { chat_id } })
  emitUi({ type: 'inbound_sent', session_id, chat_id, text: body })
  return new Response('ok')
}

export function startHttp(port = 8788): void {
  Bun.serve({
    port,
    hostname: '127.0.0.1',
    idleTimeout: 0,
    async fetch(req) {
      const url = new URL(req.url)

      if (req.method === 'GET' && url.pathname === '/') return renderIndex()
      if (req.method === 'GET' && url.pathname === '/events')
        return streamEvents(req)

      if (req.method === 'POST' && url.pathname.startsWith('/sessions/')) {
        if (!checkToken(req)) return new Response('forbidden', { status: 403 })
        const session_id = decodeURIComponent(
          url.pathname.slice('/sessions/'.length),
        )
        return handleInbound(session_id, await req.text())
      }

      return new Response('not found', { status: 404 })
    },
  })
  console.error(`hub: http listening on http://127.0.0.1:${port}`)
}
