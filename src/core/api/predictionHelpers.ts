import {
  ArticlePredictionDto,
  ArticleStatus,
  EditorPendingArticleResponse,
  EngagementLevel,
  PredictionStatus,
} from './types';

export type PredictionAgreement = 'match' | 'mismatch' | 'pending';

export const PREDICTION_STATUS_LABELS: Record<PredictionStatus, string> = {
  READY: 'Актуален',
  STALE: 'Устарел',
  PENDING: 'Ожидает расчёта',
};

export const ENGAGEMENT_LEVEL_LABELS: Record<EngagementLevel, string> = {
  LOW: 'Низкая',
  MEDIUM: 'Средняя',
  HIGH: 'Высокая',
};

export const ARTICLE_STATUS_LABELS: Record<ArticleStatus, string> = {
  DRAFT: 'Черновик',
  PENDING_REVIEW: 'На модерации',
  PUBLISHED: 'Опубликована',
  REJECTED: 'Отклонена',
  ARCHIVED: 'В архиве',
};

export function formatPercent(value: number | null | undefined, digits = 1): string {
  if (value == null || !Number.isFinite(value)) return '—';
  const clamped = Math.max(0, Math.min(1, value));
  return `${(clamped * 100).toFixed(digits)}%`;
}

export function formatScore(value: number | null | undefined, digits = 1): string {
  if (value == null || !Number.isFinite(value)) return '—';
  return value.toFixed(digits);
}

export function formatCalculatedAt(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function computeRiskScore(approvalProbability: number | null | undefined): number | null {
  if (approvalProbability == null || !Number.isFinite(approvalProbability)) return null;
  return Math.max(0, Math.min(1, 1 - approvalProbability));
}

export function getPredictionAgreement(
  articleStatus: ArticleStatus | undefined,
  recommendedApproved: boolean | null | undefined
): PredictionAgreement {
  if (recommendedApproved == null) return 'pending';
  if (articleStatus === 'PUBLISHED') {
    return recommendedApproved ? 'match' : 'mismatch';
  }
  if (articleStatus === 'REJECTED') {
    return !recommendedApproved ? 'match' : 'mismatch';
  }
  return 'pending';
}

export function resolveAuthorLabel(
  authorAccountId: number,
  authorDisplayName: string | null | undefined,
  profileMap?: Map<number, { displayName?: string | null; username?: string | null }>
): string {
  if (authorDisplayName && authorDisplayName.trim()) {
    return authorDisplayName.trim();
  }
  const fromMap = profileMap?.get(authorAccountId);
  if (fromMap?.displayName && fromMap.displayName.trim()) {
    return fromMap.displayName.trim();
  }
  if (fromMap?.username && fromMap.username.trim()) {
    return `@${fromMap.username.trim()}`;
  }
  return `Автор #${authorAccountId}`;
}

export interface QueuePredictionSummary {
  total: number;
  readyCount: number;
  staleCount: number;
  pendingCount: number;
  highRiskCount: number;
  avgRiskScore: number | null;
  avgEngagementScore: number | null;
  engagementCounts: Record<EngagementLevel, number>;
  latestModelVersion: string | null;
  latestCalculatedAt: string | null;
}

export function summarizeQueuePredictions(items: EditorPendingArticleResponse[]): QueuePredictionSummary {
  let readyCount = 0;
  let staleCount = 0;
  let pendingCount = 0;
  let highRiskCount = 0;
  let riskSum = 0;
  let riskCount = 0;
  let engScoreSum = 0;
  let engScoreCount = 0;
  let latestModelVersion: string | null = null;
  let latestCalculatedAt: string | null = null;
  let latestTimestamp = -1;

  const engagementCounts: Record<EngagementLevel, number> = {
    LOW: 0,
    MEDIUM: 0,
    HIGH: 0,
  };

  for (const item of items) {
    if (item.predictionStatus === 'READY') readyCount++;
    else if (item.predictionStatus === 'STALE') staleCount++;
    else pendingCount++;

    const risk = item.riskScore ?? computeRiskScore(item.approvalProbability);
    if (risk != null) {
      riskSum += risk;
      riskCount++;
      if (risk >= 0.5) highRiskCount++;
    }

    if (item.predictedEngagementScore != null && Number.isFinite(item.predictedEngagementScore)) {
      engScoreSum += item.predictedEngagementScore;
      engScoreCount++;
    }

    if (item.predictedEngagementLevel) {
      engagementCounts[item.predictedEngagementLevel]++;
    }

    if (item.calculatedAt) {
      const ts = new Date(item.calculatedAt).getTime();
      if (!Number.isNaN(ts) && ts > latestTimestamp) {
        latestTimestamp = ts;
        latestCalculatedAt = item.calculatedAt;
        if (item.modelVersion) latestModelVersion = item.modelVersion;
      }
    } else if (!latestModelVersion && item.modelVersion) {
      latestModelVersion = item.modelVersion;
    }
  }

  return {
    total: items.length,
    readyCount,
    staleCount,
    pendingCount,
    highRiskCount,
    avgRiskScore: riskCount > 0 ? riskSum / riskCount : null,
    avgEngagementScore: engScoreCount > 0 ? engScoreSum / engScoreCount : null,
    engagementCounts,
    latestModelVersion,
    latestCalculatedAt,
  };
}

export interface AuditPredictionSummary {
  totalArticles: number;
  loadedCount: number;
  readyCount: number;
  staleCount: number;
  pendingCount: number;
  recommendedApprovedCount: number;
  withApprovalCount: number;
  matchedCount: number;
  decidedEvaluatedCount: number;
  avgEngagementScore: number | null;
  engagementCounts: Record<EngagementLevel, number>;
}

export function summarizeAuditPredictions(
  articles: Array<{ id: number; status?: ArticleStatus }>,
  predictionsById: Map<number, ArticlePredictionDto>
): AuditPredictionSummary {
  let loadedCount = 0;
  let readyCount = 0;
  let staleCount = 0;
  let pendingCount = 0;
  let recommendedApprovedCount = 0;
  let withApprovalCount = 0;
  let matchedCount = 0;
  let decidedEvaluatedCount = 0;
  let engScoreSum = 0;
  let engScoreCount = 0;

  const engagementCounts: Record<EngagementLevel, number> = {
    LOW: 0,
    MEDIUM: 0,
    HIGH: 0,
  };

  for (const article of articles) {
    const prediction = predictionsById.get(article.id);
    if (!prediction) continue;
    loadedCount++;

    if (prediction.status === 'READY') readyCount++;
    else if (prediction.status === 'STALE') staleCount++;
    else pendingCount++;

    if (prediction.recommendedApproved != null) {
      withApprovalCount++;
      if (prediction.recommendedApproved) recommendedApprovedCount++;
    }

    const agreement = getPredictionAgreement(article.status, prediction.recommendedApproved);
    if (agreement === 'match') {
      matchedCount++;
      decidedEvaluatedCount++;
    } else if (agreement === 'mismatch') {
      decidedEvaluatedCount++;
    }

    if (prediction.predictedEngagementScore != null && Number.isFinite(prediction.predictedEngagementScore)) {
      engScoreSum += prediction.predictedEngagementScore;
      engScoreCount++;
    }

    if (prediction.predictedEngagementLevel) {
      engagementCounts[prediction.predictedEngagementLevel]++;
    }
  }

  return {
    totalArticles: articles.length,
    loadedCount,
    readyCount,
    staleCount,
    pendingCount,
    recommendedApprovedCount,
    withApprovalCount,
    matchedCount,
    decidedEvaluatedCount,
    avgEngagementScore: engScoreCount > 0 ? engScoreSum / engScoreCount : null,
    engagementCounts,
  };
}
