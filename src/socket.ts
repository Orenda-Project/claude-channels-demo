import { createServer, type Server as NetServer, type Socket } from 'node:net'
import { existsSync, unlinkSync } from 'node:fs'
import {
  LineParser,
  SOCKET_PATH,
  encodeFrame,
  type HubFrame,
  type ProxyFrame,
} from './frames.ts'
import { addSession, removeSession } from './state.ts'

type ProxyMessageHandler = (session_id: string, frame: ProxyFrame) => void

export function startSocketServer(onMessage: ProxyMessageHandler): NetServer {
  if (existsSync(SOCKET_PATH)) unlinkSync(SOCKET_PATH)

  const server = createServer((socket: Socket) => {
    let sessionId: string | null = null
    const send = (frame: HubFrame) => socket.write(encodeFrame(frame))

    const parser = new LineParser<ProxyFrame>((frame) => {
      if (frame.type === 'hello') {
        sessionId = frame.session_id
        addSession({
          session_id: frame.session_id,
          cwd: frame.cwd,
          workstream: frame.workstream,
          connected_at: Date.now(),
          send,
        })
        return
      }
      if (sessionId) onMessage(sessionId, frame)
    })

    socket.on('data', (chunk) => parser.feed(chunk))
    socket.on('close', () => {
      if (sessionId) removeSession(sessionId)
    })
    socket.on('error', () => {
      /* proxy dying is normal; close handler does cleanup */
    })
  })

  server.listen(SOCKET_PATH, () => {
    console.error(`hub: socket listening at ${SOCKET_PATH}`)
  })

  return server
}
