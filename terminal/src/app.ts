/**
 * Composition root.
 *
 * The single place where concrete implementations are constructed and wired
 * together via dependency injection.  Everything below this file receives its
 * collaborators through constructors/context and never news up globals — which
 * is what makes the whole terminal layer testable and reusable.
 */
import { loadConfig } from './config/config.js';
import type { ConfigOverrides, TerminalConfig } from './config/config.js';
import { EngineClient } from './services/engineClient.js';
import { Session } from './services/session.js';
import { History } from './shell/history.js';
import { Ansi } from './ui/ansi.js';
import { Renderer } from './ui/renderer.js';
import { StatusLine } from './ui/statusLine.js';
import { Spinner } from './ui/spinner.js';
import { Stream } from './ui/stream.js';
import { CommandRegistry } from './commands/registry.js';
import { registerBuiltins } from './commands/builtins.js';
import type { CommandContext } from './commands/types.js';
import { Palette } from './shell/palette.js';
import { Repl } from './shell/repl.js';

export interface App {
  config: TerminalConfig;
  repl: Repl;
}

/** Build the fully-wired application. Pure construction — no side effects. */
export function createApp(overrides: ConfigOverrides = {}): App {
  const config = loadConfig(overrides);

  const ansi = new Ansi(config.color);
  const renderer = new Renderer({ ansi });
  const statusLine = new StatusLine(ansi);
  const spinner = new Spinner({});
  const stream = new Stream({ ansi });

  const engine = new EngineClient({ config });
  const session = new Session(config.stateDir);
  const history = new History(config.stateDir);

  const registry = new CommandRegistry();
  registerBuiltins(registry);
  const palette = new Palette(registry);

  const live = config.color && Boolean(process.stdout.isTTY);

  const makeContext = (requestExit: () => void): CommandContext => ({
    engine,
    session,
    renderer,
    spinner,
    stream,
    config,
    live,
    requestExit,
  });

  const repl = new Repl({
    registry,
    palette,
    history,
    renderer,
    statusLine,
    session,
    engine,
    config,
    makeContext,
  });

  return { config, repl };
}

/** Print the startup banner. */
export function printWelcome(config: TerminalConfig): void {
  const ansi = new Ansi(config.color);
  const renderer = new Renderer({ ansi });
  renderer.banner('Continuum', 'Terminal-first engineering console');
  renderer.info(`Engine: ${config.engineUrl}`);
  renderer.info('Type /help for commands, or just start typing to chat.');
  renderer.blank();
}
