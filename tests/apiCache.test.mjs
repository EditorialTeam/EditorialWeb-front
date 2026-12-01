import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { loadTs } from './loadTs.mjs';

const { apiCache } = await loadTs('../src/core/api/apiCache.ts');
const { articlesApi } = await loadTs('../src/core/api/articlesApi.ts');
const { commentsApi } = await loadTs('../src/core/api/commentsApi.ts');

const dto = {
  articleId: 7,
  authorId: 2,
  title: 'Заголовок',
  content: 'Текст',
  status: 'PUBLISHED',
  authorDisplayName: null,
};
const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

beforeEach(() => {
  apiCache.clear();
  const storage = new Map();
  globalThis.localStorage = {
    getItem: (key) => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, String(value)),
    removeItem: (key) => storage.delete(key),
  };
  globalThis.window = new EventTarget();
});

test('deduplicates concurrent loads and caches result within TTL', async () => {
  let calls = 0;
  const fetcher = async () => {
    calls += 1;
    await new Promise((resolve) => setTimeout(resolve, 10));
    return { ok: true };
  };

  const [a, b] = await Promise.all([
    apiCache.load('k1', fetcher, { ttlMs: 1000 }),
    apiCache.load('k1', fetcher, { ttlMs: 1000 }),
  ]);
  assert.deepEqual(a, { ok: true });
  assert.deepEqual(b, { ok: true });
  assert.equal(calls, 1);

  const c = await apiCache.load('k1', fetcher, { ttlMs: 1000 });
  assert.deepEqual(c, { ok: true });
  assert.equal(calls, 1);
});

test('returns stale value immediately and revalidates in background', async () => {
  let version = 1;
  const fetcher = async () => ({ version: version++ });

  const initial = await apiCache.load('swr', fetcher, {
    ttlMs: 10,
    staleWhileRevalidateMs: 500,
  });
  assert.equal(initial.version, 1);

  await new Promise((resolve) => setTimeout(resolve, 20));

  let updated;
  const stale = await apiCache.load('swr', fetcher, {
    ttlMs: 10,
    staleWhileRevalidateMs: 500,
    onUpdate: (fresh) => {
      updated = fresh;
    },
  });
  assert.equal(stale.version, 1);
  await new Promise((resolve) => setTimeout(resolve, 15));
  assert.equal(updated?.version, 2);
});

test('prevents in-flight request invalidated mid-flight from writing stale cache', async () => {
  let calls = 0;
  const slowFetch = apiCache.load('inflight', async () => {
    calls += 1;
    await new Promise((resolve) => setTimeout(resolve, 20));
    return 'stale-response';
  });

  apiCache.invalidate('inflight');
  const result = await slowFetch;
  assert.equal(result, 'stale-response');
  assert.equal(apiCache.get('inflight'), undefined);

  const fresh = await apiCache.load('inflight', async () => {
    calls += 1;
    return 'fresh-response';
  });
  assert.equal(fresh, 'fresh-response');
  assert.equal(calls, 2);
});

test('caches articlesApi.getPage and invalidates on article mutation', async () => {
  let gets = 0;
  globalThis.fetch = async (url, options = {}) => {
    if (options.method === 'POST') {
      return json({ id: 9, authorAccountId: 2, title: 'Новая', content: 'Текст', status: 'DRAFT' }, 201);
    }
    gets += 1;
    return json({
      content: [{ ...dto, articleId: gets }],
      totalPages: 2,
      totalElements: 2,
      number: 0,
      size: 1,
    });
  };

  const page1 = await articlesApi.getPage('published', 0, 1);
  const page1Cached = await articlesApi.getPage('published', 0, 1);
  assert.equal(page1.content[0].id, 1);
  assert.equal(page1Cached.content[0].id, 1);
  assert.equal(gets, 1);

  await articlesApi.create({ title: 'Новая', content: 'Текст' });
  const page1Reloaded = await articlesApi.getPage('published', 0, 1);
  assert.equal(page1Reloaded.content[0].id, 2);
  assert.equal(gets, 2);
});

test('caches paginated comments and invalidates on comment creation', async () => {
  let gets = 0;
  globalThis.fetch = async (url, options = {}) => {
    if (options.method === 'POST') {
      return json({
        id: 100,
        articleId: 7,
        parentId: null,
        authorAccountId: 2,
        authorDisplayName: 'Автор',
        content: 'Новый',
        createdAt: new Date().toISOString(),
        updatedAt: null,
        deleted: false,
      }, 201);
    }
    gets += 1;
    return json({
      content: [],
      totalPages: 1,
      totalElements: 0,
      number: 0,
      size: 20,
    });
  };

  await commentsApi.getRootComments(7, 0, 20);
  await commentsApi.getRootComments(7, 0, 20);
  assert.equal(gets, 1);

  await commentsApi.create(7, { content: 'Новый', parentId: null });
  await commentsApi.getRootComments(7, 0, 20);
  assert.equal(gets, 2);
});
