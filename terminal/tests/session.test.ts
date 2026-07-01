import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Session } from '../src/services/session.js';

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'continuum-session-'));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('Session', () => {
  it('starts empty', () => {
    const s = new Session(dir);
    expect(s.activeRepoId).toBeNull();
    expect(s.messages).toHaveLength(0);
  });

  it('persists the active repo across instances', () => {
    const s1 = new Session(dir);
    s1.setActiveRepo('repo-1', 'my-app');
    const s2 = new Session(dir);
    expect(s2.activeRepoId).toBe('repo-1');
    expect(s2.activeRepoName).toBe('my-app');
  });

  it('appends messages and persists them', () => {
    const s1 = new Session(dir);
    s1.addMessage('user', 'hello');
    s1.addMessage('assistant', 'hi', ['a.ts']);
    const s2 = new Session(dir);
    expect(s2.messages).toHaveLength(2);
    expect(s2.messages[1].sources).toEqual(['a.ts']);
  });

  it('clear() wipes the transcript but keeps the active repo', () => {
    const s = new Session(dir);
    s.setActiveRepo('repo-9', 'keep-me');
    s.addMessage('user', 'x');
    s.clear();
    expect(s.messages).toHaveLength(0);
    expect(s.activeRepoId).toBe('repo-9');
  });
});
