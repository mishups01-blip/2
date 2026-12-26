import { useEffect, useMemo, useRef, useState } from 'react';
import { Plus, Search, Upload } from 'lucide-react';
import type { AssetCategory, Project, PropAsset } from '../../types/esn';
import { ASSET_CATEGORY_LABELS, deduplicateAssets } from '../../engine/assetLibrary';
import { drawEnvironment, drawProceduralProp } from '../../engine/renderer';
import { computeSha256 } from '../../engine/storage';

interface PropsMaterialsViewProps {
  project: Project;
  assets: PropAsset[];
  onAddAssets: (incoming: PropAsset[]) => void;
  onAddAssetToScene: (asset: PropAsset) => void;
  onNotify: (msg: string, tone?: 'ok' | 'warn' | 'err') => void;
}

function AssetPreviewCanvas({ asset }: { asset: PropAsset }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.fillStyle = '#0E1116';
    ctx.fillRect(0, 0, c.width, c.height);

    if (asset.assetType === 'environment') {
      ctx.save();
      ctx.scale(c.width / 960, c.height / 540);
      drawEnvironment(ctx, asset.proceduralRecipe, 960, 540, 1.0);
      ctx.restore();
      return;
    }

    ctx.save();
    ctx.translate(c.width / 2, c.height * 0.78);
    const maxDim = Math.max(asset.dimensions.width, asset.dimensions.height, 48);
    const scale = Math.min(1.5, 68 / maxDim);
    ctx.scale(scale, scale);
    drawProceduralProp(ctx, asset, 0.5);
    ctx.restore();
  }, [asset]);

  return (
    <canvas
      ref={ref}
      width={160}
      height={100}
      className="w-full h-24 rounded-md border border-white/[0.06] bg-[#0E1116]"
    />
  );
}

export function PropsMaterialsView({
  project,
  assets,
  onAddAssets,
  onAddAssetToScene,
  onNotify,
}: PropsMaterialsViewProps) {
  const bulkInputRef = useRef<HTMLInputElement | null>(null);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<AssetCategory | 'all'>('all');
  const [selectedId, setSelectedId] = useState<string>(assets[0]?.id || '');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return assets.filter((a) => {
      if (category !== 'all' && a.category !== category) return false;
      if (!q) return true;
      return (
        a.name.toLowerCase().includes(q) ||
        a.id.toLowerCase().includes(q) ||
        a.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [assets, search, category]);

  const selected = assets.find((a) => a.id === selectedId) ?? filtered[0] ?? assets[0];

  const handleBulkImport = async (files: FileList) => {
    const incoming: PropAsset[] = [];
    for (const file of Array.from(files)) {
      if (file.name.endsWith('.json')) {
        try {
          const parsed = JSON.parse(await file.text());
          const list = Array.isArray(parsed) ? parsed : parsed.assets || [];
          for (const item of list) {
            if (item.id && item.name) incoming.push(item);
          }
        } catch {
          onNotify(`Skipped invalid JSON file "${file.name}".`, 'warn');
        }
        continue;
      }

      const buf = await file.arrayBuffer();
      const hash = await computeSha256(buf);
      const dataUrl = await new Promise<string>((res) => {
        const reader = new FileReader();
        reader.onload = () => res(String(reader.result));
        reader.readAsDataURL(file);
      });

      incoming.push({
        id: `asset_imp_${hash.slice(0, 10)}`,
        name: file.name.replace(/\.[^.]+$/, ''),
        category: 'everyday_props',
        tags: ['imported', file.name.split('.').pop()?.toLowerCase() || 'file'],
        assetType: file.type.includes('svg') ? 'vector' : 'image',
        dataUrl: file.size < 250_000 ? dataUrl : undefined,
        contentHash: hash,
        dimensions: { width: 64, height: 64 },
        nativeScale: 1,
        pivot: { x: 0.5, y: 0.5 },
        anchors: { center: { x: 0.5, y: 0.5 }, grip: { x: 0.5, y: 0.5 } },
        contactPoint: { x: 0.5, y: 1 },
        layerDepth: 20,
        allowedTransforms: { translate: true, rotate: true, scale: true, flip: true },
        physics: { weight: 1, gravity: 980, bounce: 0.2, drag: 0.1, settleTolerance: 1.5 },
        compatibleProfiles: ['pixel', 'rigged2d', 'hybrid'],
        license: 'User-supplied local asset',
        source: file.name,
        byteSize: file.size,
        storageLocation: 'indexeddb',
        isPlaceholder: false,
        version: '1.0.0',
        validationStatus: 'imported',
      });
    }

    const { added, duplicates } = deduplicateAssets(assets, incoming);
    if (added.length > 0) onAddAssets(added);
    onNotify(
      `Bulk import complete: ${added.length} added, ${duplicates.length} duplicate(s) skipped.`,
      added.length > 0 ? 'ok' : 'warn'
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/[0.08] pb-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-100">
            Props, Materials & Environments
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            {assets.length} verified procedural assets with anchors, physics defaults, and SHA-256 deduplicated bulk import.
          </p>
        </div>
        <div>
          <input
            ref={bulkInputRef}
            type="file"
            multiple
            accept="image/*,.svg,.json"
            className="hidden"
            onChange={(e) => {
              if (e.target.files?.length) void handleBulkImport(e.target.files);
              e.target.value = '';
            }}
          />
          <button
            onClick={() => bulkInputRef.current?.click()}
            className="flex items-center gap-2 px-4 py-2 text-xs font-semibold text-[#0E1116] bg-[#E5A93C] rounded-md hover:bg-[#F0B84D] cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            Bulk Import Assets
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-md">
          <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search props, materials, environments, or FX..."
            className="w-full pl-9 pr-3 py-2 text-xs bg-[#151921] border border-white/[0.1] rounded-md text-slate-200 outline-none focus:border-[#E5A93C]"
          />
        </div>
        <select
          value={category}
          onChange={(e) => setCategory(e.target.value as typeof category)}
          className="px-3 py-2 text-xs bg-[#151921] border border-white/[0.1] rounded-md text-slate-200"
        >
          <option value="all">All Categories</option>
          {Object.entries(ASSET_CATEGORY_LABELS).map(([k, label]) => (
            <option key={k} value={k}>
              {label}
            </option>
          ))}
        </select>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <div className="xl:col-span-8 grid grid-cols-2 sm:grid-cols-3 gap-3">
          {filtered.map((asset) => (
            <button
              key={asset.id}
              onClick={() => setSelectedId(asset.id)}
              className={`text-left p-2.5 rounded-lg border transition-colors cursor-pointer ${
                selected?.id === asset.id
                  ? 'bg-[#1C2330] border-[#E5A93C]/70'
                  : 'bg-[#151921] border-white/[0.08] hover:border-white/[0.18]'
              }`}
            >
              <AssetPreviewCanvas asset={asset} />
              <div className="mt-2 text-xs font-semibold text-slate-100 truncate">
                {asset.name}
              </div>
              <div className="text-[11px] text-slate-400 truncate">
                {ASSET_CATEGORY_LABELS[asset.category]} · {asset.assetType}
              </div>
            </button>
          ))}
        </div>

        {selected && (
          <div className="xl:col-span-4 bg-[#151921] border border-white/[0.08] rounded-lg p-4 space-y-4 self-start">
            <AssetPreviewCanvas asset={selected} />
            <div>
              <h2 className="text-base font-semibold text-slate-100">{selected.name}</h2>
              <div className="text-xs text-slate-400 font-mono mt-0.5">{selected.id}</div>
            </div>
            <div className="space-y-1.5 text-xs text-slate-300 border-t border-white/[0.08] pt-3">
              <div className="flex justify-between">
                <span className="text-slate-400">Category</span>
                <span>{ASSET_CATEGORY_LABELS[selected.category]}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Dimensions</span>
                <span className="font-mono tabular-nums">
                  {selected.dimensions.width} × {selected.dimensions.height}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Physics (w / bounce / g)</span>
                <span className="font-mono tabular-nums">
                  {selected.physics.weight}kg / {selected.physics.bounce} / {selected.physics.gravity}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Storage</span>
                <span className="font-mono uppercase">{selected.storageLocation}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">License</span>
                <span className="truncate max-w-[160px]">{selected.license}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Placeholder</span>
                <span>{selected.isPlaceholder ? 'Yes (Placeholder)' : 'No (Procedural/Real)'}</span>
              </div>
            </div>
            <button
              onClick={() => onAddAssetToScene(selected)}
              className="w-full flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-[#0E1116] bg-[#E5A93C] rounded-md hover:bg-[#F0B84D] cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              {selected.assetType === 'environment'
                ? 'Apply Environment to Scene 1'
                : `Add to Active Scene (${project.scenes[0]?.title || 'Scene 1'})`}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
