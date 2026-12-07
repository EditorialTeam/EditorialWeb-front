import { commentsApi } from './commentsApi';
import { reactionsApi } from './reactionsApi';

export type PopularityMetric = 'reactions' | 'comments';

interface LoadOptions {
  force?: boolean;
  isCancelled?: () => boolean;
  onProgress?: (loaded: number, total: number) => void;
}

export async function loadArticlePopularity(
  articleIds: number[], metric: PopularityMetric, options: LoadOptions = {},
): Promise<Record<number, number>> {
  const ids = [...new Set(articleIds)];
  const scores: Record<number, number> = {};
  let cursor = 0;
  let loaded = 0;
  let failed = false;
  const worker = async () => {
    while (!failed && !options.isCancelled?.()) {
      const index = cursor++;
      if (index >= ids.length) return;
      const id = ids[index];
      try {
        const score = metric === 'reactions'
          ? Object.values((await reactionsApi.getReactions(id, { force: options.force })).reactions)
            .reduce((sum, count) => sum + count, 0)
          : (await commentsApi.getRootComments(id, 0, 1, { force: options.force })).totalElements;
        if (!Number.isSafeInteger(score) || score < 0) throw new Error('Не удалось получить счётчики активности.');
        if (options.isCancelled?.()) return;
        scores[id] = score;
        options.onProgress?.(++loaded, ids.length);
      } catch (error) {
        failed = true;
        throw error;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, ids.length) }, worker));
  return scores;
}
