/**
 * Tests for POST /api/repositories/import
 *
 * Strategy: mock getServerSession, GithubService, and RepositoryService so we
 * never touch the database or network.  We exercise the route handler directly
 * by calling the exported POST function.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Session } from 'next-auth';

// ── Hoisted mocks ──────────────────────────────────────────────────────────────

const { githubServiceMock, repositoryServiceMock } = vi.hoisted(() => ({
  githubServiceMock: {
    getAccessibleRepositories: vi.fn(),
  },
  repositoryServiceMock: {
    importRepository: vi.fn(),
  },
}));

// ── Module mocks ───────────────────────────────────────────────────────────────

vi.mock('next-auth', () => ({ getServerSession: vi.fn() }));
vi.mock('@/app/api/auth/[...nextauth]/route', () => ({ authOptions: {} }));
vi.mock('@/server/services/GithubService', () => ({
  GithubService: githubServiceMock,
}));
vi.mock('@/server/services/RepositoryService', () => ({
  RepositoryService: repositoryServiceMock,
}));

// ── Imports (after mocks) ──────────────────────────────────────────────────────

import { getServerSession } from 'next-auth';
import { POST } from '@/app/api/repositories/import/route';

// ── Helpers ────────────────────────────────────────────────────────────────────

const authedSession: Session = {
  user: { id: 'user-1', name: 'Alice', email: 'alice@example.com' },
  expires: new Date(Date.now() + 3_600_000).toISOString(),
};

const sampleGithubRepo = {
  githubId: 42,
  name: 'my-repo',
  fullName: 'alice/my-repo',
  url: 'https://github.com/alice/my-repo',
  visibility: 'Public',
  language: 'TypeScript',
  defaultBranch: 'main',
  updatedAt: '2024-01-01T00:00:00Z',
  size: 1024,
  owner: 'alice',
};

function makeRequest(body: unknown): Request {
  return new Request('http://localhost/api/repositories/import', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

// ── Tests ──────────────────────────────────────────────────────────────────────

describe('POST /api/repositories/import', () => {
  beforeEach(() => {
    vi.mocked(getServerSession).mockResolvedValue(authedSession);
    githubServiceMock.getAccessibleRepositories.mockResolvedValue([sampleGithubRepo]);
    repositoryServiceMock.importRepository.mockResolvedValue({
      repository: { id: 'repo-db-1', ...sampleGithubRepo, workspaceId: 'ws-1' },
      importJobId: 'job-1',
    });
  });

  it('returns 401 when there is no session', async () => {
    vi.mocked(getServerSession).mockResolvedValueOnce(null);
    const res = await POST(makeRequest({ workspaceId: 'ws-1', githubId: 42 }));
    expect(res.status).toBe(401);
  });

  it('returns 400 when githubId is missing', async () => {
    const res = await POST(makeRequest({ workspaceId: 'ws-1' }));
    expect(res.status).toBe(400);
    const body = await res.json() as { message: string };
    expect(body.message).toMatch(/githubId/);
  });

  it('returns 400 when workspaceId is missing', async () => {
    const res = await POST(makeRequest({ githubId: 42 }));
    expect(res.status).toBe(400);
  });

  it('returns 400 when githubId is not a number', async () => {
    const res = await POST(makeRequest({ workspaceId: 'ws-1', githubId: 'not-a-number' }));
    expect(res.status).toBe(400);
  });

  it('returns 404 when the githubId is not in the user GitHub account', async () => {
    githubServiceMock.getAccessibleRepositories.mockResolvedValueOnce([]);
    const res = await POST(makeRequest({ workspaceId: 'ws-1', githubId: 999 }));
    expect(res.status).toBe(404);
  });

  it('calls RepositoryService with server-fetched metadata, not client payload', async () => {
    await POST(makeRequest({ workspaceId: 'ws-1', githubId: 42 }));
    expect(repositoryServiceMock.importRepository).toHaveBeenCalledWith(
      'user-1',
      'ws-1',
      expect.objectContaining({
        githubId: 42,
        fullName: 'alice/my-repo',
        url: 'https://github.com/alice/my-repo',
      })
    );
  });

  it('returns 202 with repository and importJobId on success', async () => {
    const res = await POST(makeRequest({ workspaceId: 'ws-1', githubId: 42 }));
    expect(res.status).toBe(202);
    const body = await res.json() as { importJobId: string };
    expect(body.importJobId).toBe('job-1');
  });
});
