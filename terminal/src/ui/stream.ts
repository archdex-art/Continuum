/**
 * Streaming renderer — prints incremental text as it arrives.
 *
 * The engine's chat endpoint currently returns a whole response, but the UI is
 * built to stream so that switching to a token/SSE stream later is a drop-in.
 * `streamText` accepts any async iterable of string chunks and renders them
 * with the assistant gutter, returning the fully-assembled text.
 */
import type { Renderer, Writable } from './renderer.js';
import type { Ansi } from './ansi.js';

export interface StreamDeps {
  ansi: Ansi;
  out?: Writable;
}

export class Stream {
  private readonly ansi: Ansi;
  private readonly out: Writable;

  constructor({ ansi, out }: StreamDeps) {
    this.ansi = ansi;
    this.out = out ?? process.stdout;
  }

  /**
   * Consume an async iterable of text chunks, rendering each as it arrives.
   * Returns the concatenated full text.
   */
  async streamText(chunks: AsyncIterable<string>): Promise<string> {
    let full = '';
    let atLineStart = true;
    this.out.write('\n');
    for await (const chunk of chunks) {
      full += chunk;
      for (const ch of chunk) {
        if (atLineStart) {
          this.out.write(`${this.ansi.magenta('│')} `);
          atLineStart = false;
        }
        this.out.write(ch);
        if (ch === '\n') atLineStart = true;
      }
    }
    if (!atLineStart) this.out.write('\n');
    this.out.write('\n');
    return full;
  }

  /**
   * Simulate a stream from a complete string (used until the engine exposes a
   * real token stream).  Splits into words and yields them with a small delay
   * so the experience feels live.
   */
  static async *fromText(text: string, delayMs = 8): AsyncIterable<string> {
    const tokens = text.split(/(\s+)/);
    for (const token of tokens) {
      if (delayMs > 0) {
        const { promise, resolve } = Promise.withResolvers<void>();
        const t = setTimeout(resolve, delayMs);
        if (typeof t.unref === 'function') t.unref();
        await promise;
      }
      yield token;
    }
  }

  /** Print a complete assistant reply via the streaming path. */
  async render(renderer: Renderer, text: string, live: boolean, delayMs = 8): Promise<string> {
    if (!live) {
      renderer.assistantMessage(text);
      return text;
    }
    return this.streamText(Stream.fromText(text, delayMs));
  }
}
