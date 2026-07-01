import { describe, it, expect, vi } from 'vitest';
import { EngineClient, EngineError } from '../src/services/engineClient.js';
import type { FetchFn } from '../src/services/engineClient.js';

const config = {
  engineUrl: 'http://engine:8000',
  serviceToken: 'secret-token',
  requestTimeoutMs: 5000,
};

function okJson(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('EngineClient', () => {
  it('attaches the Bearer token and builds the URL', async () => {
    const fetchFn = vi.fn<FetchFn>().mockResolvedValue(okJson({ ok: true }));
    const client = new EngineClient({ config, fetchFn });
    await client.request('/health');

    const [url, init] = fetchFn.mock.calls[0];
    expect(url).toBe('http://engine:8000/health');
    const headers = init?.headers as Record<string, string>;
    expect(headers['Authorization']).toBe('Bearer secret-token');
  });

  it('serialises the body and sets Content-Type on POST', async () => {
    const fetchFn = vi.fn<FetchFn>().mockResolvedValue(okJson({}));
    const client = new EngineClient({ config, fetchFn });
    await client.chat('repo-1', 'hello?');

    const [url, init] = fetchFn.mock.calls[0];
    expect(url).toBe('http://engine:8000/chat');
    expect(init?.method).toBe('POST');
    expect(init?.body).toBe(JSON.stringify({ repoId: 'repo-1', question: 'hello?' }));
  });

  it('returns parsed JSON on success', async () => {
    const fetchFn = vi
      .fn<FetchFn>()
      .mockResolvedValue(okJson({ answer: 'hi', sources: ['a.ts'] }));
    const client = new EngineClient({ config, fetchFn });
    const res = await client.chat('r', 'q');
    expect(res).toEqual({ answer: 'hi', sources: ['a.ts'] });
  });

  it('throws EngineError with status code on non-2xx', async () => {
    const fetchFn = vi
      .fn<FetchFn>()
      .mockResolvedValue(new Response(JSON.stringify({ detail: 'nope' }), { status: 401 }));
    const client = new EngineClient({ config, fetchFn });
    await expect(client.health()).rejects.toSatisfy(
      (e: unknown) => e instanceof EngineError && e.statusCode === 401
    );
  });

  it('throws EngineError with statusCode 0 on network failure', async () => {
    const fetchFn = vi.fn<FetchFn>().mockRejectedValue(new TypeError('Failed to fetch'));
    const client = new EngineClient({ config, fetchFn });
    await expect(client.health()).rejects.toSatisfy(
      (e: unknown) => e instanceof EngineError && e.statusCode === 0
    );
  });

  it('maps an abort to a timeout EngineError', async () => {
    const fetchFn = vi.fn<FetchFn>().mockImplementation(() => {
      const err = new Error('aborted');
      err.name = 'AbortError';
      return Promise.reject(err);
    });
    const client = new EngineClient({ config, fetchFn });
    await expect(client.request('/slow', { timeoutMs: 10 })).rejects.toSatisfy(
      (e: unknown) => e instanceof EngineError && /timed out/.test(e.message)
    );
  });
});
