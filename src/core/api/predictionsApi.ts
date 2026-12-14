import { apiCache, CacheLoadOptions } from './apiCache';
import { request } from './client';
import {
  ArticlePredictionDto,
  EditorPendingArticleResponse,
  EditorQueueSortBy,
  EngagementLevel,
  PageResponse,
  PredictionStatus,
} from './types';

const VALID_PREDICTION_STATUSES = new Set<PredictionStatus>(['READY', 'STALE', 'PENDING']);
const VALID_ENGAGEMENT_LEVELS = new Set<EngagementLevel>(['LOW', 'MEDIUM', 'HIGH']);

function parsePredictionStatus(value: unknown): PredictionStatus {
  if (typeof value === 'string' && VALID_PREDICTION_STATUSES.has(value as PredictionStatus)) {
    return value as PredictionStatus;
  }
  return 'PENDING';
}

function parseEngagementLevel(value: unknown): EngagementLevel | null {
  if (typeof value === 'string' && VALID_ENGAGEMENT_LEVELS.has(value as EngagementLevel)) {
    return value as EngagementLevel;
  }
  return null;
}

function parseNullableNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function parseNullableString(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

export function parseArticlePrediction(value: unknown): ArticlePredictionDto {
  const data = value as Record<string, unknown> | null;
  if (!data || typeof data.articleId !== 'number' || !Number.isFinite(data.articleId)) {
    throw new Error('Не удалось загрузить прогноз ИИ: неверный формат ответа API.');
  }

  const rawProbs = data.engagementProbabilities;
  const engagementProbabilities: Record<string, number> = {};
  if (rawProbs && typeof rawProbs === 'object' && !Array.isArray(rawProbs)) {
    for (const [k, v] of Object.entries(rawProbs)) {
      if (typeof v === 'number' && Number.isFinite(v)) {
        engagementProbabilities[k] = v;
      }
    }
  }

  const recommendations = Array.isArray(data.recommendations)
    ? data.recommendations.filter((item): item is string => typeof item === 'string')
    : [];

  const status = parsePredictionStatus(data.status);

  return {
    articleId: data.articleId,
    status,
    stale: typeof data.stale === 'boolean' ? data.stale : status !== 'READY',
    approvalProbability: parseNullableNumber(data.approvalProbability),
    recommendedApproved: typeof data.recommendedApproved === 'boolean' ? data.recommendedApproved : null,
    predictedEngagementLevel: parseEngagementLevel(data.predictedEngagementLevel),
    predictedEngagementScore: parseNullableNumber(data.predictedEngagementScore),
    engagementProbabilities,
    recommendations,
    modelName: parseNullableString(data.modelName),
    modelVersion: parseNullableString(data.modelVersion),
    calculatedAt: parseNullableString(data.calculatedAt),
  };
}

export function parseEditorPendingArticle(value: unknown): EditorPendingArticleResponse {
  const row = value as Record<string, unknown> | null;
  if (
    !row ||
    typeof row.id !== 'number' ||
    !Number.isFinite(row.id) ||
    typeof row.title !== 'string' ||
    typeof row.content !== 'string' ||
    typeof row.authorAccountId !== 'number' ||
    !Number.isFinite(row.authorAccountId)
  ) {
    throw new Error('Не удалось загрузить очередь модерации: неверный формат ответа API.');
  }

  const predictionStatus = parsePredictionStatus(row.predictionStatus);

  return {
    id: row.id,
    title: row.title,
    content: row.content,
    authorAccountId: row.authorAccountId,
    status: (typeof row.status === 'string' ? row.status : 'PENDING_REVIEW') as EditorPendingArticleResponse['status'],
    createdAt: typeof row.createdAt === 'string' ? row.createdAt : '',
    updatedAt: parseNullableString(row.updatedAt),
    coverObjectKey: parseNullableString(row.coverObjectKey),
    approvalProbability: parseNullableNumber(row.approvalProbability),
    riskScore: parseNullableNumber(row.riskScore),
    predictedEngagementLevel: parseEngagementLevel(row.predictedEngagementLevel),
    predictedEngagementScore: parseNullableNumber(row.predictedEngagementScore),
    predictionStatus,
    stale: typeof row.stale === 'boolean' ? row.stale : predictionStatus !== 'READY',
    modelVersion: parseNullableString(row.modelVersion),
    calculatedAt: parseNullableString(row.calculatedAt),
  };
}

export function parseEditorQueuePage(value: unknown): PageResponse<EditorPendingArticleResponse> {
  const pageObj = value as Record<string, unknown> | null;
  if (!pageObj || !Array.isArray(pageObj.content)) {
    throw new Error('Не удалось загрузить очередь модерации: неверный формат ответа API.');
  }
  const content = pageObj.content.map(parseEditorPendingArticle);
  const totalPages =
    typeof pageObj.totalPages === 'number' && Number.isInteger(pageObj.totalPages) && pageObj.totalPages >= 0
      ? pageObj.totalPages
      : 1;
  const totalElements =
    typeof pageObj.totalElements === 'number' && Number.isInteger(pageObj.totalElements)
      ? pageObj.totalElements
      : content.length;
  const number =
    typeof pageObj.number === 'number' && Number.isInteger(pageObj.number) ? pageObj.number : 0;
  const size =
    typeof pageObj.size === 'number' && Number.isInteger(pageObj.size) ? pageObj.size : content.length;
  const first = typeof pageObj.first === 'boolean' ? pageObj.first : number === 0;
  const last = typeof pageObj.last === 'boolean' ? pageObj.last : number >= totalPages - 1;

  return { content, totalPages, totalElements, number, size, first, last };
}

export function buildEditorQueueUrl(page: number, size: number, sortBy: EditorQueueSortBy = 'default'): string {
  const params = new URLSearchParams({ page: String(page), size: String(size) });
  if (sortBy === 'risk' || sortBy === 'engagement') {
    params.set('sortBy', sortBy);
  }
  return `/api/editor/articles?${params}`;
}

export const predictionsApi = {
  getArticlePrediction(
    articleId: number,
    options?: CacheLoadOptions<ArticlePredictionDto>
  ): Promise<ArticlePredictionDto> {
    return apiCache.load(
      `predictions:article:${articleId}`,
      async () => parseArticlePrediction(await request<unknown>(`/api/articles/${articleId}/prediction`)),
      { ttlMs: 15_000, staleWhileRevalidateMs: 60_000, ...options }
    );
  },

  getEditorQueue(
    page = 0,
    size = 20,
    sortBy: EditorQueueSortBy = 'default',
    options?: CacheLoadOptions<PageResponse<EditorPendingArticleResponse>>
  ): Promise<PageResponse<EditorPendingArticleResponse>> {
    return apiCache.load(
      `predictions:queue:${sortBy}:${page}:${size}`,
      async () => parseEditorQueuePage(await request<unknown>(buildEditorQueueUrl(page, size, sortBy))),
      { ttlMs: 15_000, staleWhileRevalidateMs: 60_000, ...options }
    );
  },

  invalidateAll(): void {
    apiCache.invalidate('predictions:');
  },
};
