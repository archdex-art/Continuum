/**
 * Status line — a single-line summary of session state rendered on demand.
 *
 * Composes the active repo, engine reachability, and message count into a
 * compact, styled line.  Pure: it formats a snapshot; the caller decides when
 * to print it (e.g. after each command, like Claude Code's footer).
 */
import type { Ansi } from './ansi.js';

export interface StatusSnapshot {
  repoName: string | null;
  engineOnline: boolean;
  messageCount: number;
  engineUrl: string;
}

export class StatusLine {
  constructor(private readonly ansi: Ansi) {}

  format(snapshot: StatusSnapshot): string {
    const repo = snapshot.repoName
      ? this.ansi.cyan(snapshot.repoName)
      : this.ansi.dim('no repo');

    const engine = snapshot.engineOnline
      ? this.ansi.green('● engine')
      : this.ansi.red('○ engine');

    const msgs = this.ansi.dim(`${snapshot.messageCount} msg`);

    const parts = [repo, engine, msgs];
    return `${this.ansi.dim('[')}${parts.join(this.ansi.dim(' · '))}${this.ansi.dim(']')}`;
  }
}
