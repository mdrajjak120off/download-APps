import React, {useEffect, useState} from 'react';
import {Check, Copy, Download, FolderCheck, FolderOpen, HardDrive, Server, Smartphone} from 'lucide-react';
import type {LanguageCode} from '../types/media';
import {apiUrl, getApiBaseUrl, setApiBaseUrl} from '../lib/api';
import {getCopy} from '../lib/i18n';
import {
  ANDROID_MANIFEST_XML,
  BUILD_GUIDE_MD,
  buildCapacitorConfig,
  downloadCapacitorBuildKitZip,
  GITHUB_ACTIONS_YML,
} from '../lib/capacitorKit';
import {isDirectoryPickerSupported} from '../lib/mobileStorage';
import {usePWAInstall} from '../hooks/usePWAInstall';

interface ApkStorageViewProps {
  linkedFolderName: string | null;
  onLinkFolder: () => void;
  lang: LanguageCode;
}

type CodeTab = 'workflow' | 'manifest' | 'capacitor' | 'guide';

export const ApkStorageView: React.FC<ApkStorageViewProps> = ({
  linkedFolderName,
  onLinkFolder,
  lang,
}) => {
  const t = getCopy(lang);
  const {isInstallable, isInstalled, install} = usePWAInstall();
  const [codeTab, setCodeTab] = useState<CodeTab>('workflow');
  const [copied, setCopied] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [backendInput, setBackendInput] = useState<string>(() => {
    const existing = getApiBaseUrl();
    if (existing) return existing;
    if (typeof window !== 'undefined' && window.location.protocol.startsWith('http') && !window.location.hostname.includes('localhost')) {
      return window.location.origin;
    }
    return '';
  });
  const [savedBackendNotice, setSavedBackendNotice] = useState(false);
  const [apkInfo, setApkInfo] = useState<{available: boolean; sizeBytes: number} | null>(null);

  useEffect(() => {
    fetch(apiUrl('/api/export/apk/status'))
      .then((r) => r.json())
      .then((data) => {
        if (typeof data?.available === 'boolean') {
          setApkInfo({available: data.available, sizeBytes: Number(data.sizeBytes) || 0});
        }
      })
      .catch(() => undefined);
  }, []);

  const dirSupported = isDirectoryPickerSupported();

  const currentCode =
    codeTab === 'workflow'
      ? GITHUB_ACTIONS_YML
      : codeTab === 'manifest'
        ? ANDROID_MANIFEST_XML
        : codeTab === 'capacitor'
          ? buildCapacitorConfig(backendInput)
          : BUILD_GUIDE_MD;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(currentCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleDownloadKit = async () => {
    setExporting(true);
    try {
      await downloadCapacitorBuildKitZip(backendInput);
    } finally {
      setExporting(false);
    }
  };

  const handleSaveBackendUrl = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = setApiBaseUrl(backendInput);
    setBackendInput(cleaned);
    setSavedBackendNotice(true);
    setTimeout(() => setSavedBackendNotice(false), 2500);
  };

  return (
    <div className="space-y-6">
      {/* Row 1: Direct Mobile Storage & APK Packaging */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center">
                <HardDrive className="w-5 h-5" aria-hidden="true" />
              </div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                {t.storageTitle}
              </h2>
            </div>
            <p className="mt-3 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
              {t.storageDesc}
            </p>
            <div className="mt-4 text-xs text-slate-500 dark:text-slate-400 space-y-1.5">
              <p>
                {lang === 'bn'
                  ? '• Android / Desktop Chrome: সরাসরি ডাউনলোড ফোল্ডার লিঙ্ক করে ১-ক্লিকে ফাইল সেভ।'
                  : '• Android / Desktop Chrome: Link a device folder for direct File System writes.'}
              </p>
              <p>
                {lang === 'bn'
                  ? '• Capacitor APK মোড: সরাসরি Device/Documents/StreamVault ফোল্ডারে রাইট।'
                  : '• Capacitor APK mode: Writes natively to Device/Documents/StreamVault.'}
              </p>
            </div>
          </div>

          <div className="mt-6 flex flex-wrap items-center gap-3">
            {dirSupported ? (
              <button
                type="button"
                onClick={onLinkFolder}
                className="inline-flex items-center gap-2 min-h-[44px] px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold transition-colors cursor-pointer"
              >
                {linkedFolderName ? (
                  <FolderCheck className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <FolderOpen className="w-4 h-4" aria-hidden="true" />
                )}
                <span>
                  {linkedFolderName
                    ? `${t.changeSaveDir} (${linkedFolderName})`
                    : t.chooseSaveDir}
                </span>
              </button>
            ) : (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {lang === 'bn'
                  ? 'এই ব্রাউজারে ডাউনলোড করা ভিডিও স্বয়ংক্রিয়ভাবে ফোনের Downloads ফোল্ডারে সেভ হবে এবং Share বাটনে গ্যালারিতে নেওয়া যাবে।'
                  : 'Downloads automatically save to your device Downloads folder and can be sent to Gallery via Share.'}
              </p>
            )}
          </div>
        </section>

        <section className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                <Smartphone className="w-5 h-5" aria-hidden="true" />
              </div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                {t.apkTitle}
              </h2>
            </div>
            <p className="mt-3 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
              {t.apkDesc}
            </p>
            <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
              {lang === 'bn'
                ? 'ক্লাউডে বিনামূল্যে app-debug.apk তৈরি করতে কিটের সাথে থাকা .github/workflows/build-apk.yml ব্যবহার করুন অথবা লোকাল পিসিতে ./gradlew assembleDebug চালান।'
                : 'Use the included .github/workflows/build-apk.yml to compile app-debug.apk in GitHub Actions without Android Studio, or run ./gradlew assembleDebug locally.'}
            </p>
          </div>

          <div className="mt-6 flex flex-wrap items-center gap-3">
            {apkInfo?.available && (
              <a
                href={apiUrl('/api/export/apk')}
                download="StreamVault-app-debug.apk"
                className="inline-flex items-center gap-2 min-h-[44px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold transition-colors cursor-pointer"
              >
                <Download className="w-4 h-4" aria-hidden="true" />
                <span>
                  {lang === 'bn' ? 'app-debug.apk ডাউনলোড' : 'Download app-debug.apk'}
                  {apkInfo.sizeBytes > 0 ? ` (${(apkInfo.sizeBytes / (1024 * 1024)).toFixed(1)} MB)` : ''}
                </span>
              </a>
            )}

            <a
              href={apiUrl('/api/export/android-kit')}
              download="streamvault-apk-project.zip"
              className="inline-flex items-center gap-2 min-h-[44px] px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold transition-colors cursor-pointer"
            >
              <Download className="w-4 h-4" aria-hidden="true" />
              <span>{lang === 'bn' ? 'সম্পূর্ণ প্রজেক্ট (.zip)' : 'Full Project (.zip)'}</span>
            </a>

            <button
              type="button"
              disabled={exporting}
              onClick={handleDownloadKit}
              className="inline-flex items-center gap-2 min-h-[44px] px-4 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 text-white text-sm font-semibold transition-colors cursor-pointer"
            >
              <Download className="w-4 h-4" aria-hidden="true" />
              <span>{t.downloadApkKit}</span>
            </button>

            {!isInstalled && isInstallable && (
              <button
                type="button"
                onClick={install}
                className="inline-flex items-center gap-2 min-h-[44px] px-4 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 text-sm font-semibold transition-colors cursor-pointer"
              >
                <span>{t.installApp}</span>
              </button>
            )}
          </div>
        </section>
      </div>

      {/* Row 2: APK Backend Server Connection */}
      <section className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-5 sm:p-6">
        <div className="flex items-center gap-2.5 text-sm font-semibold text-slate-900 dark:text-white">
          <Server className="w-4 h-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
          <span>
            {lang === 'bn'
              ? 'APK ব্যাকএন্ড সার্ভার লিঙ্ক (Video Extractor API)'
              : 'APK Backend Server URL (Video Extractor API)'}
          </span>
        </div>
        <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
          {lang === 'bn'
            ? 'APK বিল্ডের আগে আপনার ডিপ্লয় করা সার্ভারের URL এখানে সেট করলে Capacitor WebView ও অফলাইন APK সরাসরি এই সার্ভার থেকে ভিডিও ডাউনলোড করবে।'
            : 'Set your deployed backend URL before exporting the Capacitor kit so the compiled app-debug.apk routes video extraction to your live server.'}
        </p>
        <form onSubmit={handleSaveBackendUrl} className="mt-3 flex flex-col sm:flex-row gap-3">
          <input
            type="url"
            value={backendInput}
            onChange={(e) => setBackendInput(e.target.value)}
            placeholder="https://your-app.run.app"
            className="flex-1 h-11 px-3.5 rounded-xl bg-slate-50 dark:bg-[#090D16] border border-slate-300 dark:border-slate-700 text-xs sm:text-sm font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
          <button
            type="submit"
            className="inline-flex items-center justify-center gap-2 h-11 px-5 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 text-white text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {savedBackendNotice ? (
              <>
                <Check className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                <span>{lang === 'bn' ? 'সংরক্ষিত' : 'Saved'}</span>
              </>
            ) : (
              <span>{lang === 'bn' ? 'সার্ভার সেভ করুন' : 'Save Server URL'}</span>
            )}
          </button>
        </form>
      </section>

      {/* Row 3: Capacitor Config, GitHub Actions CI & AndroidManifest Code Inspector */}
      <section className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="px-4 sm:px-6 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-900 overflow-x-auto">
            <button
              type="button"
              onClick={() => setCodeTab('workflow')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                codeTab === 'workflow'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              build-apk.yml (Cloud CI)
            </button>
            <button
              type="button"
              onClick={() => setCodeTab('manifest')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                codeTab === 'manifest'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              AndroidManifest.xml
            </button>
            <button
              type="button"
              onClick={() => setCodeTab('capacitor')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                codeTab === 'capacitor'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              capacitor.config.ts
            </button>
            <button
              type="button"
              onClick={() => setCodeTab('guide')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                codeTab === 'guide'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              APK Build Steps
            </button>
          </div>

          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copied ? (lang === 'bn' ? 'কপি হয়েছে' : 'Copied') : lang === 'bn' ? 'কপি' : 'Copy'}</span>
          </button>
        </div>

        <pre className="p-4 sm:p-6 text-xs font-mono leading-relaxed text-slate-800 dark:text-slate-200 bg-slate-50 dark:bg-[#090D16] overflow-x-auto max-h-96">
          <code>{currentCode}</code>
        </pre>
      </section>
    </div>
  );
};
