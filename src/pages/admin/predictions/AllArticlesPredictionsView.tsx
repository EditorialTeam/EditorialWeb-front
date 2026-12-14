import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { articlesApi } from '@/core/api/articlesApi';
import { predictionsApi } from '@/core/api/predictionsApi';
import {
  ARTICLE_STATUS_LABELS,
  formatPercent,
  formatScore,
  getPredictionAgreement,
  resolveAuthorLabel,
  summarizeAuditPredictions,
} from '@/core/api/predictionHelpers';
import {
  ArticlePredictionDto,
  ArticleResponse,
  ArticleStatus,
} from '@/core/api/types';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Select, SelectOption } from '@/components/ui/Select';
import { Pagination } from '@/components/ui/Pagination';
import {
  AgreementBadge,
  ApprovalBar,
  EngagementBadge,
  EngagementDistributionBar,
  PredictionStatusBadge,
} from './PredictionVisuals';
import { PredictionModalTarget } from './PredictionDetailsModal';
import {
  Download,
  Eye,
  Filter,
  Search,
  Square,
  X,
} from 'lucide-react';

const PAGE_SIZE = 20;
const BATCH_CONCURRENCY = 4;

type VerdictFilter = 'ALL' | 'MATCH' | 'MISMATCH' | 'APPROVED' | 'REJECTED';

const ARTICLE_STATUS_OPTIONS: SelectOption[] = [
  { value: 'ALL', label: 'Все статусы статей' },
  { value: 'PUBLISHED', label: 'Опубликованные (PUBLISHED)' },
  { value: 'REJECTED', label: 'Отклонённые (REJECTED)' },
  { value: 'PENDING_REVIEW', label: 'На модерации (PENDING_REVIEW)' },
  { value: 'DRAFT', label: 'Черновики (DRAFT)' },
  { value: 'ARCHIVED', label: 'В архиве (ARCHIVED)' },
];

const VERDICT_FILTER_OPTIONS: SelectOption[] = [
  { value: 'ALL', label: 'Любой прогноз' },
  { value: 'MATCH', label: 'Совпадает с решением' },
  { value: 'MISMATCH', label: 'Расхождение с решением' },
  { value: 'APPROVED', label: 'Рекомендовано одобрить' },
  { value: 'REJECTED', label: 'Рекомендовано отклонить' },
];

interface AllArticlesPredictionsViewProps {
  profileMap: Map<number, { displayName?: string | null; username?: string | null }>;
  predictionsById: Map<number, ArticlePredictionDto>;
  onPredictionsLoaded: (items: ArticlePredictionDto[]) => void;
  refreshKey: number;
  onInspect: (target: PredictionModalTarget) => void;
}

export const AllArticlesPredictionsView: React.FC<AllArticlesPredictionsViewProps> = ({
  profileMap,
  predictionsById,
  onPredictionsLoaded,
  refreshKey,
  onInspect,
}) => {
  const [articles, setArticles] = useState<ArticleResponse[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalElements, setTotalElements] = useState(0);

  const [statusFilter, setStatusFilter] = useState<'ALL' | ArticleStatus>('ALL');
  const [verdictFilter, setVerdictFilter] = useState<VerdictFilter>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [loadingArticleId, setLoadingArticleId] = useState<number | null>(null);

  const [batchProgress, setBatchProgress] = useState<{ done: number; total: number } | null>(null);
  const batchTokenRef = useRef(0);

  const loadArticles = useCallback(
    async (force = false) => {
      batchTokenRef.current += 1;
      setBatchProgress(null);
      setIsLoading(true);
      setError(null);
      try {
        const data = await articlesApi.getAdminPage(
          page - 1,
          PAGE_SIZE,
          statusFilter === 'ALL' ? undefined : statusFilter,
          { force }
        );
        setArticles(data.content);
        setTotalPages(Math.max(1, data.totalPages));
        setTotalElements(data.totalElements);
      } catch (err) {
        setError((err as Error).message || 'Не удалось загрузить список статей');
      } finally {
        setIsLoading(false);
      }
    },
    [page, statusFilter]
  );

  useEffect(() => {
    void loadArticles(refreshKey > 0);
  }, [loadArticles, refreshKey]);

  useEffect(() => {
    return () => {
      batchTokenRef.current += 1;
    };
  }, []);

  const loadSinglePrediction = async (articleId: number, force = false) => {
    setLoadingArticleId(articleId);
    setError(null);
    try {
      const pred = await predictionsApi.getArticlePrediction(articleId, { force });
      onPredictionsLoaded([pred]);
    } catch (err) {
      setError((err as Error).message || `Не удалось загрузить прогноз для статьи #${articleId}`);
    } finally {
      setLoadingArticleId(null);
    }
  };

  const handleLoadPagePredictions = async () => {
    if (articles.length === 0) return;
    const token = ++batchTokenRef.current;
    const queue = articles.map((a) => a.id);
    let done = 0;
    setError(null);
    setBatchProgress({ done: 0, total: queue.length });

    let cursor = 0;
    const worker = async () => {
      while (cursor < queue.length && batchTokenRef.current === token) {
        const articleId = queue[cursor++];
        try {
          const pred = await predictionsApi.getArticlePrediction(articleId, { force: false });
          if (batchTokenRef.current !== token) return;
          onPredictionsLoaded([pred]);
        } catch {
          // Keep batch running if one article fails (e.g. removed between fetches)
        } finally {
          done += 1;
          if (batchTokenRef.current === token) {
            setBatchProgress({ done, total: queue.length });
          }
        }
      }
    };

    await Promise.all(Array.from({ length: Math.min(BATCH_CONCURRENCY, queue.length) }, worker));

    if (batchTokenRef.current === token) {
      setBatchProgress(null);
    }
  };

  const stopBatch = () => {
    batchTokenRef.current += 1;
    setBatchProgress(null);
  };

  const summary = useMemo(
    () => summarizeAuditPredictions(articles, predictionsById),
    [articles, predictionsById]
  );

  const filteredArticles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return articles.filter((article) => {
      const pred = predictionsById.get(article.id);
      if (verdictFilter !== 'ALL') {
        if (!pred) return false;
        const agreement = getPredictionAgreement(article.status, pred.recommendedApproved);
        if (verdictFilter === 'MATCH' && agreement !== 'match') return false;
        if (verdictFilter === 'MISMATCH' && agreement !== 'mismatch') return false;
        if (verdictFilter === 'APPROVED' && pred.recommendedApproved !== true) return false;
        if (verdictFilter === 'REJECTED' && pred.recommendedApproved !== false) return false;
      }
      if (!q) return true;
      const authorLabel = resolveAuthorLabel(
        article.authorAccountId,
        article.authorDisplayName,
        profileMap
      ).toLowerCase();
      return (
        article.title.toLowerCase().includes(q) ||
        String(article.id).includes(q) ||
        authorLabel.includes(q)
      );
    });
  }, [articles, predictionsById, verdictFilter, searchQuery, profileMap]);

  const hasFilters = searchQuery.trim().length > 0 || verdictFilter !== 'ALL';

  const approvedRatio =
    summary.withApprovalCount > 0
      ? summary.recommendedApprovedCount / summary.withApprovalCount
      : null;

  const agreementRatio =
    summary.decidedEvaluatedCount > 0
      ? summary.matchedCount / summary.decidedEvaluatedCount
      : null;

  return (
    <div className="space-y-4">
      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-surface border border-outline-variant rounded-xl p-4 space-y-1">
          <p className="text-[11px] font-semibold text-secondary uppercase tracking-wider">
            Загружено прогнозов
          </p>
          <p className="text-xl font-mono font-bold text-on-surface">
            {summary.loadedCount}
            <span className="text-sm font-normal text-secondary"> / {summary.totalArticles}</span>
          </p>
          <p className="text-[11px] text-secondary">
            READY: {summary.readyCount} • STALE: {summary.staleCount} • PEND: {summary.pendingCount}
          </p>
        </div>

        <div className="bg-surface border border-outline-variant rounded-xl p-4 space-y-1">
          <p className="text-[11px] font-semibold text-secondary uppercase tracking-wider">
            Рек. к одобрению
          </p>
          <p className="text-xl font-mono font-bold text-on-surface">
            {summary.recommendedApprovedCount}
            <span className="text-sm font-normal text-secondary"> / {summary.withApprovalCount}</span>
          </p>
          <p className="text-[11px] text-secondary">
            Доля: <span className="font-mono">{formatPercent(approvedRatio)}</span>
          </p>
        </div>

        <div className="bg-surface border border-outline-variant rounded-xl p-4 space-y-1">
          <p className="text-[11px] font-semibold text-secondary uppercase tracking-wider">
            Совпадение с фактом
          </p>
          <p className="text-xl font-mono font-bold text-on-surface">
            {formatPercent(agreementRatio)}
          </p>
          <p className="text-[11px] text-secondary">
            Совпало: {summary.matchedCount} из {summary.decidedEvaluatedCount}
          </p>
        </div>

        <div className="bg-surface border border-outline-variant rounded-xl p-4 space-y-1">
          <p className="text-[11px] font-semibold text-secondary uppercase tracking-wider">
            Вовлечённость (ср. балл)
          </p>
          <p className="text-xl font-mono font-bold text-on-surface">
            {formatScore(summary.avgEngagementScore)}
          </p>
          <p className="text-[11px] text-secondary font-mono">
            H:{summary.engagementCounts.HIGH} M:{summary.engagementCounts.MEDIUM} L:{summary.engagementCounts.LOW}
          </p>
        </div>
      </div>

      {/* Toolbar */}
      <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
        <div className="relative sm:col-span-4">
          <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-secondary" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            aria-label="Поиск статей"
            placeholder="Поиск по заголовку, автору или #ID..."
            className="w-full h-10 pl-10 pr-9 text-sm rounded-xl border border-outline/70 bg-surface text-on-surface placeholder:text-on-surface-variant/60 focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-colors"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Очистить поиск"
              className="absolute right-3 top-1/2 -translate-y-1/2 text-secondary hover:text-on-surface"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="sm:col-span-3">
          <Select
            value={statusFilter}
            onChange={(val) => {
              setStatusFilter(val as 'ALL' | ArticleStatus);
              setPage(1);
            }}
            options={ARTICLE_STATUS_OPTIONS}
            icon={<Filter className="w-3.5 h-3.5" />}
          />
        </div>

        <div className="sm:col-span-3">
          <Select
            value={verdictFilter}
            onChange={(val) => setVerdictFilter(val as VerdictFilter)}
            options={VERDICT_FILTER_OPTIONS}
          />
        </div>

        <div className="sm:col-span-2 flex justify-end">
          {batchProgress ? (
            <Button
              variant="outline"
              size="sm"
              onClick={stopBatch}
              className="h-10 w-full text-error border-error/40"
            >
              <Square className="w-3.5 h-3.5 mr-1.5" />
              Стоп ({batchProgress.done}/{batchProgress.total})
            </Button>
          ) : (
            <Button
              size="sm"
              onClick={() => void handleLoadPagePredictions()}
              disabled={isLoading || articles.length === 0}
              className="h-10 w-full"
            >
              <Download className="w-3.5 h-3.5 mr-1.5" />
              Загрузить прогнозы
            </Button>
          )}
        </div>
      </div>

      {hasFilters && (
        <div className="flex items-center justify-between gap-2 text-xs text-secondary">
          <span>
            Показано: <strong className="text-on-surface">{filteredArticles.length}</strong> из{' '}
            {articles.length} (всего статей: {totalElements})
          </span>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setSearchQuery('');
              setVerdictFilter('ALL');
            }}
            className="h-7 px-2 text-xs"
          >
            <X className="w-3.5 h-3.5 mr-1" />
            Сбросить фильтры
          </Button>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="p-4 rounded-xl bg-error/10 border border-error/20 text-error text-xs"
        >
          {error}
        </div>
      )}

      {/* Table */}
      <div className="bg-surface rounded-xl border border-outline-variant overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-surface-container border-b border-outline-variant text-secondary font-semibold">
              <tr>
                <th className="py-3 px-4">ID</th>
                <th className="py-3 px-4">Статья и автор</th>
                <th className="py-3 px-4">Статус статьи</th>
                <th className="py-3 px-4">Статус ИИ</th>
                <th className="py-3 px-4">Одобрение</th>
                <th className="py-3 px-4">Вовлечённость</th>
                <th className="py-3 px-4">Сверка</th>
                <th className="py-3 px-4 text-right">Действия</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant">
              {isLoading ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-secondary">
                    Загрузка статей...
                  </td>
                </tr>
              ) : filteredArticles.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-secondary">
                    Статей не найдено.
                  </td>
                </tr>
              ) : (
                filteredArticles.map((article) => {
                  const pred = predictionsById.get(article.id);
                  const authorLabel = resolveAuthorLabel(
                    article.authorAccountId,
                    article.authorDisplayName,
                    profileMap
                  );
                  const agreement = getPredictionAgreement(article.status, pred?.recommendedApproved);

                  return (
                    <tr key={article.id} className="hover:bg-surface-container/50 transition-colors">
                      <td className="py-3.5 px-4 font-mono font-bold text-secondary">
                        #{article.id}
                      </td>
                      <td className="py-3.5 px-4 max-w-xs">
                        <div className="font-semibold text-on-surface truncate" title={article.title}>
                          {article.title}
                        </div>
                        <div className="text-[11px] text-secondary truncate">{authorLabel}</div>
                      </td>
                      <td className="py-3.5 px-4">
                        {article.status ? (
                          <Badge className={`article-status--${article.status} border whitespace-nowrap`}>
                            {ARTICLE_STATUS_LABELS[article.status]}
                          </Badge>
                        ) : (
                          <span className="text-secondary">—</span>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        {pred ? (
                          <PredictionStatusBadge status={pred.status} />
                        ) : (
                          <span className="text-secondary">Не загружен</span>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        {pred && pred.status !== 'PENDING' ? (
                          <ApprovalBar probability={pred.approvalProbability} compact />
                        ) : (
                          <span className="text-secondary">—</span>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        {pred && pred.status !== 'PENDING' ? (
                          <div className="space-y-1">
                            <EngagementBadge
                              level={pred.predictedEngagementLevel}
                              score={pred.predictedEngagementScore}
                              showScore
                            />
                            <EngagementDistributionBar probabilities={pred.engagementProbabilities} compact />
                          </div>
                        ) : (
                          <span className="text-secondary">—</span>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        <AgreementBadge agreement={agreement} />
                      </td>
                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        {pred ? (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() =>
                              onInspect({
                                articleId: article.id,
                                title: article.title,
                                authorLabel,
                                status: article.status,
                                rejectionReason: article.rejectionReason,
                                initialPrediction: pred,
                              })
                            }
                          >
                            <Eye className="w-3.5 h-3.5 mr-1" />
                            Подробнее
                          </Button>
                        ) : (
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={loadingArticleId === article.id}
                            onClick={() => void loadSinglePrediction(article.id)}
                          >
                            {loadingArticleId === article.id ? 'Загрузка...' : 'Загрузить'}
                          </Button>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <Pagination
          currentPage={page}
          totalPages={totalPages}
          onPageChange={setPage}
          disabled={isLoading}
          className="px-4 py-4 border-t border-outline-variant pt-4"
        />
      </div>
    </div>
  );
};
