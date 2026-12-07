import { apiCache, CacheLoadOptions } from './apiCache';
import { request } from './client';
import { notifyUserProfileUpdated } from '../profile/profileEvents';

export interface ArticleImage { id: number; objectKey: string }
export interface UploadResult { objectKey: string }
export const fileUrl = (key: string) => `/api/files?key=${encodeURIComponent(key)}`;
export const IMAGE_ACCEPT = 'image/jpeg,image/png,image/gif,image/webp';
export function imageBody(file: File): FormData {
  if (!file.size || file.size > 10 * 1024 * 1024) throw new Error('Выберите изображение размером до 10 МиБ.');
  if (!IMAGE_ACCEPT.split(',').includes(file.type)) throw new Error('Поддерживаются JPEG, PNG, GIF и WebP.');
  const body = new FormData();
  body.append('file', file);
  return body;
}
async function uploaded(result: Promise<UploadResult>): Promise<UploadResult> {
  const data = await result;
  if (!data?.objectKey || typeof data.objectKey !== 'string') throw new Error('Сервер не вернул ключ загруженного изображения.');
  return data;
}
export const filesApi = {
  uploadAvatar: async (file: File) => {
    const res = await uploaded(request<UploadResult>('/api/users/me/avatar', { method: 'POST', body: imageBody(file) }));
    apiCache.invalidate('user:me');
    apiCache.invalidate('user:public:');
    apiCache.invalidate('articles:');
    notifyUserProfileUpdated();
    return res;
  },
  list: (articleId: number, options?: CacheLoadOptions<ArticleImage[]>) =>
    apiCache.load(
      `files:article:${articleId}`,
      () => request<ArticleImage[]>(`/api/articles/file/${articleId}`),
      { ttlMs: 60_000, staleWhileRevalidateMs: 180_000, ...options }
    ),
  upload: async (articleId: number, file: File, category: 'COVER' | 'ARTICLE_IMAGE') => {
    const res = await uploaded(request<UploadResult>(`/api/articles/file/${articleId}?category=${category}`, { method: 'POST', body: imageBody(file) }));
    apiCache.invalidate(`files:article:${articleId}`);
    if (category === 'COVER') {
      apiCache.invalidate('articles:list:');
      apiCache.invalidate('articles:page:');
      apiCache.invalidate(`articles:item:${articleId}`);
    }
    return res;
  },
  replace: async (articleId: number, imageId: number, file: File) => {
    const res = await uploaded(request<UploadResult>(`/api/articles/file/${articleId}/${imageId}`, { method: 'PUT', body: imageBody(file) }));
    apiCache.invalidate(`files:article:${articleId}`);
    apiCache.invalidate('articles:list:');
    apiCache.invalidate('articles:page:');
    apiCache.invalidate(`articles:item:${articleId}`);
    return res;
  },
  delete: async (articleId: number, imageId: number, category: 'COVER' | 'ARTICLE_IMAGE' = 'ARTICLE_IMAGE') => {
    await request<void>(`/api/articles/file/${articleId}/${imageId}?category=${category}`, { method: 'DELETE' });
    apiCache.invalidate(`files:article:${articleId}`);
    if (category === 'COVER') {
      apiCache.invalidate('articles:list:');
      apiCache.invalidate('articles:page:');
      apiCache.invalidate(`articles:item:${articleId}`);
    }
  },
  deleteCover: (articleId: number): Promise<void> => {
    // The controller requires a numeric imageId, but ignores it for COVER.
    return filesApi.delete(articleId, 0, 'COVER');
  },
};
