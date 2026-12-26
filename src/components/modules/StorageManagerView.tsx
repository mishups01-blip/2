import { useEffect, useRef, useState } from 'react';
import { Archive, FolderOpen, HardDrive, Upload, Save } from 'lucide-react';
import type {
  MotionPreset,
  Project,
  PropAsset,
  ReferenceMotionProfile,
  StorageRecord,
} from '../../types/esn';
import { formatBytes } from '../../engine/easing';
import {
  exportProjectZipBlob,
  getStorageQuotaSummary,
  importProjectZipBlob,
  loadStorageRecords,
  pickLocalProjectFolder,
  triggerBlobDownload,
  writeProjectToFolder,
} from '../../engine/storage';

interface StorageManagerViewProps {
  project: Project;
  customPresets: MotionPreset[];
  customAssets: PropAsset[];
  references: ReferenceMotionProfile[];
  onRestoreBackup: (data: {
    project: Project;
    customPresets?: MotionPreset[];
    customAssets?: PropAsset[];
    references?: ReferenceMotionProfile[];
  }) => void;
  onNotify: (msg: string, tone?: 'ok' | 'warn' | 'err') => void;
}

export function StorageManagerView({
  project,
  customPresets,
  customAssets,
  references,
  onRestoreBackup,
  onNotify,
}: StorageManagerViewProps) {
  const zipInputRef = useRef<HTMLInputElement | null>(null);
  const [quota, setQuota] = useState<{
    usageBytes: number;
    quotaBytes: number;
    opfsSupported: boolean;
    fsAccessSupported: boolean;
    indexedDbSupported: boolean;
  } | null>(null);
  const [records, setRecords] = useState<StorageRecord[]>([]);
  const [boundHandle, setBoundHandle] = useState<FileSystemDirectoryHandle | null>(null);
  const [isZipping, setIsZipping] = useState(false);

  const refresh = async () => {
    setQuota(await getStorageQuotaSummary());
    setRecords(await loadStorageRecords());
  };

  useEffect(() => {
    void refresh();
  }, [project.updatedAt]);

  const handleBindFolder = async () => {
    const res = await pickLocalProjectFolder();
    if (!res.ok || !res.handle) {
      onNotify(res.error || 'Folder selection unavailable.', 'warn');
      return;
    }
    setBoundHandle(res.handle);
    onNotify(`Bound local folder "${res.folderName}" for explicit project saves.`, 'ok');
  };

  const handleSaveToFolder = async () => {
    if (!boundHandle) return;
    try {
      await writeProjectToFolder(boundHandle, project);
      onNotify(`Saved JSON & ESN v${project.schemaVersion} to "${boundHandle.name}".`, 'ok');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Write failed.', 'err');
    }
  };

  const handleExportZip = async () => {
    setIsZipping(true);
    try {
      const res = await exportProjectZipBlob(project, customPresets, customAssets, references);
      triggerBlobDownload(res.blob, res.fileName);
      onNotify(
        `Exported portable backup (${res.includedFiles.length} files, ${formatBytes(res.byteSize)}).`,
        'ok'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'ZIP export failed.', 'err');
    } finally {
      setIsZipping(false);
    }
  };

  const handleRestoreZip = async (file: File) => {
    const res = await importProjectZipBlob(file);
    if (!res.ok || !res.project) {
      onNotify(res.error || 'Failed to restore ZIP.', 'err');
      return;
    }
    onRestoreBackup({
      project: res.project,
      customPresets: res.customPresets,
      customAssets: res.customAssets,
      references: res.references,
    });
    onNotify(`Restored "${res.project.name}" from portable ZIP backup.`, 'ok');
    void refresh();
  };

  const pctUsed =
    quota && quota.quotaBytes > 0
      ? Math.min(100, (quota.usageBytes / quota.quotaBytes) * 100)
      : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/[0.08] pb-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-100">
            Local Storage & Asset Manager
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Keep projects and assets on your own device first—IndexedDB for records, OPFS for media, and portable ZIP backups.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={zipInputRef}
            type="file"
            accept=".zip"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleRestoreZip(f);
              e.target.value = '';
            }}
          />
          <button
            onClick={() => zipInputRef.current?.click()}
            className="flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-200 bg-[#1B2230] border border-white/[0.1] rounded-md hover:bg-[#232C3D] cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            Restore Backup ZIP
          </button>
          <button
            disabled={isZipping}
            onClick={handleExportZip}
            className="flex items-center gap-2 px-4 py-2 text-xs font-semibold text-[#0E1116] bg-[#E5A93C] rounded-md hover:bg-[#F0B84D] disabled:opacity-50 cursor-pointer"
          >
            <Archive className="w-3.5 h-3.5" />
            {isZipping ? 'Packing ZIP...' : 'Export Backup ZIP'}
          </button>
        </div>
      </div>

      {/* Honest Browser Storage Reality Note */}
      <div className="p-4 bg-[#151921] border border-white/[0.08] rounded-lg text-xs text-slate-300 space-y-1.5">
        <div className="font-semibold text-slate-100 flex items-center gap-2">
          <HardDrive className="w-4 h-4 text-[#E5A93C]" />
          How Local Storage Works in a Browser
        </div>
        <p className="text-slate-400 leading-relaxed">
          Web apps cannot silently read or write arbitrary Windows/macOS folders. ESN Studio uses browser-managed IndexedDB and OPFS for automatic local persistence (never placing large videos or audio in localStorage), and offers an explicit permission-gated folder picker when supported by your browser. Nothing is uploaded to any cloud service by default.
        </p>
      </div>

      {/* Quota & API Capability Strip */}
      <div className="grid grid-cols-1 md:grid-cols-4 border border-white/[0.08] bg-[#151921] rounded-lg divide-y md:divide-y-0 md:divide-x divide-white/[0.08] text-xs">
        <div className="p-4">
          <div className="text-slate-400">Usage / Quota</div>
          <div className="mt-1 font-mono text-base font-semibold tabular-nums text-slate-100">
            {quota ? formatBytes(quota.usageBytes) : '—'}
          </div>
          <div className="mt-1.5 h-1.5 bg-[#0E1116] rounded overflow-hidden">
            <div className="h-full bg-[#E5A93C]" style={{ width: `${Math.max(2, pctUsed)}%` }} />
          </div>
          <div className="mt-1 font-mono text-[11px] tabular-nums text-slate-500">
            {quota?.quotaBytes ? `of ${formatBytes(quota.quotaBytes)}` : 'Browser managed'}
          </div>
        </div>
        <div className="p-4">
          <div className="text-slate-400">IndexedDB (Records)</div>
          <div className="mt-1 text-sm font-semibold text-slate-100">
            {quota?.indexedDbSupported ? 'Available' : 'Unavailable'}
          </div>
          <div className="mt-0.5 text-slate-500">Projects, presets, references</div>
        </div>
        <div className="p-4">
          <div className="text-slate-400">OPFS (Large Binaries)</div>
          <div className="mt-1 text-sm font-semibold text-slate-100">
            {quota?.opfsSupported ? 'Supported' : 'Fallback to session'}
          </div>
          <div className="mt-0.5 text-slate-500">Audio narration & media blobs</div>
        </div>
        <div className="p-4">
          <div className="text-slate-400">Local Folder Picker</div>
          <div className="mt-1 text-sm font-semibold text-slate-100">
            {quota?.fsAccessSupported ? 'Supported' : 'Use ZIP Export'}
          </div>
          <div className="mt-0.5 text-slate-500">
            {boundHandle ? `Bound: ${boundHandle.name}` : 'No folder bound yet'}
          </div>
        </div>
      </div>

      {/* Explicit Folder Sync Actions */}
      <div className="bg-[#151921] border border-white/[0.08] rounded-lg p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="text-xs">
          <div className="font-semibold text-slate-100">Direct Folder Binding (Optional)</div>
          <div className="text-slate-400 mt-0.5">
            Grant write access to a chosen folder on your PC to save canonical JSON and ESN files directly.
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={handleBindFolder}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs bg-[#1B2230] border border-white/[0.1] rounded text-slate-200 hover:bg-[#232C3D] cursor-pointer"
          >
            <FolderOpen className="w-3.5 h-3.5" />
            {boundHandle ? 'Change Folder' : 'Choose Project Folder'}
          </button>
          <button
            disabled={!boundHandle}
            onClick={handleSaveToFolder}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0E1116] bg-[#E5A93C] rounded disabled:opacity-40 cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            Write Project Now
          </button>
        </div>
      </div>

      {/* Local Records Table */}
      <div className="bg-[#151921] border border-white/[0.08] rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-white/[0.08] flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-100">Stored Local Records</h2>
          <span className="font-mono text-xs tabular-nums text-slate-500">
            {records.length} record(s)
          </span>
        </div>
        <div className="divide-y divide-white/[0.06] text-xs">
          {records.length === 0 ? (
            <div className="py-6 text-center text-slate-500">
              Autosave writes records here as you edit projects.
            </div>
          ) : (
            records.map((r) => (
              <div key={r.id} className="px-4 py-2.5 flex items-center justify-between gap-4">
                <div>
                  <span className="text-slate-200 font-medium">{r.name}</span>
                  <span className="text-slate-500 ml-2">{r.kind} · {r.location}</span>
                </div>
                <span className="font-mono tabular-nums text-slate-400">
                  {formatBytes(r.byteSize)}
                </span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
