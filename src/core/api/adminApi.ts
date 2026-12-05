import { apiCache, CacheLoadOptions } from './apiCache';
import { request } from './client';
import {
  AdminAccountResponse,
  AdminUserProfileResponse,
  PageResponse,
  PatchAccountRequest,
  PatchAdminUserRequest,
  PatchProfileResponse,
} from './types';

export const adminApi = {
  getAccounts(
    page = 0,
    size = 50,
    options?: CacheLoadOptions<PageResponse<AdminAccountResponse>>
  ): Promise<PageResponse<AdminAccountResponse>> {
    return apiCache.load(
      `admin:accounts:${page}:${size}`,
      () =>
        request<PageResponse<AdminAccountResponse>>(
          `/api/admin/accounts?page=${page}&size=${size}`,
          { method: 'GET' }
        ),
      { ttlMs: 30_000, staleWhileRevalidateMs: 90_000, ...options }
    );
  },

  getAccountById(
    accountId: number,
    options?: CacheLoadOptions<AdminAccountResponse>
  ): Promise<AdminAccountResponse> {
    return apiCache.load(
      `admin:account:${accountId}`,
      () =>
        request<AdminAccountResponse>(`/api/admin/accounts/${accountId}`, {
          method: 'GET',
        }),
      { ttlMs: 30_000, staleWhileRevalidateMs: 90_000, ...options }
    );
  },

  async patchAccount(
    accountId: number,
    data: PatchAccountRequest
  ): Promise<AdminAccountResponse> {
    const result = await request<AdminAccountResponse>(`/api/admin/accounts/${accountId}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
    apiCache.invalidate('admin:accounts:');
    apiCache.invalidate(`admin:account:${accountId}`);
    return result;
  },

  async banAccount(accountId: number): Promise<void> {
    await request<void>(`/api/admin/accounts/${accountId}/ban`, {
      method: 'POST',
    });
    apiCache.invalidate('admin:accounts:');
    apiCache.invalidate(`admin:account:${accountId}`);
  },

  async unbanAccount(accountId: number): Promise<void> {
    await request<void>(`/api/admin/accounts/${accountId}/unban`, {
      method: 'POST',
    });
    apiCache.invalidate('admin:accounts:');
    apiCache.invalidate(`admin:account:${accountId}`);
  },

  getProfiles(
    page = 0,
    size = 50,
    options?: CacheLoadOptions<PageResponse<AdminUserProfileResponse>>
  ): Promise<PageResponse<AdminUserProfileResponse>> {
    return apiCache.load(
      `admin:profiles:${page}:${size}`,
      () =>
        request<PageResponse<AdminUserProfileResponse>>(
          `/api/admin/users?page=${page}&size=${size}`,
          { method: 'GET' }
        ),
      { ttlMs: 30_000, staleWhileRevalidateMs: 90_000, ...options }
    );
  },

  async patchProfile(
    accountId: number,
    data: PatchAdminUserRequest
  ): Promise<PatchProfileResponse> {
    const result = await request<PatchProfileResponse>(`/api/admin/users/${accountId}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
    apiCache.invalidate('admin:profiles:');
    return result;
  },
};
