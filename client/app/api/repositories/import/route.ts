import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/app/api/auth/[...nextauth]/route';
import { RepositoryService } from '@/server/services/RepositoryService';
import { GithubService } from '@/server/services/GithubService';

export async function POST(req: Request) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.id) {
      return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
    }

    const body: unknown = await req.json();

    if (
      !body ||
      typeof body !== 'object' ||
      !('workspaceId' in body) ||
      !('githubId' in body) ||
      typeof (body as Record<string, unknown>).workspaceId !== 'string' ||
      typeof (body as Record<string, unknown>).githubId !== 'number'
    ) {
      return NextResponse.json(
        { message: 'Request must include workspaceId (string) and githubId (number).' },
        { status: 400 }
      );
    }

    const { workspaceId, githubId } = body as { workspaceId: string; githubId: number };

    // Re-fetch canonical repository metadata from GitHub using the authenticated
    // user's token.  This prevents the client from supplying tampered URLs or
    // metadata that could influence what gets cloned and analysed.
    const repositories = await GithubService.getAccessibleRepositories(session.user.id);
    const githubRepo = repositories.find((r) => r.githubId === githubId);

    if (!githubRepo) {
      return NextResponse.json(
        {
          message:
            'Repository not found in your GitHub account. ' +
            'Make sure the repository is accessible with your connected GitHub token.',
        },
        { status: 404 }
      );
    }

    const result = await RepositoryService.importRepository(session.user.id, workspaceId, {
      githubId: githubRepo.githubId,
      name: githubRepo.name,
      fullName: githubRepo.fullName,
      url: githubRepo.url,
      defaultBranch: githubRepo.defaultBranch,
      language: githubRepo.language ?? undefined,
      visibility: githubRepo.visibility,
      size: githubRepo.size,
    });

    return NextResponse.json(result, { status: 202 });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Internal server error';
    console.error('Import repository error:', err);
    return NextResponse.json({ message }, { status: 500 });
  }
}
