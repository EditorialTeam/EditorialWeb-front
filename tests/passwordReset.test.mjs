import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { loadTs } from './loadTs.mjs';

const { authApi } = await loadTs('../src/core/api/authApi.ts');
const { getPasswordResetAction, apiCache } = await loadTs('./fixtures/passwordResetContext.tsx');
const json = (data, status) => new Response(JSON.stringify(data), {
  status, headers: { 'Content-Type': 'application/json' },
});

beforeEach(() => {
  const storage = new Map();
  globalThis.localStorage = {
    getItem: key => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, String(value)),
    removeItem: key => storage.delete(key),
  };
  globalThis.window = new EventTarget();
  apiCache.clear();
});

test('password recovery sends normalized email to the three public endpoints and handles 204', async () => {
  localStorage.setItem('editorial_access_token', 'stale-access');
  localStorage.setItem('editorial_refresh_token', 'stale-refresh');
  const calls = [];
  globalThis.fetch = async (url, options) => {
    assert.equal(options.headers.get('Authorization'), null);
    assert.equal(options.method, 'POST');
    assert.equal(options.headers.get('Content-Type'), 'application/json');
    calls.push({ url, body: JSON.parse(options.body) });
    return new Response(null, { status: 204 });
  };
  assert.equal(await authApi.requestPasswordReset({ email: ' ALICE@Example.COM ' }), undefined);
  assert.equal(await authApi.resendPasswordReset({ email: ' ALICE@Example.COM ' }), undefined);
  assert.equal(await authApi.resetPassword({ email: ' ALICE@Example.COM ', emailCode: ' 012345 ', password: ' new password ' }), undefined);
  assert.deepEqual(calls, [
    { url: '/api/auth/forgotten-password-send', body: { email: 'alice@example.com' } },
    { url: '/api/auth/resend-password-verification', body: { email: 'alice@example.com' } },
    { url: '/api/auth/verify-password', body: { email: 'alice@example.com', emailCode: '012345', password: ' new password ' } },
  ]);
});

test('recovery works without an existing session', async () => {
  globalThis.fetch = async (url, options) => {
    assert.equal(url, '/api/auth/forgotten-password-send');
    assert.equal(options.headers.get('Authorization'), null);
    return new Response(null, { status: 204 });
  };
  await authApi.requestPasswordReset({ email: 'a@b.ru' });
});

test('an existing request or inactive account does not expire the session or attempt refresh', async () => {
  for (const status of [401, 403]) {
    localStorage.setItem('editorial_access_token', 'keep-access');
    localStorage.setItem('editorial_refresh_token', 'keep-refresh');
    let expired = false;
    window.addEventListener('editorial_auth_expired', () => { expired = true; });
    const calls = [];
    globalThis.fetch = async url => {
      calls.push(url);
      return new Response(null, { status });
    };
    await assert.rejects(authApi.requestPasswordReset({ email: 'a@b.ru' }), error =>
      error.status === status && /письмо уже отправлено или аккаунт ещё не активирован/.test(error.message));
    assert.deepEqual(calls, ['/api/auth/forgotten-password-send']);
    assert.equal(expired, false);
    assert.equal(localStorage.getItem('editorial_access_token'), 'keep-access');
    assert.equal(localStorage.getItem('editorial_refresh_token'), 'keep-refresh');
  }
});

test('verification explains wrong code, expiration, attempt limit, timeout, and invalid input', async () => {
  for (const [status, code, pattern] of [
    [400, 'INVALID_CODE', /Неверный код/],
    [403, 'CODE_EXPIRED', /Срок действия кода истёк/],
    [400, 'CODE_NOT_SENT', /10 минут/],
    [403, 'TIMED_OUT', /временно заблокировано/],
    [404, 'ACCOUNT_NOT_FOUND', /запрос смены пароля не найден/],
    [400, 'VALIDATION_ERROR', /не менее 6 символов/],
    [400, undefined, /не менее 6 символов/],
  ]) {
    globalThis.fetch = async () => json(code ? { code, message: 'Internal error' } : {}, status);
    await assert.rejects(authApi.resetPassword({ email: 'a@b.ru', emailCode: '012345', password: 'secret' }), error =>
      error.status === status && pattern.test(error.message));
  }
});

test('request and resend explain missing accounts, missing requests, mail failures, and throttling', async () => {
  for (const [method, status, code, pattern] of [
    ['requestPasswordReset', 404, 'ACCOUNT_NOT_FOUND', /Аккаунт с таким email не найден/],
    ['resendPasswordReset', 404, 'ACCOUNT_NOT_FOUND', /запросите новый код/],
    ['resendPasswordReset', 403, 'TIMED_OUT', /Между письмами должна пройти минута/],
    ['requestPasswordReset', 500, 'CODE_NOT_SENT', /Не удалось отправить письмо/],
    ['resendPasswordReset', 500, 'CODE_NOT_SENT', /Не удалось отправить письмо/],
  ]) {
    globalThis.fetch = async () => json({ code, message: 'Internal error' }, status);
    await assert.rejects(authApi[method]({ email: 'a@b.ru' }), error =>
      error.status === status && pattern.test(error.message));
  }
});

test('successful password change clears local tokens, cached user and private API data', async () => {
  localStorage.setItem('editorial_access_token', 'old-access');
  localStorage.setItem('editorial_refresh_token', 'old-refresh');
  localStorage.setItem('editorial_user', JSON.stringify({ accountId: 7, email: 'a@b.ru', role: 'USER' }));
  await apiCache.load('private-data', async () => ({ secret: 'cached' }));
  globalThis.fetch = async url => {
    assert.equal(url, '/api/auth/verify-password');
    return new Response(null, { status: 204 });
  };
  await getPasswordResetAction()({ email: 'a@b.ru', emailCode: '012345', password: 'new-password' });
  assert.equal(localStorage.getItem('editorial_access_token'), null);
  assert.equal(localStorage.getItem('editorial_refresh_token'), null);
  assert.equal(localStorage.getItem('editorial_user'), null);
  assert.equal(apiCache.get('private-data'), undefined);
});

test('failed password change keeps the current session and cached data', async () => {
  localStorage.setItem('editorial_access_token', 'keep-access');
  localStorage.setItem('editorial_refresh_token', 'keep-refresh');
  const savedUser = JSON.stringify({ accountId: 7, email: 'a@b.ru', role: 'USER' });
  localStorage.setItem('editorial_user', savedUser);
  await apiCache.load('private-data', async () => 'keep-cache');
  globalThis.fetch = async () => json({ code: 'INVALID_CODE' }, 400);
  await assert.rejects(getPasswordResetAction()({ email: 'a@b.ru', emailCode: '000000', password: 'new-password' }), /Неверный код/);
  assert.equal(localStorage.getItem('editorial_access_token'), 'keep-access');
  assert.equal(localStorage.getItem('editorial_refresh_token'), 'keep-refresh');
  assert.equal(localStorage.getItem('editorial_user'), savedUser);
  assert.equal(apiCache.get('private-data'), 'keep-cache');
});
