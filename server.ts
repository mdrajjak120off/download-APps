import 'dotenv/config';
import express from 'express';
import JSZip from 'jszip';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import {createServer as createViteServer} from 'vite';
import {
  cancelJob,
  ensureYtDlpBinary,
  extractMediaInfo,
  getJob,
  proxyThumbnailStream,
  startDownloadJob,
} from './server/extractor.ts';
import type {DownloadJobState, PlatformType} from './server/extractor.ts';

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  const allowedCapacitorOrigins = new Set([
    'https://localhost',
    'http://localhost',
    'capacitor://localhost',
    'ionic://localhost',
  ]);

  app.use('/api', (req, res, next) => {
    const origin = req.headers.origin;
    if (origin && allowedCapacitorOrigins.has(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.use(express.json({limit: '1mb'}));

  app.get('/api/health', (_req, res) => {
    res.json({status: 'ok'});
  });

  app.post('/api/extract', async (req, res) => {
    try {
      const url = typeof req.body?.url === 'string' ? req.body.url : '';
      if (!url.trim()) {
        res.status(400).json({error: 'Please provide a valid video URL'});
        return;
      }
      const info = await extractMediaInfo(url);
      res.json(info);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Extraction failed';
      res.status(400).json({error: message});
    }
  });

  app.post('/api/jobs', async (req, res) => {
    try {
      const {sourceUrl, formatSelector, ext, kind, strategy, directUrl, title, platform} = req.body || {};
      if (typeof sourceUrl !== 'string' || !sourceUrl.trim()) {
        res.status(400).json({error: 'Missing sourceUrl'});
        return;
      }
      const allowedPlatforms: PlatformType[] = ['facebook', 'youtube', 'tiktok', 'website'];
      const safePlatform: PlatformType = allowedPlatforms.includes(platform) ? platform : 'website';
      const safeExt = ['mp4', 'mp3', 'm4a', 'webm'].includes(ext) ? ext : 'mp4';
      const safeKind = kind === 'audio' ? 'audio' : 'video';
      const safeStrategy = strategy === 'direct' ? 'direct' : 'ytdlp';

      const job = await startDownloadJob({
        sourceUrl,
        formatSelector: typeof formatSelector === 'string' ? formatSelector : 'best',
        ext: safeExt,
        kind: safeKind,
        strategy: safeStrategy,
        directUrl: typeof directUrl === 'string' ? directUrl : undefined,
        title: typeof title === 'string' ? title : 'StreamVault Video',
        platform: safePlatform,
      });

      res.json(job);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to start download job';
      res.status(400).json({error: message});
    }
  });

  app.get('/api/jobs/:jobId/events', (req, res) => {
    const job = getJob(req.params.jobId);
    if (!job) {
      res.status(404).json({error: 'Download job not found'});
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const sendEvent = (state: DownloadJobState) => {
      res.write(`data: ${JSON.stringify(state)}\n\n`);
      if (state.stage === 'ready' || state.stage === 'error' || state.stage === 'cancelled') {
        res.end();
      }
    };

    sendEvent(job.state);

    const onUpdate = (state: DownloadJobState) => {
      sendEvent(state);
    };
    job.emitter.on('update', onUpdate);

    req.on('close', () => {
      job.emitter.off('update', onUpdate);
    });
  });

  app.get('/api/jobs/:jobId/file', (req, res) => {
    const job = getJob(req.params.jobId);
    if (!job || job.state.stage !== 'ready' || !job.state.filePath) {
      res.status(404).json({error: 'File is not ready or has expired'});
      return;
    }

    const filePath = job.state.filePath;
    if (!fs.existsSync(filePath)) {
      res.status(404).json({error: 'File no longer exists on server'});
      return;
    }

    const stat = fs.statSync(filePath);
    const encodedName = encodeURIComponent(job.state.filename);
    res.setHeader('Content-Type', job.state.mimeType);
    res.setHeader('Content-Length', String(stat.size));
    res.setHeader('Content-Disposition', `attachment; filename="${job.state.filename.replace(/"/g, '')}"; filename*=UTF-8''${encodedName}`);

    const readStream = fs.createReadStream(filePath);
    readStream.on('error', () => {
      if (!res.headersSent) {
        res.status(500).end();
      }
    });
    readStream.pipe(res);
  });

  app.post('/api/jobs/:jobId/cancel', async (req, res) => {
    const ok = await cancelJob(req.params.jobId);
    res.json({cancelled: ok});
  });

  app.get('/api/thumbnail', async (req, res) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url : '';
    if (!rawUrl) {
      res.status(400).end();
      return;
    }
    try {
      const {stream, contentType} = await proxyThumbnailStream(rawUrl);
      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'public, max-age=3600');
      stream.pipe(res);
    } catch {
      res.status(404).end();
    }
  });

  app.get('/api/export/android-kit', async (_req, res) => {
    try {
      const rootDir = path.resolve(process.cwd());
      const zip = new JSZip();
      const skipDirs = new Set(['node_modules', 'dist', 'bin', '.git', 'android', 'releases']);
      const skipFiles = new Set(['.env', '.env.local']);

      const walkAndAdd = (currentDir: string) => {
        const entries = fs.readdirSync(currentDir, {withFileTypes: true});
        for (const entry of entries) {
          const fullPath = path.resolve(currentDir, entry.name);
          if (!fullPath.startsWith(rootDir + path.sep)) continue;
          const relPath = path.relative(rootDir, fullPath).replace(/\\/g, '/');

          if (entry.isDirectory()) {
            if (skipDirs.has(entry.name)) continue;
            walkAndAdd(fullPath);
          } else if (entry.isFile()) {
            if (skipFiles.has(entry.name) || entry.name.endsWith('.log')) continue;
            zip.file(relPath, fs.readFileSync(fullPath));
          }
        }
      };

      walkAndAdd(rootDir);

      // Include ready-to-copy AndroidManifest, FileProvider paths, and MainActivity template
      zip.file(
        'android-kit/AndroidManifest.xml',
        `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">
    <uses-permission android:name="android.permission.INTERNET" />
    <uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />
    <uses-permission android:name="android.permission.READ_MEDIA_VIDEO" />
    <uses-permission android:name="android.permission.READ_MEDIA_AUDIO" />
    <uses-permission android:name="android.permission.READ_EXTERNAL_STORAGE" android:maxSdkVersion="32" />
    <uses-permission android:name="android.permission.WRITE_EXTERNAL_STORAGE" android:maxSdkVersion="32" />
    <application
        android:allowBackup="true"
        android:icon="@mipmap/ic_launcher"
        android:label="@string/app_name"
        android:roundIcon="@mipmap/ic_launcher_round"
        android:supportsRtl="true"
        android:requestLegacyExternalStorage="true"
        android:usesCleartextTraffic="false"
        android:theme="@style/AppTheme">
        <activity
            android:configChanges="orientation|keyboardHidden|keyboard|screenSize|locale|smallestScreenSize|screenLayout|uiMode"
            android:name=".MainActivity"
            android:label="@string/title_activity_main"
            android:theme="@style/AppTheme.NoActionBarLaunch"
            android:launchMode="singleTask"
            android:exported="true">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>
        <provider
            android:name="androidx.core.content.FileProvider"
            android:authorities="\${applicationId}.fileprovider"
            android:exported="false"
            android:grantUriPermissions="true">
            <meta-data
                android:name="android.support.FILE_PROVIDER_PATHS"
                android:resource="@xml/file_paths" />
        </provider>
    </application>
</manifest>
`,
      );

      const buffer = await zip.generateAsync({type: 'nodebuffer', compression: 'DEFLATE'});
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Length', String(buffer.length));
      res.setHeader('Content-Disposition', 'attachment; filename="streamvault-apk-project.zip"');
      res.send(buffer);
    } catch {
      res.status(500).json({error: 'Failed to package project ZIP'});
    }
  });

  app.get('/api/export/apk/status', (_req, res) => {
    const apkPath = path.resolve(process.cwd(), 'releases', 'app-debug.apk');
    if (!fs.existsSync(apkPath)) {
      res.json({available: false, sizeBytes: 0});
      return;
    }
    const stat = fs.statSync(apkPath);
    res.json({available: true, sizeBytes: stat.size, filename: 'StreamVault-app-debug.apk'});
  });

  app.get('/api/export/apk', (_req, res) => {
    const apkPath = path.resolve(process.cwd(), 'releases', 'app-debug.apk');
    if (!fs.existsSync(apkPath)) {
      res.status(404).json({error: 'app-debug.apk has not been compiled yet'});
      return;
    }
    const stat = fs.statSync(apkPath);
    res.setHeader('Content-Type', 'application/vnd.android.package-archive');
    res.setHeader('Content-Length', String(stat.size));
    res.setHeader('Content-Disposition', 'attachment; filename="StreamVault-app-debug.apk"');
    fs.createReadStream(apkPath).pipe(res);
  });

  // Warm up yt-dlp binary in background
  ensureYtDlpBinary().catch(() => undefined);

  const httpServer = http.createServer(app);

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR === 'true' ? false : {server: httpServer},
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`StreamVault server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
