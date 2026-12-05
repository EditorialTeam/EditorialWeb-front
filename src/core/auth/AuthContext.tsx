import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AuthUser, LoginRequest, PasswordResetRequest, RegisterAccountRequest } from '../api/types';
import { authApi } from '../api/authApi';
import { apiCache } from '../api/apiCache';
import { userApi } from '../api/userApi';
import {
  markSessionVerified,
  refreshSession,
  resetSessionVerification,
  verifySession,
} from '../api/client';
import { tokenStorage } from './tokenStorage';
import { extractAuthUser, isTokenExpired } from '../utils/jwt';
import {
  AUTH_EXPIRED_EVENT,
  AUTH_NOTICE_STORAGE_KEY,
  AUTH_REFRESHED_EVENT,
  AuthExpiredEventDetail,
  AuthNotice,
  hasAuthUserChanged,
  mergeAuthUser,
} from './sessionHelpers';

interface SyncSessionOptions {
  force?: boolean;
  maxAgeMs?: number;
}

interface AuthContextType {
  user: AuthUser | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  canWrite: boolean;
  canModerate: boolean;
  authNotice: AuthNotice;
  clearAuthNotice: () => void;
  login: (data: LoginRequest) => Promise<void>;
  register: (data: RegisterAccountRequest) => Promise<void>;
  resetPassword: (data: PasswordResetRequest) => Promise<void>;
  logout: () => Promise<void>;
  syncSession: (options?: SyncSessionOptions) => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

function readInitialAuthNotice(): AuthNotice {
  try {
    return sessionStorage.getItem(AUTH_NOTICE_STORAGE_KEY) === 'banned' ? 'banned' : null;
  } catch {
    return null;
  }
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [authNotice, setAuthNotice] = useState<AuthNotice>(readInitialAuthNotice);
  const userRef = useRef<AuthUser | null>(null);
  const syncInFlightRef = useRef<Promise<void> | null>(null);
  const hydratedAccountIdRef = useRef<number | null>(null);

  useEffect(() => {
    userRef.current = user;
  }, [user]);

  const clearAuthNotice = useCallback(() => {
    setAuthNotice(null);
    try {
      sessionStorage.removeItem(AUTH_NOTICE_STORAGE_KEY);
    } catch {
      /* ignore */
    }
  }, []);

  const hydrateProfileUsername = useCallback(async (accountId: number) => {
    if (!accountId || hydratedAccountIdRef.current === accountId) return;
    hydratedAccountIdRef.current = accountId;
    try {
      const profile = await userApi.getMe();
      const token = tokenStorage.getAccessToken();
      if (!token) return;
      const current = userRef.current ?? tokenStorage.getUser();
      if (!current || current.accountId !== accountId) return;
      const nextUser = mergeAuthUser(current, current, profile.username);
      if (hasAuthUserChanged(current, nextUser)) {
        tokenStorage.setUser(nextUser);
        setUser(nextUser);
      }
    } catch {
      if (hydratedAccountIdRef.current === accountId) {
        hydratedAccountIdRef.current = null;
      }
    }
  }, []);

  const syncSession = useCallback(
    async (options?: SyncSessionOptions) => {
      const token = tokenStorage.getAccessToken();
      if (!token && !tokenStorage.getRefreshToken()) return;
      if (syncInFlightRef.current) {
        return syncInFlightRef.current;
      }

      const maxAgeMs = options?.force ? 0 : (options?.maxAgeMs ?? 5_000);

      const run = (async () => {
        try {
          const me = await verifySession({ maxAgeMs });
          if (!me) return;

          const current = userRef.current ?? tokenStorage.getUser();
          const refreshedToken = tokenStorage.getAccessToken();
          if (!refreshedToken) return;

          const parsed = extractAuthUser(refreshedToken, current?.email);
          const baseUser = parsed ? { ...parsed, role: me.role } : current ? { ...current, role: me.role } : null;
          if (!baseUser) return;

          if (current && current.role !== me.role) {
            apiCache.clear();
          }

          const nextUser = mergeAuthUser(baseUser, current);
          if (hasAuthUserChanged(current, nextUser)) {
            tokenStorage.setUser(nextUser);
            setUser(nextUser);
          }

          if (nextUser.accountId && hydratedAccountIdRef.current !== nextUser.accountId) {
            void hydrateProfileUsername(nextUser.accountId);
          }
        } catch (error) {
          if ((error as { code?: string }).code === 'BANNED_ACCOUNT') {
            apiCache.clear();
            hydratedAccountIdRef.current = null;
            setAuthNotice('banned');
            setUser(null);
          }
          // Ignore transient network or 5xx errors during background session sync.
        } finally {
          syncInFlightRef.current = null;
        }
      })();

      syncInFlightRef.current = run;
      return run;
    },
    [hydrateProfileUsername]
  );

  useEffect(() => {
    let cancelled = false;
    const initialize = async () => {
      tokenStorage.clearLegacyDemoSession();
      const storedUser = tokenStorage.getUser();
      try {
        let accessToken = tokenStorage.getAccessToken();
        if ((!accessToken || isTokenExpired(accessToken)) && tokenStorage.getRefreshToken()) {
          await refreshSession();
          accessToken = tokenStorage.getAccessToken();
        }
        if (accessToken && !isTokenExpired(accessToken)) {
          const parsedUser = extractAuthUser(accessToken, storedUser?.email);
          if (parsedUser && !cancelled) {
            const mergedUser = mergeAuthUser(parsedUser, storedUser);
            tokenStorage.setUser(mergedUser);
            setUser(mergedUser);
            void syncSession({ force: true });
          }
        } else if (!tokenStorage.getRefreshToken()) {
          tokenStorage.clear();
        }
      } catch {
        // The request client handles expired sessions. Keep the login form usable.
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };
    initialize();

    const handleAuthExpired = (event: Event) => {
      const detail = (event as CustomEvent<AuthExpiredEventDetail>).detail;
      let isBanned = detail?.reason === 'banned';
      if (!isBanned) {
        try {
          isBanned = sessionStorage.getItem(AUTH_NOTICE_STORAGE_KEY) === 'banned';
        } catch {
          /* ignore */
        }
      }
      apiCache.clear();
      hydratedAccountIdRef.current = null;
      if (isBanned) {
        setAuthNotice('banned');
      }
      setUser(null);
    };

    const handleAuthRefreshed = () => {
      const token = tokenStorage.getAccessToken();
      const stored = tokenStorage.getUser();
      const currentUser = token ? extractAuthUser(token, stored?.email) : null;
      if (currentUser) {
        const merged = mergeAuthUser(currentUser, stored);
        tokenStorage.setUser(merged);
        setUser(merged);
      }
    };

    const handleStorage = (event: StorageEvent) => {
      if (event.key !== 'editorial_access_token' && event.key !== 'editorial_user') return;
      const token = tokenStorage.getAccessToken();
      const stored = tokenStorage.getUser();
      if (!token) {
        apiCache.clear();
        resetSessionVerification();
        hydratedAccountIdRef.current = null;
        setUser(null);
        return;
      }
      const parsed = extractAuthUser(token, stored?.email);
      if (parsed) {
        const merged = mergeAuthUser(parsed, stored);
        if (userRef.current && userRef.current.role !== merged.role) {
          apiCache.clear();
        }
        setUser(merged);
      }
    };

    window.addEventListener(AUTH_EXPIRED_EVENT, handleAuthExpired);
    window.addEventListener(AUTH_REFRESHED_EVENT, handleAuthRefreshed);
    window.addEventListener('storage', handleStorage);
    return () => {
      cancelled = true;
      window.removeEventListener(AUTH_EXPIRED_EVENT, handleAuthExpired);
      window.removeEventListener(AUTH_REFRESHED_EVENT, handleAuthRefreshed);
      window.removeEventListener('storage', handleStorage);
    };
  }, [syncSession]);

  useEffect(() => {
    if (!user) return;
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        resetSessionVerification();
      } else if (document.visibilityState === 'visible') {
        void syncSession({ maxAgeMs: 3_000 });
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [user?.accountId, syncSession]);

  const login = async (data: LoginRequest) => {
    const res = await authApi.login(data);
    tokenStorage.setAccessToken(res.accessToken);
    tokenStorage.setRefreshToken(res.refreshToken);

    const parsedUser = extractAuthUser(res.accessToken, data.email);
    if (!parsedUser) throw new Error('Сервер вернул некорректный токен входа.');

    clearAuthNotice();
    tokenStorage.setUser(parsedUser);
    apiCache.clear();
    hydratedAccountIdRef.current = null;
    markSessionVerified({ role: parsedUser.role, status: 'ACTIVE' });
    setUser(parsedUser);
    if (parsedUser.accountId) {
      void hydrateProfileUsername(parsedUser.accountId);
    }
  };

  const register = async (data: RegisterAccountRequest) => {
    await authApi.register(data);
  };

  const clearLocalSession = () => {
    clearAuthNotice();
    resetSessionVerification();
    hydratedAccountIdRef.current = null;
    tokenStorage.clear();
    apiCache.clear();
    setUser(null);
  };

  const resetPassword = async (data: PasswordResetRequest) => {
    await authApi.resetPassword(data);
    // The backend has revoked all refresh tokens. Require a new login here too.
    clearLocalSession();
  };

  const logout = async () => {
    const refreshToken = tokenStorage.getRefreshToken();
    if (refreshToken) {
      try {
        await authApi.logout({ refreshToken });
      } catch (e) {
        console.warn('Logout request failed:', e);
      }
    }
    clearLocalSession();
  };

  const canWrite = Boolean(
    user && (user.role === 'AUTHOR' || user.role === 'EDITOR' || user.role === 'ADMIN')
  );
  const canModerate = Boolean(
    user && (user.role === 'EDITOR' || user.role === 'ADMIN')
  );

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthenticated: Boolean(user),
        isLoading,
        canWrite,
        canModerate,
        authNotice,
        clearAuthNotice,
        login,
        register,
        resetPassword,
        logout,
        syncSession,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
