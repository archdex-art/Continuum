/**
 * Renderer — the single sink for all terminal output.
 *
 * Owns the output stream (injectable for tests) and provides rich, consistent
 * formatting: headings, banners, key/value lines, lists, code blocks, and
 * message bubbles for chat.  Higher layers never write to stdout directly.
 */
import { Ansi } from './ansi.js';

export interface Writable {
  write(chunk: string): void;
}

export interface RendererDeps {
  ansi: Ansi;
  out?: Writable;
}

export class Renderer {
  private readonly ansi: Ansi;
  private readonly out: Writable;

  constructor({ ansi, out }: RendererDeps) {
    this.ansi = ansi;
    this.out = out ?? process.stdout;
  }

  raw(text: string): void {
    this.out.write(text);
  }

  line(text = ''): void {
    this.out.write(`${text}\n`);
  }

  blank(): void {
    this.out.write('\n');
  }

  /** A prominent banner used at startup. */
  banner(title: string, subtitle?: string): void {
    this.blank();
    this.line(this.ansi.style(` ${title} `, 'bold', 'bgBlue'));
    if (subtitle) this.line(this.ansi.dim(subtitle));
    this.blank();
  }

  heading(text: string): void {
    this.line(this.ansi.bold(this.ansi.cyan(text)));
  }

  /** Aligned key/value line, e.g. "Repo   my-app". */
  keyValue(key: string, value: string, keyWidth = 12): void {
    const paddedKey = key.padEnd(keyWidth);
    this.line(`${this.ansi.dim(paddedKey)}${value}`);
  }

  bullet(text: string): void {
    this.line(`  ${this.ansi.cyan('•')} ${text}`);
  }

  info(text: string): void {
    this.line(`${this.ansi.cyan('ℹ')} ${text}`);
  }

  success(text: string): void {
    this.line(`${this.ansi.green('✓')} ${text}`);
  }

  warn(text: string): void {
    this.line(`${this.ansi.yellow('⚠')} ${text}`);
  }

  error(text: string): void {
    this.line(`${this.ansi.red('✗')} ${text}`);
  }

  /** The user's own echoed message. */
  userMessage(text: string): void {
    this.line(`${this.ansi.dim('❯')} ${text}`);
  }

  /** An assistant reply with an accent gutter. */
  assistantMessage(text: string, sources?: string[]): void {
    this.blank();
    for (const l of text.split('\n')) {
      this.line(`${this.ansi.magenta('│')} ${l}`);
    }
    if (sources && sources.length > 0) {
      this.line(`${this.ansi.magenta('│')} ${this.ansi.dim(`sources: ${sources.join(', ')}`)}`);
    }
    this.blank();
  }

  codeBlock(code: string, lang?: string): void {
    if (lang) this.line(this.ansi.dim(`  ┌─ ${lang}`));
    for (const l of code.split('\n')) {
      this.line(this.ansi.dim('  │ ') + l);
    }
    this.line(this.ansi.dim('  └─'));
  }

  /** Pretty-print an arbitrary JSON value (for agent/metric payloads). */
  json(value: unknown): void {
    this.line(JSON.stringify(value, null, 2));
  }
}
