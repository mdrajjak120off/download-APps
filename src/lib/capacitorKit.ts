import JSZip from 'jszip';

export function buildCapacitorConfig(backendUrl = ''): string {
  const cleanUrl = backendUrl.trim().replace(/\/+$/, '');
  const serverUrlLine = cleanUrl
    ? `    url: '${cleanUrl}',`
    : `    // Optional: point WebView directly to your hosted server, or set VITE_API_BASE_URL at build time`;

  return `import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.streamvault.downloader',
  appName: 'StreamVault',
  webDir: 'dist',
  bundledWebRuntime: false,
  server: {
    androidScheme: 'https',
${serverUrlLine}
    cleartext: false
  },
  plugins: {
    Filesystem: {
      androidPermissions: [
        'android.permission.READ_MEDIA_VIDEO',
        'android.permission.READ_MEDIA_AUDIO',
        'android.permission.WRITE_EXTERNAL_STORAGE',
        'android.permission.READ_EXTERNAL_STORAGE'
      ]
    }
  }
};

export default config;
`;
}

export const CAPACITOR_CONFIG_TS = buildCapacitorConfig();

export const ANDROID_MANIFEST_XML = `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">

    <!-- Network access for video extraction & streaming -->
    <uses-permission android:name="android.permission.INTERNET" />
    <uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />

    <!-- Android 13+ (API 33+) scoped media storage permissions -->
    <uses-permission android:name="android.permission.READ_MEDIA_VIDEO" />
    <uses-permission android:name="android.permission.READ_MEDIA_AUDIO" />

    <!-- Android 12 and below direct Downloads/Gallery storage permissions -->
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

            <!-- Allow sharing YouTube/TikTok/Facebook links directly into StreamVault -->
            <intent-filter>
                <action android:name="android.intent.action.SEND" />
                <category android:name="android.intent.category.DEFAULT" />
                <data android:mimeType="text/plain" />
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
`;

export const FILE_PATHS_XML = `<?xml version="1.0" encoding="utf-8"?>
<paths xmlns:android="http://schemas.android.com/apk/res/android">
    <external-path name="my_images" path="."/>
    <external-files-path name="my_external_files" path="."/>
    <cache-path name="my_cache_files" path="."/>
</paths>
`;

export const MAIN_ACTIVITY_JAVA = `package com.streamvault.downloader;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
    }
}
`;

export const GITHUB_ACTIONS_YML = `name: Build Android APK (Debug)

on:
  workflow_dispatch:
  push:
    branches: [ main, master ]

jobs:
  build-apk:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: '22'
      - uses: actions/setup-java@v4
        with:
          distribution: 'temurin'
          java-version: '21'
      - uses: android-actions/setup-android@v3
      - name: Install & Build Web Bundle
        run: |
          npm ci --legacy-peer-deps
          npm install --legacy-peer-deps @capacitor/core @capacitor/filesystem
          npm install --legacy-peer-deps -D @capacitor/cli @capacitor/android
          npm run build
      - name: Sync Capacitor Android
        run: |
          npx cap add android
          npx cap sync android
      - name: Build app-debug.apk
        run: |
          cd android
          chmod +x gradlew
          ./gradlew assembleDebug
      - uses: actions/upload-artifact@v4
        with:
          name: streamvault-app-debug-apk
          path: android/app/build/outputs/apk/debug/app-debug.apk
`;

export const BUILD_GUIDE_MD = `# StreamVault app-debug.apk Build Guide

## Method A: Cloud Build via GitHub Actions (No Android Studio Required)
1. Push this project (including \`.github/workflows/build-apk.yml\`) to a GitHub repository.
2. Open the **Actions** tab in GitHub and run **Build Android APK (Debug)**.
3. Download \`streamvault-app-debug-apk\` containing \`app-debug.apk\` once the job completes (~2 minutes).

## Method B: Local Build (Android Studio / Gradle)
Prerequisites: Node.js 20+, Java JDK 21 (or 17), Android SDK 34+.

\`\`\`bash
# 1. Install Capacitor Android packages
npm install @capacitor/core @capacitor/filesystem
npm install -D @capacitor/cli @capacitor/android

# 2. Build production web bundle (set VITE_API_BASE_URL to your deployed server)
npm run build

# 3. Create native Android project & apply storage permissions
npx cap add android
# Copy android/app/src/main/AndroidManifest.xml & res/xml/file_paths.xml from this kit

# 4. Sync & compile app-debug.apk
npx cap sync android
cd android
./gradlew assembleDebug
\`\`\`

Output APK path:
\`android/app/build/outputs/apk/debug/app-debug.apk\`
`;

export async function downloadCapacitorBuildKitZip(backendUrl = ''): Promise<void> {
  const zip = new JSZip();
  zip.file('capacitor.config.ts', buildCapacitorConfig(backendUrl));
  zip.file('android/app/src/main/AndroidManifest.xml', ANDROID_MANIFEST_XML);
  zip.file('android/app/src/main/res/xml/file_paths.xml', FILE_PATHS_XML);
  zip.file('android/app/src/main/java/com/streamvault/downloader/MainActivity.java', MAIN_ACTIVITY_JAVA);
  zip.file('.github/workflows/build-apk.yml', GITHUB_ACTIONS_YML);
  zip.file('BUILD_APK_GUIDE.md', BUILD_GUIDE_MD);

  const blob = await zip.generateAsync({type: 'blob'});
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'streamvault-capacitor-android-kit.zip';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
