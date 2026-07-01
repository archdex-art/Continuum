# Continuum Terminal

A terminal-first, Claude Code–style interface for the Continuum engine. It gives
you a persistent, keyboard-driven session for chatting about a repository and
running the analysis agents — all from the command line.

## Design

The terminal is a **standalone, self-contained module**. It does not import from
`client/` or `engine/`; it talks to the engine over HTTP through its own injected
client that mirrors the web app's `engineClient.ts` (Bearer auth, timeout,
structured errors). Core application code has **no dependency** on the terminal.

```
terminal/
  bin/continuum.ts          CLI entry point (argv parsing → app)
  src/
    app.ts                  Composition root (dependency injection)
    config/config.ts        Env + file config, validated once
    services/
      engineClient.ts       Authenticated engine gateway (injectable fetch)
      session.ts            Persistent session (active repo + transcript)
    ui/
      ansi.ts               ANSI primitives (colour toggle)
      renderer.ts           Single output sink; rich formatting
      statusLine.ts         Compact status footer
      spinner.ts            Non-blocking progress indicator
      stream.ts             Streaming response renderer
    commands/
      types.ts              Command + CommandContext contracts
      parser.ts             Input → command (bare text = implicit /chat)
      registry.ts           Name/alias lookup + dispatch
      builtins.ts           /chat /analyze /agent /agents /repo /metrics …
    shell/
      repl.ts               Interactive loop (readline, Tab, history)
      palette.ts            Fuzzy command palette + completion
      history.ts            Persisted command history
  tests/                    Vitest unit tests (no network, fully mocked)
```

Everything below `app.ts` receives its collaborators via constructor/context —
no globals — which is what makes the layer modular, reusable, and testable.

## Usage

```bash
cd terminal
npm install

export ENGINE_SERVICE_TOKEN=...      # required (same token the engine expects)
export ENGINE_URL=http://localhost:8000   # optional, this is the default

npm start          # or: npx tsx bin/continuum.ts
```

### Flags

| Flag | Effect |
|---|---|
| `--engine-url <url>` | Override the engine base URL |
| `--no-color` | Disable ANSI colour |
| `-h`, `--help` | Show help |

### Environment

| Variable | Purpose | Default |
|---|---|---|
| `ENGINE_SERVICE_TOKEN` | Bearer token for engine auth (**required**) | — |
| `ENGINE_URL` | Engine base URL | `http://localhost:8000` |
| `CONTINUUM_STATE_DIR` | Session / history / config dir | `~/.continuum` |
| `NO_COLOR` | Disable colour when set | — |

A JSON config file at `$CONTINUUM_STATE_DIR/config.json` may also supply
`engineUrl`, `serviceToken`, `requestTimeoutMs`, and `color`.

## Commands

| Command | Description |
|---|---|
| `/chat <q>` (or bare text) | Ask a question about the active repository |
| `/analyze [task]` | Run the full multi-agent analysis |
| `/agent <name> [task]` | Run a single agent (bug, security, architecture, review, dependencies, docs) |
| `/agents` | List available agents |
| `/repo [query]` | Resolve and set the active repository by id, name, or GitHub URL; no query lists all imported repos |
| `/metrics` | Show engine observability metrics |
| `/status` | Show session + engine status |
| `/clear` | Clear the transcript (keeps the active repo) |
| `/help` | List commands |
| `/exit` | Quit |

- **Bare text** with no leading slash is treated as `/chat`.
- **Tab** completes slash-command names.
- **Up/Down** navigate persisted history.
- **Ctrl+C** interrupts; `/exit` (or Ctrl+D) quits.

## Testing

```bash
npm test          # vitest, fully mocked — no engine required
npm run typecheck # tsc --noEmit
```
