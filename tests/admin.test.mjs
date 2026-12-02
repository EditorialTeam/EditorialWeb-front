import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { loadTs } from './loadTs.mjs';

const { adminApi } = await loadTs('../src/core/api/adminApi.ts');
const { authApi } = await loadTs('../src/core/api/authApi.ts');
const { request } = await loadTs('../src/core/api/client.ts');
const { apiCache } = await loadTs('../src/core/api/apiCache.ts');
const { buildAccountRoleMap, filterAdminAccounts, filterAdminProfiles } = await loadTs('../src/core/api/adminFilters.ts');

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });

beforeEach(() => {
  apiCache.clear();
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
    return json({ accountId: 7, email: 'u@e.ru', username: 'ivan', createdAt: '2026-11-01T00:00:00Z', role: 'AUTHOR', status: 'ACTIVE' });
  };

  const me = await authApi.me();
  assert.equal(sentAuth, 'Bearer jwt-123');
  assert.equal(me.role, 'AUTHOR');
  assert.equal(me.status, 'ACTIVE');
});

test('does not refresh or log out admin when ban returns 401 ACCOUNT_STILL_PENDING', async () => {
  localStorage.setItem('editorial_access_token', 'admin-jwt');
  localStorage.setItem('editorial_refresh_token', 'admin-refresh');
  let expired = false;
  let refreshCalled = false;
  window.addEventListener('editorial_auth_expired', () => { expired = true; });

  globalThis.fetch = async (url) => {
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
