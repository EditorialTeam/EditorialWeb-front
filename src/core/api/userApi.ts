import { apiCache, CacheLoadOptions } from './apiCache';
import { request } from './client';
import { UserProfile, PatchProfileRequest, PatchProfileResponse } from './types';

export const userApi = {
  getById(accountId: number): Promise<UserProfile> {
    return request<UserProfile>(`/api/users/${accountId}`, { method: 'GET' });
  },

  getMe(options?: CacheLoadOptions<UserProfile>): Promise<UserProfile> {
    return apiCache.load(
      'user:me',
      () =>
        request<UserProfile>('/api/users/me', {
          method: 'GET',
        }),
      { ttlMs: 60_000, staleWhileRevalidateMs: 180_000, ...options }
    );
  },

  async updateMe(data: PatchProfileRequest): Promise<PatchProfileResponse> {
    const result = await request<PatchProfileResponse>('/api/users/me', {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
    apiCache.invalidate('user:me');
    apiCache.invalidate('articles:');
    return result;
  },
};
