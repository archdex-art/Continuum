import { prisma } from '@/lib/prisma';
import { engineFetch, EngineError } from '@/server/lib/engineClient';

export class RepositoryService {
  static async importRepository(
    userId: string,
    workspaceId: string,
    githubRepoData: {
      githubId: number;
      name: string;
      fullName: string;
      url: string;
      defaultBranch: string;
      language?: string;
      visibility: string;
      size: number;
    }
  ) {
    let repository = await prisma.repository.findUnique({
      where: { githubId: githubRepoData.githubId },
    });

    if (!repository) {
      repository = await prisma.repository.create({
        data: {
          githubId: githubRepoData.githubId,
          name: githubRepoData.name,
          fullName: githubRepoData.fullName,
          url: githubRepoData.url,
          defaultBranch: githubRepoData.defaultBranch,
          language: githubRepoData.language,
          visibility: githubRepoData.visibility,
          size: githubRepoData.size,
          workspaceId,
        },
      });
    }

    const importJob = await prisma.repositoryImport.create({
      data: {
        repositoryId: repository.id,
        status: 'pending',
      },
    });

    try {
      await engineFetch('/repositories/scan', {
        method: 'POST',
        body: {
          githubUrl: repository.url,
          repoId: repository.id,
          workspaceId,
        },
      });
    } catch (e) {
      console.error('Failed to trigger engine scan:', e instanceof EngineError ? e.message : e);
      // Import job remains pending; the worker or a retry will advance the status.
    }

    return { repository, importJobId: importJob.id };
  }
}
