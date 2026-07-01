/**
 * Tests for POST /api/sandbox/[id]  (create sandbox)
 *        and DELETE /api/sandbox/[id] (stop sandbox)
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { Session } from 'next-auth';

// ── Hoisted mocks ──────────────────────────────────────────────────────────────
// Everything used inside vi.mock() factories must be declared via vi.hoisted()
// because vi.mock() is hoisted to the top of the module before any imports.

const { EngineError, prismaMock, engineFetchMock } = vi.hoisted(() => {
  class HoistedEngineError extends Error {
    statusCode: number;
    constructor(message: string, statusCode: number) {
      super(message);
      this.name = 'EngineError';
      this.statusCode = statusCode;
    }
  }

  return {
    EngineError: HoistedEngineError,
    prismaMock: {
      repository: { findUnique: vi.fn() },
    },
    engineFetchMock: vi.fn(),
  };
});

// ── Module mocks ───────────────────────────────────────────────────────────────

vi.mock('next-auth', () => ({ getServerSession: vi.fn() }));
vi.mock('@/app/api/auth/[...nextauth]/route', () => ({ authOptions: {} }));
vi.mock('@/lib/prisma', () => ({ prisma: prismaMock }));
vi.mock('@/server/lib/engineClient', () => ({
  engineFetch: engineFetchMock,
  EngineError,
}));

// ── Imports (after mocks) ──────────────────────────────────────────────────────

import { getServerSession } from 'next-auth';
import { POST, DELETE } from '@/app/api/sandbox/[id]/route';

// ── Helpers ────────────────────────────────────────────────────────────────────

const authedSession: Session = {
  user: { id: 'user-1', name: 'Alice', email: 'alice@example.com' },
  expires: new Date(Date.now() + 3_600_000).toISOString(),
};

const ownedRepo = {
  id: 'repo-1',
  workspace: { userId: 'user-1' },
};

function makeContext(repoId: string): { params: Promise<{ id: string }> } {
  return { params: Promise.resolve({ id: repoId }) };
}

function postRequest(repoId: string): Request {
  return new Request(`http://localhost/api/sandbox/${repoId}`, { method: 'POST' });
}

function deleteRequest(repoId: string): Request {
  return new Request(`http://localhost/api/sandbox/${repoId}`, { method: 'DELETE' });
}

// ── Tests ──────────────────────────────────────────────────────────────────────

describe('POST /api/sandbox/[id]', () => {
  beforeEach(() => {
    vi.mocked(getServerSession).mockResolvedValue(authedSession);
    prismaMock.repository.findUnique.mockResolvedValue(ownedRepo);
    engineFetchMock.mockResolvedValue({
      status: 'success',
      message: 'Sandbox created',
      repo_path: '/tmp/r',
    });
  });

  afterEach(() => vi.clearAllMocks());

  it('returns 401 without a session', async () => {
    vi.mocked(getServerSession).mockResolvedValueOnce(null);
    const res = await POST(postRequest('repo-1'), makeContext('repo-1'));
    expect(res.status).toBe(401);
  });

  it('returns 404 when repository not found', async () => {
    prismaMock.repository.findUnique.mockResolvedValueOnce(null);
    const res = await POST(postRequest('repo-missing'), makeContext('repo-missing'));
    expect(res.status).toBe(404);
  });

  it('returns 403 when repository belongs to another user', async () => {
    prismaMock.repository.findUnique.mockResolvedValueOnce({
      ...ownedRepo,
      workspace: { userId: 'other-user' },
    });
    const res = await POST(postRequest('repo-1'), makeContext('repo-1'));
    expect(res.status).toBe(403);
  });

  it('calls engineFetch with the correct sandbox create path', async () => {
    await POST(postRequest('repo-1'), makeContext('repo-1'));
    expect(engineFetchMock).toHaveBeenCalledWith(
      '/sandbox/create',
      expect.objectContaining({ method: 'POST', body: { repo_id: 'repo-1' } })
    );
  });

  it('returns 200 with engine response on success', async () => {
    const res = await POST(postRequest('repo-1'), makeContext('repo-1'));
    expect(res.status).toBe(200);
    const body = await res.json() as { status: string };
    expect(body.status).toBe('success');
  });

  it('returns 503 when engine signals Docker is unavailable', async () => {
    engineFetchMock.mockRejectedValueOnce(new EngineError('Docker unavailable', 503));
    const res = await POST(postRequest('repo-1'), makeContext('repo-1'));
    expect(res.status).toBe(503);
  });

  it('returns 502 for other engine errors', async () => {
    engineFetchMock.mockRejectedValueOnce(new EngineError('Engine error', 500));
    const res = await POST(postRequest('repo-1'), makeContext('repo-1'));
    expect(res.status).toBe(502);
  });
});

describe('DELETE /api/sandbox/[id]', () => {
  beforeEach(() => {
    vi.mocked(getServerSession).mockResolvedValue(authedSession);
    prismaMock.repository.findUnique.mockResolvedValue(ownedRepo);
    engineFetchMock.mockResolvedValue({ status: 'success', message: 'Sandbox stopped' });
  });

  afterEach(() => vi.clearAllMocks());

  it('returns 401 without a session', async () => {
    vi.mocked(getServerSession).mockResolvedValueOnce(null);
    const res = await DELETE(deleteRequest('repo-1'), makeContext('repo-1'));
    expect(res.status).toBe(401);
  });

  it('calls engineFetch with the stop path', async () => {
    await DELETE(deleteRequest('repo-1'), makeContext('repo-1'));
    expect(engineFetchMock).toHaveBeenCalledWith(
      '/sandbox/repo-1/stop',
      expect.objectContaining({ method: 'POST' })
    );
  });

  it('returns 200 on success', async () => {
    const res = await DELETE(deleteRequest('repo-1'), makeContext('repo-1'));
    expect(res.status).toBe(200);
  });
});
