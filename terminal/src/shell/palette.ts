/**
 * Command palette — fuzzy command discovery.
 *
 * Given a partial query, ranks commands by a lightweight subsequence match on
 * name + summary.  The REPL surfaces this for Tab completion and the `/` picker,
 * giving a Claude Code-style "type to filter" experience.
 */
import type { Command } from '../commands/types.js';
import type { CommandRegistry } from '../commands/registry.js';

export interface PaletteEntry {
  command: Command;
  score: number;
}

/** Case-insensitive subsequence test; returns a score or -1 if no match. */
export function fuzzyScore(query: string, target: string): number {
  if (query.length === 0) return 0;
  const q = query.toLowerCase();
  const t = target.toLowerCase();

  // Exact prefix is the strongest signal.
  if (t.startsWith(q)) return 1000 - (t.length - q.length);

  let qi = 0;
  let score = 0;
  let lastMatch = -1;
  for (let ti = 0; ti < t.length && qi < q.length; ti++) {
    if (t[ti] === q[qi]) {
      // Reward adjacent matches (contiguous runs rank higher).
      score += lastMatch === ti - 1 ? 5 : 1;
      lastMatch = ti;
      qi++;
    }
  }
  return qi === q.length ? score : -1;
}

export class Palette {
  constructor(private readonly registry: CommandRegistry) {}

  /** Ranked matches for a query, best first. */
  search(query: string, limit = 8): PaletteEntry[] {
    const entries: PaletteEntry[] = [];
    for (const command of this.registry.list()) {
      const nameScore = fuzzyScore(query, command.name);
      const summaryScore = fuzzyScore(query, command.summary);
      const score = Math.max(nameScore, summaryScore * 0.5);
      if (score >= 0) entries.push({ command, score });
    }
    entries.sort((a, b) => b.score - a.score || a.command.name.localeCompare(b.command.name));
    return entries.slice(0, limit);
  }

  /** Names that complete a partial command (for Tab). */
  complete(partial: string): string[] {
    return this.registry
      .names()
      .filter((n) => n.startsWith(partial.toLowerCase()));
  }
}
