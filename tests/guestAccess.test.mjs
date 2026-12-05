import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { loadTs } from './loadTs.mjs';

const { articlesApi } = await loadTs('../src/core/api/articlesApi.ts');
const { commentsApi } = await loadTs('../src/core/api/commentsApi.ts');
const { userApi } = await loadTs('../src/core/api/userApi.ts');

const json = (data, status = 200) => new Response(JSON.stringify(data), {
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
});

test('guests can load published articles, an article and author publications without JWT', async () => {
  const article = {
    articleId: 7, authorId: 2, title: 'Публичная статья', content: 'Текст', status: 'PUBLISHED',
  };
  const urls = [];
  globalThis.fetch = async (url, options) => {
    urls.push(url);
    assert.equal(options.headers.get('Authorization'), null);
    return url === '/api/articles/7' ? json(article)
      : json({ content: [article], number: 0, totalPages: 1, totalElements: 1 });
  };
  assert.equal((await articlesApi.getAll())[0].id, 7);
  assert.equal((await articlesApi.getById(7)).title, 'Публичная статья');
  assert.equal((await articlesApi.getPage('published', 0, 10, 2)).content[0].authorAccountId, 2);
  assert.equal(urls.length, 3);
  assert.ok(urls[0].includes('status=PUBLISHED'));
  assert.ok(urls[2].includes('authorAccountId=2'));
  assert.ok(urls[2].includes('status=PUBLISHED'));
});

test('guests can read root comments and replies, including subsequent pages', async () => {
  const urls = [];
  globalThis.fetch = async (url, options) => {
    urls.push(url);
    assert.equal(options.headers.get('Authorization'), null);
    const page = Number(new URL(url, 'http://localhost').searchParams.get('page'));
    return json({ content: [{ id: page + 1, content: 'Комментарий' }], number: page, totalPages: 2, totalElements: 2 });
  };
  assert.deepEqual((await commentsApi.getAllRoots(7)).map(comment => comment.id), [1, 2]);
  assert.deepEqual((await commentsApi.getAllReplies(7, 1)).map(comment => comment.id), [1, 2]);
  assert.deepEqual(urls, [
    '/api/articles/7/comments?page=0&size=100',
    '/api/articles/7/comments?page=1&size=100',
    '/api/articles/7/comments/1/replies?page=0&size=100',
    '/api/articles/7/comments/1/replies?page=1&size=100',
  ]);
});

test('a guest denied access to a hidden article never requests private drafts or refresh', async () => {
  const urls = [];
  globalThis.fetch = async (url) => {
    urls.push(url);
    return json({}, 403);
  };
  await assert.rejects(articlesApi.getById(99), error => error.status === 403);
  assert.deepEqual(urls, ['/api/articles/99']);
});

test('public profile is loaded independently of articles and preserves profile details', async () => {
  const profile = {
    accountId: 2, username: 'alice', displayName: 'Алиса',
    createdAt: '2026-11-05T12:00:00Z', profileDescription: 'О себе', avatarObjectKey: 'avatars/2/photo.png',
  };
  globalThis.fetch = async (url, options) => {
    assert.equal(url, '/api/users/2');
    assert.equal(options.method, 'GET');
    assert.equal(options.headers.get('Authorization'), null);
    return json(profile);
  };
  assert.deepEqual(await userApi.getById(2), profile);
});

test('missing public profile shows a localized error without attempting login or refresh', async () => {
  globalThis.fetch = async (url) => {
    assert.equal(url, '/api/users/999');
    return json({ code: 'USER_NOT_FOUND', message: "User profile couldn't be found" }, 404);
  };
  await assert.rejects(userApi.getById(999), error =>
    error.status === 404 && error.code === 'USER_NOT_FOUND' && /Профиль пользователя не найден/.test(error.message));
});
