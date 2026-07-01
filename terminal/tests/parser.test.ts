import { describe, it, expect } from 'vitest';
import { parseInput } from '../src/commands/parser.js';
import { fuzzyScore, Palette } from '../src/shell/palette.js';
import { CommandRegistry } from '../src/commands/registry.js';
import { registerBuiltins } from '../src/commands/builtins.js';

describe('parseInput', () => {
  it('returns null for empty input', () => {
    expect(parseInput('   ')).toBeNull();
  });

  it('parses a slash command with args', () => {
    const p = parseInput('/agent security check auth');
    expect(p).toEqual({ name: 'agent', argString: 'security check auth', args: ['security', 'check', 'auth'] });
  });

  it('parses a slash command with no args', () => {
    expect(parseInput('/help')).toEqual({ name: 'help', argString: '', args: [] });
  });

  it('treats bare text as an implicit chat command', () => {
    const p = parseInput('how does auth work?');
    expect(p?.name).toBe('chat');
    expect(p?.argString).toBe('how does auth work?');
  });

  it('lowercases the command name', () => {
    expect(parseInput('/HELP')?.name).toBe('help');
  });
});

describe('fuzzyScore', () => {
  it('scores an exact prefix highest', () => {
    expect(fuzzyScore('ch', 'chat')).toBeGreaterThan(fuzzyScore('ch', 'architecture'));
  });

  it('returns -1 when the query is not a subsequence', () => {
    expect(fuzzyScore('zzz', 'chat')).toBe(-1);
  });

  it('matches a subsequence', () => {
    expect(fuzzyScore('anz', 'analyze')).toBeGreaterThanOrEqual(0);
  });
});

describe('Palette', () => {
  const registry = new CommandRegistry();
  registerBuiltins(registry);
  const palette = new Palette(registry);

  it('finds a command by prefix', () => {
    const hits = palette.search('anal');
    expect(hits[0]?.command.name).toBe('analyze');
  });

  it('completes partial command names', () => {
    const completions = palette.complete('a');
    expect(completions).toContain('analyze');
    expect(completions).toContain('agents');
  });
});
