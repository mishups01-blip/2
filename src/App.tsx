import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  LayoutDashboard,
  FileText,
  Clapperboard,
  Users,
  Activity,
  Box,
  Video,
  Camera,
  SlidersHorizontal,
  Film,
  HardDrive,
  Settings,
  Menu,
  X,
} from 'lucide-react';
import type {
  ExportValidationReport,
  MotionPreset,
  Project,
  PropAsset,
  ReferenceMotionProfile,
  ServerCapabilities,
  StudioModuleId,
} from './types/esn';
import { CORE_MOTION_PRESETS } from './engine/motionLibrary';
import { ALL_CORE_ASSETS } from './engine/assetLibrary';
import { createStarterProject, STARTER_REFERENCE_PROFILES } from './engine/seedProject';
import {
  exportProjectToESN,
  exportProjectToJSON,
  parseAndValidateESN,
  validateProjectHealth,
} from './engine/esnFormat';
import {
  deleteProjectLocal,
  getStorageQuotaSummary,
  importProjectZipBlob,
  loadAllProjects,
  loadCustomAssets,
  loadCustomPresets,
  loadReferenceProfiles,
  saveCustomAsset,
  saveCustomPreset,
  saveProjectLocal,
  saveReferenceProfile,
  triggerBlobDownload,
} from './engine/storage';
import { probeServerCapabilities } from './engine/exporter';
import { withPlaceholderAssets } from './engine/placeholderAssets';
import { ExportDialog, type ExportedFile } from './components/ExportDialog';

import { DashboardView } from './components/modules/DashboardView';
import { ScriptAudioView } from './components/modules/ScriptAudioView';
import { StoryboardView } from './components/modules/StoryboardView';
import { CharactersView } from './components/modules/CharactersView';
import { MotionPresetsView } from './components/modules/MotionPresetsView';
import { PropsMaterialsView } from './components/modules/PropsMaterialsView';
import { MotionReferencesView } from './components/modules/MotionReferencesView';
import { CameraView } from './components/modules/CameraView';
import { TimelineView } from './components/modules/TimelineView';
import { PreviewRenderView } from './components/modules/PreviewRenderView';
import { StorageManagerView } from './components/modules/StorageManagerView';
import { SettingsView } from './components/modules/SettingsView';
import { NewProjectWizard } from './components/NewProjectWizard';

const NAV_ITEMS: Array<{ id: StudioModuleId; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'script', label: 'Script & Audio', icon: FileText },
  { id: 'scenes', label: 'Storyboard', icon: Clapperboard },
  { id: 'characters', label: 'Characters', icon: Users },
  { id: 'motions', label: 'Motion Presets', icon: Activity },
  { id: 'assets', label: 'Props & Materials', icon: Box },
  { id: 'references', label: 'Motion References', icon: Video },
  { id: 'camera', label: 'Camera', icon: Camera },
  { id: 'timeline', label: 'Timeline', icon: SlidersHorizontal },
  { id: 'render', label: 'Preview & Render', icon: Film },
  { id: 'storage', label: 'Local Storage', icon: HardDrive },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export default function App() {
  const importFileRef = useRef<HTMLInputElement | null>(null);
  const [module, setModule] = useState<StudioModuleId>('dashboard');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [wizardOpen, setWizardOpen] = useState(false);

  const [projects, setProjects] = useState<Project[]>(() => [createStarterProject()]);
  const [activeProjectId, setActiveProjectId] = useState<string>('proj_ekalal_starter');
  const [customPresets, setCustomPresets] = useState<MotionPreset[]>([]);
  const [customAssets, setCustomAssets] = useState<PropAsset[]>([]);
  const [references, setReferences] = useState<ReferenceMotionProfile[]>(STARTER_REFERENCE_PROFILES);

  const [historyPast, setHistoryPast] = useState<Project[]>([]);
  const [historyFuture, setHistoryFuture] = useState<Project[]>([]);

  const [currentTime, setCurrentTime] = useState(3.4); // Opens right on mug contact/grab frame!
  const [isPlaying, setIsPlaying] = useState(false);
  const [autosaveLabel, setAutosaveLabel] = useState('Saved locally');
  const [storageUsageBytes, setStorageUsageBytes] = useState(0);
  const [storageQuotaBytes, setStorageQuotaBytes] = useState(0);
  const [serverCaps, setServerCaps] = useState<ServerCapabilities | null>(null);
  const [lastExportStatus, setLastExportStatus] = useState<string | null>(null);
  const [exportedFile, setExportedFile] = useState<ExportedFile | null>(null);
  const [toast, setToast] = useState<{ msg: string; tone: 'ok' | 'warn' | 'err' } | null>(null);
  const [globalDropActive, setGlobalDropActive] = useState(false);

  const activeProject = useMemo(
    () => projects.find((p) => p.id === activeProjectId) ?? projects[0],
    [projects, activeProjectId]
  );

  const allPresets = useMemo(() => {
    const byId = new Map<string, MotionPreset>();
    for (const p of CORE_MOTION_PRESETS) byId.set(p.id, p);
    for (const p of customPresets) byId.set(p.id, p);
    return Array.from(byId.values());
  }, [customPresets]);

  const allAssets = useMemo(() => {
    const byId = new Map<string, PropAsset>();
    for (const a of ALL_CORE_ASSETS) byId.set(a.id, a);
    for (const a of customAssets) byId.set(a.id, a);
    return withPlaceholderAssets(Array.from(byId.values()), activeProject);
  }, [customAssets, activeProject]);

  const presetsMap = useMemo(() => new Map(allPresets.map((p) => [p.id, p])), [allPresets]);
  const assetsMap = useMemo(() => new Map(allAssets.map((a) => [a.id, a])), [allAssets]);

  const issues = useMemo(
    () =>
      validateProjectHealth(
        activeProject,
        new Set(presetsMap.keys()),
        new Set(assetsMap.keys())
      ),
    [activeProject, presetsMap, assetsMap]
  );

  const notify = useCallback((msg: string, tone: 'ok' | 'warn' | 'err' = 'ok') => {
    setToast({ msg, tone });
    setTimeout(() => setToast((cur) => (cur?.msg === msg ? null : cur)), 4200);
  }, []);

  // Load persisted IndexedDB data & server capabilities once on boot
  useEffect(() => {
    let alive = true;
    (async () => {
      const [savedProjects, savedPresets, savedAssets, savedRefs, quota, caps] =
        await Promise.all([
          loadAllProjects(),
          loadCustomPresets(),
          loadCustomAssets(),
          loadReferenceProfiles(),
          getStorageQuotaSummary(),
          probeServerCapabilities(),
        ]);

      if (!alive) return;
      if (savedProjects.length > 0) {
        setProjects(savedProjects);
        setActiveProjectId(savedProjects[0].id);
      } else {
        const starter = createStarterProject();
        void saveProjectLocal(starter).catch(() => {});
      }
      if (savedPresets.length > 0) setCustomPresets(savedPresets);
      if (savedAssets.length > 0) setCustomAssets(savedAssets);
      if (savedRefs.length > 0) setReferences(savedRefs);
      setStorageUsageBytes(quota.usageBytes);
      setStorageQuotaBytes(quota.quotaBytes);
      setServerCaps(caps);
    })();
    return () => {
      alive = false;
    };
  }, []);

  // Single clean requestAnimationFrame loop for interactive preview playback
  useEffect(() => {
    if (!isPlaying) return;
    let raf = 0;
    let lastTs = performance.now();

    const step = (now: number) => {
      const dt = Math.min(0.1, (now - lastTs) / 1000);
      lastTs = now;
      setCurrentTime((prev) => {
        const next = prev + dt;
        return next >= activeProject.durationSec ? 0 : next;
      });
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [isPlaying, activeProject.durationSec]);

  // Debounced local autosave
  const saveTimerRef = useRef<number | null>(null);
  const scheduleAutosave = useCallback((proj: Project) => {
    setAutosaveLabel('Saving...');
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      saveProjectLocal(proj)
        .then(() => {
          setAutosaveLabel(`Saved ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`);
          void getStorageQuotaSummary().then((q) => {
            setStorageUsageBytes(q.usageBytes);
            setStorageQuotaBytes(q.quotaBytes);
          });
        })
        .catch(() => setAutosaveLabel('Session only'));
    }, 350);
  }, []);

  const updateActiveProject = useCallback(
    (updater: (p: Project) => Project) => {
      setProjects((prev) => {
        const current = prev.find((p) => p.id === activeProjectId) ?? prev[0];
        const next = { ...updater(current), updatedAt: new Date().toISOString() };
        setHistoryPast((hp) => [...hp.slice(-24), current]);
        setHistoryFuture([]);
        scheduleAutosave(next);
        return prev.map((p) => (p.id === current.id ? next : p));
      });
    },
    [activeProjectId, scheduleAutosave]
  );

  const handleUndo = () => {
    if (historyPast.length === 0) return;
    const prevProj = historyPast[historyPast.length - 1];
    setHistoryPast((hp) => hp.slice(0, -1));
    setHistoryFuture((hf) => [activeProject, ...hf]);
    setProjects((list) => list.map((p) => (p.id === activeProject.id ? prevProj : p)));
    scheduleAutosave(prevProj);
  };

  const handleRedo = () => {
    if (historyFuture.length === 0) return;
    const nextProj = historyFuture[0];
    setHistoryFuture((hf) => hf.slice(1));
    setHistoryPast((hp) => [...hp, activeProject]);
    setProjects((list) => list.map((p) => (p.id === activeProject.id ? nextProj : p)));
    scheduleAutosave(nextProj);
  };

  const handleImportEsnOrZip = async (file: File) => {
    if (file.name.toLowerCase().endsWith('.zip')) {
      const res = await importProjectZipBlob(file);
      if (!res.ok || !res.project) {
        notify(res.error || 'Invalid backup ZIP.', 'err');
        return;
      }
      const proj = res.project;
      setProjects((prev) => [proj, ...prev.filter((p) => p.id !== proj.id)]);
      setActiveProjectId(proj.id);
      void saveProjectLocal(proj);
      if (res.customPresets?.length) setCustomPresets((p) => [...p, ...res.customPresets!]);
      if (res.customAssets?.length) setCustomAssets((a) => [...a, ...res.customAssets!]);
      if (res.references?.length) setReferences((r) => [...r, ...res.references!]);
      notify(`Restored project "${proj.name}" from ZIP backup.`, 'ok');
      return;
    }

    const raw = await file.text();
    const parsed = parseAndValidateESN(raw, new Set(presetsMap.keys()), new Set(assetsMap.keys()));
    if (!parsed.ok || !parsed.project) {
      const firstErr = parsed.issues[0];
      const loc = firstErr?.line
        ? ` (line ${firstErr.line}${firstErr.column ? `, col ${firstErr.column}` : ''})`
        : '';
      const cleanMsg = (firstErr?.message || 'Invalid project file').replace(/\.$/, '');
      notify(
        `Import failed${loc}: ${cleanMsg}. Current project was kept unchanged.`,
        'err'
      );
      return;
    }
    setProjects((prev) => [parsed.project!, ...prev.filter((p) => p.id !== parsed.project!.id)]);
    setActiveProjectId(parsed.project.id);
    setCurrentTime(0);
    setIsPlaying(false);
    void saveProjectLocal(parsed.project);
    const kindLabel =
      parsed.sourceKind === 'native_esn'
        ? 'Native ESN'
        : parsed.sourceKind === 'canonical_json'
        ? 'Project JSON'
        : 'Legacy ESN';
    notify(`Imported ${kindLabel}: "${parsed.project.name}".`, 'ok');
  };

  const exportProjectFile = (extension: 'esn' | 'json') => {
    try {
      const text =
        extension === 'esn' ? exportProjectToESN(activeProject) : exportProjectToJSON(activeProject);
      // Keep non-Latin letters so names never collapse to "-.esn".
      const slug =
        activeProject.name
          .toLowerCase()
          .replace(/[^\p{L}\p{M}\p{N}]+/gu, '-')
          .replace(/^-+|-+$/g, '') || 'project';
      const fileName = `${slug}.${extension}`;
      setExportedFile({ fileName, text });
      triggerBlobDownload(new Blob([text], { type: 'text/plain;charset=utf-8' }), fileName);
      notify(`Prepared ${fileName}.`, 'ok');
    } catch (err) {
      notify(`Export failed: ${err instanceof Error ? err.message : String(err)}`, 'err');
    }
  };

  const handleExportEsn = () => exportProjectFile('esn');
  const handleExportJson = () => exportProjectFile('json');

  const handleAddPresets = (incoming: MotionPreset[]) => {
    setCustomPresets((prev) => {
      const byId = new Map(prev.map((p) => [p.id, p]));
      for (const item of incoming) {
        byId.set(item.id, item);
        void saveCustomPreset(item).catch(() => {});
      }
      return Array.from(byId.values());
    });
  };

  const handleToggleFavoritePreset = (id: string) => {
    const existing = presetsMap.get(id);
    if (!existing) return;
    const toggled = { ...existing, favorite: !existing.favorite };
    handleAddPresets([toggled]);
  };

  const handleAddAssets = (incoming: PropAsset[]) => {
    setCustomAssets((prev) => {
      const byId = new Map(prev.map((a) => [a.id, a]));
      for (const item of incoming) {
        byId.set(item.id, item);
        void saveCustomAsset(item).catch(() => {});
      }
      return Array.from(byId.values());
    });
  };

  const handleExportComplete = (report: ExportValidationReport) => {
    setLastExportStatus(`${report.format.toUpperCase()} (${report.codec}) · ${report.durationSec.toFixed(1)}s`);
  };

  const activeNav = NAV_ITEMS.find((n) => n.id === module)!;
  const errorCount = issues.filter((i) => i.severity === 'error').length;

  return (
    <div
      className="h-screen flex bg-[#0E1116] text-[#F1F5F9] overflow-hidden relative"
      onDragOver={(e) => {
        if (module !== 'script') {
          e.preventDefault();
          setGlobalDropActive(true);
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setGlobalDropActive(false);
      }}
      onDrop={(e) => {
        if (module !== 'script') {
          e.preventDefault();
          setGlobalDropActive(false);
          const f = e.dataTransfer.files?.[0];
          if (f && /\.(esn|json|zip)$/i.test(f.name)) {
            void handleImportEsnOrZip(f);
          } else if (f) {
            notify('Drop .esn, .json, or .zip to import a project (or use Script & Audio for .txt/.srt/.vtt/audio).', 'warn');
          }
        }
      }}
    >
      {globalDropActive && (
        <div className="pointer-events-none fixed inset-4 z-50 border-2 border-dashed border-[#E5A93C] bg-[#0E1116]/85 rounded-xl flex items-center justify-center text-sm font-semibold text-[#E5A93C]">
          Drop .esn, .json, or .zip project backup to import
        </div>
      )}
      <input
        ref={importFileRef}
        type="file"
        accept=".esn,.json,.zip"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleImportEsnOrZip(f);
          e.target.value = '';
        }}
      />

      {/* Mobile backdrop */}
      {sidebarOpen && (
        <div
          onClick={() => setSidebarOpen(false)}
          className="fixed inset-0 z-30 bg-black/60 lg:hidden"
        />
      )}

      {/* Left Studio Sidebar */}
      <aside
        className={`fixed lg:static inset-y-0 left-0 z-40 w-[236px] shrink-0 bg-[#12161E] border-r border-white/[0.08] flex flex-col transition-transform duration-150 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div className="h-14 px-4 flex items-center justify-between border-b border-white/[0.08]">
          <span className="font-display font-bold text-sm tracking-tight text-slate-100 whitespace-nowrap">
            ESN Studio
          </span>
          <button
            onClick={() => setSidebarOpen(false)}
            className="lg:hidden p-1 text-slate-400 hover:text-slate-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto py-3 px-2 space-y-0.5">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = item.id === module;
            return (
              <button
                key={item.id}
                onClick={() => {
                  setModule(item.id);
                  setSidebarOpen(false);
                }}
                className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-[#E5A93C]/15 text-[#E5A93C]'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-white/[0.04]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-white/[0.08] text-[11px] text-slate-500">
          <div className="truncate text-slate-300 font-medium">{activeProject.name}</div>
          <div className="mt-0.5 font-mono tabular-nums">
            {activeProject.visualProfile === 'pixel' ? 'Pixel Crisp' : 'Rigged 2D'} · {activeProject.renderProfile.fps}fps
          </div>
        </div>
      </aside>

      {/* Main Workspace */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar Contract: Breadcrumb | Compact Action */}
        <header className="h-14 shrink-0 px-4 lg:px-6 border-b border-white/[0.08] bg-[#12161E]/90 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden p-1.5 text-slate-400 hover:text-slate-100 cursor-pointer"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2 text-xs text-slate-400 min-w-0 whitespace-nowrap">
              <span className="truncate max-w-[180px] text-slate-300 font-medium">
                {activeProject.name}
              </span>
              <span aria-hidden="true">/</span>
              <span className="text-slate-100 font-semibold">{activeNav.label}</span>
              <span aria-hidden="true" className="hidden sm:inline">·</span>
              <span className="hidden sm:inline font-mono tabular-nums text-slate-500">
                {errorCount > 0 ? `${errorCount} error` : 'Valid'}
              </span>
            </div>
          </div>

          <button
            onClick={() => setModule('render')}
            className="px-4 py-1.5 text-xs font-semibold text-[#0E1116] bg-[#E5A93C] rounded-md hover:bg-[#F0B84D] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Preview & Export
          </button>
        </header>

        {/* Scrollable Content Viewport */}
        <main className="flex-1 overflow-y-auto p-4 lg:p-6">
          <div className="max-w-[1320px] mx-auto">
            {module === 'dashboard' && (
              <DashboardView
                projects={projects}
                activeProject={activeProject}
                issues={issues}
                autosaveLabel={autosaveLabel}
                storageUsageBytes={storageUsageBytes}
                storageQuotaBytes={storageQuotaBytes}
                lastExportStatus={lastExportStatus}
                onOpenProject={(id) => {
                  setActiveProjectId(id);
                  setCurrentTime(0);
                  setIsPlaying(false);
                }}
                onCreateProject={() => setWizardOpen(true)}
                onDuplicateProject={(id) => {
                  const src = projects.find((p) => p.id === id);
                  if (!src) return;
                  const copy: Project = {
                    ...structuredClone(src),
                    id: `proj_${Date.now()}`,
                    name: `${src.name} (Copy)`,
                    updatedAt: new Date().toISOString(),
                  };
                  setProjects((list) => [copy, ...list]);
                  void saveProjectLocal(copy);
                  notify(`Duplicated "${src.name}".`, 'ok');
                }}
                onRenameProject={(id, newName) => {
                  setProjects((list) =>
                    list.map((p) => (p.id === id ? { ...p, name: newName, updatedAt: new Date().toISOString() } : p))
                  );
                  const target = projects.find((p) => p.id === id);
                  if (target) void saveProjectLocal({ ...target, name: newName });
                }}
                onArchiveProject={(id) => {
                  setProjects((list) =>
                    list.map((p) => (p.id === id ? { ...p, archived: !p.archived } : p))
                  );
                }}
                onDeleteProject={(id) => {
                  if (projects.length <= 1) return;
                  setProjects((list) => {
                    const next = list.filter((p) => p.id !== id);
                    if (activeProjectId === id) setActiveProjectId(next[0].id);
                    return next;
                  });
                  void deleteProjectLocal(id);
                  notify('Deleted project from local storage.', 'ok');
                }}
                onNavigate={setModule}
                onExportEsn={handleExportEsn}
                onExportJson={handleExportJson}
                onImportEsnOrZip={() => importFileRef.current?.click()}
              />
            )}

            {module === 'script' && (
              <ScriptAudioView
                project={activeProject}
                allPresets={allPresets}
                allAssets={allAssets}
                geminiConfigured={Boolean(serverCaps?.geminiConfigured)}
                onUpdateProject={updateActiveProject}
                onImportProjectFile={handleImportEsnOrZip}
                onNotify={notify}
                onGoToScenes={() => setModule('scenes')}
                onGoToTimeline={() => {
                  setCurrentTime(0);
                  setModule('timeline');
                }}
              />
            )}

            {module === 'scenes' && (
              <StoryboardView
                project={activeProject}
                assets={allAssets}
                onUpdateProject={updateActiveProject}
                onNotify={notify}
                onJumpToTime={(sec) => {
                  setCurrentTime(sec);
                  setModule('timeline');
                }}
              />
            )}

            {module === 'characters' && (
              <CharactersView
                project={activeProject}
                onUpdateProject={updateActiveProject}
                onNotify={notify}
              />
            )}

            {module === 'motions' && (
              <MotionPresetsView
                project={activeProject}
                presets={allPresets}
                onAddPresets={handleAddPresets}
                onToggleFavorite={handleToggleFavoritePreset}
                onInsertIntoTimeline={(preset) => {
                  updateActiveProject((p) => {
                    const lead = p.tracks.find((t) => t.kind === 'character') ?? p.tracks[0];
                    if (!lead) return p;
                    return {
                      ...p,
                      tracks: p.tracks.map((tr) =>
                        tr.id !== lead.id
                          ? tr
                          : {
                              ...tr,
                              clips: [
                                ...tr.clips,
                                {
                                  id: `clip_${Date.now()}`,
                                  presetId: preset.id,
                                  label: preset.name,
                                  startTime: Number(currentTime.toFixed(2)),
                                  durationSec: preset.defaultDurationSec,
                                  speed: 1,
                                  intensity: 1,
                                  mirror: false,
                                  loop: preset.loopable,
                                  blendInSec: preset.blendInSec,
                                  blendOutSec: preset.blendOutSec,
                                  behavior: preset.behavior,
                                },
                              ],
                            }
                      ),
                    };
                  });
                  notify(`Inserted "${preset.name}" at ${currentTime.toFixed(1)}s.`, 'ok');
                  setModule('timeline');
                }}
                onNotify={notify}
              />
            )}

            {module === 'assets' && (
              <PropsMaterialsView
                project={activeProject}
                assets={allAssets}
                onAddAssets={handleAddAssets}
                onAddAssetToScene={(asset) => {
                  updateActiveProject((p) => {
                    if (p.scenes.length === 0) return p;
                    const s0 = p.scenes[0];
                    if (asset.assetType === 'environment') {
                      return {
                        ...p,
                        scenes: p.scenes.map((s) =>
                          s.id === s0.id ? { ...s, environmentAssetId: asset.id } : s
                        ),
                      };
                    }
                    const nextProp = {
                      instanceId: `inst_${asset.id}_${Date.now()}`,
                      assetId: asset.id,
                      label: asset.name,
                      x: 480,
                      y: 342,
                      rotation: 0,
                      scale: 1,
                      zIndex: asset.layerDepth,
                      visible: true,
                    };
                    return {
                      ...p,
                      scenes: p.scenes.map((s) =>
                        s.id === s0.id ? { ...s, props: [...s.props, nextProp] } : s
                      ),
                    };
                  });
                  notify(`Added "${asset.name}" to Scene 1.`, 'ok');
                }}
                onNotify={notify}
              />
            )}

            {module === 'references' && (
              <MotionReferencesView
                project={activeProject}
                profiles={references}
                geminiConfigured={Boolean(serverCaps?.geminiConfigured)}
                onSaveProfile={(prof) => {
                  setReferences((prev) => {
                    const exists = prev.some((r) => r.id === prof.id);
                    return exists ? prev.map((r) => (r.id === prof.id ? prof : r)) : [prof, ...prev];
                  });
                  void saveReferenceProfile(prof).catch(() => {});
                }}
                onApplyProfile={(prof) => {
                  updateActiveProject((p) => ({
                    ...p,
                    activeReferenceProfileId: prof.id,
                    tracks: p.tracks.map((tr) =>
                      tr.kind !== 'character'
                        ? tr
                        : {
                            ...tr,
                            clips: tr.clips.map((c) => ({
                              ...c,
                              easingOverride: prof.defaultEasing,
                              intensity: prof.actingIntensity,
                            })),
                          }
                    ),
                  }));
                  notify(`Applied "${prof.name}" timing profile to active project.`, 'ok');
                }}
                onNotify={notify}
              />
            )}

            {module === 'camera' && (
              <CameraView
                project={activeProject}
                presetsMap={presetsMap}
                assetsMap={assetsMap}
                currentTime={currentTime}
                onTimeChange={setCurrentTime}
                onUpdateProject={updateActiveProject}
                onNotify={notify}
              />
            )}

            {module === 'timeline' && (
              <TimelineView
                project={activeProject}
                presets={allPresets}
                presetsMap={presetsMap}
                assetsMap={assetsMap}
                currentTime={currentTime}
                isPlaying={isPlaying}
                canUndo={historyPast.length > 0}
                canRedo={historyFuture.length > 0}
                onTogglePlay={() => setIsPlaying((p) => !p)}
                onTimeChange={setCurrentTime}
                onUndo={handleUndo}
                onRedo={handleRedo}
                onUpdateProject={updateActiveProject}
                onNotify={notify}
              />
            )}

            {module === 'render' && (
              <PreviewRenderView
                project={activeProject}
                presetsMap={presetsMap}
                assetsMap={assetsMap}
                serverCaps={serverCaps}
                currentTime={currentTime}
                isPlaying={isPlaying}
                onTogglePlay={() => setIsPlaying((p) => !p)}
                onTimeChange={setCurrentTime}
                onUpdateProject={updateActiveProject}
                onExportComplete={handleExportComplete}
                onNotify={notify}
              />
            )}

            {module === 'storage' && (
              <StorageManagerView
                project={activeProject}
                customPresets={customPresets}
                customAssets={customAssets}
                references={references}
                onRestoreBackup={(data) => {
                  setProjects((prev) => [
                    data.project,
                    ...prev.filter((p) => p.id !== data.project.id),
                  ]);
                  setActiveProjectId(data.project.id);
                  void saveProjectLocal(data.project);
                  if (data.customPresets?.length) handleAddPresets(data.customPresets);
                  if (data.customAssets?.length) handleAddAssets(data.customAssets);
                  if (data.references?.length) setReferences(data.references);
                }}
                onNotify={notify}
              />
            )}

            {module === 'settings' && (
              <SettingsView
                project={activeProject}
                serverCaps={serverCaps}
                onUpdateProject={updateActiveProject}
              />
            )}
          </div>
        </main>
      </div>

      {wizardOpen && (
        <NewProjectWizard
          onClose={() => setWizardOpen(false)}
          onCreate={(proj) => {
            setProjects((prev) => [proj, ...prev]);
            setActiveProjectId(proj.id);
            setWizardOpen(false);
            void saveProjectLocal(proj);
            setCurrentTime(0);
            setModule('scenes');
            notify(`Created project "${proj.name}".`, 'ok');
          }}
        />
      )}

      {/* Non-blocking Toast */}
      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-md border text-xs font-medium shadow-lg ${
            toast.tone === 'err'
              ? 'bg-[#2A1519] border-rose-500/40 text-rose-200'
              : toast.tone === 'warn'
              ? 'bg-[#2B2314] border-amber-500/40 text-amber-200'
              : 'bg-[#17211D] border-emerald-500/40 text-emerald-200'
          }`}
        >
          {toast.msg}
        </div>
      )}
      {exportedFile && <ExportDialog file={exportedFile} onClose={() => setExportedFile(null)} />}
    </div>
  );
}
