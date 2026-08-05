export const SOCKET_PATH = '/tmp/claudechannels.sock'

export type ProxyHello = {
  type: 'hello'
  session_id: string
  cwd: string
  workstream: string
}
export type ProxyReply = { type: 'reply'; chat_id: string; text: string }
export type ProxyVerdictNeeded = {
  type: 'verdict_needed'
  request_id: string
  tool_name: string
  description: string
  input_preview: string
}
export type ProxyFrame = ProxyHello | ProxyReply | ProxyVerdictNeeded

export type HubInbound = {
  type: 'inbound'
  content: string
  meta: Record<string, string>
}
export type HubVerdict = {
  type: 'verdict'
  request_id: string
  behavior: 'allow' | 'deny'
}
export type HubFrame = HubInbound | HubVerdict

export function encodeFrame(frame: object): string {
  return JSON.stringify(frame) + '\n'
}

export class LineParser<T> {
  private buffer = ''
  constructor(private readonly onFrame: (frame: T) => void) {}
  feed(chunk: Buffer | string): void {
    this.buffer += typeof chunk === 'string' ? chunk : chunk.toString('utf8')
    let idx: number
    while ((idx = this.buffer.indexOf('\n')) !== -1) {
      const line = this.buffer.slice(0, idx).trim()
      this.buffer = this.buffer.slice(idx + 1)
      if (!line) continue
      try {
        this.onFrame(JSON.parse(line) as T)
      } catch {
        // ignore malformed lines
      }
    }
  }
}
