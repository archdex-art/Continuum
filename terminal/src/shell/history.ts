/**
 * Command history — persisted line-editor history with in-memory navigation.
 *
 * Backs the up/down arrow recall in the REPL and survives across sessions by
 * appending to a history file (like a shell's ~/.bash_history).
 */
import { mkdirSync, readFileSync, appendFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const MAX_ENTRIES = 1000;

export class History {
  private entries: string[] = [];
  private cursor = 0;
  private readonly filePath: string;

  constructor(stateDir: string) {
    this.filePath = join(stateDir, 'history');
    mkdirSync(stateDir, { recursive: true });
    this.entries = this.load();
    this.cursor = this.entries.length;
  }

  private load(): string[] {
    if (!existsSync(this.filePath)) return [];
    try {
      return readFileSync(this.filePath, 'utf8')
        .split('\n')
        .map((l) => l.trimEnd())
        .filter((l) => l.length > 0)
        .slice(-MAX_ENTRIES);
    } catch {
      return [];
    }
  }

  /** All entries, oldest first. */
  all(): readonly string[] {
    return this.entries;
  }

  /** Append a command, skipping consecutive duplicates, and persist it. */
  add(line: string): void {
    const trimmed = line.trim();
    if (!trimmed) return;
    if (this.entries[this.entries.length - 1] === trimmed) {
      this.cursor = this.entries.length;
      return;
    }
    this.entries.push(trimmed);
    if (this.entries.length > MAX_ENTRIES) {
      this.entries = this.entries.slice(-MAX_ENTRIES);
    }
    this.cursor = this.entries.length;
    try {
      appendFileSync(this.filePath, `${trimmed}\n`, 'utf8');
    } catch {
      // History persistence is best-effort; never break the REPL over it.
    }
  }

  /** Move back one entry (older). Returns the entry or undefined at the top. */
  prev(): string | undefined {
    if (this.cursor > 0) this.cursor -= 1;
    return this.entries[this.cursor];
  }

  /** Move forward one entry (newer). Returns the entry, or '' past the newest. */
  next(): string {
    if (this.cursor < this.entries.length) this.cursor += 1;
    return this.entries[this.cursor] ?? '';
  }

  resetCursor(): void {
    this.cursor = this.entries.length;
  }
}
