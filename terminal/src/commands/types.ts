/**
 * Command contracts.
 *
 * A Command is a self-contained unit invoked by name (slash command) with
 * parsed arguments and a shared CommandContext that carries every service the
 * command may need.  Commands never touch globals — everything arrives via the
 * context, keeping them pure and unit-testable.
 */
import type { EngineClient } from '../services/engineClient.js';
import type { Session } from '../services/session.js';
import type { Renderer } from '../ui/renderer.js';
import type { Spinner } from '../ui/spinner.js';
import type { Stream } from '../ui/stream.js';
import type { TerminalConfig } from '../config/config.js';

export interface CommandContext {
  engine: EngineClient;
  session: Session;
  renderer: Renderer;
  spinner: Spinner;
  stream: Stream;
  config: TerminalConfig;
  /** Whether responses should be streamed live (TTY + colour). */
  live: boolean;
  /** Request the REPL to exit after this command. */
  requestExit: () => void;
}

export interface ParsedCommand {
  /** Command name without the leading slash. */
  name: string;
  /** Raw argument string after the command name. */
  argString: string;
  /** Whitespace-split argument tokens. */
  args: string[];
}

export interface Command {
  name: string;
  aliases?: string[];
  summary: string;
  usage?: string;
  /** Execute the command. Throws on failure; the REPL renders the error. */
  run(ctx: CommandContext, parsed: ParsedCommand): Promise<void>;
}
