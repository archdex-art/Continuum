/**
 * Spinner — a non-blocking progress indicator for long engine calls.
 *
 * Renders an animated frame + label on a single line, then clears itself on
 * stop() so the final output isn't polluted.  When the output is not a TTY (or
 * colour is disabled) it degrades to a single static "working…" line and no
 * timer, keeping logs clean and tests deterministic.
 */
import type { Writable } from './renderer.js';

const FRAMES = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];
const INTERVAL_MS = 80;

export interface SpinnerDeps {
  out?: Writable;
  isTty?: boolean;
  intervalMs?: number;
}

export class Spinner {
  private timer: ReturnType<typeof setInterval> | null = null;
  private frame = 0;
  private label = '';
  private readonly out: Writable;
  private readonly isTty: boolean;
  private readonly intervalMs: number;

  constructor({ out, isTty, intervalMs }: SpinnerDeps = {}) {
    this.out = out ?? process.stdout;
    this.isTty = isTty ?? Boolean(process.stdout.isTTY);
    this.intervalMs = intervalMs ?? INTERVAL_MS;
  }

  start(label: string): void {
    this.label = label;
    if (!this.isTty) {
      this.out.write(`${label}…\n`);
      return;
    }
    this.frame = 0;
    this.render();
    this.timer = setInterval(() => {
      this.frame = (this.frame + 1) % FRAMES.length;
      this.render();
    }, this.intervalMs);
    // Do not keep the event loop alive solely for the spinner.
    if (typeof this.timer.unref === 'function') this.timer.unref();
  }

  /** Update the label without restarting the animation. */
  setLabel(label: string): void {
    this.label = label;
    if (this.isTty && this.timer) this.render();
  }

  private render(): void {
    this.out.write(`\r${FRAMES[this.frame]} ${this.label}`);
  }

  /** Stop the animation and clear the line. */
  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.isTty) {
      // Clear the current line.
      this.out.write('\r\x1b[2K');
    }
  }
}
