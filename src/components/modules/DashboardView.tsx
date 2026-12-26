import { useState } from 'react';
import { Copy, FolderOpen, Plus, Trash2, Archive, Download, Upload, FileCode2 } from 'lucide-react';
import type { Project, StudioModuleId, ValidationIssue } from '../../types/esn';
import { formatBytes } from '../../engine/easing';

interface DashboardViewProps {
  projects: Project[];
  activeProject: Project;
  issues: ValidationIssue[];
  autosaveLabel: string;
  storageUsageBytes: number;
  storageQuotaBytes: number;
  lastExportStatus: string | null;
  onOpenProject: (id: string) => void;
  onCreateProject: () => void;
  onDuplicateProject: (id: string) => void;
  onRenameProject: (id: string, newName: string) => void;
  onArchiveProject: (id: string) => void;
  onDeleteProject: (id: string) => void;
  onNavigate: (mod: StudioModuleId) => void;
  onExportEsn: () => void;
  onExportJson: () => void;
  onImportEsnOrZip: () => void;
}

export function DashboardView({
  projects,
  activeProject,
  issues,
  autosaveLabel,
  storageUsageBytes,
  storageQuotaBytes,
  lastExportStatus,
  onOpenProject,
  onCreateProject,
  onDuplicateProject,
  onRenameProject,
  onArchiveProject,
  onDeleteProject,
  onNavigate,
  onExportEsn,
  onExportJson,
  onImportEsnOrZip,
}: DashboardViewProps) {
  const [filter, setFilter] = useState<'active' | 'archived' | 'all'>('active');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');

  const filtered = projects.filter((p) => {
    if (filter === 'active') return !p.archived;
    if (filter === 'archived') return p.archived;
    return true;
  });

  const errorCount = issues.filter((i) => i.severity === 'error').length;
  const warnCount = issues.filter((i) => i.severity === 'warning').length;
  const missingMediaCount = activeProject.scenes.reduce((acc, s) => acc + s.missingAssets.length, 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/[0.08] pb-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-100">
            Production Dashboard
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Local-first studio projects, validation health, and recent production state. Drop .esn, .json, or .zip anywhere to import.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={onImportEsnOrZip}
            className="flex items-center gap-2 px-3 py-2 text-xs font-medium text-slate-200 bg-[#1B2230] border border-white/[0.1] rounded-md hover:bg-[#232C3D] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            Import ESN / JSON / ZIP
          </button>
          <button
            onClick={onExportEsn}
            className="flex items-center gap-2 px-3 py-2 text-xs font-medium text-slate-200 bg-[#1B2230] border border-white/[0.1] rounded-md hover:bg-[#232C3D] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileCode2 className="w-3.5 h-3.5" />
            Export .esn
          </button>
          <button
            onClick={onExportJson}
            className="flex items-center gap-2 px-3 py-2 text-xs font-medium text-slate-200 bg-[#1B2230] border border-white/[0.1] rounded-md hover:bg-[#232C3D] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export .json
          </button>
          <button
            onClick={onCreateProject}
            className="flex items-center gap-2 px-4 py-2 text-xs font-semibold text-[#0E1116] bg-[#E5A93C] rounded-md hover:bg-[#F0B84D] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            New Project
          </button>
        </div>
      </div>

      {/* Summary metrics strip (single flat row, unboxed hairline dividers) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 border border-white/[0.08] bg-[#151921] rounded-lg divide-y lg:divide-y-0 lg:divide-x divide-white/[0.08]">
        <div className="p-4">
          <div className="text-xs text-slate-400">Active Project Health</div>
          <div className="mt-1.5 font-mono text-lg font-semibold tabular-nums text-slate-100">
            {errorCount > 0 ? `${errorCount} Errors` : warnCount > 0 ? `${warnCount} Warnings` : 'Nominal'}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {activeProject.scenes.length} scenes · {activeProject.cast.length} cast
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-400">Autosave Status</div>
          <div className="mt-1.5 text-lg font-semibold text-slate-100">{autosaveLabel}</div>
          <div className="mt-1 text-xs text-slate-500">Stored locally in IndexedDB</div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-400">Device Storage</div>
          <div className="mt-1.5 font-mono text-lg font-semibold tabular-nums text-slate-100">
            {formatBytes(storageUsageBytes)}
          </div>
          <div className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
            {storageQuotaBytes > 0 ? `of ${formatBytes(storageQuotaBytes)} quota` : 'Quota managed by browser'}
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-400">Missing Media & Export</div>
          <div className="mt-1.5 text-lg font-semibold text-slate-100">
            {missingMediaCount === 0 ? 'All Linked' : `${missingMediaCount} Missing`}
          </div>
          <div className="mt-1 text-xs text-slate-500 truncate">
            {lastExportStatus || 'Ready to render'}
          </div>
        </div>
      </div>

      {/* Quick Studio Jump */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <button
          onClick={() => onNavigate('script')}
          className="text-left p-4 bg-[#151921] border border-white/[0.08] rounded-lg hover:border-[#E5A93C]/50 transition-colors cursor-pointer"
        >
          <div className="text-sm font-semibold text-slate-100">01. Script & Audio Import</div>
          <p className="mt-1 text-xs text-slate-400">
            Import TXT, MD, SRT, VTT, JSON, ESN, or narration audio while preserving exact wording.
          </p>
        </button>
        <button
          onClick={() => onNavigate('timeline')}
          className="text-left p-4 bg-[#151921] border border-white/[0.08] rounded-lg hover:border-[#E5A93C]/50 transition-colors cursor-pointer"
        >
          <div className="text-sm font-semibold text-slate-100">02. Choreograph Timeline</div>
          <p className="mt-1 text-xs text-slate-400">
            Edit multi-track presets, camera moves, and synchronized hand-to-prop attachments.
          </p>
        </button>
        <button
          onClick={() => onNavigate('render')}
          className="text-left p-4 bg-[#151921] border border-white/[0.08] rounded-lg hover:border-[#E5A93C]/50 transition-colors cursor-pointer"
        >
          <div className="text-sm font-semibold text-slate-100">03. Preview & Export MP4</div>
          <p className="mt-1 text-xs text-slate-400">
            Render crisp pixel-snapped H.264 MP4 (or verified WebM / PNG sequence) with validation.
          </p>
        </button>
      </div>

      {/* Projects Table */}
      <div className="border border-white/[0.08] bg-[#151921] rounded-lg overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-white/[0.08]">
          <h2 className="text-sm font-semibold text-slate-100">Projects</h2>
          <div className="flex items-center gap-1 p-1 bg-[#0E1116] rounded-md">
            {(['active', 'archived', 'all'] as const).map((k) => (
              <button
                key={k}
                onClick={() => setFilter(k)}
                className={`px-3 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  filter === k ? 'bg-[#1F2735] text-slate-100' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {k === 'active' ? 'Active' : k === 'archived' ? 'Archived' : 'All'}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-xs text-slate-400 border-b border-white/[0.08] bg-[#12161E]">
              <tr>
                <th className="py-2.5 px-4 font-medium">Project Name</th>
                <th className="py-2.5 px-4 font-medium">Profile & Language</th>
                <th className="py-2.5 px-4 font-medium text-right">Duration</th>
                <th className="py-2.5 px-4 font-medium text-right">Scenes</th>
                <th className="py-2.5 px-4 font-medium">Updated</th>
                <th className="py-2.5 px-4 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-xs text-slate-500">
                    No projects in this view. Create a new project or adjust the filter.
                  </td>
                </tr>
              ) : (
                filtered.map((proj) => {
                  const isCurrent = proj.id === activeProject.id;
                  return (
                    <tr
                      key={proj.id}
                      className={`hover:bg-white/[0.03] transition-colors ${isCurrent ? 'bg-[#E5A93C]/[0.05]' : ''}`}
                    >
                      <td className="py-3 px-4">
                        {editingId === proj.id ? (
                          <div className="flex items-center gap-2">
                            <input
                              value={draftName}
                              onChange={(e) => setDraftName(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  onRenameProject(proj.id, draftName.trim() || proj.name);
                                  setEditingId(null);
                                }
                              }}
                              className="px-2 py-1 text-xs bg-[#0E1116] border border-[#E5A93C] rounded text-slate-100 outline-none"
                              autoFocus
                            />
                            <button
                              onClick={() => {
                                onRenameProject(proj.id, draftName.trim() || proj.name);
                                setEditingId(null);
                              }}
                              className="text-xs text-[#E5A93C] hover:underline cursor-pointer"
                            >
                              Save
                            </button>
                          </div>
                        ) : (
                          <div>
                            <button
                              onClick={() => onOpenProject(proj.id)}
                              className="font-medium text-slate-100 hover:text-[#E5A93C] transition-colors text-left cursor-pointer"
                            >
                              {proj.name}
                            </button>
                            <div className="text-xs text-slate-500">
                              {isCurrent ? 'Open now' : 'Click to open'} · ESN v{proj.schemaVersion}
                            </div>
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-300">
                        {proj.visualProfile === 'pixel' ? 'Pixel Art' : proj.visualProfile === 'rigged2d' ? 'Rigged 2D' : 'Hybrid'}
                        <span className="mx-1.5 text-slate-600">·</span>
                        {proj.language.toUpperCase()}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-xs tabular-nums text-slate-300">
                        {proj.durationSec.toFixed(1)}s
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-xs tabular-nums text-slate-300">
                        {proj.scenes.length}
                      </td>
                      <td className="py-3 px-4 text-xs font-mono tabular-nums text-slate-400">
                        {new Date(proj.updatedAt).toLocaleDateString()}
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            title="Open project"
                            onClick={() => onOpenProject(proj.id)}
                            className="p-1.5 text-slate-400 hover:text-slate-100 rounded hover:bg-white/[0.06] cursor-pointer"
                          >
                            <FolderOpen className="w-3.5 h-3.5" />
                          </button>
                          <button
                            title="Rename"
                            onClick={() => {
                              setEditingId(proj.id);
                              setDraftName(proj.name);
                            }}
                            className="px-2 py-1 text-xs text-slate-400 hover:text-slate-100 rounded hover:bg-white/[0.06] cursor-pointer"
                          >
                            Rename
                          </button>
                          <button
                            title="Duplicate"
                            onClick={() => onDuplicateProject(proj.id)}
                            className="p-1.5 text-slate-400 hover:text-slate-100 rounded hover:bg-white/[0.06] cursor-pointer"
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </button>
                          <button
                            title={proj.archived ? 'Restore' : 'Archive'}
                            onClick={() => onArchiveProject(proj.id)}
                            className="p-1.5 text-slate-400 hover:text-amber-400 rounded hover:bg-white/[0.06] cursor-pointer"
                          >
                            <Archive className="w-3.5 h-3.5" />
                          </button>
                          <button
                            title="Delete project"
                            disabled={projects.length <= 1}
                            onClick={() => onDeleteProject(proj.id)}
                            className="p-1.5 text-slate-400 hover:text-rose-400 disabled:opacity-30 rounded hover:bg-white/[0.06] cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Validation issues list (only shown when non-empty) */}
      {issues.length > 0 && (
        <div className="border border-white/[0.08] bg-[#151921] rounded-lg p-4">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-semibold text-slate-100">Project Validation Diagnostics</h2>
            <span className="text-xs text-slate-400 font-mono tabular-nums">
              {issues.length} item(s)
            </span>
          </div>
          <div className="divide-y divide-white/[0.06]">
            {issues.slice(0, 6).map((issue) => (
              <div key={issue.id} className="py-2 flex items-start justify-between gap-4 text-xs">
                <div>
                  <span
                    className={`font-medium mr-2 ${
                      issue.severity === 'error'
                        ? 'text-rose-400'
                        : issue.severity === 'warning'
                        ? 'text-amber-400'
                        : 'text-sky-400'
                    }`}
                  >
                    {issue.severity.toUpperCase()}
                  </span>
                  <span className="text-slate-200">{issue.message}</span>
                  {issue.suggestion && (
                    <div className="text-slate-500 mt-0.5">{issue.suggestion}</div>
                  )}
                </div>
                <button
                  onClick={() => onNavigate(issue.module)}
                  className="text-[#E5A93C] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Open {issue.module}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
