import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { loadTs } from './loadTs.mjs';

const { adminApi } = await loadTs('../src/core/api/adminApi.ts');
const { authApi } = await loadTs('../src/core/api/authApi.ts');
const { articlesApi } = await loadTs('../src/core/api/articlesApi.ts');
const {
  request,
  verifySession,
  markSessionVerified,
  resetSessionVerification,
} = await loadTs('../src/core/api/client.ts');
const { apiCache } = await loadTs('../src/core/api/apiCache.ts');
const { buildAccountRoleMap, filterAdminAccounts, filterAdminProfiles } = await loadTs('../src/core/api/adminFilters.ts');
const { mergeAuthUser, hasAuthUserChanged } = await loadTs('../src/core/auth/sessionHelpers.ts');

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });

function makeJwt(payload) {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${header}.${body}.sig`;
}

beforeEach(() => {
  apiCache.clear();
  resetSessionVerification();
  const storage = new Map();
  globalThis.localStorage = {
    getItem: (key) => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, String(value)),
    removeItem: (key) => storage.delete(key),
  };
  const sess = new Map();
  globalThis.sessionStorage = {
    getItem: (key) => sess.get(key) ?? null,
    setItem: (key, value) => sess.set(key, String(value)),
    removeItem: (key) => sess.delete(key),
  };
  globalThis.window = new EventTarget();
});

test('adminApi banAccount and unbanAccount hit endpoints and invalidate cache', async () => {
  const calls = [];
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url, method: options.method || 'GET' });
    if (url === '/api/admin/accounts/5') {
      return json({ accountId: 5, email: 'a@b.ru', username: 'alice', createdAt: '2026-11-01T00:00:00Z', role: 'USER', status: 'ACTIVE' });
    }
    return new Response(null, { status: 200 });
  };

  await adminApi.getAccountById(5);
  await adminApi.banAccount(5);
  await adminApi.unbanAccount(5);
  await adminApi.getAccountById(5);

  assert.deepEqual(calls, [
    { url: '/api/admin/accounts/5', method: 'GET' },
    { url: '/api/admin/accounts/5/ban', method: 'POST' },
    { url: '/api/admin/accounts/5/unban', method: 'POST' },
    { url: '/api/admin/accounts/5', method: 'GET' },
  ]);
});

test('authApi.me sends Authorization header unlike public auth endpoints', async () => {
  localStorage.setItem('editorial_access_token', 'jwt-123');
  let sentAuth = null;
  globalThis.fetch = async (url, options = {}) => {
    assert.equal(url, '/api/auth/me');
    sentAuth = options.headers.get('Authorization');
    return json({ role: 'AUTHOR', status: 'ACTIVE' });
  };

  const me = await authApi.me();
  assert.equal(sentAuth, 'Bearer jwt-123');
  assert.deepEqual(me, { role: 'AUTHOR', status: 'ACTIVE' });
});

test('does not refresh or log out admin when ban returns 401 ACCOUNT_STILL_PENDING', async () => {
  localStorage.setItem('editorial_access_token', 'admin-jwt');
  localStorage.setItem('editorial_refresh_token', 'admin-refresh');
  let expired = false;
  let refreshCalled = false;
  window.addEventListener('editorial_auth_expired', () => { expired = true; });

  globalThis.fetch = async (url) => {
    if (url === '/api/auth/me') return json({ role: 'ADMIN', status: 'ACTIVE' });
    if (url === '/api/auth/refresh') refreshCalled = true;
    return json({ code: 'ACCOUNT_STILL_PENDING', message: 'Pending' }, 401);
  };

  await assert.rejects(
    request('/api/admin/accounts/9/ban', { method: 'POST' }),
    (err) => err.code === 'ACCOUNT_STILL_PENDING' && err.status === 401
  );
  assert.equal(refreshCalled, false);
  assert.equal(expired, false);
  assert.equal(localStorage.getItem('editorial_access_token'), 'admin-jwt');
  assert.equal(localStorage.getItem('editorial_refresh_token'), 'admin-refresh');
});

test('localizes backend error codes for ban, conflict, upload, and validation', async () => {
  const cases = [
    [403, { code: 'BANNED_ACCOUNT', message: 'Banned' }, /заблокирован/],
    [409, { code: 'CONFLICT', message: 'Exists' }, /уже существует/],
    [409, { code: 'INVALID_ACCOUNT_STATUS', message: 'Bad state' }, /текущего статуса/],
    [500, { code: 'UPLOAD_ERROR', message: 'Upload fail' }, /загрузить файл/],
    [400, { code: 'VALIDATION_ERROR', message: 'Invalid', errors: { size: 'must be <= 100' } }, /must be <= 100/],
  ];

  for (const [status, body, pattern] of cases) {
    globalThis.fetch = async () => json(body, status);
    await assert.rejects(request('/api/test'), (err) => pattern.test(err.message) && err.code === body.code);
  }
});

test('filters admin accounts and profiles by search query, role, and status', () => {
  const accounts = [
    { accountId: 1, username: 'admin', email: 'admin@ed.ru', role: 'ADMIN', status: 'ACTIVE', createdAt: '2026-11-01T00:00:00Z' },
    { accountId: 2, username: 'alice', email: 'alice@ed.ru', role: 'AUTHOR', status: 'BANNED', createdAt: '2026-11-02T00:00:00Z' },
    { accountId: 3, username: 'bob', email: 'bob@ed.ru', role: 'USER', status: 'ACTIVE', createdAt: '2026-11-03T00:00:00Z' },
  ];
  const profiles = [
    { accountId: 1, username: 'admin', displayName: 'Главный админ', profileDescription: 'Управляет', createdAt: '2026-11-01T00:00:00Z' },
    { accountId: 2, username: 'alice', displayName: 'Алиса', profileDescription: 'Пишет про Go', createdAt: '2026-11-02T00:00:00Z' },
    { accountId: 3, username: 'bob', displayName: null, profileDescription: null, createdAt: '2026-11-03T00:00:00Z' },
  ];

  assert.deepEqual(filterAdminAccounts(accounts, '', 'AUTHOR', 'ALL').map((a) => a.accountId), [2]);
  assert.deepEqual(filterAdminAccounts(accounts, '', 'ALL', 'BANNED').map((a) => a.accountId), [2]);
  assert.deepEqual(filterAdminAccounts(accounts, 'bob', 'USER', 'ACTIVE').map((a) => a.accountId), [3]);

  const roleMap = buildAccountRoleMap(accounts);
  assert.deepEqual(filterAdminProfiles(profiles, '', 'AUTHOR', roleMap).map((p) => p.accountId), [2]);
  assert.deepEqual(filterAdminProfiles(profiles, 'Go', 'AUTHOR', roleMap).map((p) => p.accountId), [2]);
  assert.deepEqual(filterAdminProfiles(profiles, 'Go', 'USER', roleMap), []);
});

test('blocks article submit pre-flight when /api/auth/me reports BANNED', async () => {
  localStorage.setItem('editorial_access_token', makeJwt({ sub: '42', role: 'AUTHOR' }));
  localStorage.setItem('editorial_refresh_token', 'refresh-42');
  let expiredDetail = null;
  let submitCalled = false;
  window.addEventListener('editorial_auth_expired', (event) => {
    expiredDetail = event.detail;
  });

  globalThis.fetch = async (url) => {
    if (url === '/api/auth/me') {
      return json({ role: 'AUTHOR', status: 'BANNED' });
    }
    if (url === '/api/articles/42/submit') {
      submitCalled = true;
    }
    return new Response(null, { status: 204 });
  };

  await assert.rejects(
    articlesApi.submitForReview(42),
    (err) => err.code === 'BANNED_ACCOUNT' && err.status === 403
  );
  assert.equal(submitCalled, false);
  assert.equal(localStorage.getItem('editorial_access_token'), null);
  assert.equal(localStorage.getItem('editorial_refresh_token'), null);
  assert.equal(sessionStorage.getItem('editorial_auth_notice'), 'banned');
  assert.deepEqual(expiredDetail, { reason: 'banned' });
});

test('reuses fresh verification window and deduplicates concurrent verifySession calls', async () => {
  localStorage.setItem('editorial_access_token', makeJwt({ sub: '7', role: 'AUTHOR' }));
  let meCalls = 0;

  globalThis.fetch = async (url) => {
    if (url === '/api/auth/me') {
      meCalls++;
      await new Promise((resolve) => setTimeout(resolve, 10));
      return json({ role: 'AUTHOR', status: 'ACTIVE' });
    }
    return new Response(null, { status: 204 });
  };

  const [first, second] = await Promise.all([
    verifySession({ maxAgeMs: 5_000 }),
    verifySession({ maxAgeMs: 5_000 }),
  ]);
  assert.equal(meCalls, 1);
  assert.deepEqual(first, { role: 'AUTHOR', status: 'ACTIVE' });
  assert.deepEqual(second, { role: 'AUTHOR', status: 'ACTIVE' });

  // Cached within maxAgeMs
  await verifySession({ maxAgeMs: 5_000 });
  assert.equal(meCalls, 1);

  // markSessionVerified avoids an extra /api/auth/me after login
  resetSessionVerification();
  markSessionVerified({ role: 'AUTHOR', status: 'ACTIVE' });
  await verifySession({ maxAgeMs: 5_000 });
  assert.equal(meCalls, 1);
});

test('refreshes JWT before mutation when /api/auth/me reports role change', async () => {
  const oldJwt = makeJwt({ sub: '7', role: 'AUTHOR' });
  const newJwt = makeJwt({ sub: '7', role: 'USER' });
  localStorage.setItem('editorial_access_token', oldJwt);
  localStorage.setItem('editorial_refresh_token', 'refresh-old');
  const calls = [];

  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url, auth: options.headers?.get?.('Authorization') });
    if (url === '/api/auth/me') return json({ role: 'USER', status: 'ACTIVE' });
    if (url === '/api/auth/refresh') return json({ accessToken: newJwt, refreshToken: 'refresh-new' });
    return new Response(null, { status: 204 });
  };

  await articlesApi.submitForReview(15);
  assert.deepEqual(
    calls.map((c) => c.url),
    ['/api/auth/me', '/api/auth/refresh', '/api/articles/15/submit']
  );
  assert.equal(calls[2].auth, `Bearer ${newJwt}`);
});

test('keeps login BANNED_ACCOUNT error on AuthPage without clearing session events, while protected 403 BANNED_ACCOUNT terminates session', async () => {
  let expiredEvents = 0;
  window.addEventListener('editorial_auth_expired', () => { expiredEvents++; });

  globalThis.fetch = async (url) => {
    if (url === '/api/auth/login') {
      return json({ code: 'BANNED_ACCOUNT', message: 'Banned' }, 403);
    }
    return json({ code: 'BANNED_ACCOUNT', message: 'Banned' }, 403);
  };

  await assert.rejects(
    authApi.login({ email: 'u@e.ru', password: 'secret' }),
    (err) => err.code === 'BANNED_ACCOUNT' && /заблокирован/.test(err.message)
  );
  assert.equal(expiredEvents, 0);
  assert.equal(sessionStorage.getItem('editorial_auth_notice'), null);

  localStorage.setItem('editorial_access_token', makeJwt({ sub: '7', role: 'USER' }));
  await assert.rejects(
    request('/api/articles'),
    (err) => err.code === 'BANNED_ACCOUNT'
  );
  assert.equal(expiredEvents, 1);
  assert.equal(sessionStorage.getItem('editorial_auth_notice'), 'banned');
});

test('mergeAuthUser heals corrupted storage and preserves username across role changes', () => {
  const fromJwt = { accountId: 12, username: 'user_12', email: '', role: 'EDITOR' };
  const corrupted = { role: 'AUTHOR' };
  const healed = mergeAuthUser(fromJwt, corrupted, 'maxim');
  assert.deepEqual(healed, {
    accountId: 12,
    username: 'maxim',
    email: '',
    role: 'EDITOR',
  });

  const stored = { accountId: 12, username: 'old_name', email: 'm@ed.ru', role: 'USER' };
  const roleChanged = mergeAuthUser(fromJwt, stored);
  assert.deepEqual(roleChanged, {
    accountId: 12,
    username: 'old_name',
    email: 'm@ed.ru',
    role: 'EDITOR',
  });

  assert.equal(hasAuthUserChanged(roleChanged, { ...roleChanged }), false);
  assert.equal(hasAuthUserChanged(roleChanged, { ...roleChanged, username: 'maxim' }), true);
});
