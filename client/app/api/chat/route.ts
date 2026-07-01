import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/app/api/auth/[...nextauth]/route';
import { prisma } from '@/lib/prisma';
import { engineFetch, EngineError } from '@/server/lib/engineClient';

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
      typeof (body as Record<string, unknown>).repoId !== 'string' ||
      typeof (body as Record<string, unknown>).question !== 'string'
    ) {
      return NextResponse.json(
        { message: 'Request must include repoId (string) and question (string).' },
        { status: 400 }
      );
    }

    const { repoId, question } = body as { repoId: string; question: string };

    const repository = await prisma.repository.findUnique({
      where: { id: repoId },
      include: { workspace: true },
    });

    if (!repository) {
      return NextResponse.json({ message: 'Repository not found' }, { status: 404 });
    }

    if (repository.workspace.userId !== session.user.id) {
      return NextResponse.json({ message: 'Unauthorized' }, { status: 403 });
    }

    const result = await engineFetch<{ answer: string; sources: string[] }>('/chat', {
      method: 'POST',
      body: { repoId, question },
    });

    return NextResponse.json(result);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Internal server error';
    console.error('Chat proxy error:', err);
    if (err instanceof EngineError) {
      return NextResponse.json({ message }, { status: 502 });
    }
    return NextResponse.json({ message }, { status: 500 });
  }
}
