#!/usr/bin/env bun
/**
 * spawn.ts — programmatically create a herdr workspace with one pane per
 * workstream, each running a Claude Code session that connects to the hub.
 *
 * Usage:
 *   bun scripts/spawn.ts <workstream> [workstream...]
 *
 * Example:
 *   bun scripts/spawn.ts one two three
 *
 * Layout produced (for `bun scripts/spawn.ts one two`):
 *
 *   +------+------+
 *   |      | one  |
 *   | hub  +------+
 *   |      | two  |
 *   +------+------+
 *
 * If a hub is already running (socket at /tmp/claudechannels.sock), the
 * script skips creating a new one and just launches sessions.
 */
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { SOCKET_PATH } from '../src/frames.ts'

const projectDir = join(dirname(fileURLToPath(import.meta.url)), '..')
const workstreams = process.argv.slice(2)

if (workstreams.length === 0) {
  console.error('usage: bun scripts/spawn.ts <workstream> [workstream...]')
  console.error('example: bun scripts/spawn.ts one two three')
  process.exit(1)
}

function herdrJson<T = { result: any }>(...args: string[]): T {
  const res = spawnSync('herdr', args, { encoding: 'utf8' })
  if (res.status !== 0) {
    console.error(`herdr ${args.join(' ')} failed:\n${res.stderr}`)
    process.exit(1)
  }
  try {
    return JSON.parse(res.stdout) as T
  } catch (err) {
    console.error(`herdr ${args.join(' ')} did not return JSON:\n${res.stdout}`)
    process.exit(1)
  }
}

function herdrRun(...args: string[]): void {
  const res = spawnSync('herdr', args, { encoding: 'utf8' })
  if (res.status !== 0) {
    console.error(`herdr ${args.join(' ')} failed:\n${res.stderr}`)
    process.exit(1)
  }
}

function requireHerdrServer(): void {
  const res = spawnSync('herdr', ['status'], { stdio: 'ignore' })
  if (res.status !== 0) {
    console.error('herdr server not running. start it with: herdr')
    process.exit(1)
  }
}

async function waitForSocket(): Promise<void> {
  const deadline = Date.now() + 15_000
  process.stdout.write('  waiting for hub socket')
  while (!existsSync(SOCKET_PATH) && Date.now() < deadline) {
    process.stdout.write('.')
    await new Promise((r) => setTimeout(r, 300))
  }
  if (!existsSync(SOCKET_PATH)) {
    console.error('\n  hub did not create socket within 15s; check the hub pane')
    process.exit(1)
  }
  console.log(' ready')
}

// --- go -----------------------------------------------------------------

requireHerdrServer()

console.log('creating workspace…')
const ws = herdrJson(
  'workspace',
  'create',
  '--cwd',
  projectDir,
  '--label',
  'claude-channels',
)
const rootPaneId: string = ws.result.root_pane.pane_id
console.log(`  workspace ${ws.result.workspace.workspace_id}`)
console.log(`  root pane ${rootPaneId}`)

const hubAlreadyRunning = existsSync(SOCKET_PATH)
if (hubAlreadyRunning) {
  console.log('hub already running; skipping hub start')
} else {
  console.log('starting hub…')
  herdrRun('pane', 'run', rootPaneId, 'bun', './hub.ts')
  await waitForSocket()
}

// First workstream: split right of root. Subsequent: split down of previous.
let source = rootPaneId
let direction: 'right' | 'down' = 'right'

for (const workstream of workstreams) {
  console.log(`spawning workstream=${workstream}…`)
  const split = herdrJson(
    'pane',
    'split',
    source,
    '--direction',
    direction,
    '--cwd',
    projectDir,
    '--env',
    `CHANNEL_WORKSTREAM=${workstream}`,
  )
  const paneId: string = split.result.pane.pane_id
  console.log(`  pane ${paneId} · direction=${direction}`)
  herdrRun(
    'pane',
    'run',
    paneId,
    'claude',
    '--dangerously-load-development-channels',
    'server:webhook',
  )
  source = paneId
  direction = 'down'
}

console.log('')
console.log('all sessions launched.')
console.log('open the hub UI at http://127.0.0.1:8788')
console.log('accept the dev-channels + MCP-server prompts in each claude pane.')
