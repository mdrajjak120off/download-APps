import React, {useEffect, useMemo} from 'react';
import {X} from 'lucide-react';
import type {SavedMediaRecord} from '../types/media';

interface MediaPlayerModalProps {
  record: SavedMediaRecord | null;
  onClose: () => void;
}

export const MediaPlayerModal: React.FC<MediaPlayerModalProps> = ({record, onClose}) => {
  const objectUrl = useMemo(() => {
    if (!record) return null;
    return URL.createObjectURL(record.blob);
  }, [record]);

  useEffect(() => {
    return () => {
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [objectUrl]);

  if (!record || !objectUrl) return null;

  const isAudio = record.ext === 'mp3' || record.ext === 'm4a' || record.mimeType.startsWith('audio/');

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-label={record.title}
    >
      <div className="w-full max-w-3xl rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden shadow-2xl">
        <div className="px-5 py-4 flex items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800">
          <div className="min-w-0">
            <h3 className="text-sm sm:text-base font-semibold text-slate-900 dark:text-white truncate">
              {record.title}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              {record.quality} · {record.ext.toUpperCase()}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close player"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 sm:p-6 bg-slate-950 flex items-center justify-center">
          {isAudio ? (
            <div className="w-full py-10 px-4 flex flex-col items-center gap-4">
              <p className="text-sm font-medium text-slate-200 text-center">{record.filename}</p>
              <audio src={objectUrl} controls autoPlay className="w-full max-w-md" />
            </div>
          ) : (
            <video
              src={objectUrl}
              controls
              autoPlay
              playsInline
              className="w-full max-h-[68vh] rounded-lg bg-black"
            />
          )}
        </div>
      </div>
    </div>
  );
};
