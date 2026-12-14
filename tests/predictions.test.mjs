import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { loadTs } from './loadTs.mjs';

const {
  predictionsApi,
  buildEditorQueueUrl,
  parseArticlePrediction,
  parseEditorQueuePage,
} = await loadTs('../src/core/api/predictionsApi.ts');
const {
  computeRiskScore,
  formatPercent,
  formatScore,
  getPredictionAgreement,
  resolveAuthorLabel,
  summarizeAuditPredictions,
  summarizeQueuePredictions,
} = await loadTs('../src/core/api/predictionHelpers.ts');
const { articlesApi } = await loadTs('../src/core/api/articlesApi.ts');
const { parseArticle } = await loadTs('../src/core/api/articleList.ts');
const { apiCache } = await loadTs('../src/core/api/apiCache.ts');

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
  globalThis.window = new EventTarget();
});

test('buildEditorQueueUrl includes sortBy only for risk and engagement', () => {
  assert.equal(buildEditorQueueUrl(0, 20, 'default'), '/api/editor/articles?page=0&size=20');
  assert.equal(buildEditorQueueUrl(1, 10, 'risk'), '/api/editor/articles?page=1&size=10&sortBy=risk');
  assert.equal(
    buildEditorQueueUrl(2, 50, 'engagement'),
    '/api/editor/articles?page=2&size=50&sortBy=engagement'
  );
});

test('predictionsApi.getEditorQueue hits endpoint and parses READY, STALE, and PENDING items', async () => {
  const calls = [];
  globalThis.fetch = async (url) => {
    calls.push(url);
    return json({
      content: [
        {
          id: 101,
          title: 'High Risk Article',
          content: 'Body text',
          authorAccountId: 7,
          status: 'PENDING_REVIEW',
          createdAt: '2026-12-13T10:00:00Z',
          updatedAt: null,
          coverObjectKey: null,
          approvalProbability: 0.25,
          riskScore: 0.75,
          predictedEngagementLevel: 'LOW',
          predictedEngagementScore: 2.4,
          predictionStatus: 'READY',
          stale: false,
          modelVersion: '2',
          calculatedAt: '2026-12-13T10:01:00Z',
        },
        {
          id: 102,
          title: 'Stale Article',
          content: 'Updated body',
          authorAccountId: 8,
          status: 'PENDING_REVIEW',
          createdAt: '2026-12-13T11:00:00Z',
          updatedAt: '2026-12-13T11:10:00Z',
          coverObjectKey: 'covers/102.png',
          approvalProbability: 0.88,
          riskScore: 0.12,
          predictedEngagementLevel: 'HIGH',
          predictedEngagementScore: 98.3,
          predictionStatus: 'STALE',
          stale: true,
          modelVersion: '2',
          calculatedAt: '2026-12-13T11:01:00Z',
        },
        {
          id: 103,
          title: 'Pending Article',
          content: 'Fresh text',
          authorAccountId: 9,
          status: 'PENDING_REVIEW',
          createdAt: '2026-12-13T12:00:00Z',
          updatedAt: null,
          coverObjectKey: null,
          approvalProbability: null,
          riskScore: null,
          predictedEngagementLevel: null,
          predictedEngagementScore: null,
          predictionStatus: 'PENDING',
          stale: true,
          modelVersion: null,
          calculatedAt: null,
        },
      ],
      totalPages: 1,
      totalElements: 3,
      number: 0,
      size: 20,
      first: true,
      last: true,
    });
  };

  const page = await predictionsApi.getEditorQueue(0, 20, 'risk');
  assert.deepEqual(calls, ['/api/editor/articles?page=0&size=20&sortBy=risk']);
  assert.equal(page.content.length, 3);
  assert.equal(page.content[0].predictionStatus, 'READY');
  assert.equal(page.content[0].riskScore, 0.75);
  assert.equal(page.content[1].stale, true);
  assert.equal(page.content[2].approvalProbability, null);

  // parseArticle compatibility for existing ModerationQueuePage
  assert.equal(parseArticle(page.content[0]).authorAccountId, 7);
});

test('predictionsApi.getArticlePrediction parses READY and PENDING payloads', async () => {
  globalThis.fetch = async (url) => {
    if (url === '/api/articles/42/prediction') {
      return json({
        articleId: 42,
        status: 'READY',
        stale: false,
        approvalProbability: 0.87,
        recommendedApproved: true,
        predictedEngagementLevel: 'HIGH',
        predictedEngagementScore: 95.5,
        engagementProbabilities: { LOW: 0.05, MEDIUM: 0.15, HIGH: 0.8 },
        recommendations: [],
        modelName: 'editorial-multitask',
        modelVersion: '2',
        calculatedAt: '2026-12-13T15:00:00Z',
      });
    }
    return json({
      articleId: 43,
      status: 'PENDING',
      stale: true,
      approvalProbability: null,
      recommendedApproved: null,
      predictedEngagementLevel: null,
      predictedEngagementScore: null,
      engagementProbabilities: {},
      recommendations: ['Добавьте обложку статьи'],
      modelName: null,
      modelVersion: null,
      calculatedAt: null,
    });
  };

  const ready = await predictionsApi.getArticlePrediction(42);
  assert.equal(ready.status, 'READY');
  assert.equal(ready.approvalProbability, 0.87);
  assert.equal(ready.engagementProbabilities.HIGH, 0.8);
  assert.equal(ready.modelVersion, '2');

  const pending = await predictionsApi.getArticlePrediction(43);
  assert.equal(pending.status, 'PENDING');
  assert.equal(pending.stale, true);
  assert.equal(pending.approvalProbability, null);
  assert.deepEqual(pending.recommendations, ['Добавьте обложку статьи']);
});

test('parseArticlePrediction and parseEditorQueuePage reject malformed payloads', () => {
  assert.throws(() => parseArticlePrediction({ status: 'READY' }));
  assert.throws(() => parseEditorQueuePage({ content: [{ id: 'bad' }] }));
});

test('articlesApi.getAdminPage omits status for all statuses and includes it when filtering', async () => {
  const calls = [];
  globalThis.fetch = async (url) => {
    calls.push(url);
    return json({
      content: [],
      totalPages: 0,
      totalElements: 0,
      number: 0,
      size: 20,
    });
  };

  await articlesApi.getAdminPage(0, 20);
  await articlesApi.getAdminPage(1, 20, 'REJECTED');

  assert.deepEqual(calls, [
    '/api/articles?page=0&size=20',
    '/api/articles?page=1&size=20&status=REJECTED',
  ]);
});

test('predictionHelpers computes risk, agreement, formatting, and summaries accurately', () => {
  assert.equal(computeRiskScore(0.8), 0.19999999999999996);
  assert.equal(computeRiskScore(null), null);
  assert.equal(formatPercent(0.824), '82.4%');
  assert.equal(formatPercent(null), '—');
  assert.equal(formatScore(14.09), '14.1');

  assert.equal(getPredictionAgreement('PUBLISHED', true), 'match');
  assert.equal(getPredictionAgreement('PUBLISHED', false), 'mismatch');
  assert.equal(getPredictionAgreement('REJECTED', false), 'match');
  assert.equal(getPredictionAgreement('REJECTED', true), 'mismatch');
  assert.equal(getPredictionAgreement('DRAFT', true), 'pending');
  assert.equal(getPredictionAgreement('PUBLISHED', null), 'pending');

  const profileMap = new Map([[7, { displayName: 'Алиса', username: 'alice' }]]);
  assert.equal(resolveAuthorLabel(7, null, profileMap), 'Алиса');
  assert.equal(resolveAuthorLabel(99, null, profileMap), 'Автор #99');

  const queueSummary = summarizeQueuePredictions([
    {
      id: 1,
      title: 'A',
      content: 'a',
      authorAccountId: 1,
      status: 'PENDING_REVIEW',
      createdAt: '',
      updatedAt: null,
      coverObjectKey: null,
      approvalProbability: 0.2,
      riskScore: 0.8,
      predictedEngagementLevel: 'LOW',
      predictedEngagementScore: 2,
      predictionStatus: 'READY',
      stale: false,
      modelVersion: '2',
      calculatedAt: '2026-12-13T10:00:00Z',
    },
    {
      id: 2,
      title: 'B',
      content: 'b',
      authorAccountId: 2,
      status: 'PENDING_REVIEW',
      createdAt: '',
      updatedAt: null,
      coverObjectKey: null,
      approvalProbability: 0.9,
      riskScore: 0.1,
      predictedEngagementLevel: 'HIGH',
      predictedEngagementScore: 100,
      predictionStatus: 'STALE',
      stale: true,
      modelVersion: '2',
      calculatedAt: '2026-12-13T12:00:00Z',
    },
  ]);

  assert.equal(queueSummary.readyCount, 1);
  assert.equal(queueSummary.staleCount, 1);
  assert.equal(queueSummary.highRiskCount, 1);
  assert.equal(queueSummary.avgEngagementScore, 51);
  assert.equal(queueSummary.latestCalculatedAt, '2026-12-13T12:00:00Z');

  const predMap = new Map([
    [
      1,
      {
        articleId: 1,
        status: 'READY',
        stale: false,
        approvalProbability: 0.8,
        recommendedApproved: true,
        predictedEngagementLevel: 'MEDIUM',
        predictedEngagementScore: 15,
        engagementProbabilities: { LOW: 0.1, MEDIUM: 0.7, HIGH: 0.2 },
        recommendations: [],
        modelName: 'editorial-multitask',
        modelVersion: '2',
        calculatedAt: '2026-12-13T10:00:00Z',
      },
    ],
    [
      2,
      {
        articleId: 2,
        status: 'READY',
        stale: false,
        approvalProbability: 0.7,
        recommendedApproved: true,
        predictedEngagementLevel: 'HIGH',
        predictedEngagementScore: 90,
        engagementProbabilities: { LOW: 0.05, MEDIUM: 0.15, HIGH: 0.8 },
        recommendations: [],
        modelName: 'editorial-multitask',
        modelVersion: '2',
        calculatedAt: '2026-12-13T10:00:00Z',
      },
    ],
  ]);

  const auditSummary = summarizeAuditPredictions(
    [
      { id: 1, status: 'PUBLISHED' },
      { id: 2, status: 'REJECTED' },
      { id: 3, status: 'DRAFT' },
    ],
    predMap
  );
  assert.equal(auditSummary.loadedCount, 2);
  assert.equal(auditSummary.recommendedApprovedCount, 2);
  assert.equal(auditSummary.matchedCount, 1);
  assert.equal(auditSummary.decidedEvaluatedCount, 2);
  assert.equal(auditSummary.avgEngagementScore, 52.5);
});
