/**
 * Built-in slash commands.
 *
 * Each command is a small, focused object implementing the Command contract.
 * They depend only on the injected CommandContext — no globals, no direct
 * stdout — so they are unit-testable with fakes.
 */
import type { Command, CommandContext, ParsedCommand } from './types.js';
import type { CommandRegistry } from './registry.js';
import { EngineError } from '../services/engineClient.js';

// ── /chat ────────────────────────────────────────────────────────────────────

export const chatCommand: Command = {
  name: 'chat',
  aliases: ['ask'],
  summary: 'Ask a question about the active repository',
  usage: '/chat <question>   (or just type your question)',
  async run(ctx: CommandContext, parsed: ParsedCommand): Promise<void> {
    const question = parsed.argString;
    if (!question) {
      ctx.renderer.warn('Ask a question, e.g. "how does auth work?"');
      return;
    }
    const repoId = requireRepo(ctx);
    if (!repoId) return;

    ctx.session.addMessage('user', question);
    ctx.renderer.userMessage(question);

    ctx.spinner.start('Thinking');
    try {
      const res = await ctx.engine.chat(repoId, question);
      ctx.spinner.stop();
      const text = res.answer || 'No answer returned.';
      await ctx.stream.render(ctx.renderer, text, ctx.live);
      if (res.sources?.length) {
        ctx.renderer.line(`  sources: ${res.sources.join(', ')}`);
      }
      ctx.session.addMessage('assistant', text, res.sources);
    } catch (err: unknown) {
      ctx.spinner.stop();
      reportEngineError(ctx, err);
    }
  },
};

// ── /analyze ───────────────────────────────────────────────────────────────

export const analyzeCommand: Command = {
  name: 'analyze',
  aliases: ['run'],
  summary: 'Run the full multi-agent analysis on the active repository',
  usage: '/analyze [task description]',
  async run(ctx: CommandContext, parsed: ParsedCommand): Promise<void> {
    const repoId = requireRepo(ctx);
    if (!repoId) return;
    const task = parsed.argString || 'Analyze repository';

    ctx.spinner.start('Running agent orchestra');
    try {
      const report = await ctx.engine.runAgents(repoId, task);
      ctx.spinner.stop();
      ctx.renderer.success('Analysis complete');
      ctx.renderer.json(report);
    } catch (err: unknown) {
      ctx.spinner.stop();
      reportEngineError(ctx, err);
    }
  },
};

// ── /agent ───────────────────────────────────────────────────────────────────

export const agentCommand: Command = {
  name: 'agent',
  summary: 'Run a single agent (bug, security, architecture, review, dependencies, docs)',
  usage: '/agent <name> [task]',
  async run(ctx: CommandContext, parsed: ParsedCommand): Promise<void> {
    const [name, ...rest] = parsed.args;
    if (!name) {
      ctx.renderer.warn('Specify an agent: /agent security');
      return;
    }
    const repoId = requireRepo(ctx);
    if (!repoId) return;

    ctx.spinner.start(`Running ${name} agent`);
    try {
      const result = await ctx.engine.runAgent(name, repoId, rest.join(' '));
      ctx.spinner.stop();
      ctx.renderer.success(`${name} agent finished`);
      ctx.renderer.json(result);
    } catch (err: unknown) {
      ctx.spinner.stop();
      reportEngineError(ctx, err);
    }
  },
};

// ── /agents ──────────────────────────────────────────────────────────────────

export const agentsCommand: Command = {
  name: 'agents',
  summary: 'List available analysis agents',
  async run(ctx: CommandContext): Promise<void> {
    ctx.spinner.start('Fetching agents');
    try {
      const { agents } = await ctx.engine.listAgents();
      ctx.spinner.stop();
      ctx.renderer.heading('Available agents');
      for (const a of agents) {
        ctx.renderer.keyValue(a.name, a.description, 14);
      }
    } catch (err: unknown) {
      ctx.spinner.stop();
      reportEngineError(ctx, err);
    }
  },
};

// ── /repo ────────────────────────────────────────────────────────────────────

export const repoCommand: Command = {
  name: 'repo',
  summary: 'Set or show the active repository',
  usage: '/repo [query]   — no query shows current + lists known repos; a query resolves by id, name, or URL',
  async run(ctx: CommandContext, parsed: ParsedCommand): Promise<void> {
    const query = parsed.argString.trim();

    let repos: { id: string; name: string; fullName: string; url: string; status: string }[];
    try {
      const res = await ctx.engine.listRepositories();
      repos = res.repositories;
    } catch (err: unknown) {
      reportEngineError(ctx, err);
      return;
    }

    if (!query) {
      if (ctx.session.activeRepoId) {
        ctx.renderer.keyValue('Repo', ctx.session.activeRepoName ?? '(unnamed)');
        ctx.renderer.keyValue('ID', ctx.session.activeRepoId);
        ctx.renderer.blank();
      } else {
        ctx.renderer.info('No active repository set. Available repositories:');
      }
      if (repos.length === 0) {
        ctx.renderer.info('No repositories imported yet — import one from the web console first.');
        return;
      }
      for (const r of repos) {
        ctx.renderer.keyValue(r.status === 'completed' ? '✓' : '…', `${r.fullName}  (${r.id})`, 3);
      }
      ctx.renderer.blank();
      ctx.renderer.info('Set one with: /repo <id, name, or URL>');
      return;
    }

    const match = resolveRepository(query, repos);
    if (!match) {
      ctx.renderer.error(`No repository matches "${query}".`);
      if (repos.length > 0) {
        ctx.renderer.info('Known repositories:');
        for (const r of repos) {
          ctx.renderer.bullet(`${r.fullName}  (${r.id})`);
        }
      } else {
        ctx.renderer.info('No repositories imported yet — import one from the web console first.');
      }
      return;
    }

    if (match.status !== 'completed') {
      ctx.renderer.warn(`"${match.fullName}" is still indexing (status: ${match.status}). Chat/agent results may be incomplete.`);
    }

    ctx.session.setActiveRepo(match.id, match.name);
    ctx.renderer.success(`Active repository set to ${match.fullName} (${match.id})`);
  },
};

/**
 * Resolve a user-supplied query against the known repository list.
 * Tries, in order: exact id, exact URL, exact fullName, exact name,
 * then a case-insensitive substring match on fullName/name/url.
 */
function resolveRepository(
  query: string,
  repos: { id: string; name: string; fullName: string; url: string; status: string }[]
): { id: string; name: string; fullName: string; url: string; status: string } | null {
  const normalized = query.replace(/\/$/, '');
  const exact = repos.find(
    (r) => r.id === query || r.url === normalized || r.fullName === query || r.name === query
  );
  if (exact) return exact;

  const lower = normalized.toLowerCase();
  const partial = repos.find(
    (r) =>
      r.fullName.toLowerCase().includes(lower) ||
      r.name.toLowerCase().includes(lower) ||
      r.url.toLowerCase().includes(lower)
  );
  return partial ?? null;
}

// ── /metrics ─────────────────────────────────────────────────────────────────

export const metricsCommand: Command = {
  name: 'metrics',
  summary: 'Show engine observability metrics',
  async run(ctx: CommandContext): Promise<void> {
    ctx.spinner.start('Fetching metrics');
    try {
      const m = await ctx.engine.metrics();
      ctx.spinner.stop();
      ctx.renderer.heading('Engine metrics');
      ctx.renderer.json(m);
    } catch (err: unknown) {
      ctx.spinner.stop();
      reportEngineError(ctx, err);
    }
  },
};

// ── /status ──────────────────────────────────────────────────────────────────

export const statusCommand: Command = {
  name: 'status',
  summary: 'Show session and engine status',
  async run(ctx: CommandContext): Promise<void> {
    ctx.renderer.keyValue('Repo', ctx.session.activeRepoName ?? '(none)');
    ctx.renderer.keyValue('Engine', ctx.config.engineUrl);
    ctx.renderer.keyValue('Messages', String(ctx.session.messages.length));
    let online = false;
    try {
      await ctx.engine.health();
      online = true;
    } catch {
      online = false;
    }
    ctx.renderer.keyValue('Reachable', online ? 'yes' : 'no');
  },
};

// ── /clear ───────────────────────────────────────────────────────────────────

export const clearCommand: Command = {
  name: 'clear',
  summary: 'Clear the conversation transcript (keeps the active repo)',
  async run(ctx: CommandContext): Promise<void> {
    ctx.session.clear();
    ctx.renderer.success('Transcript cleared');
  },
};

// ── /exit ────────────────────────────────────────────────────────────────────

export const exitCommand: Command = {
  name: 'exit',
  aliases: ['quit', 'q'],
  summary: 'Exit the terminal',
  async run(ctx: CommandContext): Promise<void> {
    ctx.renderer.info('Goodbye.');
    ctx.requestExit();
  },
};

// ── /help ────────────────────────────────────────────────────────────────────

export function makeHelpCommand(registry: CommandRegistry): Command {
  return {
    name: 'help',
    aliases: ['?'],
    summary: 'Show available commands',
    async run(ctx: CommandContext): Promise<void> {
      ctx.renderer.heading('Commands');
      for (const cmd of registry.list()) {
        ctx.renderer.keyValue(`/${cmd.name}`, cmd.summary, 14);
      }
      ctx.renderer.blank();
      ctx.renderer.info('Type a message with no slash to chat. Ctrl+C to exit.');
    },
  };
}

// ── Helpers ──────────────────────────────────────────────────────────────────

function requireRepo(ctx: CommandContext): string | null {
  const repoId = ctx.session.activeRepoId;
  if (!repoId) {
    ctx.renderer.warn('No active repository. Set one first with /repo <id, name, or URL>');
    return null;
  }
  return repoId;
}

function reportEngineError(ctx: CommandContext, err: unknown): void {
  if (err instanceof EngineError) {
    if (err.statusCode === 401 || err.statusCode === 403) {
      ctx.renderer.error('Engine rejected the request (auth). Check ENGINE_SERVICE_TOKEN.');
    } else if (err.statusCode === 0) {
      ctx.renderer.error(`Could not reach the engine at ${ctx.config.engineUrl}. Is it running?`);
    } else {
      ctx.renderer.error(err.message);
    }
  } else {
    ctx.renderer.error(err instanceof Error ? err.message : 'Unknown error');
  }
}

/** Register every built-in command into a registry. */
export function registerBuiltins(registry: CommandRegistry): void {
  registry.register(chatCommand);
  registry.register(analyzeCommand);
  registry.register(agentCommand);
  registry.register(agentsCommand);
  registry.register(repoCommand);
  registry.register(metricsCommand);
  registry.register(statusCommand);
  registry.register(clearCommand);
  registry.register(exitCommand);
  registry.register(makeHelpCommand(registry));
}
