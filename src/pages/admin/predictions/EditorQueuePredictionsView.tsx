import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { predictionsApi } from '@/core/api/predictionsApi';
import {
  formatCalculatedAt,
  formatPercent,
  formatScore,
  resolveAuthorLabel,
  summarizeQueuePredictions,
} from '@/core/api/predictionHelpers';
import {
  EditorPendingArticleResponse,
  EditorQueueSortBy,
  EngagementLevel,
  PredictionStatus,
} from '@/core/api/types';
import { Button } from '@/components/ui/Button';
import { Select, SelectOption } from '@/components/ui/Select';
import { Pagination } from '@/components/ui/Pagination';
import {
  ApprovalBar,
  EngagementBadge,
  PredictionStatusBadge,
} from './PredictionVisuals';
import { PredictionModalTarget } from './PredictionDetailsModal';
import {
  ArrowUpDown,
  ExternalLink,
  Eye,
  Filter,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';

const PAGE_SIZE = 20;

const SORT_OPTIONS: SelectOption[] = [
  { value: 'default', label: 'По дате поступления' },
  { value: 'risk', label: 'Высокий риск сначала' },
  { value: 'engagement', label: 'Высокая вовлечённость сначала' },
];

const PREDICTION_STATUS_OPTIONS: SelectOption[] = [
  { value: 'ALL', label: 'Все статусы ИИ' },
  { value: 'READY', label: 'Актуальные (READY)' },
  { value: 'STALE', label: 'Устаревшие (STALE)' },
  { value: 'PENDING', label: 'Ожидают расчёта (PENDING)' },
];

const ENGAGEMENT_OPTIONS: SelectOption[] = [
  { value: 'ALL', label: 'Любая вовлечённость' },
  { value: 'HIGH', label: 'Высокая (HIGH)' },
  { value: 'MEDIUM', label: 'Средняя (MEDIUM)' },
  { value: 'LOW', label: 'Низкая (LOW)' },
];

interface EditorQueuePredictionsViewProps {
  profileMap: Map<number, { displayName?: string | null; username?: string | null }>;
  refreshKey: number;
  onInspect: (target: PredictionModalTarget) => void;
}

export const EditorQueuePredictionsView: React.FC<EditorQueuePredictionsViewProps> = ({
  profileMap,
  refreshKey,
  onInspect,
}) => {
  const [items, setItems] = useState<EditorPendingArticleResponse[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalElements, setTotalElements] = useState(0);
  const [sortBy, setSortBy] = useState<EditorQueueSortBy>('default');

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | PredictionStatus>('ALL');
  const [engagementFilter, setEngagementFilter] = useState<'ALL' | EngagementLevel>('ALL');

  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadQueue = useCallback(
    async (force = false) => {
      setIsLoading(true);
      setError(null);
      try {
        const data = await predictionsApi.getEditorQueue(page - 1, PAGE_SIZE, sortBy, { force });
        setItems(data.content);
        setTotalPages(Math.max(1, data.totalPages));
        setTotalElements(data.totalElements);
      } catch (err) {
        setError((err as Error).message || 'Не удалось загрузить очередь модерации с прогнозами');
      } finally {
        setIsLoading(false);
      }
    },
    [page, sortBy]
  );

  useEffect(() => {
    void loadQueue(refreshKey > 0);
  }, [loadQueue, refreshKey]);

  const summary = useMemo(() => summarizeQueuePredictions(items), [items]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      if (statusFilter !== 'ALL' && item.predictionStatus !== statusFilter) return false;
      if (engagementFilter !== 'ALL' && item.predictedEngagementLevel !== engagementFilter) return false;
      if (!q) return true;
      const authorLabel = resolveAuthorLabel(item.authorAccountId, null, profileMap).toLowerCase();
      return (
        item.title.toLowerCase().includes(q) ||
        String(item.id).includes(q) ||
        authorLabel.includes(q)
      );
    });
  }, [items, searchQuery, statusFilter, engagementFilter, profileMap]);

  const hasFilters =
    searchQuery.trim().length > 0 || statusFilter !== 'ALL' || engagementFilter !== 'ALL';

  const resetFilters = () => {
    setSearchQuery('');
    setStatusFilter('ALL');
    setEngagementFilter('ALL');
  };

  return (
    <div className="space-y-4">
      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-surface border border-outline-variant rounded-xl p-4 space-y-1">
          <p className="text-[11px] font-semibold text-secondary uppercase tracking-wider">
            Готовность прогнозов
          </p>
          <p className="text-xl font-mono font-bold text-on-surface">
            {summary.readyCount}
            <span className="text-sm font-normal text-secondary"> / {summary.total}</span>
          </p>
          <p className="text-[11px] text-secondary">
            Устарели: {summary.staleCount} • Ожидают: {summary.pendingCount}
          </p>
        </div>

        <div className="bg-surface border border-outline-variant rounded-xl p-4 space-y-1">
          <p className="text-[11px] font-semibold text-secondary uppercase tracking-wider">
            Высокий риск (≥ 50%)
          </p>
          <p className="text-xl font-mono font-bold text-on-surface">
            {summary.highRiskCount}
          </p>
          <p className="text-[11px] text-secondary">
            Средний риск: <span className="font-mono">{formatPercent(summary.avgRiskScore)}</span>
          </p>
        </div>

        <div className="bg-surface border border-outline-variant rounded-xl p-4 space-y-1">
          <p className="text-[11px] font-semibold text-secondary uppercase tracking-wider">
            Ср. балл вовлечённости
          </p>
          <p className="text-xl font-mono font-bold text-on-surface">
            {formatScore(summary.avgEngagementScore)}
          </p>
          <p className="text-[11px] text-secondary font-mono">
            H:{summary.engagementCounts.HIGH} M:{summary.engagementCounts.MEDIUM} L:{summary.engagementCounts.LOW}
          </p>
        </div>

        <div className="bg-surface border border-outline-variant rounded-xl p-4 space-y-1">
          <p className="text-[11px] font-semibold text-secondary uppercase tracking-wider">
            Модель на странице
          </p>
          <p className="text-xl font-mono font-bold text-on-surface">
            {summary.latestModelVersion ? `v.${summary.latestModelVersion}` : '—'}
          </p>
          <p className="text-[11px] text-secondary truncate">
            {summary.latestCalculatedAt ? formatCalculatedAt(summary.latestCalculatedAt) : 'Нет расчётов'}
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
            aria-label="Поиск в очереди модерации"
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
            value={sortBy}
            onChange={(val) => {
              setSortBy(val as EditorQueueSortBy);
              setPage(1);
            }}
            options={SORT_OPTIONS}
            icon={<ArrowUpDown className="w-3.5 h-3.5" />}
          />
        </div>

        <div className="sm:col-span-2">
          <Select
            value={statusFilter}
            onChange={(val) => setStatusFilter(val as 'ALL' | PredictionStatus)}
            options={PREDICTION_STATUS_OPTIONS}
            icon={<Filter className="w-3.5 h-3.5" />}
          />
        </div>

        <div className="sm:col-span-2">
          <Select
            value={engagementFilter}
            onChange={(val) => setEngagementFilter(val as 'ALL' | EngagementLevel)}
            options={ENGAGEMENT_OPTIONS}
          />
        </div>

        <div className="sm:col-span-1 flex justify-end">
          <Button
            variant="outline"
            size="sm"
            onClick={() => void loadQueue(true)}
            disabled={isLoading}
            className="h-10 w-full sm:w-auto px-3"
            title="Обновить очередь"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
          </Button>
        </div>
      </div>

      {hasFilters && (
        <div className="flex items-center justify-between gap-2 text-xs text-secondary">
          <span>
            Найдено на странице: <strong className="text-on-surface">{filteredItems.length}</strong> из{' '}
            {items.length} (всего в очереди: {totalElements})
          </span>
          <Button variant="ghost" size="sm" onClick={resetFilters} className="h-7 px-2 text-xs">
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
                <th className="py-3 px-4">Статус ИИ</th>
                <th className="py-3 px-4">Одобрение / Риск</th>
                <th className="py-3 px-4">Вовлечённость</th>
                <th className="py-3 px-4">Расчёт</th>
                <th className="py-3 px-4 text-right">Действия</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant">
              {isLoading ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-secondary">
                    Загрузка очереди модерации...
                  </td>
                </tr>
              ) : filteredItems.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-secondary">
                    {items.length === 0
                      ? 'В очереди модерации пока нет статей.'
                      : 'По выбранным фильтрам ничего не найдено.'}
                  </td>
                </tr>
              ) : (
                filteredItems.map((item) => {
                  const authorLabel = resolveAuthorLabel(item.authorAccountId, null, profileMap);
                  return (
                    <tr key={item.id} className="hover:bg-surface-container/50 transition-colors">
                      <td className="py-3.5 px-4 font-mono font-bold text-secondary">
                        #{item.id}
                      </td>
                      <td className="py-3.5 px-4 max-w-xs">
                        <div className="font-semibold text-on-surface truncate" title={item.title}>
                          {item.title}
                        </div>
                        <div className="text-[11px] text-secondary truncate">{authorLabel}</div>
                      </td>
                      <td className="py-3.5 px-4">
                        <PredictionStatusBadge status={item.predictionStatus} />
                      </td>
                      <td className="py-3.5 px-4">
                        <ApprovalBar
                          probability={item.approvalProbability}
                          riskScore={item.riskScore}
                          showRiskLabel
                          compact
                        />
                      </td>
                      <td className="py-3.5 px-4">
                        <EngagementBadge
                          level={item.predictedEngagementLevel}
                          score={item.predictedEngagementScore}
                          showScore
                        />
                      </td>
                      <td className="py-3.5 px-4 text-secondary whitespace-nowrap">
                        <div className="font-mono text-[11px]">
                          {item.modelVersion ? `v.${item.modelVersion}` : '—'}
                        </div>
                        <div className="text-[11px]">{formatCalculatedAt(item.calculatedAt)}</div>
                      </td>
                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() =>
                              onInspect({
                                articleId: item.id,
                                title: item.title,
                                authorLabel,
                                status: item.status,
                              })
                            }
                          >
                            <Eye className="w-3.5 h-3.5 mr-1" />
                            Подробнее
                          </Button>
                          <Link
                            to={`/article/${item.id}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center justify-center p-1.5 rounded-lg text-secondary hover:text-on-surface hover:bg-surface-container transition-colors"
                            title="Открыть статью"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </Link>
                        </div>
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
