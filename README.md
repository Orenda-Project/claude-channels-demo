# claudechannels — one hub, many Claude Code sessions

A demo of the Claude Code **channels** feature that shares one browser UI across
many Claude Code sessions running in different terminals or project directories.

- **hub.ts** — one long-running process. Serves the browser UI on
  `http://127.0.0.1:8788` and accepts proxy connections on a Unix socket at
  `/tmp/claudechannels.sock`.
- **proxy.ts** — a tiny per-session bridge. Claude Code spawns it as an MCP
  subprocess (via `.mcp.json`); it registers with the hub, then shuttles
  messages between the hub socket and Claude Code's stdio.

You get:

- A sidebar of every connected session, grouped by workstream.
- Per-session chat panes with permission relay cards.
- Zero port conflicts, no matter how many sessions you have open.

## Prerequisites

- [Bun](https://bun.sh), on `PATH` (`.mcp.json` invokes `bun` unqualified). If
  you just installed Bun, open a new terminal so `~/.bun/bin` is picked up from
  your shell profile.
- Claude Code, authenticated with claude.ai or a Console API key
- On Team/Enterprise: an admin must have set `channelsEnabled: true`

## Install

```bash
git clone git@github.com:Orenda-Project/claude-channels-demo.git
cd claude-channels-demo
bun install
```

## Run

**Terminal 1 — start the hub (leave running):**

```bash
bun ./hub.ts
```

You should see:
```
hub: socket listening at /tmp/claudechannels.sock
hub: http listening on http://127.0.0.1:8788
```

**Browser — open the UI:**

Navigate to <http://127.0.0.1:8788>. The sidebar will read
*"No sessions connected yet."* until you launch a Claude session.

**Terminal 2..N — start Claude sessions:**

From this project directory:

```bash
cd claude-channels-demo
claude --dangerously-load-development-channels server:webhook
```

To label two sessions launched from the same cwd into different workstreams,
set `CHANNEL_WORKSTREAM` per terminal:

```bash
CHANNEL_WORKSTREAM=one claude --dangerously-load-development-channels server:webhook
CHANNEL_WORKSTREAM=two claude --dangerously-load-development-channels server:webhook
```

Accept the dev-channels warning and the new-MCP-server consent. The startup
banner should include a line like:

```
Channels (experimental) messages from server:webhook inject directly in this session
```

The hub logs `session <uuid> connected · workstream=demo` and a new entry
appears in the browser sidebar. Repeat this in as many terminals as you like:
each becomes a distinct session in the UI.

## Try it

1. Click a session in the sidebar. The input at the bottom activates.
2. Type `what's in my working directory?` — the session receives it as a
   `<channel source="webhook" chat_id="1">` event; Claude answers via the
   `reply` tool and the reply appears in the pane.
3. Ask `create hello.txt with "hi from channels"`. The permission dialog opens
   in that session's terminal *and* a card appears in the browser pane with
   Allow / Deny. Clicking either forwards a verdict; the terminal dialog
   closes.
4. Send messages to a *different* session — the pane switches, and unread
   sessions get a small dot in the sidebar until you view them.

## One-command spawn via herdr

If you use [herdr](https://herdr.dev) as your terminal multiplexer, the
`scripts/spawn.ts` helper creates a workspace, starts the hub, and launches
one Claude session per workstream — all in one command.

```bash
bun run spawn one two three
```

Layout produced:

```
+------+-------+
|      | one   |
| hub  +-------+
|      | two   |
|      +-------+
|      | three |
+------+-------+
```

The script:

1. Requires the herdr server to be running (`herdr status`).
2. Creates a workspace labeled `claude-channels`.
3. Starts `bun ./hub.ts` in the root pane (skipped if the socket already
   exists).
4. For each workstream, splits a new pane with `CHANNEL_WORKSTREAM=<name>` set
   on its shell, then runs `claude --dangerously-load-development-channels
   server:webhook` inside it.

You still have to accept the dev-channels + MCP-server consent dialogs in each
pane the first time. Once accepted, the sidebar at
<http://127.0.0.1:8788> shows one entry per session, grouped by workstream.

## Configuring workstreams

`.mcp.json` in this project passes `--workstream=demo`. To group sessions from
different projects into different workstreams, drop a `.mcp.json` into each
project pointing at the same `proxy.ts` with a different `--workstream=<name>`:

```json
{
  "mcpServers": {
    "webhook": {
      "command": "bun",
      "args": [
        "/absolute/path/to/claude-channels-demo/proxy.ts",
        "--workstream=frontend"
      ]
    }
  }
}
```

(Use an absolute path to `proxy.ts` when the `.mcp.json` is not in the same
directory as the demo — otherwise `./proxy.ts` will not resolve.)

If `--workstream` is omitted, `proxy.ts` falls back to the cwd's basename, so
even projects without an explicit tag appear as their own group.

To make the proxy available across *every* project without per-project
`.mcp.json` files, add the same entry to `~/.claude.json` under `mcpServers`.

## Architecture

```
                                                ┌─────────────┐
                                        Unix    │  proxy.ts   │  stdio  ┌──────────┐
                            ┌──────────────────▶│  (per-session)      ◀▶│ Claude A │
┌──────────────────────┐    │  socket (JSON)     └─────────────┘         └──────────┘
│  Browser UI          │    │
│                      │    │                    ┌─────────────┐
│  http://:8788        │    │                    │  proxy.ts   │  stdio  ┌──────────┐
│  (SSE + fetch POST)  │    ├───────────────────▶│  (per-session)      ◀▶│ Claude B │
│                      │◀───┤                    └─────────────┘         └──────────┘
└──────────────────────┘    │
              ▲             │                    ┌─────────────┐
              │             │                    │  proxy.ts   │  stdio  ┌──────────┐
              │  HTTP  ┌────┴────────┐           │  (per-session)      ◀▶│ Claude C │
              └───────▶│   hub.ts    │──────────▶└─────────────┘         └──────────┘
                       │  (once)     │
                       └─────────────┘
```

### Socket protocol (newline-delimited JSON)

**Proxy → hub:**

- `{ "type": "hello", "session_id", "cwd", "workstream" }`
- `{ "type": "reply", "chat_id", "text" }` (Claude called the `reply` tool)
- `{ "type": "verdict_needed", "request_id", "tool_name", "description", "input_preview" }`

**Hub → proxy:**

- `{ "type": "inbound", "content", "meta" }` (browser sent a chat message)
- `{ "type": "verdict", "request_id", "behavior": "allow" | "deny" }`

Socket close on the proxy side triggers `session_removed` on the hub, which
propagates to the browser UI. Nothing is persisted; refreshing the browser
resets the message log.

## Files

```
.mcp.json           Points Claude Code at bun ./proxy.ts --workstream=demo
hub.ts              Entry: startSocketServer + startHttp
proxy.ts            Per-session MCP-over-stdio ↔ hub-socket bridge
src/frames.ts       Protocol types + newline-delimited JSON framer
src/state.ts        Session registry + UI (SSE) pub/sub
src/socket.ts       Unix socket server for proxies
src/http.ts         HTTP + SSE + POST /sessions/:id
src/sender.ts       Per-startup X-Sender token
public/index.html   Browser UI with sidebar and per-session panes
```

## Notes and caveats

- Channels are in **research preview**. `--dangerously-load-development-channels`
  is required because this server isn't on Anthropic's approved allowlist.
- Sender gating is minimal (a random localhost-only token). Real bridges to
  external chat platforms should use the pairing flow from Telegram/Discord.
- If a session shows `Failed to connect` in `/mcp`, the proxy could not reach
  the hub socket — start `bun ./hub.ts` and restart the Claude session.
- `hub.ts` is single-process, in-memory. Restarting it disconnects every
  proxy; the affected Claude sessions must be restarted too.
- If your existing single-session example is what you want, delete `hub.ts`
  and `proxy.ts` and consult git history for the earlier layout.

## Reference

- [Channels — how to use them](https://code.claude.com/docs/en/channels)
- [Channels reference — how to build them](https://code.claude.com/docs/en/channels-reference)
- [Official channel plugins](https://github.com/anthropics/claude-plugins-official/tree/main/external_plugins)
