import { apiCache, CacheLoadOptions } from './apiCache';
import { collectPages } from './pagination';
import { request } from './client';
import {
  CommentResponse,
  CreateCommentRequest,
  PageResponse,
  PatchCommentRequest,
} from './types';

function invalidateArticleComments(articleId: number): void {
  apiCache.invalidate(`comments:roots:${articleId}:`);
  apiCache.invalidate(`comments:replies:${articleId}:`);
}

export const commentsApi = {
  getAllRoots: (articleId: number): Promise<CommentResponse[]> =>
    collectPages((page) => commentsApi.getRootComments(articleId, page, 100)),
  getAllReplies: (articleId: number, parentId: number): Promise<CommentResponse[]> =>
    collectPages((page) => commentsApi.getReplies(articleId, parentId, page, 100)),

  async getReplyCount(articleId: number, parentId: number, options?: CacheLoadOptions<number>): Promise<number> {
    const { onUpdate, ...cacheOptions } = options ?? {};
    const page = await commentsApi.getReplies(articleId, parentId, 0, 1, {
      ...cacheOptions,
      onUpdate: onUpdate ? data => onUpdate(data.totalElements) : undefined,
    });
    return page.totalElements;
  },

  getRootComments(
    articleId: number,
    page = 0,
    size = 20,
    options?: CacheLoadOptions<PageResponse<CommentResponse>>
  ): Promise<PageResponse<CommentResponse>> {
    return apiCache.load(
      `comments:roots:${articleId}:${page}:${size}`,
      () =>
        request<PageResponse<CommentResponse>>(
          `/api/articles/${articleId}/comments?page=${page}&size=${size}`,
          { method: 'GET' }
        ),
      { ttlMs: 20_000, staleWhileRevalidateMs: 60_000, ...options }
    );
  },

  getReplies(
    articleId: number,
    rootCommentId: number,
    page = 0,
    size = 20,
    options?: CacheLoadOptions<PageResponse<CommentResponse>>
  ): Promise<PageResponse<CommentResponse>> {
    return apiCache.load(
      `comments:replies:${articleId}:${rootCommentId}:${page}:${size}`,
      () =>
        request<PageResponse<CommentResponse>>(
          `/api/articles/${articleId}/comments/${rootCommentId}/replies?page=${page}&size=${size}`,
          { method: 'GET' }
        ),
      { ttlMs: 20_000, staleWhileRevalidateMs: 60_000, ...options }
    );
  },

  async create(
    articleId: number,
    data: CreateCommentRequest
  ): Promise<CommentResponse> {
    const created = await request<CommentResponse>(`/api/articles/${articleId}/comments`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
    invalidateArticleComments(articleId);
    return created;
  },

  async edit(
    articleId: number,
    commentId: number,
    data: PatchCommentRequest
  ): Promise<PatchCommentRequest> {
    const updated = await request<PatchCommentRequest>(
      `/api/articles/${articleId}/comments/${commentId}`,
      {
        method: 'PATCH',
        body: JSON.stringify(data),
      }
    );
    invalidateArticleComments(articleId);
    return updated;
  },

  async delete(articleId: number, commentId: number): Promise<void> {
    await request<void>(`/api/articles/${articleId}/comments/${commentId}`, {
      method: 'DELETE',
    });
    invalidateArticleComments(articleId);
  },
};
