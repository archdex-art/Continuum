/**
 * Low-level ANSI escape primitives.
 *
 * A single toggle (`enabled`) governs whether styling is emitted, so the whole
 * UI degrades to plain text when piped or when NO_COLOR is set.  Everything
 * here is pure string manipulation and trivially testable.
 */
export const CODES = {
  reset: '\x1b[0m',
  bold: '\x1b[1m',
  dim: '\x1b[2m',
  italic: '\x1b[3m',
  underline: '\x1b[4m',

  black: '\x1b[30m',
  red: '\x1b[31m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m',
  magenta: '\x1b[35m',
  cyan: '\x1b[36m',
  white: '\x1b[37m',
  gray: '\x1b[90m',

  bgBlue: '\x1b[44m',
  bgGreen: '\x1b[42m',
  bgRed: '\x1b[41m',
} as const;

export type StyleName = keyof typeof CODES;

export class Ansi {
  constructor(private readonly enabled: boolean) {}

  /** Wrap `text` in one or more style codes, resetting afterwards. */
  style(text: string, ...styles: StyleName[]): string {
    if (!this.enabled || styles.length === 0) return text;
    const prefix = styles.map((s) => CODES[s]).join('');
    return `${prefix}${text}${CODES.reset}`;
  }

  bold(t: string): string {
    return this.style(t, 'bold');
  }
  dim(t: string): string {
    return this.style(t, 'dim');
  }
  cyan(t: string): string {
    return this.style(t, 'cyan');
  }
  green(t: string): string {
    return this.style(t, 'green');
  }
  yellow(t: string): string {
    return this.style(t, 'yellow');
  }
  red(t: string): string {
    return this.style(t, 'red');
  }
  gray(t: string): string {
    return this.style(t, 'gray');
  }
  magenta(t: string): string {
    return this.style(t, 'magenta');
  }

  /** Strip all ANSI codes from a string (used for width calculations/tests). */
  static strip(text: string): string {
    // eslint-disable-next-line no-control-regex
    return text.replace(/\x1b\[[0-9;]*m/g, '');
  }
}
