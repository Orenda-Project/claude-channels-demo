#!/usr/bin/env bun
import { startSocketServer } from './src/socket.ts'
import { startHttp } from './src/http.ts'
import { emitUi } from './src/state.ts'
import type { ProxyFrame } from './src/frames.ts'

function onProxyMessage(session_id: string, frame: ProxyFrame): void {
  if (frame.type === 'reply') {
    emitUi({
      type: 'reply',
      session_id,
      chat_id: frame.chat_id,
      text: frame.text,
    })
    return
  }
  if (frame.type === 'verdict_needed') {
    emitUi({
      type: 'permission',
      session_id,
      request_id: frame.request_id,
      tool_name: frame.tool_name,
      description: frame.description,
      input_preview: frame.input_preview,
    })
    return
  }
}

startSocketServer(onProxyMessage)
startHttp()
