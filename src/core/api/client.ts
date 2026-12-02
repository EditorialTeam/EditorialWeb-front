import { tokenStorage } from '../auth/tokenStorage';
import { ApiError, RefreshResponse } from './types';

let refreshPromise: Promise<void> | null = null;

const PUBLIC_AUTH_ENDPOINTS = new Set([
  '/api/auth/login',
  '/api/auth/register',
  '/api/auth/refresh',
  '/api/auth/logout',
]);

function isPublicAuthEndpoint(endpoint: string): boolean {
  const path = endpoint.split('?')[0];
  return PUBLIC_AUTH_ENDPOINTS.has(path);
}

function formatErrorMessage(data: ApiError | undefined, status: number): string {
  const codeMessages: Record<string, string> = {
    BANNED_ACCOUNT: 'Ваш аккаунт заблокирован администратором. Вход невозможен.',
    INVALID_CREDENTIALS: 'Неверный email или пароль.',
    ACCOUNT_STILL_PENDING: 'Профиль ещё создаётся. Повторите попытку через несколько секунд.',
    ACCOUNT_NOT_FOUND: 'Учётная запись не найдена.',
    CONFLICT: 'Аккаунт с таким email или именем пользователя уже существует.',
    INVALID_ACCOUNT_STATUS: 'Операция недоступна для текущего статуса аккаунта.',
    UPLOAD_ERROR: 'Не удалось загрузить файл на сервер. Повторите попытку позже.',
    INCORRECT_ARTICLE_STATUS: 'Действие недоступно в текущем статусе статьи.',
  };

  if (data?.code === 'VALIDATION_ERROR') {
    const fieldMessages = data.errors ? Object.values(data.errors).filter(Boolean) : [];
    if (fieldMessages.length > 0) {
      return `Проверьте корректность данных: ${fieldMessages.join('; ')}`;
    }
    return 'Проверьте корректность переданных параметров.';
  }

  if (data?.code && codeMessages[data.code]) {
    return codeMessages[data.code];
  }

  const statusMessages: Record<number, string> = {
    401: 'Войдите в аккаунт, чтобы продолжить.',
    403: 'Недостаточно прав для этого действия.',
    404: 'Материал не найден.',
    409: 'Действие недоступно в текущем статусе статьи.',
    500: 'Сервер временно недоступен. Повторите попытку позже.',
    502: 'Не удалось связаться с сервером. Проверьте, запущен ли EditorialWeb.',
    503: 'Сервис временно недоступен. Повторите попытку позже.',
  };

  return data?.message || statusMessages[status] || 'Ошибка запроса';
}

async function isNonAuthSessionError(response: Response): Promise<boolean> {
  try {
    const data = (await response.clone().json()) as Partial<ApiError> | undefined;
    return data?.code === 'ACCOUNT_STILL_PENDING';
  } catch {
    return false;
  }
}

async function responseError(response: Response): Promise<Error> {
  let data: ApiError | undefined;
  try { data = await response.json(); } catch { /* Security errors may have no JSON body. */ }
  return Object.assign(new Error(formatErrorMessage(data, response.status)), {
    status: response.status, code: data?.code, errors: data?.errors,
  });
}

export async function refreshSession(): Promise<void> {
  if (!refreshPromise) {
    refreshPromise = (async () => {
      const refreshToken = tokenStorage.getRefreshToken();
      if (!refreshToken) throw new Error('Сессия истекла. Войдите снова.');
      const response = await fetch('/api/auth/refresh', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken }),
      });
      if (!response.ok) throw await responseError(response);
      const data: RefreshResponse = await response.json();
      tokenStorage.setAccessToken(data.accessToken);
      tokenStorage.setRefreshToken(data.refreshToken);
      window.dispatchEvent(new CustomEvent('editorial_auth_refreshed'));
    })().catch((error) => {
      if ((error as { code?: string }).code === 'BANNED_ACCOUNT') {
        try { sessionStorage.setItem('editorial_auth_notice', 'banned'); } catch { /* ignore */ }
      }
      // A temporary server/network failure does not invalidate the refresh token.
      if (error.status === 401 || error.status === 403 || !tokenStorage.getRefreshToken()) {
        tokenStorage.clear();
        window.dispatchEvent(new CustomEvent('editorial_auth_expired'));
      }
      throw error;
    }).finally(() => { refreshPromise = null; });
  }
  return refreshPromise;
}

export async function request<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const isPublicAuth = isPublicAuthEndpoint(endpoint);
  const send = () => {
    const headers = new Headers(options.headers);
    if (options.body && !(options.body instanceof FormData)) headers.set('Content-Type', 'application/json');
    const accessToken = tokenStorage.getAccessToken();
    if (accessToken && !isPublicAuth) {
      headers.set('Authorization', `Bearer ${accessToken}`);
    }
    return fetch(endpoint, { ...options, headers });
  };

  let response: Response;
  try {
    const originalToken = tokenStorage.getAccessToken();
    response = await send();
    if (response.status === 401 && !isPublicAuth && !(await isNonAuthSessionError(response))) {
      if (tokenStorage.getAccessToken() === originalToken) await refreshSession();
      response = await send();
      if (response.status === 401 && !(await isNonAuthSessionError(response))) {
        tokenStorage.clear();
        window.dispatchEvent(new CustomEvent('editorial_auth_expired'));
      }
    }
  } catch (error) {
    if (error instanceof TypeError) {
      throw new Error('Не удалось связаться с сервером. Проверьте, запущен ли EditorialWeb.');
    }
    throw error;
  }
  if (!response.ok) throw await responseError(response);
  if (response.status === 204) return undefined as T;
  const text = await response.text();
  return (text ? JSON.parse(text) : undefined) as T;
}
