import React, {useState} from 'react';
import {Download, Film, Music, Loader2} from 'lucide-react';
import type {ExtractedMediaInfo, LanguageCode, MediaFormatOption} from '../types/media';
import {apiUrl} from '../lib/api';
import {getCopy} from '../lib/i18n';
import {PlatformIcon} from './PlatformIcon';

interface QualitySelectorProps {
  media: ExtractedMediaInfo;
  onStartDownload: (format: MediaFormatOption) => void;
  startingFormatId: string | null;
  lang: LanguageCode;
}

export const QualitySelector: React.FC<QualitySelectorProps> = ({
  media,
  onStartDownload,
  startingFormatId,
  lang,
}) => {
  const t = getCopy(lang);
  const [thumbFailed, setThumbFailed] = useState(false);

  const videoFormats = media.formats.filter((f) => f.kind === 'video');
  const audioFormats = media.formats.filter((f) => f.kind === 'audio');

  const proxiedThumb = media.thumbnailUrl
    ? apiUrl(`/api/thumbnail?url=${encodeURIComponent(media.thumbnailUrl)}`)
    : null;

  return (
    <section
      aria-label={t.selectQualityTitle}
      className="mt-6 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 overflow-hidden"
    >
      {/* Media Overview Header */}
      <div className="p-4 sm:p-6 flex flex-col sm:flex-row gap-5 border-b border-slate-200 dark:border-slate-800">
        <div className="relative w-full sm:w-56 aspect-video rounded-xl overflow-hidden bg-slate-100 dark:bg-slate-800 shrink-0">
          {proxiedThumb && !thumbFailed ? (
            <img
              src={proxiedThumb}
              alt={media.title}
              referrerPolicy="no-referrer"
              onError={() => setThumbFailed(true)}
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center gap-2 bg-gradient-to-br from-slate-800 to-slate-900 text-slate-300 p-4">
              <PlatformIcon platform={media.platform} className="w-8 h-8 text-blue-400" />
              <span className="text-xs font-medium text-center line-clamp-1">{media.platformLabel}</span>
            </div>
          )}
          {media.durationLabel && media.durationLabel !== '0:00' && (
            <span className="absolute bottom-2 right-2 px-2 py-0.5 rounded-md bg-black/75 text-white text-xs font-mono tabular-nums">
              {media.durationLabel}
            </span>
          )}
        </div>

        <div className="flex-1 min-w-0 flex flex-col justify-center">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1.5 font-medium text-blue-600 dark:text-blue-400">
              <PlatformIcon platform={media.platform} className="w-3.5 h-3.5" />
              {media.platformLabel}
            </span>
            <span aria-hidden="true">·</span>
            <span className="truncate max-w-[200px]">{media.author}</span>
            {media.durationLabel !== '0:00' && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">{media.durationLabel}</span>
              </>
            )}
          </div>
          <h2 className="mt-2 text-lg sm:text-xl font-semibold text-slate-900 dark:text-white leading-snug line-clamp-2">
            {media.title}
          </h2>
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            {t.selectQualityTitle}
          </p>
        </div>
      </div>

      {/* Formats List */}
      <div className="grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800">
        {/* Video Column */}
        <div className="p-4 sm:p-6">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white mb-3">
            <Film className="w-4 h-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
            <span>{t.videoFormats}</span>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
            {videoFormats.map((fmt) => {
              const isStarting = startingFormatId === fmt.id;
              return (
                <div key={fmt.id} className="py-3.5 first:pt-1 last:pb-1 flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {fmt.label}
                      </span>
                      <span className="text-xs font-mono tabular-nums text-blue-600 dark:text-blue-400">
                        {fmt.quality}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 truncate">
                      {fmt.note} · <span className="font-mono tabular-nums">{fmt.sizeLabel}</span>
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={startingFormatId !== null}
                    onClick={() => onStartDownload(fmt)}
                    className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                  >
                    {isStarting ? (
                      <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <Download className="w-4 h-4" aria-hidden="true" />
                    )}
                    <span>{isStarting ? t.startingBtn : t.downloadBtn}</span>
                  </button>
                </div>
              );
            })}
          </div>
        </div>

        {/* Audio Column */}
        <div className="p-4 sm:p-6">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white mb-3">
            <Music className="w-4 h-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            <span>{t.audioFormats}</span>
          </div>
          {audioFormats.length > 0 ? (
            <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {audioFormats.map((fmt) => {
                const isStarting = startingFormatId === fmt.id;
                return (
                  <div key={fmt.id} className="py-3.5 first:pt-1 last:pb-1 flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {fmt.label}
                        </span>
                        <span className="text-xs font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                          {fmt.quality}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 truncate">
                        {fmt.note} · <span className="font-mono tabular-nums">{fmt.sizeLabel}</span>
                      </p>
                    </div>

                    <button
                      type="button"
                      disabled={startingFormatId !== null}
                      onClick={() => onStartDownload(fmt)}
                      className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 disabled:opacity-60 text-white text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                    >
                      {isStarting ? (
                        <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                      ) : (
                        <Download className="w-4 h-4" aria-hidden="true" />
                      )}
                      <span>{isStarting ? t.startingBtn : t.downloadBtn}</span>
                    </button>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="text-xs text-slate-500 dark:text-slate-400 py-4">
              {lang === 'bn'
                ? 'এই ওয়েবসাইটের সরাসরি মিডিয়া স্ট্রিমের জন্য ভিডিও ফরম্যাট উপলব্ধ।'
                : 'Direct video stream detected for this webpage.'}
            </p>
          )}
        </div>
      </div>
    </section>
  );
};
