import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { engineFetch, EngineError } from '@/server/lib/engineClient';

// Replace global fetch with a spy before each test.
let fetchSpy: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchSpy = vi.fn();
  vi.stubGlobal('fetch', fetchSpy);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function okResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

function errorResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('engineFetch', () => {
  it('sends Authorization: Bearer header', async () => {
    fetchSpy.mockResolvedValueOnce(okResponse({ ok: true }));
    await engineFetch('/health');
    const [, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
    const headers = init.headers as Record<string, string>;
    expect(headers['Authorization']).toBe(`Bearer ${process.env.ENGINE_SERVICE_TOKEN}`);
  });

  it('builds URL from ENGINE_URL env var', async () => {
    fetchSpy.mockResolvedValueOnce(okResponse({}));
    await engineFetch('/repositories/scan');
    const [url] = fetchSpy.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://localhost:8000/repositories/scan');
  });

  it('serialises body as JSON and sets Content-Type', async () => {
    fetchSpy.mockResolvedValueOnce(okResponse({}));
    await engineFetch('/repositories/scan', {
      method: 'POST',
      body: { repoId: 'abc', githubUrl: 'https://github.com/x/y' },
    });
    const [, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
    const headers = init.headers as Record<string, string>;
    expect(headers['Content-Type']).toBe('application/json');
    expect(init.body).toBe(JSON.stringify({ repoId: 'abc', githubUrl: 'https://github.com/x/y' }));
  });

  it('returns parsed JSON on 2xx', async () => {
    fetchSpy.mockResolvedValueOnce(okResponse({ status: 'pending', repoId: '123' }));
    const data = await engineFetch<{ status: string; repoId: string }>('/repositories/scan');
    expect(data).toEqual({ status: 'pending', repoId: '123' });
  });

  it('throws EngineError with status code on non-2xx', async () => {
    fetchSpy.mockResolvedValueOnce(errorResponse(503, { detail: 'Docker unavailable' }));
    await expect(engineFetch('/sandbox/create', { method: 'POST' })).rejects.toSatisfy(
      (e: unknown) => e instanceof EngineError && e.statusCode === 503
    );
  });

  it('throws EngineError with statusCode 0 on network failure', async () => {
    fetchSpy.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await expect(engineFetch('/health')).rejects.toSatisfy(
      (e: unknown) => e instanceof EngineError && e.statusCode === 0
    );
  });
});
