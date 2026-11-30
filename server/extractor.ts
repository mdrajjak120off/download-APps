import {EventEmitter} from 'node:events';
import {spawn} from 'node:child_process';
import type {ChildProcess} from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsPromises from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {Readable} from 'node:stream';
import {isValidFormatId, sanitizeFilename, validateExternalUrl} from './security.ts';

export type PlatformType = 'facebook' | 'youtube' | 'tiktok' | 'website';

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

export interface DownloadJobState {
  id: string;
  title: string;
  platform: PlatformType;
  ext: string;
  filename: string;
  stage: JobStage;
  percent: number;
  downloadedBytes: number;
  totalBytes: number | null;
  speed: string;
  eta: string;
  error?: string;
  filePath?: string;
  mimeType: string;
  createdAt: number;
}

interface InternalJob {
  state: DownloadJobState;
  emitter: EventEmitter;
  process?: ChildProcess;
  abortController?: AbortController;
  cleanupTimer?: NodeJS.Timeout;
}

const JOB_TEMP_DIR = path.resolve(os.tmpdir(), 'streamvault_jobs');
const ACTIVE_JOBS = new Map<string, InternalJob>();

const YTDLP_RELEASE_URL = 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp';
let cachedYtDlpPath: string | null = null;
let downloadingYtDlpPromise: Promise<string> | null = null;

export async function ensureYtDlpBinary(): Promise<string> {
  if (cachedYtDlpPath && fs.existsSync(cachedYtDlpPath)) {
    return cachedYtDlpPath;
  }
  const localBin = path.resolve(process.cwd(), 'bin', 'yt-dlp');
  if (fs.existsSync(localBin)) {
    await fsPromises.chmod(localBin, 0o755).catch(() => undefined);
    cachedYtDlpPath = localBin;
    return localBin;
  }
  const tmpBin = path.resolve(os.tmpdir(), 'streamvault-yt-dlp');
  if (fs.existsSync(tmpBin)) {
    await fsPromises.chmod(tmpBin, 0o755).catch(() => undefined);
    cachedYtDlpPath = tmpBin;
    return tmpBin;
  }

  if (!downloadingYtDlpPromise) {
    downloadingYtDlpPromise = (async () => {
      const response = await fetch(YTDLP_RELEASE_URL, {redirect: 'follow'});
      if (!response.ok || !response.body) {
        throw new Error(`Failed to fetch yt-dlp binary (${response.status})`);
      }
      const buffer = Buffer.from(await response.arrayBuffer());
      await fsPromises.writeFile(tmpBin, buffer, {mode: 0o755});
      cachedYtDlpPath = tmpBin;
      return tmpBin;
    })().finally(() => {
      downloadingYtDlpPromise = null;
    });
  }
  return downloadingYtDlpPromise;
}

export function detectPlatform(url: URL): {platform: PlatformType; label: string} {
  const host = url.hostname.toLowerCase();
  if (host === 'fb.watch' || host.endsWith('facebook.com') || host.endsWith('fb.com')) {
    return {platform: 'facebook', label: 'Facebook'};
  }
  if (
    host === 'youtu.be' ||
    host.endsWith('youtube.com') ||
    host.endsWith('youtube-nocookie.com') ||
    host.endsWith('music.youtube.com')
  ) {
    return {platform: 'youtube', label: 'YouTube'};
  }
  if (host.endsWith('tiktok.com') || host.endsWith('tiktokv.com')) {
    return {platform: 'tiktok', label: 'TikTok'};
  }
  return {platform: 'website', label: host.replace(/^www\./, '')};
}

export function formatBytes(bytes: number | null | undefined): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) {
    return 'Auto size';
  }
  const units = ['B', 'KB', 'MB', 'GB'];
  let idx = 0;
  let value = bytes;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  return `${value >= 100 ? value.toFixed(0) : value.toFixed(1)} ${units[idx]}`;
}

export function formatDuration(seconds: number | null | undefined): string {
  if (!seconds || !Number.isFinite(seconds) || seconds <= 0) {
    return '0:00';
  }
  const total = Math.floor(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

interface RawYtDlpFormat {
  format_id?: string;
  format_note?: string;
  ext?: string;
  vcodec?: string;
  acodec?: string;
  height?: number;
  width?: number;
  tbr?: number;
  abr?: number;
  filesize?: number;
  filesize_approx?: number;
  url?: string;
  protocol?: string;
}

interface RawYtDlpInfo {
  title?: string;
  uploader?: string;
  channel?: string;
  extractor_key?: string;
  duration?: number;
  thumbnail?: string;
  filesize?: number;
  filesize_approx?: number;
  formats?: RawYtDlpFormat[];
  url?: string;
  ext?: string;
}

function estimateFormatSize(fmt: RawYtDlpFormat | undefined, duration: number | null): number | null {
  if (!fmt) return null;
  if (typeof fmt.filesize === 'number' && fmt.filesize > 0) return fmt.filesize;
  if (typeof fmt.filesize_approx === 'number' && fmt.filesize_approx > 0) return fmt.filesize_approx;
  if (duration && typeof fmt.tbr === 'number' && fmt.tbr > 0) {
    return Math.round((fmt.tbr * 1000 * duration) / 8);
  }
  return null;
}

function buildNormalizedFormats(
  info: RawYtDlpInfo,
  platform: PlatformType,
): MediaFormatOption[] {
  const formats = Array.isArray(info.formats) ? info.formats : [];
  const duration = typeof info.duration === 'number' ? info.duration : null;
  const options: MediaFormatOption[] = [];

  if (platform === 'youtube') {
    const targetHeights = [1080, 720, 360];
    const hasAudio = formats.some((f) => f.acodec && f.acodec !== 'none');
    const bestAudio = formats
      .filter((f) => (!f.vcodec || f.vcodec === 'none') && f.acodec && f.acodec !== 'none')
      .sort((a, b) => (b.abr ?? b.tbr ?? 0) - (a.abr ?? a.tbr ?? 0))[0];
    const bestAudioSize = estimateFormatSize(bestAudio, duration) ?? 0;

    for (const h of targetHeights) {
      const matching = formats
        .filter((f) => f.vcodec && f.vcodec !== 'none' && (f.height ?? 0) <= h && (f.height ?? 0) >= h - 140)
        .sort((a, b) => (b.height ?? 0) - (a.height ?? 0) || (b.tbr ?? 0) - (a.tbr ?? 0));

      const chosen = matching[0];
      const videoSize = estimateFormatSize(chosen, duration);
      const needsAudioMerge = chosen && (!chosen.acodec || chosen.acodec === 'none') && hasAudio;
      const combinedSize = videoSize ? videoSize + (needsAudioMerge ? bestAudioSize : 0) : null;

      if (chosen || h <= 720) {
        const selector = h === 360
          ? 'best[height<=360][ext=mp4]/bestvideo[height<=360]+bestaudio/best[height<=360]'
          : `bestvideo[height<=${h}]+bestaudio/best[height<=${h}]`;

        options.push({
          id: `yt-${h}`,
          label: h === 1080 ? 'Full HD 1080p' : h === 720 ? 'HD 720p' : 'Standard 360p',
          quality: `${h}p`,
          ext: 'mp4',
          kind: 'video',
          sizeBytes: combinedSize,
          sizeLabel: formatBytes(combinedSize),
          note: h === 1080 ? 'MP4 · H.264/AAC Merged' : h === 720 ? 'MP4 · Balanced HD' : 'MP4 · Fast Data Saver',
          strategy: 'ytdlp',
          directUrl: selector,
        });
      }
    }
  } else if (platform === 'tiktok') {
    const noWatermarkFormats = formats
      .filter((f) => f.vcodec && f.vcodec !== 'none' && !(f.format_id || '').toLowerCase().includes('watermark') && !(f.format_note || '').toLowerCase().includes('watermark'))
      .sort((a, b) => (b.height ?? 0) - (a.height ?? 0) || (b.tbr ?? 0) - (a.tbr ?? 0));

    const bestClean = noWatermarkFormats[0] ?? formats.filter((f) => f.vcodec && f.vcodec !== 'none').sort((a, b) => (b.height ?? 0) - (a.height ?? 0))[0];
    const cleanSize = estimateFormatSize(bestClean, duration);
    options.push({
      id: bestClean?.format_id && isValidFormatId(bestClean.format_id) ? bestClean.format_id : 'best',
      label: 'Original No Watermark',
      quality: bestClean?.height ? `${bestClean.height}p` : 'HD',
      ext: 'mp4',
      kind: 'video',
      sizeBytes: cleanSize,
      sizeLabel: formatBytes(cleanSize),
      note: 'MP4 · Clean Video without TikTok logo',
      strategy: 'ytdlp',
      directUrl: bestClean?.format_id && isValidFormatId(bestClean.format_id) ? `${bestClean.format_id}/best` : 'bestvideo+bestaudio/best',
    });

    const sdCandidate = noWatermarkFormats.find((f) => (f.height ?? 0) > 0 && (f.height ?? 0) <= 540);
    if (sdCandidate && sdCandidate.format_id !== bestClean?.format_id) {
      const sdSize = estimateFormatSize(sdCandidate, duration);
      options.push({
        id: sdCandidate.format_id && isValidFormatId(sdCandidate.format_id) ? sdCandidate.format_id : 'tt-sd',
        label: 'Compact No Watermark',
        quality: sdCandidate.height ? `${sdCandidate.height}p` : 'SD',
        ext: 'mp4',
        kind: 'video',
        sizeBytes: sdSize,
        sizeLabel: formatBytes(sdSize),
        note: 'MP4 · Smaller Mobile File',
        strategy: 'ytdlp',
        directUrl: sdCandidate.format_id && isValidFormatId(sdCandidate.format_id) ? `${sdCandidate.format_id}/best` : 'best[height<=540]/best',
      });
    }
  } else if (platform === 'facebook') {
    const videoFormats = formats
      .filter((f) => f.vcodec && f.vcodec !== 'none')
      .sort((a, b) => (b.height ?? 0) - (a.height ?? 0) || (b.tbr ?? 0) - (a.tbr ?? 0));

    const hd = videoFormats.find((f) => (f.height ?? 0) >= 720) ?? videoFormats[0];
    const sd = videoFormats.find((f) => (f.height ?? 0) > 0 && (f.height ?? 0) < 720);

    const hdSize = estimateFormatSize(hd, duration);
    options.push({
      id: 'fb-hd',
      label: hd?.height && hd.height >= 1080 ? 'HD 1080p Video' : 'HD 720p Video',
      quality: hd?.height ? `${hd.height}p` : 'HD',
      ext: 'mp4',
      kind: 'video',
      sizeBytes: hdSize,
      sizeLabel: formatBytes(hdSize),
      note: 'MP4 · Facebook HD Stream',
      strategy: 'ytdlp',
      directUrl: 'bestvideo+bestaudio/best',
    });

    const sdSize = estimateFormatSize(sd, duration);
    options.push({
      id: 'fb-sd',
      label: 'SD 360p / 480p Video',
      quality: sd?.height ? `${sd.height}p` : 'SD',
      ext: 'mp4',
      kind: 'video',
      sizeBytes: sdSize,
      sizeLabel: formatBytes(sdSize),
      note: 'MP4 · Fast Mobile Download',
      strategy: 'ytdlp',
      directUrl: 'best[height<=480]/bestvideo[height<=480]+bestaudio/best',
    });
  } else {
    const videoFormats = formats
      .filter((f) => f.vcodec && f.vcodec !== 'none')
      .sort((a, b) => (b.height ?? 0) - (a.height ?? 0) || (b.tbr ?? 0) - (a.tbr ?? 0));

    const seenHeights = new Set<number>();
    for (const vf of videoFormats) {
      const h = vf.height ?? 0;
      if (h > 0 && seenHeights.has(h)) continue;
      if (h > 0) seenHeights.add(h);

      const sz = estimateFormatSize(vf, duration);
      options.push({
        id: vf.format_id && isValidFormatId(vf.format_id) ? vf.format_id : `web-${options.length}`,
        label: h > 0 ? `${h >= 720 ? 'HD' : 'SD'} ${h}p Video` : 'Original Quality Video',
        quality: h > 0 ? `${h}p` : 'HD',
        ext: 'mp4',
        kind: 'video',
        sizeBytes: sz,
        sizeLabel: formatBytes(sz),
        note: `MP4 · ${vf.format_note || 'Extracted Stream'}`,
        strategy: 'ytdlp',
        directUrl: h > 0 ? `bestvideo[height<=${h}]+bestaudio/best[height<=${h}]/best` : 'bestvideo+bestaudio/best',
      });
      if (options.length >= 3) break;
    }

    if (options.length === 0) {
      const fallbackSize = typeof info.filesize === 'number' ? info.filesize : typeof info.filesize_approx === 'number' ? info.filesize_approx : null;
      options.push({
        id: 'web-best',
        label: 'Best Available Video',
        quality: 'HD',
        ext: 'mp4',
        kind: 'video',
        sizeBytes: fallbackSize,
        sizeLabel: formatBytes(fallbackSize),
        note: 'MP4 · Universal Stream',
        strategy: 'ytdlp',
        directUrl: 'bestvideo+bestaudio/best',
      });
    }
  }

  // Always offer Audio-only MP3 & M4A extraction via yt-dlp + ffmpeg
  const audioFormats = formats
    .filter((f) => (!f.vcodec || f.vcodec === 'none') && f.acodec && f.acodec !== 'none')
    .sort((a, b) => (b.abr ?? b.tbr ?? 0) - (a.abr ?? a.tbr ?? 0));
  const bestAudioSize = estimateFormatSize(audioFormats[0], duration);
  const mp3Approx = duration ? Math.round((192 * 1000 * duration) / 8) : bestAudioSize;

  options.push({
    id: 'audio-mp3',
    label: 'MP3 Audio Track',
    quality: '320kbps',
    ext: 'mp3',
    kind: 'audio',
    sizeBytes: mp3Approx,
    sizeLabel: formatBytes(mp3Approx),
    note: 'MP3 · Universal Music / Podcast Audio',
    strategy: 'ytdlp',
    directUrl: 'bestaudio/best',
  });

  options.push({
    id: 'audio-m4a',
    label: 'M4A High Efficiency Audio',
    quality: 'AAC',
    ext: 'm4a',
    kind: 'audio',
    sizeBytes: bestAudioSize,
    sizeLabel: formatBytes(bestAudioSize),
    note: 'M4A · Crisp Native Mobile Audio',
    strategy: 'ytdlp',
    directUrl: 'bestaudio[ext=m4a]/bestaudio/best',
  });

  return options;
}

async function runYtDlpMetadata(targetUrl: string): Promise<RawYtDlpInfo> {
  const binPath = await ensureYtDlpBinary();
  return new Promise((resolve, reject) => {
    const args = [
      '--dump-single-json',
      '--no-playlist',
      '--no-warnings',
      '--no-exec',
      '--no-config',
      '--no-batch-file',
      '--proto',
      'http,https',
      '--socket-timeout',
      '15',
      '--user-agent',
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      targetUrl,
    ];

    const proc = spawn(binPath, args, {shell: false});
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      proc.kill('SIGKILL');
      reject(new Error('Metadata extraction timed out'));
    }, 30000);

    proc.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8');
      if (stdout.length > 8 * 1024 * 1024) {
        proc.kill('SIGKILL');
      }
    });
    proc.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
    });

    proc.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });

    proc.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 || !stdout.trim()) {
        const cleanErr = stderr
          .split('\n')
          .filter((line) => line.includes('ERROR:'))
          .join(' ')
          .replace(/ERROR:\s*/g, '')
          .trim();
        reject(new Error(cleanErr || 'Extractor could not inspect this URL'));
        return;
      }
      try {
        const parsed = JSON.parse(stdout) as RawYtDlpInfo;
        resolve(parsed);
      } catch {
        reject(new Error('Invalid metadata received from extractor'));
      }
    });
  });
}

async function safeFetchWithRedirects(startUrl: URL, method: 'GET' | 'HEAD' = 'GET'): Promise<{response: Response; finalUrl: URL}> {
  let currentUrl = startUrl;
  for (let hop = 0; hop < 4; hop += 1) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12000);
    try {
      const response = await fetch(currentUrl.toString(), {
        method,
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
          Accept: 'text/html,application/xhtml+xml,video/*,audio/*,*/*;q=0.8',
        },
      });
      if (response.status >= 300 && response.status < 400) {
        const loc = response.headers.get('location');
        if (!loc) {
          return {response, finalUrl: currentUrl};
        }
        const nextUrl = new URL(loc, currentUrl);
        currentUrl = await validateExternalUrl(nextUrl.toString());
        continue;
      }
      return {response, finalUrl: currentUrl};
    } finally {
      clearTimeout(timeout);
    }
  }
  throw new Error('Too many redirects');
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .trim();
}

async function scanWebsiteForMedia(targetUrl: URL): Promise<ExtractedMediaInfo> {
  const {response, finalUrl} = await safeFetchWithRedirects(targetUrl, 'GET');
  if (!response.ok) {
    throw new Error(`Target server returned HTTP ${response.status}`);
  }
  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  const {platform, label} = detectPlatform(finalUrl);

  // Case 1: Direct video/audio file URL (e.g. .mp4, .webm, .mp3)
  if (contentType.startsWith('video/') || contentType.startsWith('audio/') || (!contentType.includes('text/html') && !contentType.includes('xml') && /\.(mp4|webm|mov|m4v|mp3|m4a)(\?|$)/i.test(finalUrl.pathname))) {
    const contentLengthHeader = response.headers.get('content-length');
    const sizeBytes = contentLengthHeader ? Number.parseInt(contentLengthHeader, 10) : null;
    const isAudio = contentType.startsWith('audio/') || /\.(mp3|m4a)(\?|$)/i.test(finalUrl.pathname);
    const ext = finalUrl.pathname.toLowerCase().endsWith('.webm')
      ? 'webm'
      : finalUrl.pathname.toLowerCase().endsWith('.mp3')
        ? 'mp3'
        : finalUrl.pathname.toLowerCase().endsWith('.m4a')
          ? 'm4a'
          : isAudio
            ? 'mp3'
            : 'mp4';

    const pathTitle = decodeURIComponent(finalUrl.pathname.split('/').pop() || 'Direct Media File').replace(/\.[a-z0-9]+$/i, '');

    return {
      sourceUrl: finalUrl.toString(),
      platform,
      platformLabel: label,
      title: sanitizeFilename(pathTitle, 'Direct Media'),
      author: finalUrl.hostname.replace(/^www\./, ''),
      durationSeconds: null,
      durationLabel: 'Direct',
      thumbnailUrl: null,
      extractorMode: 'direct-file',
      formats: [
        {
          id: 'direct-original',
          label: isAudio ? 'Direct Audio File' : 'Original Direct Video',
          quality: isAudio ? 'Audio' : 'Original',
          ext,
          kind: isAudio ? 'audio' : 'video',
          sizeBytes: Number.isFinite(sizeBytes) ? sizeBytes : null,
          sizeLabel: formatBytes(sizeBytes),
          note: `${ext.toUpperCase()} · Direct Media Stream`,
          strategy: 'direct',
          directUrl: finalUrl.toString(),
        },
      ],
    };
  }

  if (!contentType.includes('text/html') && !contentType.includes('application/xhtml')) {
    throw new Error('No downloadable video stream was detected at this URL');
  }

  // Read up to 2MB of HTML safely
  const reader = response.body?.getReader();
  let html = '';
  if (reader) {
    const decoder = new TextDecoder('utf-8');
    let total = 0;
    while (total < 2 * 1024 * 1024) {
      const {done, value} = await reader.read();
      if (done) break;
      total += value.byteLength;
      html += decoder.decode(value, {stream: true});
    }
    reader.cancel().catch(() => undefined);
  }

  const titleMatch =
    html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i) ||
    html.match(/<title[^>]*>([^<]+)<\/title>/i);
  const thumbMatch =
    html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i) ||
    html.match(/<video[^>]+poster=["']([^"']+)["']/i);

  const candidates = new Set<string>();
  const patterns = [
    /<meta[^>]+property=["']og:video(?::secure_url|:url)?["'][^>]+content=["']([^"']+)["']/gi,
    /<meta[^>]+name=["']twitter:player:stream["'][^>]+content=["']([^"']+)["']/gi,
    /<(?:video|source)[^>]+src=["']([^"']+)["']/gi,
    /"contentUrl"\s*:\s*"([^"]+)"/gi,
    /(https?:\/\/[^\s"'<>\\]+\.(?:mp4|webm|m4v)(?:\?[^\s"'<>\\]*)?)/gi,
  ];

  for (const regex of patterns) {
    let m: RegExpExecArray | null;
    while ((m = regex.exec(html)) !== null) {
      const rawCandidate = decodeHtmlEntities(m[1]).replace(/\\u002F/g, '/').replace(/\\\//g, '/');
      try {
        const resolved = new URL(rawCandidate, finalUrl);
        if (resolved.protocol === 'http:' || resolved.protocol === 'https:') {
          candidates.add(resolved.toString());
        }
      } catch {
        // ignore invalid relative strings
      }
      if (candidates.size >= 8) break;
    }
  }

  if (candidates.size === 0) {
    throw new Error('No playable video files found on this webpage. Private or DRM-protected videos cannot be extracted.');
  }

  const formats: MediaFormatOption[] = [];
  let idx = 0;
  for (const candidateUrl of candidates) {
    idx += 1;
    let verifiedUrl: URL;
    try {
      verifiedUrl = await validateExternalUrl(candidateUrl);
    } catch {
      continue;
    }
    const isWebm = verifiedUrl.pathname.toLowerCase().endsWith('.webm');
    formats.push({
      id: `web-detected-${idx}`,
      label: idx === 1 ? 'Detected Web Video (Primary)' : `Detected Web Video #${idx}`,
      quality: 'Web MP4',
      ext: isWebm ? 'webm' : 'mp4',
      kind: 'video',
      sizeBytes: null,
      sizeLabel: 'Auto size',
      note: `${isWebm ? 'WEBM' : 'MP4'} · ${verifiedUrl.hostname}`,
      strategy: 'direct',
      directUrl: verifiedUrl.toString(),
    });
  }

  if (formats.length === 0) {
    throw new Error('Detected video links failed security validation');
  }

  let safeThumb: string | null = null;
  if (thumbMatch?.[1]) {
    try {
      const tUrl = new URL(decodeHtmlEntities(thumbMatch[1]), finalUrl);
      await validateExternalUrl(tUrl.toString());
      safeThumb = tUrl.toString();
    } catch {
      safeThumb = null;
    }
  }

  return {
    sourceUrl: finalUrl.toString(),
    platform,
    platformLabel: label,
    title: sanitizeFilename(decodeHtmlEntities(titleMatch?.[1] || finalUrl.hostname), 'Web Video'),
    author: finalUrl.hostname.replace(/^www\./, ''),
    durationSeconds: null,
    durationLabel: 'Web',
    thumbnailUrl: safeThumb,
    extractorMode: 'html-scanner',
    formats,
  };
}

export async function extractMediaInfo(rawUrl: string): Promise<ExtractedMediaInfo> {
  const validated = await validateExternalUrl(rawUrl);
  const {platform, label} = detectPlatform(validated);

  try {
    const info = await runYtDlpMetadata(validated.toString());
    const formats = buildNormalizedFormats(info, platform);
    const duration = typeof info.duration === 'number' ? info.duration : null;

    let safeThumb: string | null = null;
    if (info.thumbnail) {
      try {
        await validateExternalUrl(info.thumbnail);
        safeThumb = info.thumbnail;
      } catch {
        safeThumb = null;
      }
    }

    return {
      sourceUrl: validated.toString(),
      platform,
      platformLabel: info.extractor_key && platform === 'website' ? info.extractor_key : label,
      title: sanitizeFilename(info.title || 'Untitled Video', 'StreamVault Video'),
      author: (info.uploader || info.channel || validated.hostname.replace(/^www\./, '')).slice(0, 80),
      durationSeconds: duration,
      durationLabel: formatDuration(duration),
      thumbnailUrl: safeThumb,
      extractorMode: 'ytdlp',
      formats,
    };
  } catch (ytErr) {
    // Fallback to universal HTML5 / Direct Media scanner
    try {
      return await scanWebsiteForMedia(validated);
    } catch {
      const message = ytErr instanceof Error ? ytErr.message : 'Unable to extract video from this link';
      throw new Error(message);
    }
  }
}

function scheduleCleanup(jobId: string, filePath?: string) {
  const job = ACTIVE_JOBS.get(jobId);
  if (job?.cleanupTimer) {
    clearTimeout(job.cleanupTimer);
  }
  const timer = setTimeout(async () => {
    if (filePath) {
      try {
        await fsPromises.unlink(filePath);
      } catch {
        // ignore missing temp file
      }
    }
    ACTIVE_JOBS.delete(jobId);
  }, 15 * 60 * 1000);

  if (job) {
    job.cleanupTimer = timer;
  }
}

export async function startDownloadJob(params: {
  sourceUrl: string;
  formatSelector: string;
  ext: 'mp4' | 'mp3' | 'm4a' | 'webm';
  kind: 'video' | 'audio';
  strategy: 'ytdlp' | 'direct';
  directUrl?: string;
  title: string;
  platform: PlatformType;
}): Promise<DownloadJobState> {
  const validatedSource = await validateExternalUrl(params.sourceUrl);
  await fsPromises.mkdir(JOB_TEMP_DIR, {recursive: true});

  const jobId = crypto.randomUUID();
  const safeTitle = sanitizeFilename(params.title, 'streamvault-media');
  const ext = ['mp4', 'mp3', 'm4a', 'webm'].includes(params.ext) ? params.ext : 'mp4';
  const filename = `${safeTitle}.${ext}`;
  const tempFilePath = path.resolve(JOB_TEMP_DIR, `${jobId}.${ext}`);

  if (!tempFilePath.startsWith(JOB_TEMP_DIR + path.sep)) {
    throw new Error('Invalid temporary storage path');
  }

  const mimeMap: Record<string, string> = {
    mp4: 'video/mp4',
    webm: 'video/webm',
    mp3: 'audio/mpeg',
    m4a: 'audio/mp4',
  };

  const state: DownloadJobState = {
    id: jobId,
    title: safeTitle,
    platform: params.platform,
    ext,
    filename,
    stage: 'queued',
    percent: 0,
    downloadedBytes: 0,
    totalBytes: null,
    speed: '0 KB/s',
    eta: '--',
    filePath: tempFilePath,
    mimeType: mimeMap[ext] || 'application/octet-stream',
    createdAt: Date.now(),
  };

  const emitter = new EventEmitter();
  const internal: InternalJob = {state, emitter};
  ACTIVE_JOBS.set(jobId, internal);

  const emitUpdate = (patch: Partial<DownloadJobState>) => {
    Object.assign(internal.state, patch);
    emitter.emit('update', {...internal.state});
  };

  if (params.strategy === 'direct' && params.directUrl) {
    // Direct HTTP stream download with live byte progress
    const verifiedDirect = await validateExternalUrl(params.directUrl);
    const abortController = new AbortController();
    internal.abortController = abortController;

    (async () => {
      try {
        emitUpdate({stage: 'downloading', percent: 2});
        const response = await fetch(verifiedDirect.toString(), {
          signal: abortController.signal,
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0 Safari/537.36',
            Referer: validatedSource.origin,
          },
        });
        if (!response.ok || !response.body) {
          throw new Error(`Upstream media returned HTTP ${response.status}`);
        }
        const totalHeader = response.headers.get('content-length');
        const totalBytes = totalHeader ? Number.parseInt(totalHeader, 10) : null;
        emitUpdate({totalBytes: Number.isFinite(totalBytes) ? totalBytes : null});

        const fileStream = fs.createWriteStream(tempFilePath);
        const reader = response.body.getReader();
        let downloaded = 0;
        let lastReport = Date.now();
        let lastBytes = 0;

        while (true) {
          const {done, value} = await reader.read();
          if (done) break;
          downloaded += value.byteLength;
          fileStream.write(value);

          const now = Date.now();
          if (now - lastReport >= 350) {
            const elapsedSec = (now - lastReport) / 1000;
            const bytesPerSec = (downloaded - lastBytes) / Math.max(elapsedSec, 0.1);
            const pct = totalBytes && totalBytes > 0 ? Math.min(99, Math.round((downloaded / totalBytes) * 100)) : Math.min(95, internal.state.percent + 4);
            emitUpdate({
              stage: 'downloading',
              downloadedBytes: downloaded,
              percent: pct,
              speed: `${formatBytes(bytesPerSec)}/s`,
            });
            lastReport = now;
            lastBytes = downloaded;
          }
        }
        await new Promise<void>((res, rej) => {
          fileStream.end(() => res());
          fileStream.on('error', rej);
        });

        emitUpdate({
          stage: 'ready',
          percent: 100,
          downloadedBytes: downloaded,
          totalBytes: totalBytes || downloaded,
          speed: 'Done',
          eta: '0s',
        });
        scheduleCleanup(jobId, tempFilePath);
      } catch (err) {
        if (internal.state.stage !== 'cancelled') {
          emitUpdate({
            stage: 'error',
            error: err instanceof Error ? err.message : 'Direct download failed',
          });
          scheduleCleanup(jobId, tempFilePath);
        }
      }
    })();

    return {...state};
  }

  // yt-dlp download + optional ffmpeg merge/audio conversion
  const binPath = await ensureYtDlpBinary();
  const safeFormatSelector = isValidFormatId(params.formatSelector.replace(/\//g, '_').replace(/\[|\]|<=|=/g, '_'))
    ? params.formatSelector
    : params.kind === 'audio'
      ? 'bestaudio/best'
      : 'bestvideo+bestaudio/best';

  // Ensure format selector only contains safe characters (alphanumeric, /, +, _, ., -, [, ], <, >, =)
  const sanitizedSelector = /^[a-zA-Z0-9_/+.\[\]<>= -]{1,120}$/.test(safeFormatSelector)
    ? safeFormatSelector
    : params.kind === 'audio'
      ? 'bestaudio/best'
      : 'bestvideo+bestaudio/best';

  const outputTemplate = path.resolve(JOB_TEMP_DIR, `${jobId}.%(ext)s`);
  const args: string[] = [
    '--newline',
    '--no-playlist',
    '--no-warnings',
    '--no-exec',
    '--no-config',
    '--no-batch-file',
    '--proto',
    'http,https',
    '--ffmpeg-location',
    '/usr/bin/ffmpeg',
    '-f',
    sanitizedSelector,
    '-o',
    outputTemplate,
  ];

  if (params.kind === 'audio') {
    args.push('-x', '--audio-format', ext === 'm4a' ? 'm4a' : 'mp3', '--audio-quality', '0');
  } else {
    args.push('--merge-output-format', ext === 'webm' ? 'webm' : 'mp4');
  }

  args.push(validatedSource.toString());

  const proc = spawn(binPath, args, {shell: false});
  internal.process = proc;
  emitUpdate({stage: 'downloading', percent: 1});

  let stderrBuf = '';

  const parseProgressLine = (line: string) => {
    // Example: [download]  42.3% of ~ 18.45MiB at  3.20MiB/s ETA 00:04
    const pctMatch = line.match(/\[download\]\s+(\d+(?:\.\d+)?)%/);
    if (pctMatch) {
      const pct = Math.min(98, Math.round(Number.parseFloat(pctMatch[1])));
      const sizeMatch = line.match(/of\s+~?\s*([\d.]+\s*[KMG]i?B)/i);
      const speedMatch = line.match(/at\s+([\d.]+\s*[KMG]i?B\/s)/i);
      const etaMatch = line.match(/ETA\s+(\S+)/i);
      emitUpdate({
        stage: 'downloading',
        percent: pct,
        speed: speedMatch?.[1] || internal.state.speed,
        eta: etaMatch?.[1] || internal.state.eta,
      });
      if (sizeMatch && !internal.state.totalBytes) {
        const raw = sizeMatch[1].toUpperCase();
        const num = Number.parseFloat(raw);
        if (!Number.isNaN(num)) {
          const mult = raw.includes('G') ? 1024 ** 3 : raw.includes('M') ? 1024 ** 2 : raw.includes('K') ? 1024 : 1;
          emitUpdate({totalBytes: Math.round(num * mult)});
        }
      }
      return;
    }
    if (line.includes('[Merger]') || line.includes('Merging formats')) {
      emitUpdate({stage: 'merging', percent: 97, speed: 'Merging HD'});
    } else if (line.includes('[ExtractAudio]') || line.includes('[VideoConvertor]')) {
      emitUpdate({stage: 'converting', percent: 98, speed: 'Converting'});
    }
  };

  proc.stdout.on('data', (chunk: Buffer) => {
    const lines = chunk.toString('utf8').split(/\r?\n/);
    for (const line of lines) {
      if (line.trim()) parseProgressLine(line);
    }
  });

  proc.stderr.on('data', (chunk: Buffer) => {
    const text = chunk.toString('utf8');
    stderrBuf += text;
    const lines = text.split(/\r?\n/);
    for (const line of lines) {
      if (line.trim()) parseProgressLine(line);
    }
  });

  proc.on('close', async (code) => {
    if (internal.state.stage === 'cancelled') {
      return;
    }
    try {
      if (code !== 0) {
        const msg = stderrBuf
          .split('\n')
          .filter((l) => l.includes('ERROR:'))
          .join(' ')
          .replace(/ERROR:\s*/g, '')
          .trim();
        throw new Error(msg || `Download process exited with code ${code}`);
      }

      // Locate exact output file generated in JOB_TEMP_DIR
      const files = await fsPromises.readdir(JOB_TEMP_DIR);
      const matchFile = files.find((f) => f.startsWith(`${jobId}.`) && !f.endsWith('.part') && !f.endsWith('.ytdl'));
      if (!matchFile) {
        throw new Error('Processed media file could not be located');
      }
      const resolvedFile = path.resolve(JOB_TEMP_DIR, matchFile);
      if (!resolvedFile.startsWith(JOB_TEMP_DIR + path.sep)) {
        throw new Error('Output file path validation failed');
      }
      const stat = await fsPromises.stat(resolvedFile);
      const actualExt = path.extname(resolvedFile).slice(1) || ext;
      const finalName = `${safeTitle}.${actualExt}`;

      emitUpdate({
        stage: 'ready',
        percent: 100,
        filePath: resolvedFile,
        ext: actualExt,
        filename: finalName,
        downloadedBytes: stat.size,
        totalBytes: stat.size,
        speed: 'Done',
        eta: '0s',
      });
      scheduleCleanup(jobId, resolvedFile);
    } catch (err) {
      emitUpdate({
        stage: 'error',
        error: err instanceof Error ? err.message : 'Download failed',
      });
      scheduleCleanup(jobId, tempFilePath);
    }
  });

  return {...state};
}

export function getJob(jobId: string): InternalJob | undefined {
  return ACTIVE_JOBS.get(jobId);
}

export async function cancelJob(jobId: string): Promise<boolean> {
  const job = ACTIVE_JOBS.get(jobId);
  if (!job) return false;
  job.state.stage = 'cancelled';
  job.emitter.emit('update', {...job.state});
  if (job.process) {
    job.process.kill('SIGKILL');
  }
  if (job.abortController) {
    job.abortController.abort();
  }
  scheduleCleanup(jobId, job.state.filePath);
  return true;
}

export async function proxyThumbnailStream(rawUrl: string): Promise<{stream: Readable; contentType: string}> {
  const validated = await validateExternalUrl(rawUrl);
  const {response} = await safeFetchWithRedirects(validated, 'GET');
  if (!response.ok || !response.body) {
    throw new Error('Thumbnail unavailable');
  }
  const contentType = response.headers.get('content-type') || 'image/jpeg';
  if (!contentType.startsWith('image/')) {
    throw new Error('Invalid thumbnail content type');
  }
  // Node 22 Readable.fromWeb works cleanly with Web ReadableStream
  const nodeStream = Readable.fromWeb(response.body as unknown as import('node:stream/web').ReadableStream);
  return {stream: nodeStream, contentType};
}
