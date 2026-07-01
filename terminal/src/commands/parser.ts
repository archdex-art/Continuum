/**
 * Input parser.
 *
 * Distinguishes slash commands (`/chat hello`) from bare prompts (`hello`).
 * A bare, non-empty line is treated as an implicit `/chat` so the default
 * experience is conversational, exactly like Claude Code.
 */
import type { ParsedCommand } from './types.js';

export function parseInput(input: string): ParsedCommand | null {
  const trimmed = input.trim();
  if (trimmed.length === 0) return null;

  if (trimmed.startsWith('/')) {
    const withoutSlash = trimmed.slice(1);
    const firstSpace = withoutSlash.indexOf(' ');
    if (firstSpace === -1) {
      return { name: withoutSlash.toLowerCase(), argString: '', args: [] };
    }
    const name = withoutSlash.slice(0, firstSpace).toLowerCase();
    const argString = withoutSlash.slice(firstSpace + 1).trim();
    return { name, argString, args: tokenize(argString) };
  }

  // Bare text → implicit chat.
  return { name: 'chat', argString: trimmed, args: tokenize(trimmed) };
}

function tokenize(argString: string): string[] {
  if (argString.length === 0) return [];
  return argString.split(/\s+/);
}
