/**
 * Persistent terminal session.
 *
 * Holds the current interaction context — the active repository, a running
 * transcript of messages, and metadata — and persists it to disk so a session
 * survives across CLI invocations (Claude Code-style continuity).
 */
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

export interface SessionMessage {
  role: 'user' | 'assistant' | 'system';
  content: string;
  at: string; // ISO timestamp
  sources?: string[];
}

export interface SessionState {
  activeRepoId: string | null;
  activeRepoName: string | null;
  messages: SessionMessage[];
  startedAt: string;
  updatedAt: string;
}

function emptyState(): SessionState {
  const now = new Date().toISOString();
  return {
    activeRepoId: null,
    activeRepoName: null,
    messages: [],
    startedAt: now,
    updatedAt: now,
  };
}

export class Session {
  private state: SessionState;
  private readonly filePath: string;

  constructor(stateDir: string) {
    this.filePath = join(stateDir, 'session.json');
    this.state = this.load(stateDir);
  }

  private load(stateDir: string): SessionState {
    if (!existsSync(this.filePath)) {
      mkdirSync(stateDir, { recursive: true });
      return emptyState();
    }
    try {
      const parsed = JSON.parse(readFileSync(this.filePath, 'utf8')) as Partial<SessionState>;
      return {
        activeRepoId: parsed.activeRepoId ?? null,
        activeRepoName: parsed.activeRepoName ?? null,
        messages: Array.isArray(parsed.messages) ? parsed.messages : [],
        startedAt: parsed.startedAt ?? new Date().toISOString(),
        updatedAt: parsed.updatedAt ?? new Date().toISOString(),
      };
    } catch {
      // Corrupt session file — start fresh rather than crash.
      return emptyState();
    }
  }

  private persist(): void {
    this.state.updatedAt = new Date().toISOString();
    writeFileSync(this.filePath, JSON.stringify(this.state, null, 2), 'utf8');
  }

  get activeRepoId(): string | null {
    return this.state.activeRepoId;
  }

  get activeRepoName(): string | null {
    return this.state.activeRepoName;
  }

  get messages(): readonly SessionMessage[] {
    return this.state.messages;
  }

  setActiveRepo(repoId: string, repoName: string): void {
    this.state.activeRepoId = repoId;
    this.state.activeRepoName = repoName;
    this.persist();
  }

  addMessage(role: SessionMessage['role'], content: string, sources?: string[]): void {
    this.state.messages.push({
      role,
      content,
      at: new Date().toISOString(),
      sources,
    });
    this.persist();
  }

  clear(): void {
    const repoId = this.state.activeRepoId;
    const repoName = this.state.activeRepoName;
    this.state = emptyState();
    // Preserve the active repo across a transcript clear.
    this.state.activeRepoId = repoId;
    this.state.activeRepoName = repoName;
    this.persist();
  }
}
