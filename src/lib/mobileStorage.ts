interface FileSystemDirectoryHandleLike {
  name: string;
  getFileHandle: (
    name: string,
    options?: {create?: boolean},
  ) => Promise<{
    createWritable: () => Promise<{
      write: (data: Blob) => Promise<void>;
      close: () => Promise<void>;
    }>;
  }>;
  queryPermission?: (desc?: {mode?: 'read' | 'readwrite'}) => Promise<'granted' | 'denied' | 'prompt'>;
  requestPermission?: (desc?: {mode?: 'read' | 'readwrite'}) => Promise<'granted' | 'denied' | 'prompt'>;
}

interface CapacitorFilesystemPlugin {
  requestPermissions?: () => Promise<{publicStorage?: string}>;
  writeFile: (opts: {
    path: string;
    data: string;
    directory: string;
    recursive?: boolean;
  }) => Promise<{uri?: string}>;
}

interface CapacitorWindow extends Window {
  Capacitor?: {
    isNativePlatform?: () => boolean;
    Plugins?: {
      Filesystem?: CapacitorFilesystemPlugin;
    };
  };
  showDirectoryPicker?: (opts?: {mode?: 'read' | 'readwrite'; id?: string}) => Promise<FileSystemDirectoryHandleLike>;
}

let linkedDirectoryHandle: FileSystemDirectoryHandleLike | null = null;

export function isDirectoryPickerSupported(): boolean {
  return typeof window !== 'undefined' && typeof (window as CapacitorWindow).showDirectoryPicker === 'function';
}

export function isCapacitorNative(): boolean {
  if (typeof window === 'undefined') return false;
  return Boolean((window as CapacitorWindow).Capacitor?.isNativePlatform?.());
}

export function getLinkedFolderName(): string | null {
  return linkedDirectoryHandle?.name || null;
}

export async function linkDeviceDownloadFolder(): Promise<string | null> {
  const win = window as CapacitorWindow;
  if (!win.showDirectoryPicker) {
    return null;
  }
  const handle = await win.showDirectoryPicker({
    mode: 'readwrite',
    id: 'streamvault-downloads',
  });
  linkedDirectoryHandle = handle;
  return handle.name;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const base64 = result.includes(',') ? result.split(',')[1] : result;
      resolve(base64);
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export function triggerBrowserAttachmentSave(blob: Blob, filename: string): void {
  const blobUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = blobUrl;
  anchor.download = filename;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
}

export async function saveBlobToDeviceStorage(
  blob: Blob,
  filename: string,
): Promise<{method: 'capacitor' | 'directory-api' | 'browser-download'; locationLabel: string}> {
  const win = window as CapacitorWindow;

  // 1. Capacitor Native Android/iOS Storage
  const fsPlugin = win.Capacitor?.Plugins?.Filesystem;
  if (isCapacitorNative() && fsPlugin) {
    try {
      await fsPlugin.requestPermissions?.();
      const base64Data = await blobToBase64(blob);
      await fsPlugin.writeFile({
        path: `StreamVault/${filename}`,
        data: base64Data,
        directory: 'DOCUMENTS',
        recursive: true,
      });
      return {
        method: 'capacitor',
        locationLabel: `Device/Documents/StreamVault/${filename}`,
      };
    } catch {
      // Fallback to browser download if native permission denied
    }
  }

  // 2. Linked Local / Mobile Folder via File System Access API
  if (linkedDirectoryHandle) {
    try {
      let perm = (await linkedDirectoryHandle.queryPermission?.({mode: 'readwrite'})) || 'granted';
      if (perm !== 'granted' && linkedDirectoryHandle.requestPermission) {
        perm = await linkedDirectoryHandle.requestPermission({mode: 'readwrite'});
      }
      if (perm === 'granted') {
        const fileHandle = await linkedDirectoryHandle.getFileHandle(filename, {create: true});
        const writable = await fileHandle.createWritable();
        await writable.write(blob);
        await writable.close();
        return {
          method: 'directory-api',
          locationLabel: `${linkedDirectoryHandle.name}/${filename}`,
        };
      }
    } catch {
      // Fall back to standard browser Downloads save
    }
  }

  // 3. Standard Browser Direct Download into OS Downloads folder
  triggerBrowserAttachmentSave(blob, filename);
  return {
    method: 'browser-download',
    locationLabel: `Downloads/${filename}`,
  };
}

export async function shareMediaFileToGallery(blob: Blob, filename: string, title: string): Promise<boolean> {
  if (typeof navigator === 'undefined' || !navigator.share) {
    return false;
  }
  const file = new File([blob], filename, {type: blob.type || 'video/mp4'});
  if (navigator.canShare && !navigator.canShare({files: [file]})) {
    return false;
  }
  await navigator.share({
    title,
    files: [file],
  });
  return true;
}

export function canUseMobileShare(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.share === 'function' && typeof navigator.canShare === 'function';
}
