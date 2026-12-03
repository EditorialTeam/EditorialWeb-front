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
