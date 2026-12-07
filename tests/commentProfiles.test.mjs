import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { loadTs } from './loadTs.mjs';

const { userApi, filesApi, commentsApi, apiCache, USER_PROFILE_UPDATED_EVENT } = await loadTs('./fixtures/commentProfiles.ts');
const json = data => new Response(JSON.stringify(data), { status: 200 });

beforeEach(() => {
  apiCache.clear();
  const storage = new Map();
  globalThis.localStorage = {
    getItem: key => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, String(value)),
    removeItem: key => storage.delete(key),
  };
  globalThis.window = new EventTarget();
});

test('reply count uses all server results even when only one reply is returned, and is cached', async () => {
  let requests = 0;
  globalThis.fetch = async (url, options) => {
    requests++;
    assert.equal(url, '/api/articles/7/comments/10/replies?page=0&size=1');
    assert.equal(options.headers.get('Authorization'), null);
    return json({ content: [{ id: 11 }], totalElements: 25, totalPages: 25, number: 0, size: 1 });
  };
  assert.equal(await commentsApi.getReplyCount(7, 10), 25);
  assert.equal(await commentsApi.getReplyCount(7, 10), 25);
  assert.equal(requests, 1);
});

test('reply count keeps zero distinct from a failed request and can retry', async () => {
  let fail = true;
  globalThis.fetch = async url => {
    if (url.includes('/comments/10/') && fail) return new Response(null, { status: 503 });
    return json({ content: [], totalElements: 0, totalPages: 0, number: 0, size: 1 });
  };
  await assert.rejects(commentsApi.getReplyCount(7, 10));
  fail = false;
  assert.equal(await commentsApi.getReplyCount(7, 10), 0);
});

test('creating a reply invalidates the count even while its thread is collapsed', async () => {
  localStorage.setItem('editorial_access_token', 'access');
  localStorage.setItem('editorial_user', JSON.stringify({ accountId: 9, role: 'USER' }));
  let count = 25;
  let reads = 0;
  globalThis.fetch = async (url, options) => {
    if (url === '/api/auth/me') return json({ role: 'USER', status: 'ACTIVE' });
    if (options.method === 'POST') {
      assert.deepEqual(JSON.parse(options.body), { parentId: 10, content: 'New reply' });
      count++;
      return json({ id: 50, parentId: 10, content: 'New reply' });
    }
    reads++;
    return json({ content: [{ id: 11 }], totalElements: count, totalPages: count, number: 0, size: 1 });
  };
  assert.equal(await commentsApi.getReplyCount(7, 10), 25);
  await commentsApi.create(7, { parentId: 10, content: 'New reply' });
  assert.equal(await commentsApi.getReplyCount(7, 10), 26);
  assert.equal(reads, 2);
});

test('repeated comment authors share a public profile request without mixing accounts', async () => {
  const urls = [];
  globalThis.fetch = async url => {
    urls.push(url);
    const accountId = Number(url.split('/').at(-1));
    return json({ accountId, username: `user${accountId}`, avatarObjectKey: `avatars/${accountId}.png` });
  };
  const [first, repeated, other] = await Promise.all([userApi.getById(2), userApi.getById(2), userApi.getById(3)]);
  assert.equal(first.avatarObjectKey, 'avatars/2.png');
  assert.deepEqual(repeated, first);
  assert.equal(other.avatarObjectKey, 'avatars/3.png');
  await userApi.getById(2);
  assert.deepEqual(urls, ['/api/users/2', '/api/users/3']);
});

test('avatar upload refreshes private and public profile caches and notifies the header', async () => {
  localStorage.setItem('editorial_access_token', 'access');
  localStorage.setItem('editorial_user', JSON.stringify({ accountId: 9, role: 'USER' }));
  let avatar = 'avatars/old.png';
  let events = 0;
  window.addEventListener(USER_PROFILE_UPDATED_EVENT, () => { events++; });
  globalThis.fetch = async (url, options) => {
    if (url === '/api/auth/me') return json({ role: 'USER', status: 'ACTIVE' });
    if (url === '/api/users/me/avatar') {
      assert.ok(options.body instanceof FormData);
      avatar = 'avatars/new.png';
      return json({ objectKey: avatar });
    }
    return json({ accountId: 9, username: 'alice', avatarObjectKey: avatar });
  };
  assert.equal((await userApi.getMe()).avatarObjectKey, 'avatars/old.png');
  assert.equal((await userApi.getById(9)).avatarObjectKey, 'avatars/old.png');
  await filesApi.uploadAvatar(new File(['image'], 'avatar.png', { type: 'image/png' }));
  assert.equal(events, 1);
  assert.equal((await userApi.getMe()).avatarObjectKey, 'avatars/new.png');
  assert.equal((await userApi.getById(9)).avatarObjectKey, 'avatars/new.png');
});

test('profile edits invalidate displayed names and avatars together', async () => {
  localStorage.setItem('editorial_access_token', 'access');
  localStorage.setItem('editorial_user', JSON.stringify({ accountId: 9, role: 'USER' }));
  let name = 'Old name';
  let events = 0;
  window.addEventListener(USER_PROFILE_UPDATED_EVENT, () => { events++; });
  globalThis.fetch = async (url, options) => {
    if (url === '/api/auth/me') return json({ role: 'USER', status: 'ACTIVE' });
    if (options.method === 'PATCH') name = JSON.parse(options.body).displayName;
    return json({ accountId: 9, username: 'alice', displayName: name, avatarObjectKey: 'avatar.png' });
  };
  assert.equal((await userApi.getById(9)).displayName, 'Old name');
  await userApi.updateMe({ displayName: 'New name' });
  assert.equal(events, 1);
  assert.equal((await userApi.getById(9)).displayName, 'New name');
});
