import { apiCache, CacheLoadOptions } from './apiCache';
import { request } from './client';
import { UserProfile, PatchProfileRequest, PatchProfileResponse } from './types';
import { notifyUserProfileUpdated } from '../profile/profileEvents';

export const userApi = {
  getById(accountId: number, options?: CacheLoadOptions<UserProfile>): Promise<UserProfile> {
    return apiCache.load(
      `user:public:${accountId}`,
      () => request<UserProfile>(`/api/users/${accountId}`, { method: 'GET' }),
      { ttlMs: 60_000, staleWhileRevalidateMs: 180_000, ...options },
    );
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
    apiCache.invalidate('user:public:');
    apiCache.invalidate('articles:');
    notifyUserProfileUpdated();
    return result;
  },
};
