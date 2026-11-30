import React, {useCallback, useEffect, useRef, useState} from 'react';
import {
  AlertCircle,
  ArrowDownToLine,
  CheckCircle2,
  ClipboardPaste,
  Download,
  Languages,
  ListOrdered,
  Loader2,
  Moon,
  Search,
  Smartphone,
  Sun,
  WifiOff,
  X,
} from 'lucide-react';
import {ApkStorageView} from './components/ApkStorageView';
import {BatchQueuePanel} from './components/BatchQueuePanel';
import {DownloadsManager} from './components/DownloadsManager';
import {MediaPlayerModal} from './components/MediaPlayerModal';
import {PlatformIcon} from './components/PlatformIcon';
import {QualitySelector} from './components/QualitySelector';
import {TopBar} from './components/TopBar';
import {useOnlineStatus} from './hooks/usePWAInstall';
import {apiUrl} from './lib/api';
import {deleteDownloadedRecord, listDownloadedRecords, saveDownloadedRecord} from './lib/downloadStore';
import {getCopy} from './lib/i18n';
import {
  getLinkedFolderName,
  linkDeviceDownloadFolder,
  saveBlobToDeviceStorage,
  shareMediaFileToGallery,
} from './lib/mobileStorage';
import type {
  ActiveDownloadItem,
  AppTab,
  BatchPreset,
  BatchQueueItem,
  ExtractedMediaInfo,
  InputMode,
  LanguageCode,
  MediaFormatOption,
  PlatformFilter,
  PlatformType,
  SavedMediaRecord,
  ThemeMode,
} from './types/media';

function detectClientPlatform(raw: string): PlatformType | null {
  try {
    const parsed = new URL(raw.trim());
    const host = parsed.hostname.toLowerCase();
    if (host === 'fb.watch' || host.endsWith('facebook.com') || host.endsWith('fb.com')) {
      return 'facebook';
    }
    if (host === 'youtu.be' || host.endsWith('youtube.com') || host.endsWith('music.youtube.com')) {
      return 'youtube';
    }
    if (host.endsWith('tiktok.com') || host.endsWith('tiktokv.com')) {
      return 'tiktok';
    }
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return 'website';
    }
    return null;
  } catch {
    return null;
  }
}

function parseBatchUrls(raw: string): Array<{url: string; platform: PlatformType}> {
  const tokens = raw.split(/[\s,]+/).filter(Boolean);
  const seen = new Set<string>();
  const results: Array<{url: string; platform: PlatformType}> = [];

  for (const token of tokens) {
    const cleaned = token.replace(/^[("'<\[]+|[)"'>\]]+$/g, '');
    const platform = detectClientPlatform(cleaned);
    if (!platform) continue;
    try {
      const normalized = new URL(cleaned).toString();
      if (seen.has(normalized)) continue;
      seen.add(normalized);
      results.push({url: normalized, platform});
    } catch {
      // skip malformed token
    }
  }
  return results;
}

function pickFormatForPreset(formats: MediaFormatOption[], preset: BatchPreset): MediaFormatOption | undefined {
  if (formats.length === 0) return undefined;
  const videos = formats.filter((f) => f.kind === 'video');
  const audios = formats.filter((f) => f.kind === 'audio');

  if (preset === 'mp3') {
    return audios.find((f) => f.ext === 'mp3') ?? audios[0] ?? videos[0];
  }
  if (preset === '360p') {
    return (
      videos.find((f) => f.quality.includes('360') || f.quality.includes('480') || f.quality === 'SD') ??
      videos[videos.length - 1] ??
      audios[0]
    );
  }
  if (preset === '720p') {
    return (
      videos.find((f) => f.quality.includes('720')) ??
      videos.find((f) => f.quality.includes('1080') || f.quality === 'HD') ??
      videos[0] ??
      audios[0]
    );
  }
  // best-hd
  return videos[0] ?? audios[0];
}

export default function App() {
  const [theme, setTheme] = useState<ThemeMode>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('sv_theme');
      if (saved === 'light' || saved === 'dark') return saved;
    }
    return 'dark';
  });
  const [lang, setLang] = useState<LanguageCode>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('sv_lang');
      if (saved === 'bn' || saved === 'en') return saved;
    }
    return 'bn';
  });

  const [activeTab, setActiveTab] = useState<AppTab>('downloader');
  const [inputMode, setInputMode] = useState<InputMode>('single');
  const [platformFilter, setPlatformFilter] = useState<PlatformFilter>('all');
  const [urlInput, setUrlInput] = useState('');
  const [detectedPlatform, setDetectedPlatform] = useState<PlatformType | null>(null);
  const [extracting, setExtracting] = useState(false);
  const [extractError, setExtractError] = useState<string | null>(null);
  const [extractedMedia, setExtractedMedia] = useState<ExtractedMediaInfo | null>(null);
  const [startingFormatId, setStartingFormatId] = useState<string | null>(null);

  const [batchInput, setBatchInput] = useState('');
  const [batchPreset, setBatchPreset] = useState<BatchPreset>('best-hd');
  const [batchQueue, setBatchQueue] = useState<BatchQueueItem[]>([]);
  const [batchPaused, setBatchPaused] = useState(false);

  const [activeJobs, setActiveJobs] = useState<ActiveDownloadItem[]>([]);
  const [savedRecords, setSavedRecords] = useState<SavedMediaRecord[]>([]);
  const [playingRecord, setPlayingRecord] = useState<SavedMediaRecord | null>(null);
  const [linkedFolderName, setLinkedFolderName] = useState<string | null>(() => getLinkedFolderName());
  const [toastMsg, setToastMsg] = useState<{type: 'success' | 'error'; text: string} | null>(null);

  const eventSourcesRef = useRef<Map<string, EventSource>>(new Map());
  const isBatchWorkerActiveRef = useRef(false);
  const isOnline = useOnlineStatus();
  const t = getCopy(lang);

  const showToast = useCallback((text: string, type: 'success' | 'error' = 'success') => {
    setToastMsg({text, type});
    setTimeout(() => {
      setToastMsg((prev) => (prev?.text === text ? null : prev));
    }, 4500);
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    localStorage.setItem('sv_theme', theme);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', theme === 'dark' ? '#090D16' : '#F8FAFC');
    }
  }, [theme]);

  useEffect(() => {
    localStorage.setItem('sv_lang', lang);
    document.documentElement.lang = lang;
  }, [lang]);

  useEffect(() => {
    listDownloadedRecords()
      .then((records) => setSavedRecords(records))
      .catch(() => undefined);

    return () => {
      eventSourcesRef.current.forEach((es) => es.close());
      eventSourcesRef.current.clear();
    };
  }, []);

  const handleUrlChange = (val: string) => {
    setUrlInput(val);
    setExtractError(null);
    const detected = detectClientPlatform(val);
    setDetectedPlatform(detected);
    if (detected && platformFilter !== 'all' && platformFilter !== detected) {
      setPlatformFilter(detected);
    }
  };

  const runExtraction = useCallback(
    async (targetUrl: string) => {
      const trimmed = targetUrl.trim();
      if (!trimmed) return;

      setExtracting(true);
      setExtractError(null);
      try {
        const res = await fetch(apiUrl('/api/extract'), {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({url: trimmed}),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data?.error || 'Could not inspect this video URL');
        }
        setExtractedMedia(data as ExtractedMediaInfo);
        setDetectedPlatform((data as ExtractedMediaInfo).platform);
      } catch (err) {
        setExtractedMedia(null);
        setExtractError(err instanceof Error ? err.message : 'Extraction failed');
      } finally {
        setExtracting(false);
      }
    },
    [],
  );

  const handleSmartPaste = async () => {
    setExtractError(null);
    try {
      const text = await navigator.clipboard.readText();
      if (!text || !text.trim()) {
        setExtractError(t.clipboardError);
        return;
      }
      const parsedBatch = parseBatchUrls(text);
      if (parsedBatch.length > 1) {
        setInputMode('batch');
        setBatchInput((prev) => {
          const existing = parseBatchUrls(prev).map((x) => x.url);
          const merged = Array.from(new Set([...existing, ...parsedBatch.map((x) => x.url)]));
          return merged.join('\n');
        });
        return;
      }
      const cleaned = text.trim();
      handleUrlChange(cleaned);
      if (detectClientPlatform(cleaned)) {
        await runExtraction(cleaned);
      }
    } catch {
      setExtractError(t.clipboardError);
    }
  };

  const handleBatchSmartPaste = async () => {
    setExtractError(null);
    try {
      const text = await navigator.clipboard.readText();
      if (!text || !text.trim()) {
        setExtractError(t.clipboardError);
        return;
      }
      const parsed = parseBatchUrls(text);
      if (parsed.length === 0) {
        setBatchInput((prev) => (prev.trim() ? `${prev.trim()}\n${text.trim()}` : text.trim()));
        return;
      }
      setBatchInput((prev) => {
        const existing = parseBatchUrls(prev).map((x) => x.url);
        const merged = Array.from(new Set([...existing, ...parsed.map((x) => x.url)]));
        return merged.join('\n');
      });
    } catch {
      setExtractError(t.clipboardError);
    }
  };

  const handleEnqueueBatch = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseBatchUrls(batchInput);
    if (parsed.length === 0) {
      setExtractError(
        lang === 'bn'
          ? 'অন্তত একটি বৈধ http:// বা https:// ভিডিও লিঙ্ক দিন।'
          : 'Please enter at least one valid http:// or https:// video link.',
      );
      return;
    }
    setExtractError(null);
    const presetLabel =
      batchPreset === 'best-hd'
        ? t.presetBestHd
        : batchPreset === '720p'
          ? t.preset720p
          : batchPreset === '360p'
            ? t.preset360p
            : t.presetMp3;

    const newItems: BatchQueueItem[] = parsed.map((entry) => ({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      url: entry.url,
      platform: entry.platform,
      title: entry.url,
      preset: batchPreset,
      status: 'pending',
      percent: 0,
      speed: '',
      qualityLabel: presetLabel,
    }));

    setBatchPaused(false);
    setBatchQueue((prev) => [...prev, ...newItems]);
    setBatchInput('');
  };

  const handleLinkFolder = async () => {
    try {
      const folderName = await linkDeviceDownloadFolder();
      if (folderName) {
        setLinkedFolderName(folderName);
        showToast(
          lang === 'bn'
            ? `"${folderName}" ফোল্ডারে সরাসরি সেভ সক্রিয় হয়েছে`
            : `Linked "${folderName}" for direct storage saves`,
        );
      } else {
        setActiveTab('apk');
      }
    } catch {
      // User cancelled picker
    }
  };

  const handleStartDownload = async (format: MediaFormatOption) => {
    if (!extractedMedia) return;
    setStartingFormatId(format.id);
    setExtractError(null);

    try {
      const res = await fetch(apiUrl('/api/jobs'), {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          sourceUrl: extractedMedia.sourceUrl,
          formatSelector: format.directUrl || format.id,
          ext: format.ext,
          kind: format.kind,
          strategy: format.strategy,
          directUrl: format.directUrl,
          title: extractedMedia.title,
          platform: extractedMedia.platform,
        }),
      });
      const job = await res.json();
      if (!res.ok || !job?.id) {
        throw new Error(job?.error || 'Failed to start download');
      }

      const initialItem: ActiveDownloadItem = {
        jobId: job.id,
        title: extractedMedia.title,
        platform: extractedMedia.platform,
        quality: format.quality,
        ext: format.ext,
        filename: job.filename,
        stage: job.stage,
        percent: job.percent || 1,
        downloadedBytes: 0,
        totalBytes: format.sizeBytes,
        speed: job.speed || 'Starting',
        eta: '--',
      };

      setActiveJobs((prev) => [initialItem, ...prev]);
      setStartingFormatId(null);

      // Subscribe to real-time SSE progress stream
      const es = new EventSource(apiUrl(`/api/jobs/${job.id}/events`));
      eventSourcesRef.current.set(job.id, es);

      es.onmessage = async (event) => {
        try {
          const payload = JSON.parse(event.data) as {
            id: string;
            stage: ActiveDownloadItem['stage'];
            percent: number;
            downloadedBytes: number;
            totalBytes: number | null;
            speed: string;
            eta: string;
            filename: string;
            ext: string;
            mimeType: string;
            error?: string;
          };

          setActiveJobs((prev) =>
            prev.map((item) =>
              item.jobId === payload.id
                ? {
                    ...item,
                    stage: payload.stage,
                    percent: payload.percent,
                    downloadedBytes: payload.downloadedBytes,
                    totalBytes: payload.totalBytes ?? item.totalBytes,
                    speed: payload.speed,
                    eta: payload.eta,
                    filename: payload.filename || item.filename,
                    ext: payload.ext || item.ext,
                    error: payload.error,
                  }
                : item,
            ),
          );

          if (payload.stage === 'ready') {
            es.close();
            eventSourcesRef.current.delete(job.id);

            setActiveJobs((prev) =>
              prev.map((item) =>
                item.jobId === payload.id ? {...item, transferStage: 'saving', percent: 100} : item,
              ),
            );

            const fileRes = await fetch(apiUrl(`/api/jobs/${payload.id}/file`));
            if (!fileRes.ok) {
              throw new Error('Could not retrieve downloaded file');
            }
            const blob = await fileRes.blob();
            const finalFilename = payload.filename || initialItem.filename;
            const saveResult = await saveBlobToDeviceStorage(blob, finalFilename);

            const record: SavedMediaRecord = {
              id: payload.id,
              title: extractedMedia.title,
              platform: extractedMedia.platform,
              quality: format.quality,
              ext: payload.ext || format.ext,
              filename: finalFilename,
              mimeType: payload.mimeType || blob.type || 'video/mp4',
              sizeBytes: blob.size,
              savedToLocation: saveResult.locationLabel,
              createdAt: Date.now(),
              blob,
            };

            await saveDownloadedRecord(record);
            setSavedRecords((prev) => [record, ...prev]);

            setActiveJobs((prev) =>
              prev.map((item) =>
                item.jobId === payload.id ? {...item, transferStage: 'completed'} : item,
              ),
            );

            showToast(
              lang === 'bn'
                ? `সেভ সম্পন্ন: ${saveResult.locationLabel}`
                : `Saved to ${saveResult.locationLabel}`,
            );
          } else if (payload.stage === 'error' || payload.stage === 'cancelled') {
            es.close();
            eventSourcesRef.current.delete(job.id);
          }
        } catch (err) {
          es.close();
          eventSourcesRef.current.delete(job.id);
          setActiveJobs((prev) =>
            prev.map((item) =>
              item.jobId === job.id
                ? {
                    ...item,
                    stage: 'error',
                    error: err instanceof Error ? err.message : 'Download transfer failed',
                  }
                : item,
            ),
          );
        }
      };

      es.onerror = () => {
        es.close();
        eventSourcesRef.current.delete(job.id);
      };
    } catch (err) {
      setStartingFormatId(null);
      setExtractError(err instanceof Error ? err.message : 'Could not initiate download');
    }
  };

  const handleCancelJob = async (jobId: string) => {
    const es = eventSourcesRef.current.get(jobId);
    if (es) {
      es.close();
      eventSourcesRef.current.delete(jobId);
    }
    await fetch(apiUrl(`/api/jobs/${jobId}/cancel`), {method: 'POST'}).catch(() => undefined);
    setActiveJobs((prev) =>
      prev.map((j) => (j.jobId === jobId ? {...j, stage: 'cancelled', speed: 'Cancelled'} : j)),
    );
    setBatchQueue((prev) =>
      prev.map((b) => (b.jobId === jobId ? {...b, status: 'cancelled', speed: ''} : b)),
    );
  };

  // Sequential Batch Queue Runner
  useEffect(() => {
    if (batchPaused || isBatchWorkerActiveRef.current) return;
    const nextItem = batchQueue.find((item) => item.status === 'pending');
    if (!nextItem) return;

    let cancelledLocally = false;
    isBatchWorkerActiveRef.current = true;

    const updateItem = (patch: Partial<BatchQueueItem>) => {
      setBatchQueue((prev) => prev.map((it) => (it.id === nextItem.id ? {...it, ...patch} : it)));
    };

    const runOne = async () => {
      try {
        updateItem({status: 'extracting', percent: 3, error: undefined});
        const extractRes = await fetch(apiUrl('/api/extract'), {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({url: nextItem.url}),
        });
        const extractData = await extractRes.json();
        if (!extractRes.ok) {
          throw new Error(extractData?.error || 'Could not extract video metadata');
        }
        const mediaInfo = extractData as ExtractedMediaInfo;
        const chosenFormat = pickFormatForPreset(mediaInfo.formats, nextItem.preset);
        if (!chosenFormat) {
          throw new Error('No downloadable format available for this link');
        }

        updateItem({
          title: mediaInfo.title,
          platform: mediaInfo.platform,
          qualityLabel: `${chosenFormat.quality} ${chosenFormat.ext.toUpperCase()}`,
          status: 'downloading',
          percent: 5,
        });

        const jobRes = await fetch(apiUrl('/api/jobs'), {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({
            sourceUrl: mediaInfo.sourceUrl,
            formatSelector: chosenFormat.directUrl || chosenFormat.id,
            ext: chosenFormat.ext,
            kind: chosenFormat.kind,
            strategy: chosenFormat.strategy,
            directUrl: chosenFormat.directUrl,
            title: mediaInfo.title,
            platform: mediaInfo.platform,
          }),
        });
        const job = await jobRes.json();
        if (!jobRes.ok || !job?.id) {
          throw new Error(job?.error || 'Failed to queue download job');
        }

        updateItem({jobId: job.id});

        const initialActive: ActiveDownloadItem = {
          jobId: job.id,
          title: mediaInfo.title,
          platform: mediaInfo.platform,
          quality: chosenFormat.quality,
          ext: chosenFormat.ext,
          filename: job.filename,
          stage: job.stage,
          percent: job.percent || 1,
          downloadedBytes: 0,
          totalBytes: chosenFormat.sizeBytes,
          speed: job.speed || 'Starting',
          eta: '--',
        };
        setActiveJobs((prev) => [initialActive, ...prev]);

        const finalPayload = await new Promise<{
          id: string;
          filename: string;
          ext: string;
          mimeType: string;
        }>((resolve, reject) => {
          const es = new EventSource(apiUrl(`/api/jobs/${job.id}/events`));
          eventSourcesRef.current.set(job.id, es);

          es.onmessage = (event) => {
            try {
              const payload = JSON.parse(event.data) as {
                id: string;
                stage: ActiveDownloadItem['stage'];
                percent: number;
                downloadedBytes: number;
                totalBytes: number | null;
                speed: string;
                eta: string;
                filename: string;
                ext: string;
                mimeType: string;
                error?: string;
              };

              setActiveJobs((prev) =>
                prev.map((a) =>
                  a.jobId === payload.id
                    ? {
                        ...a,
                        stage: payload.stage,
                        percent: payload.percent,
                        downloadedBytes: payload.downloadedBytes,
                        totalBytes: payload.totalBytes ?? a.totalBytes,
                        speed: payload.speed,
                        eta: payload.eta,
                        filename: payload.filename || a.filename,
                        ext: payload.ext || a.ext,
                        error: payload.error,
                      }
                    : a,
                ),
              );

              updateItem({
                percent: payload.percent,
                speed: payload.speed,
              });

              if (payload.stage === 'ready') {
                es.close();
                eventSourcesRef.current.delete(job.id);
                resolve({
                  id: payload.id,
                  filename: payload.filename || initialActive.filename,
                  ext: payload.ext || chosenFormat.ext,
                  mimeType: payload.mimeType || 'video/mp4',
                });
              } else if (payload.stage === 'error') {
                es.close();
                eventSourcesRef.current.delete(job.id);
                reject(new Error(payload.error || 'Download failed'));
              } else if (payload.stage === 'cancelled') {
                es.close();
                eventSourcesRef.current.delete(job.id);
                cancelledLocally = true;
                reject(new Error('Cancelled'));
              }
            } catch (err) {
              es.close();
              eventSourcesRef.current.delete(job.id);
              reject(err instanceof Error ? err : new Error('Stream parse error'));
            }
          };

          es.onerror = () => {
            es.close();
            eventSourcesRef.current.delete(job.id);
            reject(new Error('Connection interrupted during download'));
          };
        });

        updateItem({status: 'saving', percent: 100, speed: ''});
        setActiveJobs((prev) =>
          prev.map((a) => (a.jobId === finalPayload.id ? {...a, transferStage: 'saving', percent: 100} : a)),
        );

        const fileRes = await fetch(apiUrl(`/api/jobs/${finalPayload.id}/file`));
        if (!fileRes.ok) {
          throw new Error('Could not retrieve finished file');
        }
        const blob = await fileRes.blob();
        const saveResult = await saveBlobToDeviceStorage(blob, finalPayload.filename);

        const record: SavedMediaRecord = {
          id: finalPayload.id,
          title: mediaInfo.title,
          platform: mediaInfo.platform,
          quality: chosenFormat.quality,
          ext: finalPayload.ext,
          filename: finalPayload.filename,
          mimeType: finalPayload.mimeType || blob.type || 'video/mp4',
          sizeBytes: blob.size,
          savedToLocation: saveResult.locationLabel,
          createdAt: Date.now(),
          blob,
        };

        await saveDownloadedRecord(record);
        setSavedRecords((prev) => [record, ...prev]);
        setActiveJobs((prev) =>
          prev.map((a) => (a.jobId === finalPayload.id ? {...a, transferStage: 'completed'} : a)),
        );

        updateItem({status: 'completed', percent: 100, speed: ''});
      } catch (err) {
        if (cancelledLocally) {
          updateItem({status: 'cancelled', speed: ''});
        } else {
          updateItem({
            status: 'failed',
            speed: '',
            error: err instanceof Error ? err.message : 'Failed to download link',
          });
        }
      } finally {
        isBatchWorkerActiveRef.current = false;
      }
    };

    runOne();
  }, [batchQueue, batchPaused]);

  const handleCancelRemainingBatch = async () => {
    const activeItem = batchQueue.find(
      (i) => i.status === 'downloading' || i.status === 'saving' || i.status === 'extracting',
    );
    if (activeItem?.jobId) {
      await handleCancelJob(activeItem.jobId);
    }
    setBatchQueue((prev) =>
      prev.map((item) =>
        item.status === 'pending' || item.status === 'extracting' || item.status === 'downloading'
          ? {...item, status: 'cancelled', speed: ''}
          : item,
      ),
    );
  };

  const handleRetryBatchItem = (id: string) => {
    setBatchPaused(false);
    setBatchQueue((prev) =>
      prev.map((item) =>
        item.id === id ? {...item, status: 'pending', percent: 0, error: undefined, speed: ''} : item,
      ),
    );
  };

  const handleRemoveBatchItem = (id: string) => {
    setBatchQueue((prev) => prev.filter((item) => item.id !== id));
  };

  const handleClearFinishedBatch = () => {
    setBatchQueue((prev) =>
      prev.filter(
        (item) =>
          item.status === 'pending' ||
          item.status === 'extracting' ||
          item.status === 'downloading' ||
          item.status === 'saving',
      ),
    );
  };

  const handleSaveRecordToDevice = async (record: SavedMediaRecord) => {
    const res = await saveBlobToDeviceStorage(record.blob, record.filename);
    showToast(
      lang === 'bn'
        ? `ফোনে সেভ করা হয়েছে: ${res.locationLabel}`
        : `Saved to ${res.locationLabel}`,
    );
  };

  const handleShareRecord = async (record: SavedMediaRecord) => {
    try {
      const ok = await shareMediaFileToGallery(record.blob, record.filename, record.title);
      if (!ok) {
        await handleSaveRecordToDevice(record);
      }
    } catch {
      // User dismissed share sheet
    }
  };

  const handleDeleteRecord = async (id: string) => {
    await deleteDownloadedRecord(id);
    setSavedRecords((prev) => prev.filter((r) => r.id !== id));
  };

  const runningJobs = activeJobs.filter(
    (j) => j.stage === 'queued' || j.stage === 'downloading' || j.stage === 'merging' || j.stage === 'converting',
  );

  const platformTabs: Array<{id: PlatformFilter; label: string}> = [
    {id: 'all', label: t.tabAll},
    {id: 'facebook', label: t.tabFacebook},
    {id: 'youtube', label: t.tabYouTube},
    {id: 'tiktok', label: t.tabTikTok},
    {id: 'website', label: t.tabWebsite},
  ];

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900 dark:bg-[#090D16] dark:text-slate-100 transition-colors">
      <TopBar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        downloadsCount={savedRecords.length}
        activeCount={runningJobs.length}
        linkedFolderName={linkedFolderName}
        onLinkFolder={handleLinkFolder}
        lang={lang}
      />

      <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 pt-5 pb-24 md:pb-14">
        {/* Workspace Toolbar: Language & Theme Switches */}
        <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span>{t.supportedNote}</span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setLang((prev) => (prev === 'bn' ? 'en' : 'bn'))}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Languages className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" aria-hidden="true" />
              <span>{lang === 'bn' ? 'English' : 'বাংলা'}</span>
            </button>

            <button
              type="button"
              onClick={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Offline Notice */}
        {!isOnline && (
          <div className="mb-6 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 px-4 py-3 flex items-center gap-2.5 text-xs sm:text-sm text-amber-800 dark:text-amber-200">
            <WifiOff className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{t.offlineBanner}</span>
          </div>
        )}

        {/* Toast Feedback */}
        {toastMsg && (
          <div
            role="status"
            className={`mb-6 rounded-xl border px-4 py-3 flex items-center justify-between gap-3 text-xs sm:text-sm ${
              toastMsg.type === 'error'
                ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
                : 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span className="truncate">{toastMsg.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setToastMsg(null)}
              className="p-1 rounded-md hover:opacity-75 cursor-pointer"
              aria-label="Dismiss notification"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {activeTab === 'downloader' && (
          <div>
            {/* Hero Input Workspace */}
            <section className="rounded-2xl sm:rounded-3xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-5 sm:p-8">
              <div className="max-w-3xl">
                <h1 className="text-2xl sm:text-4xl font-bold tracking-tight text-slate-900 dark:text-white leading-tight [text-wrap:balance]">
                  {t.heroTitle}
                </h1>
                <p className="mt-3 text-sm sm:text-base text-slate-600 dark:text-slate-400 leading-relaxed max-w-2xl">
                  {t.heroSubtitle}
                </p>
              </div>

              {/* Mode Switch & Platform Segmented Tabs */}
              <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                  {platformTabs.map((pt) => {
                    const active = platformFilter === pt.id;
                    return (
                      <button
                        key={pt.id}
                        type="button"
                        onClick={() => setPlatformFilter(pt.id)}
                        className={`inline-flex items-center gap-2 min-h-[40px] px-3.5 rounded-xl text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          active
                            ? 'bg-slate-900 text-white dark:bg-blue-600 dark:text-white'
                            : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800/80 dark:text-slate-300 dark:hover:bg-slate-800'
                        }`}
                      >
                        <PlatformIcon platform={pt.id} className="w-4 h-4" />
                        <span>{pt.label}</span>
                      </button>
                    );
                  })}
                </div>

                {/* Single Link vs Batch Queue Switch */}
                <div className="inline-flex items-center p-1 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setInputMode('single');
                      setExtractError(null);
                    }}
                    className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      inputMode === 'single'
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {t.modeSingle}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setInputMode('batch');
                      setExtractError(null);
                    }}
                    className={`inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      inputMode === 'batch'
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    <ListOrdered className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{t.modeBatch}</span>
                  </button>
                </div>
              </div>

              {inputMode === 'single' ? (
                <>
                  {/* Universal Single URL Input & Smart Paste */}
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      runExtraction(urlInput);
                    }}
                    className="mt-4 flex flex-col sm:flex-row gap-3"
                  >
                    <div className="relative flex-1 flex items-center">
                      <input
                        type="url"
                        value={urlInput}
                        onChange={(e) => handleUrlChange(e.target.value)}
                        onPaste={(e) => {
                          const pasted = e.clipboardData?.getData('text') || '';
                          const multi = parseBatchUrls(pasted);
                          if (multi.length > 1) {
                            e.preventDefault();
                            setInputMode('batch');
                            setBatchInput(multi.map((m) => m.url).join('\n'));
                          }
                        }}
                        placeholder={t.urlPlaceholder}
                        aria-label={t.urlPlaceholder}
                        className="w-full h-13 pl-4 pr-28 rounded-xl bg-slate-50 dark:bg-[#090D16] border border-slate-300 dark:border-slate-700 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                      <div className="absolute right-2 flex items-center gap-1">
                        {urlInput && (
                          <button
                            type="button"
                            onClick={() => {
                              setUrlInput('');
                              setDetectedPlatform(null);
                              setExtractedMedia(null);
                              setExtractError(null);
                            }}
                            aria-label="Clear URL"
                            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={handleSmartPaste}
                          className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-slate-200/80 hover:bg-slate-300/80 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <ClipboardPaste className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>{t.smartPaste}</span>
                        </button>
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={extracting || !urlInput.trim()}
                      className="inline-flex items-center justify-center gap-2 h-13 px-6 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                    >
                      {extracting ? (
                        <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                      ) : (
                        <Search className="w-4 h-4" aria-hidden="true" />
                      )}
                      <span>{extracting ? t.fetching : t.fetchVideo}</span>
                    </button>
                  </form>

                  {/* Auto-detect indicator & sample link */}
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <div className="flex items-center gap-2">
                      {detectedPlatform ? (
                        <>
                          <span>{t.autoDetected}</span>
                          <span className="inline-flex items-center gap-1 font-semibold text-blue-600 dark:text-blue-400 capitalize">
                            <PlatformIcon platform={detectedPlatform} className="w-3.5 h-3.5" />
                            {detectedPlatform}
                          </span>
                        </>
                      ) : (
                        <span>
                          {lang === 'bn'
                            ? 'লিঙ্ক পেস্ট করলে প্ল্যাটফর্ম স্বয়ংক্রিয়ভাবে শনাক্ত হবে (একাধিক লিঙ্কে ব্যাচ মোড চালু হবে)'
                            : 'Platform is detected automatically (pasting multiple links opens Batch Queue)'}
                        </span>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        const sample = 'https://test-videos.co.uk/vids/bigbuckbunny/mp4/h264/360/Big_Buck_Bunny_360_10s_1MB.mp4';
                        handleUrlChange(sample);
                        runExtraction(sample);
                      }}
                      className="text-blue-600 dark:text-blue-400 hover:underline font-medium cursor-pointer"
                    >
                      {t.trySample}
                    </button>
                  </div>
                </>
              ) : (
                /* Multi-URL Batch Queue Input */
                <form onSubmit={handleEnqueueBatch} className="mt-4 space-y-4">
                  <div className="relative">
                    <textarea
                      rows={5}
                      value={batchInput}
                      onChange={(e) => {
                        setBatchInput(e.target.value);
                        setExtractError(null);
                      }}
                      placeholder={t.batchPlaceholder}
                      aria-label={t.modeBatch}
                      className="w-full p-4 rounded-xl bg-slate-50 dark:bg-[#090D16] border border-slate-300 dark:border-slate-700 text-xs sm:text-sm font-mono leading-relaxed text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600 resize-y"
                    />
                  </div>

                  {/* Batch Preset + Paste/Clear/Start Controls */}
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-medium text-slate-500 dark:text-slate-400 mr-1">
                        {t.batchPresetLabel}:
                      </span>
                      {(
                        [
                          {id: 'best-hd', label: t.presetBestHd},
                          {id: '720p', label: t.preset720p},
                          {id: '360p', label: t.preset360p},
                          {id: 'mp3', label: t.presetMp3},
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setBatchPreset(opt.id)}
                          className={`min-h-[38px] px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                            batchPreset === opt.id
                              ? 'bg-slate-900 text-white dark:bg-blue-600 dark:text-white'
                              : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                      <button
                        type="button"
                        onClick={handleBatchSmartPaste}
                        className="inline-flex items-center gap-1.5 min-h-[44px] px-4 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <ClipboardPaste className="w-4 h-4" aria-hidden="true" />
                        <span>{t.appendPaste}</span>
                      </button>

                      {batchInput.trim() && (
                        <button
                          type="button"
                          onClick={() => setBatchInput('')}
                          className="inline-flex items-center gap-1.5 min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs sm:text-sm font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <X className="w-4 h-4" aria-hidden="true" />
                          <span>{t.clearList}</span>
                        </button>
                      )}

                      <button
                        type="submit"
                        disabled={parseBatchUrls(batchInput).length === 0}
                        className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <ListOrdered className="w-4 h-4" aria-hidden="true" />
                        <span>
                          {t.startBatch}
                          {parseBatchUrls(batchInput).length > 0
                            ? ` (${parseBatchUrls(batchInput).length})`
                            : ''}
                        </span>
                      </button>
                    </div>
                  </div>

                  {/* Detected Links Counter & Sample Batch Loader */}
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-mono tabular-nums">
                      {parseBatchUrls(batchInput).length} {t.batchDetectedCount}
                    </span>

                    <button
                      type="button"
                      onClick={() => {
                        setBatchInput(
                          [
                            'https://test-videos.co.uk/vids/bigbuckbunny/mp4/h264/360/Big_Buck_Bunny_360_10s_1MB.mp4',
                            'https://test-videos.co.uk/vids/jellyfish/mp4/h264/360/Jellyfish_360_10s_1MB.mp4',
                          ].join('\n'),
                        );
                      }}
                      className="text-blue-600 dark:text-blue-400 hover:underline font-medium cursor-pointer"
                    >
                      {t.trySampleBatch}
                    </button>
                  </div>
                </form>
              )}

              {extractError && (
                <div className="mt-4 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/80 px-4 py-3 flex items-start gap-2.5 text-xs sm:text-sm text-rose-700 dark:text-rose-200">
                  <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
                  <span>{extractError}</span>
                </div>
              )}
            </section>

            {/* Batch Processing Queue Panel */}
            <BatchQueuePanel
              items={batchQueue}
              isPaused={batchPaused}
              onTogglePause={() => setBatchPaused((p) => !p)}
              onCancelRemaining={handleCancelRemainingBatch}
              onClearFinished={handleClearFinishedBatch}
              onRetryItem={handleRetryBatchItem}
              onRemoveItem={handleRemoveBatchItem}
              lang={lang}
            />

            {/* Quality & Format Selector (Single Mode) */}
            {inputMode === 'single' && extractedMedia && (
              <QualitySelector
                media={extractedMedia}
                onStartDownload={handleStartDownload}
                startingFormatId={startingFormatId}
                lang={lang}
              />
            )}

            {/* Inline Live Progress Strip when active downloads exist */}
            {runningJobs.length > 0 && (
              <section className="mt-6 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-5">
                <div className="flex items-center justify-between gap-4 mb-3">
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                    {t.activeQueueTitle}
                  </h2>
                  <button
                    type="button"
                    onClick={() => setActiveTab('downloads')}
                    className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                  >
                    {t.navDownloads}
                  </button>
                </div>
                <div className="space-y-3">
                  {runningJobs.map((job) => (
                    <div key={job.jobId} className="space-y-1.5">
                      <div className="flex items-center justify-between gap-3 text-xs">
                        <span className="font-medium text-slate-800 dark:text-slate-200 truncate">
                          {job.title}
                        </span>
                        <span className="font-mono tabular-nums text-blue-600 dark:text-blue-400 shrink-0">
                          {job.percent}% · {job.speed}
                        </span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-blue-600 transition-all duration-300"
                          style={{width: `${Math.max(4, job.percent)}%`}}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Platform Capabilities Overview (4 clean columns, zero nested cards) */}
            <section className="mt-8 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {[
                {
                  platform: 'facebook' as const,
                  title: 'Facebook Reels & HD',
                  desc:
                    lang === 'bn'
                      ? 'পাবলিক ফেসবুক ভিডিও, রিলস ও লাইভ স্ট্রিম HD/SD কোয়ালিটিতে সেভ।'
                      : 'Save public Facebook videos, Reels, and VODs in HD or SD quality.',
                },
                {
                  platform: 'youtube' as const,
                  title: 'YouTube & Shorts',
                  desc:
                    lang === 'bn'
                      ? '360p, 720p, 1080p MP4 ভিডিও অথবা সরাসরি MP3/M4A অডিও।'
                      : 'Choose 360p, 720p, or 1080p MP4 video or extract MP3/M4A audio.',
                },
                {
                  platform: 'tiktok' as const,
                  title: 'TikTok No Watermark',
                  desc:
                    lang === 'bn'
                      ? 'লোগো বা ওয়াটারমার্ক ছাড়াই অরিজিনাল কোয়ালিটিতে টিকটক ভিডিও।'
                      : 'Download clean TikTok videos in original quality without watermarks.',
                },
                {
                  platform: 'website' as const,
                  title: 'Any Website Video',
                  desc:
                    lang === 'bn'
                      ? 'যেকোনো ওয়েবপেজ বা ডিরেক্ট ভিডিও URL থেকে অটো ভিডিও ডিটেক্ট।'
                      : 'Universal scanner detects HTML5 and embedded videos on any webpage.',
                },
              ].map((item) => (
                <div
                  key={item.platform}
                  className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-5"
                >
                  <div className="flex items-center gap-2.5 text-slate-900 dark:text-white font-semibold text-sm">
                    <PlatformIcon platform={item.platform} className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                    <span>{item.title}</span>
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                    {item.desc}
                  </p>
                </div>
              ))}
            </section>
          </div>
        )}

        {activeTab === 'downloads' && (
          <DownloadsManager
            activeJobs={activeJobs}
            savedRecords={savedRecords}
            onCancelJob={handleCancelJob}
            onPlayRecord={setPlayingRecord}
            onSaveRecordToDevice={handleSaveRecordToDevice}
            onShareRecord={handleShareRecord}
            onDeleteRecord={handleDeleteRecord}
            onGoToDownloader={() => setActiveTab('downloader')}
            lang={lang}
          />
        )}

        {activeTab === 'apk' && (
          <ApkStorageView
            linkedFolderName={linkedFolderName}
            onLinkFolder={handleLinkFolder}
            lang={lang}
          />
        )}
      </main>

      {/* Mobile Fixed Bottom Navigation (Thumb-Reachable, <= 15% Viewport combined with TopBar) */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-30 h-16 pb-safe bg-white/95 dark:bg-[#090D16]/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 grid grid-cols-3 items-center"
      >
        <button
          type="button"
          onClick={() => setActiveTab('downloader')}
          className={`flex flex-col items-center justify-center min-h-[44px] ${
            activeTab === 'downloader'
              ? 'text-blue-600 dark:text-blue-400'
              : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          <ArrowDownToLine className="w-5 h-5" aria-hidden="true" />
          <span className="text-[11px] font-medium mt-1 whitespace-nowrap">{t.navDownloader}</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('downloads')}
          className={`relative flex flex-col items-center justify-center min-h-[44px] ${
            activeTab === 'downloads'
              ? 'text-blue-600 dark:text-blue-400'
              : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          <Download className="w-5 h-5" aria-hidden="true" />
          <span className="text-[11px] font-medium mt-1 whitespace-nowrap">
            {t.navDownloads}
            {(runningJobs.length > 0 || savedRecords.length > 0) &&
              ` (${runningJobs.length > 0 ? runningJobs.length : savedRecords.length})`}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('apk')}
          className={`flex flex-col items-center justify-center min-h-[44px] ${
            activeTab === 'apk'
              ? 'text-blue-600 dark:text-blue-400'
              : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          <Smartphone className="w-5 h-5" aria-hidden="true" />
          <span className="text-[11px] font-medium mt-1 whitespace-nowrap">{t.navApk}</span>
        </button>
      </nav>

      <MediaPlayerModal record={playingRecord} onClose={() => setPlayingRecord(null)} />
    </div>
  );
}
