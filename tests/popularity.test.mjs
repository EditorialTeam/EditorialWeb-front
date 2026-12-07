import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { loadTs } from './loadTs.mjs';

const { loadArticlePopularity, apiCache, compareArticles, sortedReactionOptions, reactionOptions } = await loadTs('./fixtures/popularity.ts');
const json = data => new Response(JSON.stringify(data), { status: 200 });
beforeEach(() => {
  apiCache.clear();
  globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
  globalThis.window = new EventTarget();
});

test('largest reactions go first, ties keep the original order, and definitions are unchanged', () => {
  const original = reactionOptions.map(o => o.type);
  const sorted = sortedReactionOptions({ FIRE: 20, LIKE: 2, CRYING: 5, MINDBLOWN: 5 });
  assert.deepEqual(sorted.slice(0, 4).map(o => o.type), ['FIRE', 'MINDBLOWN', 'CRYING', 'LIKE']);
  assert.deepEqual(reactionOptions.map(o => o.type), original);
  assert.equal(sortedReactionOptions({}).length, 9);
  assert.deepEqual(sortedReactionOptions({}).map(o => o.type), original);
});

test('article ranking includes every article before pagination and breaks ties by publication date', () => {
  const articles = [
    { id: 1, title: 'А', publishedAt: '2026-12-01' },
    { id: 2, title: 'Б', publishedAt: '2026-12-03' },
    { id: 3, title: 'В', publishedAt: '2026-12-02' },
    { id: 9, title: 'Г', publishedAt: '2026-11-01' },
  ];
  const scores = { 1: 5, 2: 5, 3: 0, 9: 100 };
  assert.deepEqual([...articles].sort((a, b) => compareArticles(a, b, 'reactions', scores)).slice(0, 2).map(a => a.id), [9, 2]);
  assert.deepEqual([...articles].sort((a, b) => compareArticles(a, b, 'comments', scores)).map(a => a.id), [9, 2, 1, 3]);
  assert.deepEqual([...articles].sort((a, b) => compareArticles(a, b, 'newest')).map(a => a.id), [2, 3, 1, 9]);
});

test('reaction popularity sums every reaction type and reuses cached counts', async () => {
  let requests = 0;
  globalThis.fetch = async url => {
    requests++;
    const id = Number(url.split('/')[3]);
    return json({ reactions: { LIKE: id, DISLIKE: 2, FIRE: 5 } });
  };
  assert.deepEqual(await loadArticlePopularity([1, 2, 1], 'reactions'), { 1: 8, 2: 9 });
  assert.deepEqual(await loadArticlePopularity([1, 2], 'reactions'), { 1: 8, 2: 9 });
  assert.equal(requests, 2);
});

test('discussion counts use full totals for guests and limit concurrent requests to four', async () => {
  let active = 0;
  let maximum = 0;
  let requests = 0;
  globalThis.fetch = async (url, options) => {
    assert.equal(options.headers.get('Authorization'), null);
    assert.ok(url.endsWith('/comments?page=0&size=1'));
    active++; requests++; maximum = Math.max(maximum, active);
    await new Promise(resolve => setTimeout(resolve, 5));
    active--;
    return json({ content: [{ id: 1 }], totalElements: Number(url.split('/')[3]) * 10, totalPages: 100, number: 0, size: 1 });
  };
  const result = await loadArticlePopularity([1, 2, 3, 4, 5, 6, 7, 8, 9], 'comments');
  assert.equal(result[9], 90);
  assert.equal(requests, 9);
  assert.equal(maximum, 4);
});

test('leaving a ranking stops queued requests and prevents background scanning of the catalog', async () => {
  let cancelled = false;
  let requests = 0;
  globalThis.fetch = async () => {
    requests++;
    await new Promise(resolve => setTimeout(resolve, 5));
    return json({ content: [], totalElements: 0, totalPages: 0, number: 0, size: 1 });
  };
  await loadArticlePopularity([1, 2, 3, 4, 5, 6, 7, 8], 'comments', { isCancelled: () => cancelled, onProgress: () => { cancelled = true; } });
  assert.equal(requests, 4);
});

test('failed or malformed popularity counts are never treated as zero', async () => {
  globalThis.fetch = async () => new Response(null, { status: 503 });
  await assert.rejects(loadArticlePopularity([1], 'comments'));
  globalThis.fetch = async () => json({ content: [], totalPages: 0, number: 0 });
  await assert.rejects(loadArticlePopularity([2], 'comments'), /счётчики/);
});

test('explicit ranking refresh bypasses cached totals', async () => {
  let count = 2;
  globalThis.fetch = async () => json({ reactions: { LIKE: count } });
  assert.deepEqual(await loadArticlePopularity([1], 'reactions'), { 1: 2 });
  count = 20;
  assert.deepEqual(await loadArticlePopularity([1], 'reactions', { force: true }), { 1: 20 });
});
