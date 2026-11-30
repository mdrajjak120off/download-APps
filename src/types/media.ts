export type PlatformType = 'facebook' | 'youtube' | 'tiktok' | 'website';
export type PlatformFilter = 'all' | PlatformType;
export type LanguageCode = 'bn' | 'en';
export type ThemeMode = 'dark' | 'light';
export type AppTab = 'downloader' | 'downloads' | 'apk';
export type InputMode = 'single' | 'batch';
export type BatchPreset = 'best-hd' | '720p' | '360p' | 'mp3';
export type BatchItemStatus =
  | 'pending'
  | 'extracting'
  | 'downloading'
  | 'saving'
  | 'completed'
  | 'failed'
  | 'cancelled';

export interface MediaFormatOption {
  id: string;
  label: string;
  quality: string;
  ext: 'mp4' | 'mp3' | 'm4a' | 'webm';
  kind: 'video' | 'audio';
  sizeBytes: number | null;
  sizeLabel: string;
  note: string;
  strategy: 'ytdlp' | 'direct';
  directUrl?: string;
}

export interface ExtractedMediaInfo {
  sourceUrl: string;
  platform: PlatformType;
  platformLabel: string;
  title: string;
  author: string;
  durationSeconds: number | null;
  durationLabel: string;
  thumbnailUrl: string | null;
  formats: MediaFormatOption[];
  extractorMode: 'ytdlp' | 'html-scanner' | 'direct-file';
}

export type JobStage = 'queued' | 'downloading' | 'merging' | 'converting' | 'ready' | 'error' | 'cancelled';

export interface ActiveDownloadItem {
  jobId: string;
  title: string;
  platform: PlatformType;
  quality: string;
  ext: string;
  filename: string;
  stage: JobStage;
  percent: number;
  downloadedBytes: number;
  totalBytes: number | null;
  speed: string;
  eta: string;
  error?: string;
  transferStage?: 'preparing' | 'saving' | 'completed';
}

export interface BatchQueueItem {
  id: string;
  url: string;
  platform: PlatformType;
  title: string;
  preset: BatchPreset;
  status: BatchItemStatus;
  percent: number;
  speed: string;
  qualityLabel: string;
  jobId?: string;
  error?: string;
}

export interface SavedMediaRecord {
  id: string;
  title: string;
  platform: PlatformType;
  quality: string;
  ext: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  savedToLocation: string;
  createdAt: number;
  blob: Blob;
}
