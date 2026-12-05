import { apiCache, CacheLoadOptions } from './apiCache';
import { request } from './client';
import {
  CreateReactionRequest,
  CreateReactionResponse,
  GetReactionsResponse,
  ReactionType,
} from './types';

export const reactionsApi = {
  getReactions(
    articleId: number,
    options?: CacheLoadOptions<GetReactionsResponse>
  ): Promise<GetReactionsResponse> {
    return apiCache.load(
      `reactions:${articleId}`,
      () =>
        request<GetReactionsResponse>(`/api/articles/${articleId}/reactions`, {
          method: 'GET',
        }),
      { ttlMs: 30_000, staleWhileRevalidateMs: 90_000, ...options }
    );
  },

  async putReaction(
    articleId: number,
    reactionType: ReactionType
  ): Promise<CreateReactionResponse> {
    const data: CreateReactionRequest = { reactionType };
    const result = await request<CreateReactionResponse>(
      `/api/articles/${articleId}/reactions`,
      {
        method: 'PUT',
        body: JSON.stringify(data),
      }
    );
    apiCache.invalidate(`reactions:${articleId}`);
    return result;
  },

  async deleteReaction(articleId: number): Promise<void> {
    await request<void>(`/api/articles/${articleId}/reactions`, {
      method: 'DELETE',
    });
    apiCache.invalidate(`reactions:${articleId}`);
  },
};
