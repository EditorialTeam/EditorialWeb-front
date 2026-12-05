import {
  AUTH_EXPIRED_EVENT,
  AUTH_NOTICE_STORAGE_KEY,
  AUTH_REFRESHED_EVENT,
} from '../auth/sessionHelpers';
import { tokenStorage } from '../auth/tokenStorage';
import { parseJwtPayload } from '../utils/jwt';
import { ApiError, AuthMeResponse, RefreshResponse } from './types';

let refreshPromise: Promise<void> | null = null;
let verifyPromise: Promise<AuthMeResponse | null> | null = null;
let lastVerifiedAt = 0;
let lastVerifiedMe: AuthMeResponse | null = null;

const MUTATION_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

const PUBLIC_AUTH_ENDPOINTS = new Set([
  '/api/auth/login',
  '/api/auth/register',
  '/api/auth/verify',
  '/api/auth/resend',
  '/api/auth/forgotten-password-send',
  '/api/auth/resend-password-verification',
  '/api/auth/verify-password',
  '/api/auth/refresh',
  '/api/auth/logout',
]);

function isPublicAuthEndpoint(endpoint: string): boolean {
  const path = endpoint.split('?')[0];
  return PUBLIC_AUTH_ENDPOINTS.has(path);
}

function isAuthEndpoint(endpoint: string): boolean {
  const path = endpoint.split('?')[0];
  return path.startsWith('/api/auth/');
}

function isMutationMethod(method?: string): boolean {
  return MUTATION_METHODS.has((method || 'GET').toUpperCase());
}

export function markSessionVerified(me?: AuthMeResponse): void {
  lastVerifiedAt = Date.now();
  if (me) {
    lastVerifiedMe = me;
  }
}

export function resetSessionVerification(): void {
  lastVerifiedAt = 0;
  lastVerifiedMe = null;
}

export function terminateBannedSession(): Error & { status: number; code: string } {
  try {
    sessionStorage.setItem(AUTH_NOTICE_STORAGE_KEY, 'banned');
  } catch {
    /* ignore */
  }
  tokenStorage.clear();
  resetSessionVerification();
  window.dispatchEvent(
    new CustomEvent(AUTH_EXPIRED_EVENT, { detail: { reason: 'banned' } })
  );
  return Object.assign(
    new Error('Ваш аккаунт заблокирован администратором. Вход невозможен.'),
    { status: 403, code: 'BANNED_ACCOUNT' }
  );
}

function formatErrorMessage(data: ApiError | undefined, status: number, endpoint: string): string {
  const path = endpoint.split('?')[0];
  const isPasswordReset = path === '/api/auth/forgotten-password-send' ||
    path === '/api/auth/resend-password-verification' || path === '/api/auth/verify-password';
  if (isPasswordReset) {
    if ((status === 401 || status === 403) && !data?.code) {
      return path === '/api/auth/forgotten-password-send'
        ? 'Не удалось запросить код. Возможно, письмо уже отправлено или аккаунт ещё не активирован. Если код уже есть, нажмите «У меня уже есть код».'
        : 'Смена пароля доступна только для активного аккаунта. Проверьте email и подтвердите регистрацию.';
    }
    if (data?.code === 'ACCOUNT_NOT_FOUND') {
      return path === '/api/auth/forgotten-password-send'
        ? 'Аккаунт с таким email не найден. Проверьте адрес.'
        : 'Аккаунт или запрос смены пароля не найден. Вернитесь к email и запросите новый код.';
    }
    if (path === '/api/auth/verify-password' && data?.code === 'CODE_EXPIRED') {
      return 'Срок действия кода истёк. Нажмите «Отправить код повторно» и используйте новое письмо.';
    }
    if (path === '/api/auth/verify-password' && status === 400 && (!data?.code || data.code === 'VALIDATION_ERROR')) {
      return 'Проверьте email, шестизначный код и новый пароль: он должен содержать не менее 6 символов.';
    }
  }
  if (path === '/api/auth/login' && (
    data?.code === 'INVALID_CREDENTIALS' || data?.code === 'ACCOUNT_NOT_FOUND' ||
    (status === 401 && !data?.code)
  )) {
    return 'Неверный email или пароль. Проверьте данные и попробуйте ещё раз.';
  }
  if (data?.code === 'TIMED_OUT') {
    return path === '/api/auth/register'
      ? 'Повторная регистрация доступна через 20 минут после последней отправки кода. Если вы уже регистрировались, войдите и откройте окно подтверждения почты.'
      : path === '/api/auth/resend' || path === '/api/auth/resend-password-verification'
        ? 'Пока нельзя отправить новый код. Между письмами должна пройти минута, а после исчерпания попыток — 10 минут. Попробуйте позже.'
        : 'Подтверждение временно заблокировано. Подождите до 10 минут и попробуйте ещё раз.';
  }
  if (data?.code === 'CONFLICT' && (path === '/api/auth/verify' || path === '/api/auth/resend')) {
    return 'Подтверждение почты для этого аккаунта уже завершено. Закройте окно и попробуйте войти. Создание профиля может занять несколько секунд.';
  }
  const codeMessages: Record<string, string> = {
    BANNED_ACCOUNT: 'Ваш аккаунт заблокирован администратором. Вход невозможен.',
    INVALID_CREDENTIALS: 'Неверный email или пароль.',
    ACCOUNT_STILL_PENDING: 'Аккаунт ещё не активирован: подтвердите email по коду из письма или подождите несколько секунд, пока создаётся профиль.',
    ACCOUNT_NOT_FOUND: 'Учётная запись не найдена.',
    USER_NOT_FOUND: 'Профиль пользователя не найден.',
    CONFLICT: 'Аккаунт с таким email или именем пользователя уже существует.',
    INVALID_ACCOUNT_STATUS: 'Операция недоступна для текущего статуса аккаунта.',
    INVALID_CODE: 'Неверный код подтверждения. Проверьте цифры и попробуйте ещё раз.',
    CODE_EXPIRED: 'Срок действия кода истёк. Нажмите «Отправить код повторно» и введите новый код из письма.',
    INVALID_REFRESH_TOKEN: 'Сессия истекла. Войдите в аккаунт снова.',
    UPLOAD_ERROR: 'Не удалось загрузить файл на сервер. Повторите попытку позже.',
    INCORRECT_ARTICLE_STATUS: 'Действие недоступно в текущем статусе статьи.',
  };

  if (data?.code === 'CODE_NOT_SENT') {
    return status >= 500
      ? 'Не удалось отправить письмо с кодом подтверждения. Попробуйте позже.'
      : 'Превышено количество попыток ввода кода. Подтверждение и отправка писем заблокированы на 10 минут.';
  }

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
    400: 'Проверьте введённые данные и попробуйте ещё раз.',
    401: 'Войдите в аккаунт, чтобы продолжить.',
    403: 'Недостаточно прав для этого действия.',
    404: 'Материал не найден.',
    409: 'Действие недоступно в текущем статусе статьи.',
    429: 'Слишком много запросов. Подождите немного и попробуйте ещё раз.',
    500: 'Сервер временно недоступен. Повторите попытку позже.',
    502: 'Не удалось связаться с сервером. Проверьте, запущен ли EditorialWeb.',
    503: 'Сервис временно недоступен. Повторите попытку позже.',
  };

  return statusMessages[status] || 'Не удалось выполнить запрос. Повторите попытку позже.';
}

async function isNonAuthSessionError(response: Response): Promise<boolean> {
  try {
    const data = (await response.clone().json()) as Partial<ApiError> | undefined;
    return data?.code === 'ACCOUNT_STILL_PENDING';
  } catch {
    return false;
  }
}

async function responseError(response: Response, endpoint: string): Promise<Error> {
  let data: ApiError | undefined;
  try { data = await response.json(); } catch { /* Security errors may have no JSON body. */ }
  return Object.assign(new Error(formatErrorMessage(data, response.status, endpoint)), {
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
      if (!response.ok) throw await responseError(response, '/api/auth/refresh');
      const data: RefreshResponse = await response.json();
      tokenStorage.setAccessToken(data.accessToken);
      tokenStorage.setRefreshToken(data.refreshToken);
      const payload = parseJwtPayload(data.accessToken);
      markSessionVerified(
        payload?.role ? { role: payload.role, status: 'ACTIVE' } : undefined
      );
      window.dispatchEvent(new CustomEvent(AUTH_REFRESHED_EVENT));
    })().catch((error) => {
      const isBanned = (error as { code?: string }).code === 'BANNED_ACCOUNT';
      if (isBanned) {
        try { sessionStorage.setItem(AUTH_NOTICE_STORAGE_KEY, 'banned'); } catch { /* ignore */ }
      }
      // A temporary server/network failure does not invalidate the refresh token.
      if (error.status === 401 || error.status === 403 || !tokenStorage.getRefreshToken()) {
        tokenStorage.clear();
        resetSessionVerification();
        window.dispatchEvent(
          new CustomEvent(AUTH_EXPIRED_EVENT, {
            detail: { reason: isBanned ? 'banned' : 'expired' },
          })
        );
      }
      throw error;
    }).finally(() => { refreshPromise = null; });
  }
  return refreshPromise;
}

export async function verifySession(options?: { maxAgeMs?: number }): Promise<AuthMeResponse | null> {
  const accessToken = tokenStorage.getAccessToken();
  const refreshToken = tokenStorage.getRefreshToken();
  if (!accessToken && !refreshToken) return null;

  const maxAgeMs = options?.maxAgeMs ?? 0;
  if (
    maxAgeMs > 0 &&
    lastVerifiedMe &&
    lastVerifiedAt > 0 &&
    Date.now() - lastVerifiedAt < maxAgeMs
  ) {
    return lastVerifiedMe;
  }

  if (!verifyPromise) {
    verifyPromise = (async () => {
      const me = await request<AuthMeResponse>('/api/auth/me', { method: 'GET' });
      if (me.status === 'BANNED') {
        throw terminateBannedSession();
      }

      const currentToken = tokenStorage.getAccessToken();
      const payload = currentToken ? parseJwtPayload(currentToken) : null;
      if (payload?.role && payload.role !== me.role && tokenStorage.getRefreshToken()) {
        await refreshSession();
      }

      markSessionVerified(me);
      return me;
    })().finally(() => {
      verifyPromise = null;
    });
  }

  return verifyPromise;
}

export async function request<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const isPublicAuth = isPublicAuthEndpoint(endpoint);
  if (
    !isAuthEndpoint(endpoint) &&
    isMutationMethod(options.method) &&
    tokenStorage.getAccessToken()
  ) {
    await verifySession({ maxAgeMs: 0 });
  }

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
        resetSessionVerification();
        window.dispatchEvent(new CustomEvent(AUTH_EXPIRED_EVENT, { detail: { reason: 'expired' } }));
      }
    }
  } catch (error) {
    if (error instanceof TypeError) {
      throw new Error('Не удалось связаться с сервером. Проверьте, запущен ли EditorialWeb.');
    }
    throw error;
  }
  if (!response.ok) {
    const err = await responseError(response, endpoint);
    if (!isPublicAuth && (err as { code?: string }).code === 'BANNED_ACCOUNT') {
      throw terminateBannedSession();
    }
    throw err;
  }
  if (response.status === 204) return undefined as T;
  const text = await response.text();
  return (text ? JSON.parse(text) : undefined) as T;
}
