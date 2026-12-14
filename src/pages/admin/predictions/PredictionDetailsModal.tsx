import React, { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { predictionsApi } from '@/core/api/predictionsApi';
import {
  ARTICLE_STATUS_LABELS,
  computeRiskScore,
  formatCalculatedAt,
  formatPercent,
  formatScore,
  getPredictionAgreement,
} from '@/core/api/predictionHelpers';
import { ArticlePredictionDto, ArticleStatus } from '@/core/api/types';
import {
  AgreementBadge,
  ApprovalBar,
  EngagementBadge,
  EngagementDistributionBar,
  PredictionStatusBadge,
} from './PredictionVisuals';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  ExternalLink,
  Lightbulb,
  RefreshCw,
} from 'lucide-react';

export interface PredictionModalTarget {
  articleId: number;
  title: string;
  authorLabel: string;
  status?: ArticleStatus;
  rejectionReason?: string | null;
  initialPrediction?: ArticlePredictionDto | null;
}

interface PredictionDetailsModalProps {
  target: PredictionModalTarget | null;
  onClose: () => void;
  onPredictionLoaded?: (prediction: ArticlePredictionDto) => void;
}

export const PredictionDetailsModal: React.FC<PredictionDetailsModalProps> = ({
  target,
  onClose,
  onPredictionLoaded,
}) => {
  const [prediction, setPrediction] = useState<ArticlePredictionDto | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadPrediction = useCallback(
    async (articleId: number, force = false) => {
      setIsLoading(true);
      setError(null);
      try {
        const data = await predictionsApi.getArticlePrediction(articleId, { force });
        setPrediction(data);
        onPredictionLoaded?.(data);
      } catch (err) {
        setError((err as Error).message || 'Не удалось загрузить прогноз ИИ');
      } finally {
        setIsLoading(false);
      }
    },
    [onPredictionLoaded]
  );

  useEffect(() => {
    if (!target) {
      setPrediction(null);
      setError(null);
      return;
    }
    setPrediction(target.initialPrediction ?? null);
    void loadPrediction(target.articleId, false);
  }, [target, loadPrediction]);

  if (!target) return null;

  const riskScore = computeRiskScore(prediction?.approvalProbability);
  const agreement = getPredictionAgreement(target.status, prediction?.recommendedApproved);

  return (
    <Modal
      isOpen={Boolean(target)}
      onClose={onClose}
      title={`Прогноз ИИ для статьи #${target.articleId}`}
      maxWidth="lg"
    >
      <div className="space-y-5 max-h-[75vh] overflow-y-auto pr-1">
        {/* Context Header */}
        <div className="space-y-2 pb-4 border-b border-outline-variant">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-xs font-bold text-secondary">#{target.articleId}</span>
              {target.status && (
                <Badge className={`article-status--${target.status} border`}>
                  {ARTICLE_STATUS_LABELS[target.status]}
                </Badge>
              )}
              {prediction && <PredictionStatusBadge status={prediction.status} />}
            </div>

            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => void loadPrediction(target.articleId, true)}
                disabled={isLoading}
              >
                <RefreshCw className={`w-3.5 h-3.5 mr-1 ${isLoading ? 'animate-spin' : ''}`} />
                Обновить
              </Button>
              <Link
                to={`/article/${target.articleId}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
              >
                Открыть статью
                <ExternalLink className="w-3 h-3" />
              </Link>
            </div>
          </div>

          <h3 className="text-base font-bold text-on-surface leading-snug">{target.title}</h3>
          <p className="text-xs text-secondary">Автор: {target.authorLabel}</p>
        </div>

        {/* Loading / Error */}
        {error && (
          <div
            role="alert"
            className="p-3.5 rounded-xl bg-error/10 border border-error/20 text-error text-xs"
          >
            {error}
          </div>
        )}

        {isLoading && !prediction ? (
          <div className="py-10 text-center text-xs text-secondary animate-pulse">
            Загрузка прогноза нейросети...
          </div>
        ) : prediction ? (
          <>
            {/* Status callouts */}
            {prediction.status === 'PENDING' && (
              <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-surface-container border border-outline-variant text-xs text-secondary">
                <Clock className="w-4 h-4 shrink-0 mt-0.5 text-primary" />
                <div>
                  <p className="font-semibold text-on-surface">Прогноз ещё рассчитывается или недоступен</p>
                  <p className="mt-0.5">
                    Пересчёт запускается асинхронно при изменении статьи. Нажмите «Обновить» чуть позже.
                  </p>
                </div>
              </div>
            )}

            {prediction.status === 'STALE' && (
              <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/20 text-xs text-amber-800 dark:text-amber-200">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold">Показаны предыдущие значения прогноза</p>
                  <p className="mt-0.5 opacity-90">
                    Текст, обложка или количество изображений изменились после последнего расчёта. Новый прогноз обновится автоматически.
                  </p>
                </div>
              </div>
            )}

            {/* Main prediction cards */}
            {prediction.status !== 'PENDING' && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Moderation card */}
                <div className="p-4 rounded-xl bg-surface-container/50 border border-outline-variant space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-secondary">Оценка модерации</span>
                    {prediction.recommendedApproved != null && (
                      <Badge
                        className={
                          prediction.recommendedApproved
                            ? 'bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                            : 'bg-error/10 text-error border border-error/20'
                        }
                      >
                        {prediction.recommendedApproved ? 'Рекомендовано одобрить' : 'Высокий риск отклонения'}
                      </Badge>
                    )}
                  </div>

                  <div className="flex items-baseline justify-between gap-2">
                    <div>
                      <p className="text-2xl font-mono font-bold text-on-surface">
                        {formatPercent(prediction.approvalProbability)}
                      </p>
                      <p className="text-[11px] text-secondary">вероятность одобрения (порог 50%)</p>
                    </div>
                    <div className="text-right">
                      <p className="text-sm font-mono font-semibold text-on-surface">
                        {formatPercent(riskScore)}
                      </p>
                      <p className="text-[11px] text-secondary">индекс риска</p>
                    </div>
                  </div>

                  <ApprovalBar probability={prediction.approvalProbability} riskScore={riskScore} />

                  {agreement !== 'pending' && (
                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-outline-variant text-xs">
                      <span className="text-secondary">Сверка с решением:</span>
                      <AgreementBadge agreement={agreement} />
                    </div>
                  )}

                  {target.status === 'REJECTED' && target.rejectionReason && (
                    <div className="pt-2 border-t border-outline-variant text-[11px] text-secondary">
                      <span className="font-semibold text-on-surface">Причина отклонения:</span>{' '}
                      {target.rejectionReason}
                    </div>
                  )}
                </div>

                {/* Engagement card */}
                <div className="p-4 rounded-xl bg-surface-container/50 border border-outline-variant space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-secondary">Прогноз вовлечённости</span>
                    <EngagementBadge level={prediction.predictedEngagementLevel} />
                  </div>

                  <div>
                    <p className="text-2xl font-mono font-bold text-on-surface">
                      {formatScore(prediction.predictedEngagementScore)}
                    </p>
                    <p className="text-[11px] text-secondary">
                      ожидаемый индекс за 7 дней (LOW &lt; 5, MED 5–25, HIGH ≥ 25)
                    </p>
                  </div>

                  <EngagementDistributionBar probabilities={prediction.engagementProbabilities} />
                </div>
              </div>
            )}

            {/* Recommendations */}
            <div className="p-4 rounded-xl bg-surface border border-outline-variant space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-on-surface">
                <Lightbulb className="w-4 h-4 text-primary shrink-0" />
                Рекомендации системы
              </div>
              {prediction.recommendations.length === 0 ? (
                <div className="flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-300">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>Замечаний по базовым параметрам материала нет.</span>
                </div>
              ) : (
                <ul className="space-y-1.5 text-xs text-secondary list-disc pl-5">
                  {prediction.recommendations.map((rec, index) => (
                    <li key={index} className="leading-relaxed">
                      {rec}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Metadata */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs p-3.5 rounded-xl bg-surface-container/40 border border-outline-variant">
              <div>
                <p className="text-[11px] text-secondary">Модель</p>
                <p className="font-mono font-semibold text-on-surface truncate">
                  {prediction.modelName || '—'}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-secondary">Версия / эпоха</p>
                <p className="font-mono font-semibold text-on-surface">
                  {prediction.modelVersion ? `v.${prediction.modelVersion}` : '—'}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-secondary">Рассчитано</p>
                <p className="font-mono font-semibold text-on-surface">
                  {formatCalculatedAt(prediction.calculatedAt)}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-secondary">Флаг stale</p>
                <p className="font-mono font-semibold text-on-surface">
                  {prediction.stale ? 'true' : 'false'}
                </p>
              </div>
            </div>

            {/* Raw JSON contract inspector */}
            <details className="rounded-xl border border-outline-variant bg-surface-container/30 overflow-hidden">
              <summary className="px-4 py-2.5 text-xs font-semibold text-secondary hover:text-on-surface cursor-pointer select-none">
                Сырой JSON ответа API
              </summary>
              <pre className="px-4 pb-4 pt-1 text-[11px] font-mono text-on-surface overflow-x-auto leading-relaxed">
                {JSON.stringify(prediction, null, 2)}
              </pre>
            </details>
          </>
        ) : null}
      </div>
    </Modal>
  );
};
