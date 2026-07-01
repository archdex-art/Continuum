import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/app/api/auth/[...nextauth]/route';
import { prisma } from '@/lib/prisma';
import { engineFetch, EngineError } from '@/server/lib/engineClient';

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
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
      return NextResponse.json({ message: 'Repository not found' }, { status: 404 });
    }

    if (repository.workspace.userId !== session.user.id) {
      return NextResponse.json({ message: 'Unauthorized' }, { status: 403 });
    }

    await prisma.repositoryImport.deleteMany({ where: { repositoryId } });
    await prisma.repositoryFramework.deleteMany({ where: { repositoryId } });
    await prisma.repositoryDependency.deleteMany({ where: { repositoryId } });
    await prisma.repository.delete({ where: { id: repositoryId } });

    // Best-effort: tell the engine to clean up Qdrant vectors and workspace files.
    try {
      await engineFetch(`/repositories/${repositoryId}`, { method: 'DELETE' });
    } catch (e) {
      console.error(
        'Failed to delete repository from engine:',
        e instanceof EngineError ? e.message : e
      );
    }

    return NextResponse.json({ message: 'Deleted' }, { status: 200 });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Internal server error';
    console.error('Delete repository error:', err);
    return NextResponse.json({ message }, { status: 500 });
  }
}
