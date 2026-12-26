import { useEffect, useMemo, useRef, useState } from 'react';
import { Download, Plus, Search, Star, Upload, Layers } from 'lucide-react';
import type { Character, MotionCategory, MotionPreset, Project } from '../../types/esn';
import { MOTION_CATEGORY_LABELS, createMotionVariant, generateVerifiedVariantPack } from '../../engine/motionLibrary';
import { samplePresetPose, NEUTRAL_POSE } from '../../engine/evaluator';
import { drawCharacterThumbnail } from '../../engine/renderer';
import { triggerBlobDownload } from '../../engine/storage';

interface MotionPresetsViewProps {
  project: Project;
  presets: MotionPreset[];
  onAddPresets: (incoming: MotionPreset[]) => void;
  onToggleFavorite: (id: string) => void;
  onInsertIntoTimeline: (preset: MotionPreset) => void;
  onNotify: (msg: string, tone?: 'ok' | 'warn' | 'err') => void;
}

function PresetMiniPreview({ preset, character }: { preset: MotionPreset; character: Character }) {
  const ref = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    let raf = 0;
    const start = performance.now();
    const durMs = Math.max(400, preset.defaultDurationSec * 1000);

    const tick = (now: number) => {
      const tNorm = ((now - start) % durMs) / durMs;
      const sampled = samplePresetPose(preset, tNorm, { intensity: 1, mirror: false });
      drawCharacterThumbnail(canvas, character, { ...NEUTRAL_POSE, ...sampled });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [preset, character]);

  return (
    <canvas
      ref={ref}
      width={160}
      height={160}
      className="rounded-md border border-white/[0.08] bg-[#0E1116]"
    />
  );
}

export function MotionPresetsView({
  project,
  presets,
  onAddPresets,
  onToggleFavorite,
  onInsertIntoTimeline,
  onNotify,
}: MotionPresetsViewProps) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<MotionCategory | 'all' | 'favorites'>('all');
  const [selectedId, setSelectedId] = useState<string>(presets[0]?.id || '');
  const [page, setPage] = useState(0);
  const PAGE_SIZE = 24;

  // Variant builder state
  const [varSpeed, setVarSpeed] = useState(1.0);
  const [varIntensity, setVarIntensity] = useState(1.0);
  const [varMirror, setVarMirror] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return presets.filter((p) => {
      if (category === 'favorites' && !p.favorite) return false;
      if (category !== 'all' && category !== 'favorites' && p.category !== category) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.id.toLowerCase().includes(q) ||
        p.tags.some((t) => t.toLowerCase().includes(q)) ||
        p.description.toLowerCase().includes(q)
      );
    });
  }, [presets, search, category]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount - 1);
  const visibleItems = filtered.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);
  const selected = presets.find((p) => p.id === selectedId) ?? filtered[0] ?? presets[0];
  const previewChar = project.cast[0];

  const handleImportPack = async (file: File) => {
    try {
      const parsed = JSON.parse(await file.text());
      const list = Array.isArray(parsed) ? parsed : parsed.presets;
      if (!Array.isArray(list)) {
        throw new Error('JSON pack must be an array of presets or { "presets": [...] }.');
      }
      const existingIds = new Set(presets.map((p) => p.id));
      const added: MotionPreset[] = [];
      let skipped = 0;
      for (const item of list) {
        if (!item.id || !item.name || !Array.isArray(item.keyframes)) {
          skipped++;
          continue;
        }
        if (existingIds.has(item.id)) {
          skipped++;
          continue;
        }
        existingIds.add(item.id);
        added.push({ ...item, validationStatus: 'imported' });
      }
      if (added.length > 0) onAddPresets(added);
      onNotify(`Imported ${added.length} preset(s); skipped ${skipped} duplicate/invalid.`, 'ok');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Invalid preset pack JSON.', 'err');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/[0.08] pb-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-100">
            Character Movement Presets
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            {presets.length} real keyframed presets & variations across 10 categories · Windowed pagination ready for 1,000+ entries.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => {
              const pack = generateVerifiedVariantPack(presets.filter((p) => !p.basePresetId));
              onAddPresets(pack);
              onNotify(`Generated verified parameterized variant pack (${pack.length} candidate entries).`, 'ok');
            }}
            className="flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-200 bg-[#1B2230] border border-white/[0.1] rounded-md hover:bg-[#232C3D] cursor-pointer"
          >
            <Layers className="w-3.5 h-3.5" />
            Generate Variant Pack
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleImportPack(f);
              e.target.value = '';
            }}
          />
          <button
            onClick={() => fileRef.current?.click()}
            className="flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-200 bg-[#1B2230] border border-white/[0.1] rounded-md hover:bg-[#232C3D] cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            Import Pack
          </button>
          <button
            onClick={() => {
              const blob = new Blob([JSON.stringify({ presets }, null, 2)], { type: 'application/json' });
              triggerBlobDownload(blob, 'esn-motion-preset-pack.json');
            }}
            className="flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-200 bg-[#1B2230] border border-white/[0.1] rounded-md hover:bg-[#232C3D] cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export Pack
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-md">
          <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(0);
            }}
            placeholder="Search presets by name, tag, or ID..."
            className="w-full pl-9 pr-3 py-2 text-xs bg-[#151921] border border-white/[0.1] rounded-md text-slate-200 outline-none focus:border-[#E5A93C]"
          />
        </div>
        <select
          value={category}
          onChange={(e) => {
            setCategory(e.target.value as typeof category);
            setPage(0);
          }}
          className="px-3 py-2 text-xs bg-[#151921] border border-white/[0.1] rounded-md text-slate-200"
        >
          <option value="all">All Categories (A–J)</option>
          <option value="favorites">Favorites Only</option>
          {Object.entries(MOTION_CATEGORY_LABELS).map(([k, label]) => (
            <option key={k} value={k}>
              {label}
            </option>
          ))}
        </select>
        <span className="text-xs font-mono tabular-nums text-slate-500">
          {filtered.length} matching · Page {safePage + 1}/{pageCount}
        </span>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Preset grid */}
        <div className="xl:col-span-7 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {visibleItems.map((preset) => (
              <button
                key={preset.id}
                onClick={() => setSelectedId(preset.id)}
                className={`text-left p-3.5 rounded-lg border transition-colors cursor-pointer ${
                  selected?.id === preset.id
                    ? 'bg-[#1C2330] border-[#E5A93C]/70'
                    : 'bg-[#151921] border-white/[0.08] hover:border-white/[0.18]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="text-sm font-semibold text-slate-100 leading-snug">
                    {preset.name}
                  </div>
                  <span
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleFavorite(preset.id);
                    }}
                    className="p-0.5 text-slate-500 hover:text-[#E5A93C]"
                  >
                    <Star
                      className={`w-3.5 h-3.5 ${preset.favorite ? 'fill-[#E5A93C] text-[#E5A93C]' : ''}`}
                    />
                  </span>
                </div>
                <div className="mt-1 text-[11px] text-slate-400">
                  {MOTION_CATEGORY_LABELS[preset.category]} · {preset.defaultDurationSec}s · {preset.behavior}
                </div>
                <div className="mt-1.5 text-[11px] font-mono text-slate-500 truncate">
                  {preset.id} · {preset.keyframes.length} keys
                </div>
              </button>
            ))}
          </div>
          {pageCount > 1 && (
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                disabled={safePage === 0}
                onClick={() => setPage((p) => Math.max(0, p - 1))}
                className="px-3 py-1.5 text-xs bg-[#151921] border border-white/[0.1] rounded disabled:opacity-40 cursor-pointer"
              >
                Previous
              </button>
              <button
                disabled={safePage >= pageCount - 1}
                onClick={() => setPage((p) => Math.min(pageCount - 1, p + 1))}
                className="px-3 py-1.5 text-xs bg-[#151921] border border-white/[0.1] rounded disabled:opacity-40 cursor-pointer"
              >
                Next
              </button>
            </div>
          )}
        </div>

        {/* Selected preset inspector + live preview + variant creator */}
        {selected && (
          <div className="xl:col-span-5 bg-[#151921] border border-white/[0.08] rounded-lg p-4 space-y-4 self-start">
            <div className="flex gap-4 items-start">
              {previewChar && <PresetMiniPreview preset={selected} character={previewChar} />}
              <div className="min-w-0 flex-1 space-y-1.5">
                <h2 className="text-base font-semibold text-slate-100">{selected.name}</h2>
                <div className="text-xs text-slate-400">{MOTION_CATEGORY_LABELS[selected.category]}</div>
                <p className="text-xs text-slate-300 leading-relaxed">{selected.description}</p>
                <div className="pt-1 font-mono text-[11px] text-slate-500">
                  {selected.startState} → {selected.endState} · {selected.defaultEasing}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 text-[11px] font-mono border-t border-white/[0.08] pt-3 text-slate-400">
              <div>Channels: {selected.channels.length}</div>
              <div>Loopable: {selected.loopable ? 'Yes' : 'No'}</div>
              <div>Blend In/Out: {selected.blendInSec}s / {selected.blendOutSec}s</div>
              <div>Root Motion: {selected.hasRootMotion ? 'Yes' : 'No'}</div>
            </div>

            {selected.markers.length > 0 && (
              <div className="border-t border-white/[0.08] pt-3">
                <div className="text-xs font-medium text-slate-300 mb-1.5">Timing Markers</div>
                <div className="space-y-1 text-xs text-slate-400">
                  {selected.markers.map((m) => (
                    <div key={m.id} className="flex justify-between">
                      <span>{m.label} {m.note ? `· ${m.note}` : ''}</span>
                      <span className="font-mono tabular-nums text-slate-500">{Math.round(m.t * 100)}%</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <button
              onClick={() => onInsertIntoTimeline(selected)}
              className="w-full flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-[#0E1116] bg-[#E5A93C] rounded-md hover:bg-[#F0B84D] cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Clip to Lead Track
            </button>

            {/* Real Parameterized Variant Creator */}
            <div className="border-t border-white/[0.08] pt-4 space-y-3">
              <div className="text-xs font-semibold text-slate-200">Create Parameterized Variant</div>
              <div className="space-y-2 text-xs">
                <label className="flex items-center gap-3">
                  <span className="w-20 text-slate-400">Speed</span>
                  <input
                    type="range"
                    min={0.5}
                    max={2.0}
                    step={0.1}
                    value={varSpeed}
                    onChange={(e) => setVarSpeed(Number(e.target.value))}
                    className="flex-1 accent-[#E5A93C]"
                  />
                  <span className="w-10 text-right font-mono tabular-nums">{varSpeed.toFixed(1)}×</span>
                </label>
                <label className="flex items-center gap-3">
                  <span className="w-20 text-slate-400">Intensity</span>
                  <input
                    type="range"
                    min={0.4}
                    max={1.6}
                    step={0.1}
                    value={varIntensity}
                    onChange={(e) => setVarIntensity(Number(e.target.value))}
                    className="flex-1 accent-[#E5A93C]"
                  />
                  <span className="w-10 text-right font-mono tabular-nums">{Math.round(varIntensity * 100)}%</span>
                </label>
                <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={varMirror}
                    onChange={(e) => setVarMirror(e.target.checked)}
                    className="accent-[#E5A93C]"
                  />
                  Mirror left/right joints & contact anchors
                </label>
              </div>
              <button
                onClick={() => {
                  const variant = createMotionVariant(selected, {
                    speedScale: varSpeed,
                    intensity: varIntensity,
                    mirror: varMirror,
                  });
                  onAddPresets([variant]);
                  setSelectedId(variant.id);
                  onNotify(`Saved variant "${variant.name}".`, 'ok');
                }}
                className="w-full px-3 py-1.5 text-xs font-medium text-slate-200 bg-[#1B2230] border border-white/[0.1] rounded-md hover:bg-[#232C3D] cursor-pointer"
              >
                Save New Variant to Library
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
