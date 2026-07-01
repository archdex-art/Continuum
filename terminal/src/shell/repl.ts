/**
 * Interactive REPL — the interactive shell that ties everything together.
 *
 * Uses Node's readline for line editing, Tab completion (via the palette),
 * and persistent history.  Each line is parsed, dispatched to a command, and
 * followed by a refreshed status line — a persistent, keyboard-driven session.
 *
 * Implementation note: this uses the classic `rl.on('line', ...)` event API
 * rather than `for await (const line of rl)`. Under piped (non-TTY) stdin,
 * Node's readline `Interface` can emit `close` as soon as the underlying
 * stream drains its current chunk — even while more input is still buffered
 * upstream — which causes the async-iterator form to stop after the first
 * line and throw `ERR_USE_AFTER_CLOSE` on any subsequent `rl.prompt()` call.
 * The event-driven form with an explicit dispatch queue does not have this
 * problem: `line` events keep firing for every buffered line regardless of
 * when `close` fires, so we queue lines and drain them serially.
 */
import { createInterface } from 'node:readline';
import type { Interface as ReadlineInterface } from 'node:readline';
import type { CommandContext } from '../commands/types.js';
import type { CommandRegistry } from '../commands/registry.js';
import type { Renderer } from '../ui/renderer.js';
import type { StatusLine } from '../ui/statusLine.js';
import type { Palette } from './palette.js';
import type { History } from './history.js';
import type { Session } from '../services/session.js';
import type { EngineClient } from '../services/engineClient.js';
import type { TerminalConfig } from '../config/config.js';
import { parseInput } from '../commands/parser.js';

export interface ReplDeps {
  registry: CommandRegistry;
  palette: Palette;
  history: History;
  renderer: Renderer;
  statusLine: StatusLine;
  session: Session;
  engine: EngineClient;
  config: TerminalConfig;
  makeContext: (requestExit: () => void) => CommandContext;
  input?: NodeJS.ReadableStream;
  output?: NodeJS.WritableStream;
}

export class Repl {
  private rl: ReadlineInterface | null = null;
  private exitRequested = false;
  private engineOnline = false;
  private queue: string[] = [];
  private draining = false;
  private closed = false;

  constructor(private readonly deps: ReplDeps) {}

  private prompt(): string {
    const repo = this.deps.session.activeRepoName;
    const label = repo ? `continuum:${repo}` : 'continuum';
    return `${label} ❯ `;
  }

  /** Refresh engine status in the background — never blocks the prompt loop. */
  private refreshEngineStatus(): void {
    // Short timeout so a dead engine cannot stall the UI.
    void this.deps.engine
      .health({ timeoutMs: 2000 })
      .then(() => {
        this.engineOnline = true;
      })
      .catch(() => {
        this.engineOnline = false;
      });
  }

  private printStatus(): void {
    const snapshot = {
      repoName: this.deps.session.activeRepoName,
      engineOnline: this.engineOnline,
      messageCount: this.deps.session.messages.length,
      engineUrl: this.deps.config.engineUrl,
    };
    this.deps.renderer.line(this.deps.statusLine.format(snapshot));
  }

  private async dispatch(line: string): Promise<void> {
    const parsed = parseInput(line);
    if (!parsed) return;

    const command = this.deps.registry.get(parsed.name);
    if (!command) {
      this.deps.renderer.warn(`Unknown command: /${parsed.name}. Type /help.`);
      // Offer palette suggestions.
      const suggestions = this.deps.palette.search(parsed.name, 3);
      if (suggestions.length > 0) {
        this.deps.renderer.info(
          `Did you mean: ${suggestions.map((s) => `/${s.command.name}`).join(', ')}?`
        );
      }
      return;
    }

    const ctx = this.deps.makeContext(() => {
      this.exitRequested = true;
    });

    try {
      await command.run(ctx, parsed);
    } catch (err: unknown) {
      this.deps.renderer.error(err instanceof Error ? err.message : 'Command failed');
    }
  }

  /**
   * Drain queued lines one at a time. Re-entrant-safe: multiple `line` events
   * firing in a burst (piped input) all call this, but only one drain loop
   * runs at a time via the `draining` flag.
   */
  private async drainQueue(onIdle: () => void): Promise<void> {
    if (this.draining) return;
    this.draining = true;

    while (this.queue.length > 0) {
      const line = this.queue.shift();
      if (line === undefined) break;
      this.deps.history.add(line);
      await this.dispatch(line);

      if (this.exitRequested) break;

      this.refreshEngineStatus();
      this.printStatus();

      // Once readline has emitted 'close' (piped input drained), it is no
      // longer safe to call prompt()/setPrompt() — but we still finish
      // draining whatever lines were already queued above.
      if (!this.closed && this.rl) {
        this.rl.setPrompt(this.prompt());
        this.rl.prompt();
      }
    }

    this.draining = false;
    if (this.exitRequested || this.queue.length === 0) onIdle();
  }

  async start(): Promise<void> {
    this.refreshEngineStatus();

    const rl = createInterface({
      input: this.deps.input ?? process.stdin,
      output: this.deps.output ?? process.stdout,
      completer: (line: string): [string[], string] => {
        // Complete slash-command names only.
        if (!line.startsWith('/')) return [[], line];
        const partial = line.slice(1);
        const hits = this.deps.palette.complete(partial).map((n) => `/${n}`);
        return [hits, line];
      },
      history: [...this.deps.history.all()].reverse(),
    });
    this.rl = rl;

    this.printStatus();

    // Ctrl+C interrupts; readline auto-exits on a second SIGINT by default,
    // but here we treat it as a soft interrupt so the user can continue.
    rl.on('SIGINT', () => {
      this.deps.renderer.blank();
      this.deps.renderer.info('Interrupted. Type /exit to quit.');
      if (!this.closed) rl.prompt();
    });

    const { promise: sessionEnded, resolve: endSession } = Promise.withResolvers<void>();
    let idleAfterClose = false;

    rl.on('line', (line: string) => {
      const trimmed = line.trim();
      if (trimmed.length > 0) {
        this.queue.push(trimmed);
      } else if (!this.closed) {
        rl.prompt();
      }
      void this.drainQueue(() => {
        if (this.exitRequested || idleAfterClose) endSession();
        else if (!this.closed) {
          // Nothing queued right now — the prompt was already re-issued by
          // the last iteration of drainQueue, or we're idle waiting on more
          // interactive input; nothing further to do here.
        }
      });
    });

    rl.on('close', () => {
      this.closed = true;
      idleAfterClose = true;
      // If the queue is already empty and nothing is draining, the session
      // is over (EOF / Ctrl+D / piped input fully consumed).
      if (!this.draining && this.queue.length === 0) endSession();
    });

    rl.setPrompt(this.prompt());
    rl.prompt();

    await sessionEnded;
    rl.close();
  }
}
