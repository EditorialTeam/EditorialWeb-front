import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { loadTs } from './loadTs.mjs';

const { authApi } = await loadTs('../src/core/api/authApi.ts');
const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

beforeEach(() => {
  const storage = new Map();
  globalThis.localStorage = {
    getItem: (key) => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, String(value)),
    removeItem: (key) => storage.delete(key),
  };
  globalThis.window = new EventTarget();
});

test('register sends trimmed fields with required displayName and handles empty 200 response', async () => {
  let captured;
  globalThis.fetch = async (url, options) => {
    captured = { url, method: options.method, body: JSON.parse(options.body) };
    return new Response(null, { status: 200 });
  };

  const result = await authApi.register({
    username: ' alice ',
    displayName: ' Alice Smith ',
    email: ' ALICE@Example.COM ',
    password: 'secret123',
  });

  assert.equal(result, undefined);
  assert.equal(captured.url, '/api/auth/register');
  assert.equal(captured.method, 'POST');
  assert.deepEqual(captured.body, {
    username: 'alice',
    displayName: 'Alice Smith',
    email: 'alice@example.com',
    password: 'secret123',
  });
});

test('verifyEmail sends normalized email and code without Authorization header and handles 201', async () => {
  localStorage.setItem('editorial_access_token', 'stale-token');
  localStorage.setItem('editorial_refresh_token', 'stale-refresh');

  let captured;
  globalThis.fetch = async (url, options) => {
    captured = {
      url,
      method: options.method,
      authHeader: options.headers.get('Authorization'),
      body: JSON.parse(options.body),
    };
    return new Response(null, { status: 201 });
  };

  const result = await authApi.verifyEmail({
    email: ' User@Example.COM ',
    emailCode: ' 012345 ',
  });

  assert.equal(result, undefined);
  assert.equal(captured.url, '/api/auth/verify');
  assert.equal(captured.method, 'POST');
  assert.equal(captured.authHeader, null);
  assert.deepEqual(captured.body, {
    email: 'user@example.com',
    emailCode: '012345',
  });
});

test('verifyEmail maps INVALID_CODE, CODE_NOT_SENT (400 vs 500), and ACCOUNT_NOT_FOUND cleanly', async () => {
  globalThis.fetch = async () => json({ code: 'INVALID_CODE', message: 'Invalid' }, 400);
  await assert.rejects(
    authApi.verifyEmail({ email: 'a@b.c', emailCode: '111111' }),
    (err) => err.code === 'INVALID_CODE' && /Неверный код подтверждения/.test(err.message)
  );

  globalThis.fetch = async () => json({ code: 'CODE_NOT_SENT', message: 'Please try again' }, 400);
  await assert.rejects(
    authApi.verifyEmail({ email: 'a@b.c', emailCode: '111111' }),
    (err) => err.status === 400 && /Превышено количество попыток/.test(err.message)
  );

  globalThis.fetch = async () => json({ code: 'CODE_NOT_SENT', message: 'Mail error' }, 500);
  await assert.rejects(
    authApi.register({ username: 'a', displayName: 'A', email: 'a@b.c', password: 'secret' }),
    (err) => err.status === 500 && /Не удалось отправить письмо/.test(err.message)
  );

  globalThis.fetch = async () => json({ code: 'ACCOUNT_NOT_FOUND', message: 'Not found' }, 404);
  await assert.rejects(
    authApi.verifyEmail({ email: 'a@b.c', emailCode: '111111' }),
    (err) => err.code === 'ACCOUNT_NOT_FOUND' && /Учётная запись не найдена/.test(err.message)
  );
});

test('resendEmail normalizes the email, omits stale tokens and handles 204', async () => {
  localStorage.setItem('editorial_access_token', 'stale-token');
  localStorage.setItem('editorial_refresh_token', 'stale-refresh');
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push(url);
    assert.equal(url, '/api/auth/resend');
    assert.equal(options.method, 'POST');
    assert.equal(options.headers.get('Authorization'), null);
    assert.deepEqual(JSON.parse(options.body), { email: 'alice@example.com' });
    return new Response(null, { status: 204 });
  };
  assert.equal(await authApi.resendEmail({ email: ' ALICE@Example.COM ' }), undefined);
  assert.deepEqual(calls, ['/api/auth/resend']);
});

test('login explains invalid passwords and missing accounts without refreshing stale sessions', async () => {
  localStorage.setItem('editorial_refresh_token', 'stale-refresh');
  for (const [status, code] of [[400, 'INVALID_CREDENTIALS'], [404, 'ACCOUNT_NOT_FOUND'], [401, undefined]]) {
    globalThis.fetch = async (url) => {
      assert.equal(url, '/api/auth/login');
      return json(code ? { code, message: 'Internal English error' } : {}, status);
    };
    await assert.rejects(
      authApi.login({ email: 'alice@example.com', password: 'x' }),
      (error) => error.status === status && /Неверный email или пароль/.test(error.message)
    );
    assert.equal(localStorage.getItem('editorial_refresh_token'), 'stale-refresh');
  }
});

test('verification and resend explain expiration, throttling, lockout and completed verification', async () => {
  const cases = [
    ['verifyEmail', 403, 'CODE_EXPIRED', /Срок действия кода истёк/],
    ['verifyEmail', 403, 'TIMED_OUT', /до 10 минут/],
    ['resendEmail', 403, 'TIMED_OUT', /Между письмами должна пройти минута/],
    ['resendEmail', 500, 'CODE_NOT_SENT', /Не удалось отправить письмо/],
    ['resendEmail', 409, 'CONFLICT', /подтверждение почты.*завершено/i],
    ['verifyEmail', 409, 'CONFLICT', /попробуйте войти/],
  ];
  for (const [method, status, code, message] of cases) {
    globalThis.fetch = async () => json({ code, message: 'Internal English error' }, status);
    await assert.rejects(
      authApi[method]({ email: 'alice@example.com', emailCode: '012345' }),
      (error) => error.code === code && error.status === status && message.test(error.message)
    );
  }
});

test('unknown server errors produce a readable fallback without internal details', async () => {
  globalThis.fetch = async () => json({ message: 'Internal SMTP stack trace' }, 500);
  await assert.rejects(authApi.resendEmail({ email: 'alice@example.com' }), /Сервер временно недоступен/);
});
