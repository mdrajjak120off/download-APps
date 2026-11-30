import React from 'react';
import {CheckCircle2, Loader2, Pause, Play, RotateCcw, Trash2, X, XCircle} from 'lucide-react';
import type {BatchQueueItem, LanguageCode} from '../types/media';
import {getCopy} from '../lib/i18n';
import {PlatformIcon} from './PlatformIcon';

interface BatchQueuePanelProps {
  items: BatchQueueItem[];
  isPaused: boolean;
  onTogglePause: () => void;
  onCancelRemaining: () => void;
  onClearFinished: () => void;
  onRetryItem: (id: string) => void;
  onRemoveItem: (id: string) => void;
  lang: LanguageCode;
}

export const BatchQueuePanel: React.FC<BatchQueuePanelProps> = ({
  items,
  isPaused,
  onTogglePause,
  onCancelRemaining,
  onClearFinished,
  onRetryItem,
  onRemoveItem,
  lang,
}) => {
  const t = getCopy(lang);
  if (items.length === 0) return null;

  const completedCount = items.filter((i) => i.status === 'completed').length;
  const hasPendingOrActive = items.some(
    (i) => i.status === 'pending' || i.status === 'extracting' || i.status === 'downloading' || i.status === 'saving',
  );
  const hasFinished = items.some(
    (i) => i.status === 'completed' || i.status === 'failed' || i.status === 'cancelled',
  );

  const overallPercent = Math.round(
    items.reduce((acc, item) => {
      if (item.status === 'completed') return acc + 100;
      if (item.status === 'downloading' || item.status === 'saving') return acc + item.percent;
      if (item.status === 'extracting') return acc + 5;
      return acc;
    }, 0) / items.length,
  );

  const statusLabel = (status: BatchQueueItem['status']) => {
    switch (status) {
      case 'pending':
        return t.batchStatusPending;
      case 'extracting':
        return t.batchStatusExtracting;
      case 'downloading':
        return t.batchStatusDownloading;
      case 'saving':
        return t.batchStatusSaving;
      case 'completed':
        return t.batchStatusCompleted;
      case 'failed':
        return t.batchStatusFailed;
      case 'cancelled':
        return t.batchStatusCancelled;
    }
  };

  return (
    <section
      aria-label={t.batchQueueTitle}
      className="mt-6 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 overflow-hidden"
    >
      {/* Queue Header & Controls */}
      <div className="p-4 sm:p-6 border-b border-slate-200 dark:border-slate-800">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-3">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                {t.batchQueueTitle}
              </h2>
              <span className="text-xs font-mono tabular-nums text-blue-600 dark:text-blue-400">
                {completedCount} / {items.length}
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {t.batchSequentialNote}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {hasPendingOrActive && (
              <>
                <button
                  type="button"
                  onClick={onTogglePause}
                  className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {isPaused ? (
                    <>
                      <Play className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{t.batchResume}</span>
                    </>
                  ) : (
                    <>
                      <Pause className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{t.batchPause}</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={onCancelRemaining}
                  className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{t.batchCancelRemaining}</span>
                </button>
              </>
            )}

            {hasFinished && (
              <button
                type="button"
                onClick={onClearFinished}
                className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t.batchClearDone}</span>
              </button>
            )}
          </div>
        </div>

        {/* Overall Batch Progress Bar */}
        <div className="mt-4 h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
          <div
            className="h-full rounded-full bg-blue-600 transition-all duration-300"
            style={{width: `${Math.max(2, overallPercent)}%`}}
          />
        </div>
      </div>

      {/* Sequential Queue Rows */}
      <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
        {items.map((item, idx) => {
          const isActive = item.status === 'extracting' || item.status === 'downloading' || item.status === 'saving';
          return (
            <div key={item.id} className="px-4 sm:px-6 py-4">
              <div className="flex items-start justify-between gap-4">
                <div className="flex items-start gap-3 min-w-0 flex-1">
                  <span className="mt-0.5 text-xs font-mono tabular-nums text-slate-400 dark:text-slate-500 shrink-0">
                    {String(idx + 1).padStart(2, '0')}
                  </span>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <span className="inline-flex items-center gap-1 font-medium text-blue-600 dark:text-blue-400 capitalize">
                        <PlatformIcon platform={item.platform} className="w-3.5 h-3.5" />
                        {item.platform}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">{item.qualityLabel}</span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={`inline-flex items-center gap-1 font-medium ${
                          item.status === 'completed'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : item.status === 'failed' || item.status === 'cancelled'
                              ? 'text-rose-600 dark:text-rose-400'
                              : isActive
                                ? 'text-blue-600 dark:text-blue-400'
                                : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {isActive && <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />}
                        {item.status === 'completed' && <CheckCircle2 className="w-3 h-3" aria-hidden="true" />}
                        {statusLabel(item.status)}
                      </span>
                    </div>

                    <p className="mt-1 text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                      {item.title}
                    </p>

                    {item.title !== item.url && (
                      <p className="mt-0.5 text-xs text-slate-400 dark:text-slate-500 truncate font-mono">
                        {item.url}
                      </p>
                    )}

                    {item.error && (
                      <p className="mt-1 text-xs text-rose-600 dark:text-rose-400">
                        {item.error}
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {isActive && (
                    <span className="text-xs font-mono tabular-nums text-blue-600 dark:text-blue-400">
                      {item.percent}%
                    </span>
                  )}

                  {(item.status === 'failed' || item.status === 'cancelled') && (
                    <button
                      type="button"
                      onClick={() => onRetryItem(item.id)}
                      className="inline-flex items-center gap-1 min-h-[38px] px-3 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-100 transition-colors cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{t.batchRetry}</span>
                    </button>
                  )}

                  {item.status !== 'downloading' && item.status !== 'saving' && (
                    <button
                      type="button"
                      onClick={() => onRemoveItem(item.id)}
                      aria-label={t.deleteItem}
                      className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>

              {isActive && (
                <div className="mt-3 pl-7">
                  <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-blue-600 transition-all duration-300"
                      style={{width: `${Math.max(4, item.percent)}%`}}
                    />
                  </div>
                  {item.speed && (
                    <p className="mt-1 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {item.speed}
                    </p>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
};
