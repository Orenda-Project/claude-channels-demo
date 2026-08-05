import type { HubFrame } from './frames.ts'

export type Session = {
  session_id: string
  cwd: string
  workstream: string
  connected_at: number
  send: (frame: HubFrame) => void
}

export type SessionMeta = Omit<Session, 'send'>

type UiListener = (event: object) => void

const sessions = new Map<string, Session>()
const uiListeners = new Set<UiListener>()

export function addSession(s: Session): void {
  sessions.set(s.session_id, s)
  emitUi({ type: 'session_added', session: meta(s) })
}

export function removeSession(session_id: string): void {
  if (!sessions.delete(session_id)) return
  emitUi({ type: 'session_removed', session_id })
}

export function getSession(id: string): Session | undefined {
  return sessions.get(id)
}

export function listSessions(): SessionMeta[] {
  return [...sessions.values()].map(meta)
}

function meta(s: Session): SessionMeta {
  return {
    session_id: s.session_id,
    cwd: s.cwd,
    workstream: s.workstream,
    connected_at: s.connected_at,
  }
}

export function addUiListener(listener: UiListener): () => void {
  uiListeners.add(listener)
  return () => uiListeners.delete(listener)
}

export function emitUi(event: object): void {
  for (const l of uiListeners) l(event)
}
