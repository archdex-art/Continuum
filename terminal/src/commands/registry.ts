/**
 * Command registry — name/alias lookup and dispatch.
 *
 * Extensible by design: register new Command objects at startup and they become
 * available to the REPL, palette, and /help with zero other changes.
 */
import type { Command } from './types.js';

export class CommandRegistry {
  private readonly byName = new Map<string, Command>();

  register(command: Command): void {
    this.byName.set(command.name, command);
    for (const alias of command.aliases ?? []) {
      this.byName.set(alias, command);
    }
  }

  get(name: string): Command | undefined {
    return this.byName.get(name);
  }

  has(name: string): boolean {
    return this.byName.has(name);
  }

  /** All unique commands (deduplicated across aliases), sorted by name. */
  list(): Command[] {
    const unique = new Map<string, Command>();
    for (const cmd of this.byName.values()) {
      unique.set(cmd.name, cmd);
    }
    return [...unique.values()].sort((a, b) => a.name.localeCompare(b.name));
  }

  /** Command names + aliases, for palette/autocomplete. */
  names(): string[] {
    return [...this.byName.keys()].sort();
  }
}
