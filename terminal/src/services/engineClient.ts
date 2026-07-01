/**
 * Engine client for the terminal.
 *
 * Mirrors the semantics of the web app's server/lib/engineClient.ts:
 *   - Bearer service-token auth on every request
 *   - configurable per-request timeout via AbortController
 *   - structured EngineError with statusCode on failure
 *
 * It is constructed with an explicit config object (dependency injection) so it
 * can be unit-tested with a stubbed fetch and never reaches for globals.
 */
import type { TerminalConfig } from '../config/config.js';

export class EngineError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number
  ) {
    super(message);
    this.name = 'EngineError';
  }
}

export interface EngineRequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH';
  body?: unknown;
  timeoutMs?: number;
  signal?: AbortSignal;
}

/** Lightweight repository summary returned by GET /repositories/ */
export interface RepositorySummary {
  id: string;
  name: string;
  fullName: string;
  url: string;
  status: string;
}

/** Minimal fetch signature so tests can inject a stub. */
export type FetchFn = (input: string, init?: RequestInit) => Promise<Response>;

export interface EngineClientDeps {
  config: Pick<TerminalConfig, 'engineUrl' | 'serviceToken' | 'requestTimeoutMs'>;
  fetchFn?: FetchFn;
}

export class EngineClient {
  private readonly baseUrl: string;
  private readonly token: string;
  private readonly defaultTimeoutMs: number;
  private readonly fetchFn: FetchFn;

  constructor({ config, fetchFn }: EngineClientDeps) {
    this.baseUrl = config.engineUrl.replace(/\/$/, '');
    this.token = config.serviceToken;
    this.defaultTimeoutMs = config.requestTimeoutMs;
    this.fetchFn = fetchFn ?? ((input, init) => fetch(input, init));
  }

  async request<T = unknown>(path: string, options: EngineRequestOptions = {}): Promise<T> {
    const { method = 'GET', body, timeoutMs = this.defaultTimeoutMs, signal } = options;
    const url = `${this.baseUrl}${path}`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    if (signal) {
      signal.addEventListener('abort', () => controller.abort(), { once: true });
    }

    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.token}`,
    };
    if (body !== undefined) headers['Content-Type'] = 'application/json';

    let response: Response;
    try {
      response = await this.fetchFn(url, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      });
    } catch (err: unknown) {
      const aborted = err instanceof Error && err.name === 'AbortError';
      const msg = aborted
        ? `Engine request timed out after ${timeoutMs}ms [${method} ${path}]`
        : `Engine request failed [${method} ${path}]: ${err instanceof Error ? err.message : String(err)}`;
      throw new EngineError(msg, 0);
    } finally {
      clearTimeout(timer);
    }

    if (!response.ok) {
      let detail = '';
      try {
        const json = (await response.json()) as { detail?: string; message?: string };
        detail = json?.detail ?? json?.message ?? '';
      } catch {
        detail = await response.text().catch(() => '');
      }
      throw new EngineError(
        `Engine responded ${response.status} [${method} ${path}]${detail ? `: ${detail}` : ''}`,
        response.status
      );
    }

    if (response.status === 204) return undefined as T;
    return response.json() as Promise<T>;
  }

  health(options?: EngineRequestOptions): Promise<{ status: string; cache_enabled: boolean }> {
    return this.request('/health', options);
  }

  chat(repoId: string, question: string): Promise<{ answer: string; sources: string[] }> {
    return this.request('/chat', { method: 'POST', body: { repoId, question } });
  }

  runAgents(repoId: string, task: string): Promise<unknown> {
    return this.request('/agents/run', { method: 'POST', body: { repoId, task } });
  }

  runAgent(name: string, repoId: string, task = ''): Promise<unknown> {
    return this.request(`/agents/${name}`, { method: 'POST', body: { repoId, task } });
  }

  listAgents(): Promise<{ agents: { name: string; description: string }[] }> {
    return this.request('/agents/');
  }

  metrics(): Promise<unknown> {
    return this.request('/agents/metrics');
  }

  repositoryFiles(repoId: string): Promise<{ repoId: string; files: unknown[] }> {
    return this.request(`/repositories/${repoId}/files`);
  }

  listRepositories(): Promise<{ repositories: RepositorySummary[] }> {
    return this.request('/repositories/');
  }

  scanRepository(
    githubUrl: string,
    repoId: string,
    workspaceId: string
  ): Promise<{ repoId: string; status: string }> {
    return this.request('/repositories/scan', {
      method: 'POST',
      body: { githubUrl, repoId, workspaceId },
    });
  }
}
