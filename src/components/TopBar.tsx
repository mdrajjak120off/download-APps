import React, {useState} from 'react';
import {Download, FolderCheck, FolderOpen} from 'lucide-react';
import {usePWAInstall} from '../hooks/usePWAInstall';
import type {AppTab, LanguageCode} from '../types/media';
import {getCopy} from '../lib/i18n';

interface TopBarProps {
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  downloadsCount: number;
  activeCount: number;
  linkedFolderName: string | null;
  onLinkFolder: () => void;
  lang: LanguageCode;
}

export const TopBar: React.FC<TopBarProps> = ({
  activeTab,
  onSelectTab,
  downloadsCount,
  activeCount,
  linkedFolderName,
  onLinkFolder,
  lang,
}) => {
  const t = getCopy(lang);
  const {isInstallable, isInstalled, isIOS, install} = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  const navButtonClass = (tab: AppTab) =>
    `text-sm font-medium transition-colors whitespace-nowrap shrink-0 pb-0.5 border-b-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded-xs ${
      activeTab === tab
        ? 'text-slate-900 dark:text-white border-blue-600 dark:border-blue-500'
        : 'text-slate-600 dark:text-slate-400 border-transparent hover:text-slate-900 dark:hover:text-slate-100'
    }`;

  return (
    <>
      <header className="sticky top-0 z-30 h-14 md:h-16 bg-white/90 dark:bg-[#090D16]/90 backdrop-blur-md border-b border-slate-200 dark:border-slate-800/80">
        <div className="max-w-6xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-8">
          {/* Zone 1: Single text element wordmark */}
          <button
            type="button"
            onClick={() => onSelectTab('downloader')}
            className="text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded-md"
          >
            {t.brand}
          </button>

          {/* Zone 2: Concise single-line navigation links */}
          <nav className="hidden md:flex items-center gap-7" aria-label="Primary navigation">
            <button type="button" onClick={() => onSelectTab('downloader')} className={navButtonClass('downloader')}>
              {t.navDownloader}
            </button>
            <button type="button" onClick={() => onSelectTab('downloads')} className={navButtonClass('downloads')}>
              {t.navDownloads}
              {(activeCount > 0 || downloadsCount > 0) && (
                <span className="ml-1.5 font-mono tabular-nums text-xs text-blue-600 dark:text-blue-400">
                  ({activeCount > 0 ? activeCount : downloadsCount})
                </span>
              )}
            </button>
            <button type="button" onClick={() => onSelectTab('apk')} className={navButtonClass('apk')}>
              {t.navApk}
            </button>
          </nav>

          {/* Zone 3: Single primary action */}
          <div className="flex items-center shrink-0">
            {!isInstalled && isInstallable ? (
              <button
                type="button"
                onClick={install}
                className="inline-flex items-center gap-2 h-10 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
              >
                <Download className="w-4 h-4" aria-hidden="true" />
                <span>{t.installApp}</span>
              </button>
            ) : !isInstalled && isIOS ? (
              <button
                type="button"
                onClick={() => setShowIOSGuide(true)}
                className="inline-flex items-center gap-2 h-10 px-4 rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-4 h-4" aria-hidden="true" />
                <span>{t.installOnIOS}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onLinkFolder}
                className="inline-flex items-center gap-2 h-10 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
              >
                {linkedFolderName ? (
                  <FolderCheck className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <FolderOpen className="w-4 h-4" aria-hidden="true" />
                )}
                <span>{linkedFolderName ? linkedFolderName : t.selectFolder}</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {showIOSGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="ios-install-title"
        >
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 shadow-xl">
            <h3 id="ios-install-title" className="text-base font-semibold text-slate-900 dark:text-white">
              {lang === 'bn' ? 'iPhone / iPad-এ ইনস্টল করুন' : 'Install on iPhone / iPad'}
            </h3>
            <p className="mt-3 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
              {lang === 'bn'
                ? '১. Safari ব্রাউজারের নিচে Share বাটনে ট্যাপ করুন।\n২. স্ক্রল করে "Add to Home Screen" সিলেক্ট করুন।'
                : '1. Tap the Share button in the Safari toolbar.\n2. Scroll down and select "Add to Home Screen".'}
            </p>
            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="mt-5 w-full h-11 rounded-xl bg-slate-900 dark:bg-blue-600 text-white text-sm font-semibold hover:opacity-90 transition-opacity cursor-pointer"
            >
              {lang === 'bn' ? 'বুঝেছি' : 'Close'}
            </button>
          </div>
        </div>
      )}
    </>
  );
};
