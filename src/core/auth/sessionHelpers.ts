import { AuthUser } from '../api/types';

export const AUTH_NOTICE_STORAGE_KEY = 'editorial_auth_notice';
export const AUTH_EXPIRED_EVENT = 'editorial_auth_expired';
export const AUTH_REFRESHED_EVENT = 'editorial_auth_refreshed';

export type AuthNotice = 'banned' | null;

export interface AuthExpiredEventDetail {
  reason?: 'banned' | 'expired';
}

export function mergeAuthUser(
  parsedUser: AuthUser,
  storedUser?: Partial<AuthUser> | null,
  profileUsername?: string | null
): AuthUser {
  const sameAccount =
    storedUser != null &&
    typeof storedUser.accountId === 'number' &&
    storedUser.accountId > 0 &&
    storedUser.accountId === parsedUser.accountId;

  const normalizedProfileUsername = profileUsername?.trim() || '';
  const normalizedStoredUsername = sameAccount ? storedUser.username?.trim() || '' : '';
  const normalizedStoredEmail = sameAccount ? storedUser.email?.trim() || '' : '';

  return {
    accountId: parsedUser.accountId || (sameAccount ? storedUser.accountId! : 0),
    username: normalizedProfileUsername || normalizedStoredUsername || parsedUser.username,
    email: parsedUser.email || normalizedStoredEmail,
    role: parsedUser.role,
  };
}

export function hasAuthUserChanged(current: AuthUser | null, next: AuthUser): boolean {
  if (!current) return true;
  return (
    current.accountId !== next.accountId ||
    current.username !== next.username ||
    current.email !== next.email ||
    current.role !== next.role
  );
}
