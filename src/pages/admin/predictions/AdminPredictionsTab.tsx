import React, { useCallback, useState } from 'react';
import { ArticlePredictionDto } from '@/core/api/types';
import { EditorQueuePredictionsView } from './EditorQueuePredictionsView';
import { AllArticlesPredictionsView } from './AllArticlesPredictionsView';
import { PredictionDetailsModal, PredictionModalTarget } from './PredictionDetailsModal';
import { Info, ListChecks, Layers } from 'lucide-react';

interface AdminPredictionsTabProps {
  profileMap: Map<number, { displayName?: string | null; username?: string | null }>;
  refreshKey: number;
}

export const AdminPredictionsTab: React.FC<AdminPredictionsTabProps> = ({
  profileMap,
  refreshKey,
}) => {
  const [mode, setMode] = useState<'queue' | 'all'>('queue');
  const [predictionsById, setPredictionsById] = useState<Map<number, ArticlePredictionDto>>(
    () => new Map()
  );
  const [modalTarget, setModalTarget] = useState<PredictionModalTarget | null>(null);

  const handlePredictionsLoaded = useCallback((loaded: ArticlePredictionDto[]) => {
    setPredictionsById((prev) => {
      const next = new Map(prev);
      for (const item of loaded) {
        next.set(item.articleId, item);
      }
      return next;
    });
  }, []);

  const handleSinglePredictionLoaded = useCallback((item: ArticlePredictionDto) => {
    setPredictionsById((prev) => {
      const next = new Map(prev);
      next.set(item.articleId, item);
      return next;
    });
  }, []);

  return (
    <div className="space-y-4">
      {/* Sub-mode switch + info note */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 bg-surface-container p-1 rounded-xl w-fit">
          <button
            type="button"
            onClick={() => setMode('queue')}
            className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
              mode === 'queue'
                ? 'bg-surface text-on-surface'
                : 'text-secondary hover:text-on-surface'
            }`}
          >
            <ListChecks className="w-3.5 h-3.5" />
            <span>Очередь модерации</span>
          </button>
          <button
            type="button"
            onClick={() => setMode('all')}
            className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
              mode === 'all'
                ? 'bg-surface text-on-surface'
                : 'text-secondary hover:text-on-surface'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Все статьи платформы</span>
          </button>
        </div>

        <p className="flex items-center gap-1.5 text-[11px] text-secondary">
          <Info className="w-3.5 h-3.5 shrink-0 text-primary" />
          <span>
            Прогнозы рассчитываются асинхронно и носят рекомендательный характер (порог одобрения 50%).
          </span>
        </p>
      </div>

      {mode === 'queue' ? (
        <EditorQueuePredictionsView
          profileMap={profileMap}
          refreshKey={refreshKey}
          onInspect={setModalTarget}
        />
      ) : (
        <AllArticlesPredictionsView
          profileMap={profileMap}
          predictionsById={predictionsById}
          onPredictionsLoaded={handlePredictionsLoaded}
          refreshKey={refreshKey}
          onInspect={setModalTarget}
        />
      )}

      <PredictionDetailsModal
        target={modalTarget}
        onClose={() => setModalTarget(null)}
        onPredictionLoaded={handleSinglePredictionLoaded}
      />
    </div>
  );
};
