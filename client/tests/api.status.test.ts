/**
 * Tests for GET /api/repositories/[id]/status
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Session } from 'next-auth';

// ── Hoisted mocks (vi.hoisted runs before vi.mock factories) ───────────────────

const { prismaMock } = vi.hoisted(() => ({
  prismaMock: {
    repository: { findUnique: vi.fn() },
  },
}));

// ── Module mocks ───────────────────────────────────────────────────────────────

vi.mock('next-auth', () => ({ getServerSession: vi.fn() }));
vi.mock('@/app/api/auth/[...nextauth]/route', () => ({ authOptions: {} }));
vi.mock('@/lib/prisma', () => ({ prisma: prismaMock }));

// ── Imports (after mocks) ──────────────────────────────────────────────────────

import { getServerSession } from 'next-auth';
import { GET } from '@/app/api/repositories/[id]/status/route';

// ── Helpers ────────────────────────────────────────────────────────────────────

const authedSession: Session = {
  user: { id: 'user-1', name: 'Alice', email: 'alice@example.com' },
  expires: new Date(Date.now() + 3_600_000).toISOString(),
};

function makeRequest(repoId: string): [Request, { params: Promise<{ id: string }> }] {
  const req = new Request(`http://localhost/api/repositories/${repoId}/status`);
  return [req, { params: Promise.resolve({ id: repoId }) }];
}

const repoWithCompletedImport = {
  id: 'repo-1',
  name: 'my-repo',
  fullName: 'alice/my-repo',
  language: 'TypeScript',
  url: 'https://github.com/alice/my-repo',
  createdAt: new Date('2024-01-01'),
  workspace: { userId: 'user-1' },
  imports: [
    {
      status: 'completed',
      log: 'Done.',
      updatedAt: new Date('2024-01-02'),
      createdAt: new Date('2024-01-01'),
    },
  ],
  frameworks: [{ name: 'Next.js' }],
  dependencies: [{ id: 'd1' }, { id: 'd2' }],
};

// ── Tests ──────────────────────────────────────────────────────────────────────

describe('GET /api/repositories/[id]/status', () => {
  beforeEach(() => {
    vi.mocked(getServerSession).mockResolvedValue(authedSession);
    prismaMock.repository.findUnique.mockResolvedValue(repoWithCompletedImport);
  });

  it('returns 401 without a session', async () => {
    vi.mocked(getServerSession).mockResolvedValueOnce(null);
    const res = await GET(...makeRequest('repo-1'));
    expect(res.status).toBe(401);
  });

  it('returns 404 when repository does not exist', async () => {
    prismaMock.repository.findUnique.mockResolvedValueOnce(null);
    const res = await GET(...makeRequest('repo-missing'));
    expect(res.status).toBe(404);
  });

  it('returns 403 when the repo belongs to a different user', async () => {
    prismaMock.repository.findUnique.mockResolvedValueOnce({
      ...repoWithCompletedImport,
      workspace: { userId: 'other-user' },
    });
    const res = await GET(...makeRequest('repo-1'));
    expect(res.status).toBe(403);
  });

  it('returns status and framework data for a completed import', async () => {
    const res = await GET(...makeRequest('repo-1'));
    expect(res.status).toBe(200);
    const body = await res.json() as {
      status: string;
      frameworks: string[];
      dependencyCount: number;
    };
    expect(body.status).toBe('completed');
    expect(body.frameworks).toContain('Next.js');
    expect(body.dependencyCount).toBe(2);
  });

  it('falls back to "pending" status when there are no imports', async () => {
    prismaMock.repository.findUnique.mockResolvedValueOnce({
      ...repoWithCompletedImport,
      imports: [],
    });
    const res = await GET(...makeRequest('repo-1'));
    const body = await res.json() as { status: string };
    expect(body.status).toBe('pending');
  });
});
