import React from 'react';
import { Badge } from '@/components/ui/Badge';
import {
  ENGAGEMENT_LEVEL_LABELS,
  PREDICTION_STATUS_LABELS,
  PredictionAgreement,
  computeRiskScore,
  formatPercent,
  formatScore,
} from '@/core/api/predictionHelpers';
import { EngagementLevel, PredictionStatus } from '@/core/api/types';
import { CheckCircle2, Clock, AlertTriangle, XCircle } from 'lucide-react';

const PREDICTION_STATUS_CLASSES: Record<PredictionStatus, string> = {
  READY:
    'bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800',
  STALE:
    'bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/20',
  PENDING:
    'bg-surface-container text-secondary border border-outline-variant',
};

export const PredictionStatusBadge: React.FC<{ status: PredictionStatus }> = ({ status }) => {
  const Icon = status === 'READY' ? CheckCircle2 : status === 'STALE' ? AlertTriangle : Clock;
  return (
    <Badge className={`${PREDICTION_STATUS_CLASSES[status]} gap-1 whitespace-nowrap`}>
      <Icon className="w-3 h-3 shrink-0" />
      {PREDICTION_STATUS_LABELS[status]}
    </Badge>
  );
};

const ENGAGEMENT_CLASSES: Record<EngagementLevel, string> = {
  HIGH: 'bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800',
  MEDIUM: 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/20',
  LOW: 'bg-error/10 text-error border border-error/20',
};

export const EngagementBadge: React.FC<{
  level: EngagementLevel | null | undefined;
  score?: number | null;
  showScore?: boolean;
}> = ({ level, score, showScore = false }) => {
  if (!level) {
    return <span className="text-secondary">—</span>;
  }
  return (
    <div className="inline-flex items-center gap-1.5 flex-wrap">
      <Badge className={`${ENGAGEMENT_CLASSES[level]} whitespace-nowrap`}>
        {ENGAGEMENT_LEVEL_LABELS[level]}
      </Badge>
      {showScore && score != null && Number.isFinite(score) && (
        <span className="font-mono text-[11px] text-secondary" title="Ожидаемый индекс вовлечённости">
          {formatScore(score)}
        </span>
      )}
    </div>
  );
};

export const ApprovalBar: React.FC<{
  probability: number | null | undefined;
  riskScore?: number | null;
  showRiskLabel?: boolean;
  compact?: boolean;
}> = ({ probability, riskScore, showRiskLabel = false, compact = false }) => {
  if (probability == null || !Number.isFinite(probability)) {
    return <span className="text-secondary">—</span>;
  }

  const clamped = Math.max(0, Math.min(1, probability));
  const pct = clamped * 100;
  const effectiveRisk = riskScore ?? computeRiskScore(clamped);
  const isApproved = clamped >= 0.5;
  const fillClass = isApproved ? 'bg-emerald-500' : 'bg-error';

  return (
    <div className={compact ? 'min-w-[116px] space-y-1' : 'space-y-1.5'}>
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <span className={`font-mono font-bold ${isApproved ? 'text-emerald-700 dark:text-emerald-300' : 'text-error'}`}>
          {formatPercent(clamped)}
        </span>
        {showRiskLabel && effectiveRisk != null && (
          <span className="font-mono text-secondary">
            риск {formatPercent(effectiveRisk, 0)}
          </span>
        )}
      </div>
      <div className="relative h-1.5 w-full rounded-full bg-surface-container overflow-hidden">
        <div
          className={`h-full rounded-full transition-all ${fillClass}`}
          style={{ width: `${pct}%` }}
        />
        <span
          aria-hidden="true"
          className="absolute top-0 bottom-0 left-1/2 w-px bg-on-surface/35"
          title="Порог рекомендации: 50%"
        />
      </div>
    </div>
  );
};

export const EngagementDistributionBar: React.FC<{
  probabilities: Record<string, number> | null | undefined;
  compact?: boolean;
}> = ({ probabilities, compact = false }) => {
  if (!probabilities) return null;
  const low = Math.max(0, probabilities.LOW ?? 0);
  const medium = Math.max(0, probabilities.MEDIUM ?? 0);
  const high = Math.max(0, probabilities.HIGH ?? 0);
  const total = low + medium + high;
  if (total <= 0) return null;

  const lowPct = (low / total) * 100;
  const mediumPct = (medium / total) * 100;
  const highPct = (high / total) * 100;

  if (compact) {
    return (
      <div
        className="flex h-1.5 w-24 rounded-full overflow-hidden bg-surface-container"
        title={`LOW: ${formatPercent(low)} • MEDIUM: ${formatPercent(medium)} • HIGH: ${formatPercent(high)}`}
      >
        <div className="bg-error/80" style={{ width: `${lowPct}%` }} />
        <div className="bg-amber-500" style={{ width: `${mediumPct}%` }} />
        <div className="bg-emerald-500" style={{ width: `${highPct}%` }} />
      </div>
    );
  }

  const rows: Array<{ key: EngagementLevel; label: string; value: number; barClass: string; textClass: string }> = [
    {
      key: 'HIGH',
      label: 'Высокая (HIGH ≥ 25)',
      value: high,
      barClass: 'bg-emerald-500',
      textClass: 'text-emerald-700 dark:text-emerald-300',
    },
    {
      key: 'MEDIUM',
      label: 'Средняя (MEDIUM 5–25)',
      value: medium,
      barClass: 'bg-amber-500',
      textClass: 'text-amber-700 dark:text-amber-300',
    },
    {
      key: 'LOW',
      label: 'Низкая (LOW < 5)',
      value: low,
      barClass: 'bg-error',
      textClass: 'text-error',
    },
  ];

  return (
    <div className="space-y-2.5">
      {rows.map((row) => (
        <div key={row.key} className="space-y-1">
          <div className="flex items-center justify-between text-xs">
            <span className="text-secondary">{row.label}</span>
            <span className={`font-mono font-semibold ${row.textClass}`}>
              {formatPercent(row.value)}
            </span>
          </div>
          <div className="h-2 w-full rounded-full bg-surface-container overflow-hidden">
            <div
              className={`h-full rounded-full transition-all ${row.barClass}`}
              style={{ width: `${Math.max(0, Math.min(100, row.value * 100))}%` }}
            />
          </div>
        </div>
      ))}
    </div>
  );
};

export const AgreementBadge: React.FC<{ agreement: PredictionAgreement }> = ({ agreement }) => {
  if (agreement === 'match') {
    return (
      <Badge className="bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 gap-1 whitespace-nowrap">
        <CheckCircle2 className="w-3 h-3 shrink-0" />
        Совпадает
      </Badge>
    );
  }
  if (agreement === 'mismatch') {
    return (
      <Badge className="bg-error/10 text-error border border-error/20 gap-1 whitespace-nowrap">
        <XCircle className="w-3 h-3 shrink-0" />
        Расхождение
      </Badge>
    );
  }
  return <span className="text-secondary">—</span>;
};
