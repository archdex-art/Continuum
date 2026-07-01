import { describe, it, expect, vi, beforeEach } from 'vitest';
import { chatCommand, repoCommand, agentsCommand } from '../src/commands/builtins.js';
import type { CommandContext } from '../src/commands/types.js';
import { EngineError } from '../src/services/engineClient.js';

// A minimal in-memory renderer that records lines for assertions.
function makeRenderer() {
  const lines: string[] = [];
  return {
    lines,
    line: (t = '') => lines.push(t),
    blank: () => lines.push(''),
    raw: (t: string) => lines.push(t),
    banner: () => {},
    heading: (t: string) => lines.push(t),
    keyValue: (k: string, v: string) => lines.push(`${k}=${v}`),
    bullet: (t: string) => lines.push(t),
    info: (t: string) => lines.push(`info:${t}`),
    success: (t: string) => lines.push(`ok:${t}`),
    warn: (t: string) => lines.push(`warn:${t}`),
    error: (t: string) => lines.push(`err:${t}`),
    userMessage: (t: string) => lines.push(`user:${t}`),
    assistantMessage: (t: string) => lines.push(`assistant:${t}`),
    codeBlock: () => {},
    json: (v: unknown) => lines.push(JSON.stringify(v)),
  };
}

function makeSession() {
  let repoId: string | null = null;
  let repoName: string | null = null;
  const messages: { role: string; content: string }[] = [];
  return {
    get activeRepoId() {
      return repoId;
    },
    get activeRepoName() {
      return repoName;
    },
    get messages() {
      return messages;
    },
    setActiveRepo: (id: string, name: string) => {
      repoId = id;
      repoName = name;
    },
    addMessage: (role: string, content: string) => messages.push({ role, content }),
    clear: () => {},
  };
}

function makeContext(over: Partial<CommandContext> = {}): CommandContext {
  const renderer = makeRenderer();
  const session = makeSession();
  const ctx = {
    renderer,
    session,
    engine: {
      chat: vi.fn(),
      runAgents: vi.fn(),
      runAgent: vi.fn(),
      listAgents: vi.fn(),
      listRepositories: vi.fn().mockResolvedValue({ repositories: [] }),
      metrics: vi.fn(),
      health: vi.fn(),
    },
    spinner: { start: vi.fn(), stop: vi.fn(), setLabel: vi.fn() },
    stream: { render: vi.fn().mockResolvedValue(''), streamText: vi.fn() },
    config: { engineUrl: 'http://e:8000' },
    live: false,
    requestExit: vi.fn(),
    ...over,
  };
  return ctx as unknown as CommandContext;
}

const sampleRepo = {
  id: 'repo-1',
  name: 'my-app',
  fullName: 'alice/my-app',
  url: 'https://github.com/alice/my-app',
  status: 'completed',
};

describe('repoCommand', () => {
  it('resolves and sets the active repository by exact id', async () => {
    const ctx = makeContext();
    (ctx.engine.listRepositories as ReturnType<typeof vi.fn>).mockResolvedValue({
      repositories: [sampleRepo],
    });
    await repoCommand.run(ctx, { name: 'repo', argString: 'repo-1', args: ['repo-1'] });
    expect(ctx.session.activeRepoId).toBe('repo-1');
    expect(ctx.session.activeRepoName).toBe('my-app');
  });

  it('resolves by GitHub URL', async () => {
    const ctx = makeContext();
    (ctx.engine.listRepositories as ReturnType<typeof vi.fn>).mockResolvedValue({
      repositories: [sampleRepo],
    });
    await repoCommand.run(ctx, {
      name: 'repo',
      argString: 'https://github.com/alice/my-app',
      args: ['https://github.com/alice/my-app'],
    });
    expect(ctx.session.activeRepoId).toBe('repo-1');
  });

  it('resolves by partial name match', async () => {
    const ctx = makeContext();
    (ctx.engine.listRepositories as ReturnType<typeof vi.fn>).mockResolvedValue({
      repositories: [sampleRepo],
    });
    await repoCommand.run(ctx, { name: 'repo', argString: 'my-app', args: ['my-app'] });
    expect(ctx.session.activeRepoId).toBe('repo-1');
  });

  it('rejects an unknown query and lists known repositories instead', async () => {
    const ctx = makeContext();
    const renderer = ctx.renderer as unknown as { lines: string[] };
    (ctx.engine.listRepositories as ReturnType<typeof vi.fn>).mockResolvedValue({
      repositories: [sampleRepo],
    });
    await repoCommand.run(ctx, {
      name: 'repo',
      argString: 'https://github.com/archdex-art/SuperSearch',
      args: ['https://github.com/archdex-art/SuperSearch'],
    });
    expect(ctx.session.activeRepoId).toBeNull();
    expect(renderer.lines.some((l) => l.startsWith('err:'))).toBe(true);
    expect(renderer.lines.some((l) => l.includes('alice/my-app'))).toBe(true);
  });

  it('shows current repo and lists all when called with no query', async () => {
    const ctx = makeContext();
    const renderer = ctx.renderer as unknown as { lines: string[] };
    (ctx.engine.listRepositories as ReturnType<typeof vi.fn>).mockResolvedValue({
      repositories: [sampleRepo],
    });
    await repoCommand.run(ctx, { name: 'repo', argString: '', args: [] });
    expect(renderer.lines.some((l) => l.includes('No active repository'))).toBe(true);
    expect(renderer.lines.some((l) => l.includes('alice/my-app'))).toBe(true);
  });

  it('warns when a repo is still indexing', async () => {
    const ctx = makeContext();
    const renderer = ctx.renderer as unknown as { lines: string[] };
    (ctx.engine.listRepositories as ReturnType<typeof vi.fn>).mockResolvedValue({
      repositories: [{ ...sampleRepo, status: 'pending' }],
    });
    await repoCommand.run(ctx, { name: 'repo', argString: 'repo-1', args: ['repo-1'] });
    expect(renderer.lines.some((l) => l.startsWith('warn:') && l.includes('indexing'))).toBe(true);
    expect(ctx.session.activeRepoId).toBe('repo-1');
  });
});

describe('chatCommand', () => {
  it('warns when there is no active repo', async () => {
    const ctx = makeContext();
    const renderer = ctx.renderer as unknown as { lines: string[] };
    await chatCommand.run(ctx, { name: 'chat', argString: 'hi', args: ['hi'] });
    expect(renderer.lines.some((l) => l.startsWith('warn:'))).toBe(true);
  });

  it('calls the engine and records the exchange when a repo is active', async () => {
    const ctx = makeContext();
    ctx.session.setActiveRepo('r1', 'app');
    (ctx.engine.chat as ReturnType<typeof vi.fn>).mockResolvedValue({
      answer: 'because DI',
      sources: ['di.ts'],
    });
    await chatCommand.run(ctx, { name: 'chat', argString: 'why?', args: ['why?'] });
    expect(ctx.engine.chat).toHaveBeenCalledWith('r1', 'why?');
    expect(ctx.session.messages).toHaveLength(2);
  });

  it('surfaces an auth error clearly', async () => {
    const ctx = makeContext();
    ctx.session.setActiveRepo('r1', 'app');
    const renderer = ctx.renderer as unknown as { lines: string[] };
    (ctx.engine.chat as ReturnType<typeof vi.fn>).mockRejectedValue(
      new EngineError('unauthorized', 401)
    );
    await chatCommand.run(ctx, { name: 'chat', argString: 'why?', args: ['why?'] });
    expect(renderer.lines.some((l) => l.includes('auth'))).toBe(true);
  });
});

describe('agentsCommand', () => {
  it('lists agents from the engine', async () => {
    const ctx = makeContext();
    const renderer = ctx.renderer as unknown as { lines: string[] };
    (ctx.engine.listAgents as ReturnType<typeof vi.fn>).mockResolvedValue({
      agents: [{ name: 'bug', description: 'finds bugs' }],
    });
    await agentsCommand.run(ctx, { name: 'agents', argString: '', args: [] });
    expect(renderer.lines.some((l) => l.includes('bug'))).toBe(true);
  });
});
