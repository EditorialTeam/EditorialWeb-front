import { apiCache, CacheLoadOptions } from './apiCache';
import { request } from './client';
import { tokenStorage } from '../auth/tokenStorage';
import { parseArticle, parseArticlePage } from './articleList';
import {
  ArticleResponse,
  ArticleScope,
  ArticleStatus,
  CreateArticleRequest,
  PageResponse,
  PatchArticleRequest,
  UpdateArticleRequest,
} from './types';

function scopeEndpoint(scope: ArticleScope): string {
  return scope === 'my'
    ? '/api/articles/my'
    : scope === 'review'
      ? '/api/editor/articles'
      : '/api/articles';
}

function buildArticlesQuery(
  scope: ArticleScope,
  page: number,
  size: number,
  authorAccountId?: number
): string {
  const params = new URLSearchParams({ page: String(page), size: String(size) });
  if (scope === 'published') params.set('status', 'PUBLISHED');
  if (scope === 'published' && authorAccountId !== undefined) {
    params.set('authorAccountId', String(authorAccountId));
  }
  return `${scopeEndpoint(scope)}?${params}`;
}

function invalidateArticleCaches(id?: number): void {
  apiCache.invalidate('articles:list:');
  apiCache.invalidate('articles:page:');
  if (id !== undefined) {
    apiCache.invalidate(`articles:item:${id}`);
  }
}

export const articlesApi = {
  getPage(
    scope: ArticleScope = 'published',
    page = 0,
    size = 20,
    authorAccountId?: number,
    options?: CacheLoadOptions<PageResponse<ArticleResponse>>
  ): Promise<PageResponse<ArticleResponse>> {
    const key = `articles:page:${scope}:${authorAccountId ?? 'all'}:${page}:${size}`;
    return apiCache.load(
      key,
      async () => parseArticlePage(await request<unknown>(buildArticlesQuery(scope, page, size, authorAccountId))),
      { ttlMs: 30_000, staleWhileRevalidateMs: 120_000, ...options }
    );
  },

  getAdminPage(
    page = 0,
    size = 20,
    status?: ArticleStatus,
    options?: CacheLoadOptions<PageResponse<ArticleResponse>>
  ): Promise<PageResponse<ArticleResponse>> {
    const params = new URLSearchParams({ page: String(page), size: String(size) });
    if (status) params.set('status', status);
    const key = `articles:page:admin:${status ?? 'ALL'}:${page}:${size}`;
    return apiCache.load(
      key,
      async () => parseArticlePage(await request<unknown>(`/api/articles?${params}`)),
      { ttlMs: 30_000, staleWhileRevalidateMs: 120_000, ...options }
    );
  },

  getAll(
    scope: ArticleScope = 'published',
    authorAccountId?: number,
    options?: CacheLoadOptions<ArticleResponse[]>
  ): Promise<ArticleResponse[]> {
    const key = `articles:list:${scope}:${authorAccountId ?? 'all'}`;
    return apiCache.load(
      key,
      async () => {
        const firstPage = parseArticlePage(
          await request<unknown>(buildArticlesQuery(scope, 0, 100, authorAccountId))
        );
        if (firstPage.totalPages <= 1) {
          return firstPage.content;
        }
        const remainingPages = await Promise.all(
          Array.from({ length: firstPage.totalPages - 1 }, (_, index) =>
            request<unknown>(buildArticlesQuery(scope, index + 1, 100, authorAccountId)).then(
              parseArticlePage
            )
          )
        );
        return [firstPage.content, ...remainingPages.map((p) => p.content)].flat();
      },
      { ttlMs: 30_000, staleWhileRevalidateMs: 120_000, ...options }
    );
  },

  getMy(options?: CacheLoadOptions<ArticleResponse[]>): Promise<ArticleResponse[]> {
    return this.getAll('my', undefined, options);
  },

  getById(id: number, options?: CacheLoadOptions<ArticleResponse>): Promise<ArticleResponse> {
    const key = `articles:item:${id}`;
    return apiCache.load(
      key,
      async () => {
        try {
          return parseArticle(await request<unknown>(`/api/articles/${id}`));
        } catch (error) {
          // The backend allows /my to return an editor's own draft even when
          // the separate GET-by-ID visibility rule denies it.
          if ((error as { status?: number }).status === 403 && tokenStorage.getAccessToken()) {
            const ownArticle = (await articlesApi.getAll('my')).find((article) => article.id === id);
            if (ownArticle) return ownArticle;
          }
          throw error;
        }
      },
      { ttlMs: 60_000, staleWhileRevalidateMs: 180_000, ...options }
    );
  },

  async create(data: CreateArticleRequest): Promise<ArticleResponse> {
    const created = parseArticle(
      await request<unknown>('/api/articles', {
        method: 'POST',
        body: JSON.stringify(data),
      })
    );
    invalidateArticleCaches();
    return created;
  },

  async update(id: number, data: UpdateArticleRequest): Promise<ArticleResponse> {
    const updated = parseArticle(
      await request<unknown>(`/api/articles/${id}`, {
        method: 'PUT',
        body: JSON.stringify(data),
      })
    );
    invalidateArticleCaches(id);
    return updated;
  },

  async patch(id: number, data: PatchArticleRequest): Promise<ArticleResponse> {
    const updated = parseArticle(
      await request<unknown>(`/api/articles/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(data),
      })
    );
    invalidateArticleCaches(id);
    return updated;
  },

  async delete(id: number): Promise<void> {
    await request<void>(`/api/articles/${id}`, {
      method: 'DELETE',
    });
    invalidateArticleCaches(id);
  },

  async transition(
    id: number,
    action: 'submit' | 'archive' | 'withdraw-from-review'
  ): Promise<void> {
    await request<void>(`/api/articles/${id}/${action}`, { method: 'POST' });
    invalidateArticleCaches(id);
  },

  async moderate(
    id: number,
    decision: 'APPROVED' | 'REJECTED',
    rejectionReason?: string
  ): Promise<void> {
    await request<void>(`/api/editor/articles/${id}/moderate?decision=${decision}`, {
      method: 'POST',
      body: JSON.stringify({ rejectionReason }),
    });
    invalidateArticleCaches(id);
  },

  submitForReview(id: number): Promise<void> {
    return this.transition(id, 'submit');
  },

  withdrawFromReview(id: number): Promise<void> {
    return this.transition(id, 'withdraw-from-review');
  },

  archive(id: number): Promise<void> {
    return this.transition(id, 'archive');
  },
};
