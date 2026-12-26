import JSZip from 'jszip';
import type {
  MotionPreset,
  Project,
  PropAsset,
  ReferenceMotionProfile,
  StorageRecord,
} from '../types/esn';
import { exportProjectToESN, parseAndValidateESN } from './esnFormat';

const DB_NAME = 'esn_studio_local_db';
const DB_VERSION = 1;

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      return reject(new Error('IndexedDB is unavailable in this runtime.'));
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('projects')) {
        db.createObjectStore('projects', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('presets')) {
        db.createObjectStore('presets', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('assets')) {
        db.createObjectStore('assets', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('references')) {
        db.createObjectStore('references', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('records')) {
        db.createObjectStore('records', { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbGetAll<T>(storeName: string): Promise<T[]> {
  try {
    const db = await openDB();
    return await new Promise<T[]>((resolve, reject) => {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).getAll();
      req.onsuccess = () => resolve(req.result as T[]);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

async function idbPut<T>(storeName: string, value: T): Promise<void> {
  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).put(value);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function idbDelete(storeName: string, key: string): Promise<void> {
  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function loadAllProjects(): Promise<Project[]> {
  const list = await idbGetAll<Project>('projects');
  return list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function saveProjectLocal(project: Project): Promise<void> {
  const updated = { ...project, updatedAt: new Date().toISOString() };
  await idbPut('projects', updated);
  await idbPut<StorageRecord>('records', {
    id: `rec_proj_${project.id}`,
    kind: 'project',
    name: project.name,
    byteSize: new Blob([JSON.stringify(updated)]).size,
    location: 'indexeddb',
    createdAt: updated.updatedAt,
  });
}

export async function deleteProjectLocal(projectId: string): Promise<void> {
  await idbDelete('projects', projectId);
  await idbDelete('records', `rec_proj_${projectId}`);
}

export async function loadCustomPresets(): Promise<MotionPreset[]> {
  return idbGetAll<MotionPreset>('presets');
}

export async function saveCustomPreset(preset: MotionPreset): Promise<void> {
  await idbPut('presets', preset);
}

export async function deleteCustomPreset(presetId: string): Promise<void> {
  await idbDelete('presets', presetId);
}

export async function loadCustomAssets(): Promise<PropAsset[]> {
  return idbGetAll<PropAsset>('assets');
}

export async function saveCustomAsset(asset: PropAsset): Promise<void> {
  await idbPut('assets', asset);
}

export async function loadReferenceProfiles(): Promise<ReferenceMotionProfile[]> {
  return idbGetAll<ReferenceMotionProfile>('references');
}

export async function saveReferenceProfile(profile: ReferenceMotionProfile): Promise<void> {
  await idbPut('references', profile);
}

export async function loadStorageRecords(): Promise<StorageRecord[]> {
  return idbGetAll<StorageRecord>('records');
}

// === OPFS (Origin Private File System) for large local binaries ===
export async function isOpfsSupported(): Promise<boolean> {
  return Boolean(typeof navigator !== 'undefined' && navigator.storage?.getDirectory);
}

export async function writeOpfsFile(key: string, data: Blob | ArrayBuffer): Promise<boolean> {
  try {
    if (!navigator.storage?.getDirectory) return false;
    const root = await navigator.storage.getDirectory();
    const handle = await root.getFileHandle(key.replace(/[^a-zA-Z0-9._-]/g, '_'), {
      create: true,
    });
    const writable = await handle.createWritable();
    await writable.write(data);
    await writable.close();
    return true;
  } catch {
    return false;
  }
}

export async function readOpfsFile(key: string): Promise<File | null> {
  try {
    if (!navigator.storage?.getDirectory) return null;
    const root = await navigator.storage.getDirectory();
    const handle = await root.getFileHandle(key.replace(/[^a-zA-Z0-9._-]/g, '_'));
    return await handle.getFile();
  } catch {
    return null;
  }
}

export async function deleteOpfsFile(key: string): Promise<void> {
  try {
    if (!navigator.storage?.getDirectory) return;
    const root = await navigator.storage.getDirectory();
    await root.removeEntry(key.replace(/[^a-zA-Z0-9._-]/g, '_'));
  } catch {
    // Ignore if absent
  }
}

export async function getStorageQuotaSummary(): Promise<{
  usageBytes: number;
  quotaBytes: number;
  opfsSupported: boolean;
  fsAccessSupported: boolean;
  indexedDbSupported: boolean;
}> {
  let usageBytes = 0;
  let quotaBytes = 0;
  if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
    try {
      const est = await navigator.storage.estimate();
      usageBytes = est.usage ?? 0;
      quotaBytes = est.quota ?? 0;
    } catch {
      // ignore
    }
  }
  return {
    usageBytes,
    quotaBytes,
    opfsSupported: await isOpfsSupported(),
    fsAccessSupported: typeof window !== 'undefined' && 'showDirectoryPicker' in window,
    indexedDbSupported: typeof indexedDB !== 'undefined',
  };
}

export async function computeSha256(data: string | ArrayBuffer): Promise<string> {
  const bytes =
    typeof data === 'string' ? new TextEncoder().encode(data) : new Uint8Array(data);
  if (typeof crypto !== 'undefined' && crypto.subtle?.digest) {
    const hashBuf = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(hashBuf))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Simple deterministic non-crypto fallback for headless test envs
  let h = 2166136261;
  for (let i = 0; i < bytes.length; i++) {
    h ^= bytes[i];
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

// === File System Access API (Explicit User-Selected Folder) ===
export async function pickLocalProjectFolder(): Promise<{
  ok: boolean;
  folderName?: string;
  handle?: FileSystemDirectoryHandle;
  error?: string;
}> {
  if (typeof window === 'undefined' || !('showDirectoryPicker' in window)) {
    return {
      ok: false,
      error:
        'Your browser does not support the File System Access API. Use portable ZIP backup/restore instead.',
    };
  }
  try {
    const handle = await (
      window as unknown as {
        showDirectoryPicker: (opts?: { mode?: 'readwrite' }) => Promise<FileSystemDirectoryHandle>;
      }
    ).showDirectoryPicker({ mode: 'readwrite' });
    return { ok: true, folderName: handle.name, handle };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Folder selection cancelled.',
    };
  }
}

export async function writeProjectToFolder(
  handle: FileSystemDirectoryHandle,
  project: Project
): Promise<void> {
  const safeName = project.name.replace(/[^a-zA-Z0-9._-]/g, '_');
  const jsonHandle = await handle.getFileHandle(`${safeName}.project.json`, { create: true });
  const w1 = await jsonHandle.createWritable();
  await w1.write(JSON.stringify(project, null, 2));
  await w1.close();

  const esnHandle = await handle.getFileHandle(`${safeName}.esn`, { create: true });
  const w2 = await esnHandle.createWritable();
  await w2.write(exportProjectToESN(project));
  await w2.close();
}

// === Portable ZIP Backup & Restore ===
export async function exportProjectZipBlob(
  project: Project,
  customPresets: MotionPreset[] = [],
  customAssets: PropAsset[] = [],
  references: ReferenceMotionProfile[] = []
): Promise<{ blob: Blob; fileName: string; byteSize: number; includedFiles: string[] }> {
  const zip = new JSZip();
  const includedFiles: string[] = [];

  const manifest = {
    format: 'ESN_STUDIO_BACKUP',
    version: '1.0.0',
    exportedAt: new Date().toISOString(),
    projectId: project.id,
    projectName: project.name,
    schemaVersion: project.schemaVersion,
    counts: {
      scenes: project.scenes.length,
      characters: project.cast.length,
      customPresets: customPresets.length,
      customAssets: customAssets.length,
      references: references.length,
      audioTracks: project.audioTracks.length,
    },
  };

  zip.file('manifest.json', JSON.stringify(manifest, null, 2));
  includedFiles.push('manifest.json');

  zip.file('project.json', JSON.stringify(project, null, 2));
  includedFiles.push('project.json');

  zip.file('project.esn', exportProjectToESN(project));
  includedFiles.push('project.esn');

  zip.file('libraries/custom_presets.json', JSON.stringify(customPresets, null, 2));
  includedFiles.push('libraries/custom_presets.json');

  zip.file('libraries/custom_assets.json', JSON.stringify(customAssets, null, 2));
  includedFiles.push('libraries/custom_assets.json');

  zip.file('libraries/references.json', JSON.stringify(references, null, 2));
  includedFiles.push('libraries/references.json');

  // Include OPFS audio binaries when available
  for (const audio of project.audioTracks) {
    if (audio.opfsKey) {
      const file = await readOpfsFile(audio.opfsKey);
      if (file) {
        const entryPath = `media/audio/${audio.opfsKey}`;
        zip.file(entryPath, await file.arrayBuffer());
        includedFiles.push(entryPath);
      }
    }
  }

  const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
  const safeName =
    project.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'esn-project';
  return {
    blob,
    fileName: `${safeName}-backup.zip`,
    byteSize: blob.size,
    includedFiles,
  };
}

export async function importProjectZipBlob(blob: Blob | ArrayBuffer): Promise<{
  ok: boolean;
  project?: Project;
  customPresets?: MotionPreset[];
  customAssets?: PropAsset[];
  references?: ReferenceMotionProfile[];
  error?: string;
}> {
  try {
    const zip = await JSZip.loadAsync(blob);
    const esnFile = zip.file('project.esn');
    const jsonFile = zip.file('project.json');

    let project: Project | undefined;
    if (jsonFile) {
      const rawJson = await jsonFile.async('string');
      project = JSON.parse(rawJson) as Project;
    } else if (esnFile) {
      const rawEsn = await esnFile.async('string');
      const parsed = parseAndValidateESN(rawEsn);
      if (!parsed.ok || !parsed.project) {
        return {
          ok: false,
          error: parsed.issues.map((i) => i.message).join(' | '),
        };
      }
      project = parsed.project;
    } else {
      return { ok: false, error: 'ZIP archive does not contain project.json or project.esn.' };
    }

    const presetsFile = zip.file('libraries/custom_presets.json');
    const customPresets = presetsFile
      ? (JSON.parse(await presetsFile.async('string')) as MotionPreset[])
      : [];

    const assetsFile = zip.file('libraries/custom_assets.json');
    const customAssets = assetsFile
      ? (JSON.parse(await assetsFile.async('string')) as PropAsset[])
      : [];

    const refsFile = zip.file('libraries/references.json');
    const references = refsFile
      ? (JSON.parse(await refsFile.async('string')) as ReferenceMotionProfile[])
      : [];

    // Restore bundled audio binaries into OPFS
    for (const audio of project.audioTracks || []) {
      if (audio.opfsKey) {
        const mediaEntry = zip.file(`media/audio/${audio.opfsKey}`);
        if (mediaEntry) {
          const buf = await mediaEntry.async('arraybuffer');
          await writeOpfsFile(audio.opfsKey, buf);
        }
      }
    }

    return { ok: true, project, customPresets, customAssets, references };
  } catch (err) {
    return {
      ok: false,
      error: `Failed to restore ZIP backup: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

export function triggerBlobDownload(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
