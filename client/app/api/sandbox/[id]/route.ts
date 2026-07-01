import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/app/api/auth/[...nextauth]/route';
import { prisma } from '@/lib/prisma';
import { engineFetch, EngineError } from '@/server/lib/engineClient';

/** POST /api/sandbox/[id] — create sandbox for a repository */
export async function POST(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.id) {
      return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
    }

    const { id: repositoryId } = await params;

    const repository = await prisma.repository.findUnique({
      where: { id: repositoryId },
      include: { workspace: true },
    });

    if (!repository) {
      return NextResponse.json({ message: 'Not found' }, { status: 404 });
    }

    if (repository.workspace.userId !== session.user.id) {
      return NextResponse.json({ message: 'Unauthorized' }, { status: 403 });
    }

    const result = await engineFetch<{ status: string; message: string; repo_path: string }>(
      '/sandbox/create',
      {
        method: 'POST',
        body: { repo_id: repositoryId },
      }
    );

    return NextResponse.json(result, { status: 200 });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Internal server error';
    console.error('Sandbox create error:', err);
    if (err instanceof EngineError) {
      const status = err.statusCode === 503 ? 503 : 502;
      return NextResponse.json({ message }, { status });
    }
    return NextResponse.json({ message }, { status: 500 });
  }
}

/** DELETE /api/sandbox/[id] — stop and remove sandbox */
export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.id) {
      return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
    }

    const { id: repositoryId } = await params;

    const repository = await prisma.repository.findUnique({
      where: { id: repositoryId },
      include: { workspace: true },
    });

    if (!repository) {
      return NextResponse.json({ message: 'Not found' }, { status: 404 });
    }

    if (repository.workspace.userId !== session.user.id) {
      return NextResponse.json({ message: 'Unauthorized' }, { status: 403 });
    }

    const result = await engineFetch<{ status: string; message: string }>(
      `/sandbox/${repositoryId}/stop`,
      { method: 'POST' }
    );

    return NextResponse.json(result, { status: 200 });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Internal server error';
    console.error('Sandbox stop error:', err);
    if (err instanceof EngineError) {
      return NextResponse.json({ message }, { status: 502 });
    }
    return NextResponse.json({ message }, { status: 500 });
  }
}
