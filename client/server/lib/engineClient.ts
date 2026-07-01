/**
 * Centralized HTTP client for the Python engine.
 *
 * All server-side callers MUST use this module instead of raw `fetch` with a
 * hard-coded localhost URL.  The client:
 *   - reads ENGINE_URL from the environment (required)
 *   - attaches the ENGINE_SERVICE_TOKEN as a Bearer credential (required)
 *   - enforces a default request timeout (configurable)
 *   - throws with context on non-2xx responses or network errors
 */

function resolveEngineUrl(): string {
  const url = process.env.ENGINE_URL;
  if (!url) {
    throw new Error(
      'ENGINE_URL environment variable is not set. ' +
      'Set it to the base URL of the Python engine (e.g. http://localhost:8000).'
    );
  }
  return url.replace(/\/$/, ''); // strip trailing slash
}

function resolveServiceToken(): string {
  const token = process.env.ENGINE_SERVICE_TOKEN;
  if (!token) {
    throw new Error(
      'ENGINE_SERVICE_TOKEN environment variable is not set. ' +
      'Generate one with: openssl rand -hex 32'
    );
  }
  return token;
}

const ENGINE_BASE_URL = resolveEngineUrl();
const SERVICE_TOKEN = resolveServiceToken();

export const DEFAULT_TIMEOUT_MS = 30_000;

interface EngineRequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH';
  body?: unknown;
  timeoutMs?: number;
  /** Extra headers merged into the request. Authorization is always set. */
  headers?: Record<string, string>;
}

/**
 * Make a request to the engine and return the parsed JSON body.
 * Throws `EngineError` on non-2xx status or network failures.
 */
export async function engineFetch<T = unknown>(
  path: string,
  options: EngineRequestOptions = {}
): Promise<T> {
  const {
    method = 'GET',
    body,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    headers: extraHeaders = {},
  } = options;

  const url = `${ENGINE_BASE_URL}${path}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const headers: Record<string, string> = {
    Authorization: `Bearer ${SERVICE_TOKEN}`,
    ...extraHeaders,
  };

  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  let response: Response;
  try {
    response = await fetch(url, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
  } catch (err: unknown) {
    clearTimeout(timer);
    const msg = err instanceof Error ? err.message : String(err);
    throw new EngineError(`Engine request failed [${method} ${path}]: ${msg}`, 0);
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) {
    let detail = '';
    try {
      const json = await response.json();
      detail = json?.detail ?? json?.message ?? '';
    } catch {
      detail = await response.text().catch(() => '');
    }
    throw new EngineError(
      `Engine responded ${response.status} [${method} ${path}]${detail ? `: ${detail}` : ''}`,
      response.status
    );
  }

  // Some endpoints return 204 No Content
  if (response.status === 204) {
    return undefined as T;
  }

  return response.json() as Promise<T>;
}

export class EngineError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number
  ) {
    super(message);
    this.name = 'EngineError';
  }
}
