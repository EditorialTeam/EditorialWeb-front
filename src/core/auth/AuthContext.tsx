import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AuthUser, LoginRequest, RegisterAccountRequest } from '../api/types';
import { authApi } from '../api/authApi';
import { apiCache } from '../api/apiCache';
import { refreshSession } from '../api/client';
import { tokenStorage } from './tokenStorage';
import { extractAuthUser, isTokenExpired } from '../utils/jwt';

interface AuthContextType {
  user: AuthUser | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  canWrite: boolean;
  canModerate: boolean;
  login: (data: LoginRequest) => Promise<void>;
  register: (data: RegisterAccountRequest) => Promise<void>;
  logout: () => Promise<void>;
  syncSession: (options?: { force?: boolean }) => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);
const SYNC_THROTTLE_MS = 10_000;
const SYNC_INTERVAL_MS = 30_000;

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const userRef = useRef<AuthUser | null>(null);
  const lastSyncAtRef = useRef(0);
  const syncInFlightRef = useRef<Promise<void> | null>(null);

  useEffect(() => {
    userRef.current = user;
  }, [user]);

  const syncSession = useCallback(async (options?: { force?: boolean }) => {
    const token = tokenStorage.getAccessToken();
    if (!token && !tokenStorage.getRefreshToken()) return;
    const now = Date.now();
    if (!options?.force && now - lastSyncAtRef.current < SYNC_THROTTLE_MS) {
      return;
    }
    if (syncInFlightRef.current) {
      return syncInFlightRef.current;
    }

    const run = (async () => {
      try {
        lastSyncAtRef.current = Date.now();
        const me = await authApi.me();
        if (me.status === 'BANNED') {
          try { sessionStorage.setItem('editorial_auth_notice', 'banned'); } catch { /* ignore */ }
          tokenStorage.clear();
          apiCache.clear();
          setUser(null);
          return;
        }

        const current = userRef.current ?? tokenStorage.getUser();
        const currentToken = tokenStorage.getAccessToken();
        const tokenUser = currentToken ? extractAuthUser(currentToken, me.email) : null;
        const roleChanged = Boolean(current && current.role !== me.role);

        if (tokenUser && tokenUser.role !== me.role && tokenStorage.getRefreshToken()) {
          await refreshSession();
        }

        if (roleChanged) {
          apiCache.clear();
        }

        const nextUser: AuthUser = {
          accountId: me.accountId,
          username: me.username,
          email: me.email,
          role: me.role,
        };

        if (
          !current ||
          current.accountId !== nextUser.accountId ||
          current.username !== nextUser.username ||
          current.email !== nextUser.email ||
          current.role !== nextUser.role
        ) {
          tokenStorage.setUser(nextUser);
          setUser(nextUser);
        }
      } catch {
        // Ignore transient network or 5xx errors during background session sync.
      } finally {
        syncInFlightRef.current = null;
      }
    })();

    syncInFlightRef.current = run;
    return run;
  }, []);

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
            const mergedUser = storedUser && storedUser.accountId === parsedUser.accountId && storedUser.role === parsedUser.role
              ? { ...parsedUser, username: storedUser.username || parsedUser.username, email: storedUser.email || parsedUser.email }
              : parsedUser;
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
    // Listen for global auth expiration events from API client
    const handleAuthExpired = () => {
      apiCache.clear();
      setUser(null);
    };
    const handleAuthRefreshed = () => {
      const token = tokenStorage.getAccessToken();
      const stored = tokenStorage.getUser();
      const currentUser = token && extractAuthUser(token, stored?.email);
      if (currentUser) {
        const merged = stored && stored.accountId === currentUser.accountId
          ? { ...currentUser, username: stored.username || currentUser.username, email: stored.email || currentUser.email }
          : currentUser;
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
        setUser(null);
        return;
      }
      const parsed = extractAuthUser(token, stored?.email);
      if (parsed) {
        const merged = stored && stored.accountId === parsed.accountId
          ? { ...parsed, username: stored.username || parsed.username, email: stored.email || parsed.email }
          : parsed;
        if (userRef.current && userRef.current.role !== merged.role) {
          apiCache.clear();
        }
        setUser(merged);
      }
    };
    window.addEventListener('editorial_auth_expired', handleAuthExpired);
    window.addEventListener('editorial_auth_refreshed', handleAuthRefreshed);
    window.addEventListener('storage', handleStorage);
    return () => {
      cancelled = true;
      window.removeEventListener('editorial_auth_expired', handleAuthExpired);
      window.removeEventListener('editorial_auth_refreshed', handleAuthRefreshed);
      window.removeEventListener('storage', handleStorage);
    };
  }, [syncSession]);

  useEffect(() => {
    if (!user) return;
    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        void syncSession();
      }
    };
    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void syncSession();
      }
    }, SYNC_INTERVAL_MS);
    return () => {
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.clearInterval(intervalId);
    };
  }, [user?.accountId, syncSession]);

  const login = async (data: LoginRequest) => {
    setIsLoading(true);
    try {
      const res = await authApi.login(data);
      tokenStorage.setAccessToken(res.accessToken);
      tokenStorage.setRefreshToken(res.refreshToken);

      const parsedUser = extractAuthUser(res.accessToken, data.email);
      if (!parsedUser) throw new Error('Сервер вернул некорректный токен входа.');

      tokenStorage.setUser(parsedUser);
      apiCache.clear();
      setUser(parsedUser);
      void syncSession({ force: true });
    } finally {
      setIsLoading(false);
    }
  };

  const register = async (data: RegisterAccountRequest) => {
    setIsLoading(true);
    try {
      await authApi.register(data);
    } finally {
      setIsLoading(false);
    }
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
    tokenStorage.clear();
    apiCache.clear();
    setUser(null);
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
        login,
        register,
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
