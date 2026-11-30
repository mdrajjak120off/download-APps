import React from 'react';
import {Download, Play, Share2, Trash2, XCircle, Film, Music, FolderDown} from 'lucide-react';
import type {ActiveDownloadItem, LanguageCode, SavedMediaRecord} from '../types/media';
import {getCopy} from '../lib/i18n';
import {canUseMobileShare} from '../lib/mobileStorage';
import {PlatformIcon} from './PlatformIcon';

interface DownloadsManagerProps {
  activeJobs: ActiveDownloadItem[];
  savedRecords: SavedMediaRecord[];
  onCancelJob: (jobId: string) => void;
  onPlayRecord: (record: SavedMediaRecord) => void;
  onSaveRecordToDevice: (record: SavedMediaRecord) => void;
  onShareRecord: (record: SavedMediaRecord) => void;
  onDeleteRecord: (id: string) => void;
  onGoToDownloader: () => void;
  lang: LanguageCode;
}

function formatSize(bytes: number | null): string {
  if (!bytes || bytes <= 0) return '--';
  const units = ['B', 'KB', 'MB', 'GB'];
  let i = 0;
  let val = bytes;
  while (val >= 1024 && i < units.length - 1) {
    val /= 1024;
    i += 1;
  }
  return `${val >= 100 ? val.toFixed(0) : val.toFixed(1)} ${units[i]}`;
}

export const DownloadsManager: React.FC<DownloadsManagerProps> = ({
  activeJobs,
  savedRecords,
  onCancelJob,
  onPlayRecord,
  onSaveRecordToDevice,
  onShareRecord,
  onDeleteRecord,
  onGoToDownloader,
  lang,
}) => {
  const t = getCopy(lang);
  const mobileShareReady = canUseMobileShare();

  const stageLabel = (job: ActiveDownloadItem) => {
    if (job.transferStage === 'saving') return t.stageSaving;
    if (job.stage === 'queued') return t.stageQueued;
    if (job.stage === 'downloading') return t.stageDownloading;
    if (job.stage === 'merging') return t.stageMerging;
    if (job.stage === 'converting') return t.stageConverting;
    if (job.stage === 'ready') return t.stageReady;
    if (job.stage === 'cancelled') return t.stageCancelled;
    return t.stageError;
  };

  return (
    <div className="space-y-8">
      {/* Active Downloads Section */}
      {activeJobs.length > 0 && (
        <section className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-5 sm:p-6">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white mb-4">
            {t.activeQueueTitle}
          </h2>
          <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
            {activeJobs.map((job) => {
              const isFinished = job.stage === 'ready' || job.stage === 'error' || job.stage === 'cancelled';
              return (
                <div key={job.jobId} className="py-4 first:pt-1 last:pb-1">
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                        <PlatformIcon platform={job.platform} className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                        <span className="font-mono uppercase">{job.ext}</span>
                        <span aria-hidden="true">·</span>
                        <span>{job.quality}</span>
                        <span aria-hidden="true">·</span>
                        <span className={job.stage === 'error' ? 'text-rose-600 dark:text-rose-400 font-medium' : 'text-blue-600 dark:text-blue-400 font-medium'}>
                          {stageLabel(job)}
                        </span>
                      </div>
                      <p className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {job.title}
                      </p>
                      {job.error && (
                        <p className="mt-1 text-xs text-rose-600 dark:text-rose-400">
                          {job.error}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <span className="text-sm font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                        {job.percent}%
                      </span>
                      {!isFinished && (
                        <button
                          type="button"
                          onClick={() => onCancelJob(job.jobId)}
                          aria-label={t.cancelDownload}
                          className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
                        >
                          <XCircle className="w-5 h-5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Progress Bar */}
                  <div className="mt-3 h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${
                        job.stage === 'error'
                          ? 'bg-rose-500'
                          : job.stage === 'ready'
                            ? 'bg-emerald-500'
                            : 'bg-blue-600'
                      }`}
                      style={{width: `${Math.max(3, job.percent)}%`}}
                    />
                  </div>
                  <div className="mt-1.5 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                    <span>
                      {formatSize(job.downloadedBytes)} / {formatSize(job.totalBytes)}
                    </span>
                    <span>
                      {job.speed} {job.eta && job.eta !== '--' ? `· ETA ${job.eta}` : ''}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Saved Media Library */}
      <section className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-5 sm:p-6">
        <div className="flex items-center justify-between gap-4 mb-4">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            {t.savedLibraryTitle}
          </h2>
          <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
            {savedRecords.length} {lang === 'bn' ? 'টি ফাইল' : 'files'}
          </span>
        </div>

        {savedRecords.length === 0 ? (
          <div className="py-12 text-center">
            <div className="mx-auto w-12 h-12 rounded-2xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-500 dark:text-slate-400">
              <FolderDown className="w-6 h-6" aria-hidden="true" />
            </div>
            <h3 className="mt-4 text-base font-semibold text-slate-900 dark:text-white">
              {t.emptyDownloadsTitle}
            </h3>
            <p className="mt-1.5 max-w-md mx-auto text-sm text-slate-600 dark:text-slate-400">
              {t.emptyDownloadsDesc}
            </p>
            <button
              type="button"
              onClick={onGoToDownloader}
              className="mt-5 inline-flex items-center justify-center h-11 px-5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold transition-colors cursor-pointer"
            >
              {t.goToDownloader}
            </button>
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
            {savedRecords.map((item) => {
              const isAudio = item.ext === 'mp3' || item.ext === 'm4a';
              return (
                <div
                  key={item.id}
                  className="py-4 first:pt-1 last:pb-1 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div className="flex items-start gap-3.5 min-w-0">
                    <div className="w-11 h-11 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center shrink-0 text-blue-600 dark:text-blue-400">
                      {isAudio ? <Music className="w-5 h-5" /> : <Film className="w-5 h-5" />}
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {item.title}
                      </h3>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                        <span className="inline-flex items-center gap-1">
                          <PlatformIcon platform={item.platform} className="w-3.5 h-3.5" />
                          <span className="capitalize">{item.platform}</span>
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">{item.quality}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">{formatSize(item.sizeBytes)}</span>
                        <span aria-hidden="true">·</span>
                        <span className="truncate max-w-[180px]">{item.savedToLocation}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onPlayRecord(item)}
                      className="inline-flex items-center gap-1.5 min-h-[44px] px-3.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-900 dark:text-slate-100 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Play className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{t.playMedia}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onSaveRecordToDevice(item)}
                      className="inline-flex items-center gap-1.5 min-h-[44px] px-3.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{t.saveToPhone}</span>
                    </button>

                    {mobileShareReady && (
                      <button
                        type="button"
                        onClick={() => onShareRecord(item)}
                        aria-label={t.shareGallery}
                        className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
                      >
                        <Share2 className="w-4 h-4" />
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => onDeleteRecord(item.id)}
                      aria-label={t.deleteItem}
                      className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
