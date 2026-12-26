import { ArrowDown, ArrowUp, Merge, Plus, Split, Trash2 } from 'lucide-react';
import type { CameraPresetId, Project, PropAsset, Scene } from '../../types/esn';
import { CAMERA_PRESETS } from '../../engine/cameraPresets';

interface StoryboardViewProps {
  project: Project;
  assets: PropAsset[];
  onUpdateProject: (updater: (p: Project) => Project) => void;
  onNotify: (msg: string, tone?: 'ok' | 'warn' | 'err') => void;
  onJumpToTime: (sec: number) => void;
}

function recalcStartTimes(scenes: Scene[]): Scene[] {
  let cursor = 0;
  return scenes.map((s, idx) => {
    const updated = { ...s, order: idx, startTime: Number(cursor.toFixed(2)) };
    cursor += Math.max(0.5, s.durationSec);
    return updated;
  });
}

export function StoryboardView({
  project,
  assets,
  onUpdateProject,
  onNotify,
  onJumpToTime,
}: StoryboardViewProps) {
  const environments = assets.filter((a) => a.assetType === 'environment');

  const updateScene = (id: string, patch: Partial<Scene>) => {
    onUpdateProject((p) => {
      const scenes = recalcStartTimes(p.scenes.map((s) => (s.id === id ? { ...s, ...patch } : s)));
      const total = scenes.reduce((acc, s) => acc + s.durationSec, 0);
      return { ...p, scenes, durationSec: Math.max(total, 1) };
    });
  };

  const moveScene = (index: number, dir: -1 | 1) => {
    const nextIdx = index + dir;
    if (nextIdx < 0 || nextIdx >= project.scenes.length) return;
    onUpdateProject((p) => {
      const copy = [...p.scenes];
      const [item] = copy.splice(index, 1);
      copy.splice(nextIdx, 0, item);
      return { ...p, scenes: recalcStartTimes(copy) };
    });
  };

  const splitScene = (index: number) => {
    onUpdateProject((p) => {
      const target = p.scenes[index];
      const halfDur = Math.max(1, Number((target.durationSec / 2).toFixed(2)));
      const halfLines = Math.max(1, Math.floor(target.lineIds.length / 2));
      const s1: Scene = {
        ...target,
        durationSec: halfDur,
        lineIds: target.lineIds.slice(0, halfLines),
      };
      const s2: Scene = {
        ...structuredClone(target),
        id: `scene_${Date.now()}`,
        title: `${target.title} (Part B)`,
        durationSec: Number((target.durationSec - halfDur).toFixed(2)),
        lineIds: target.lineIds.slice(halfLines),
      };
      const copy = [...p.scenes];
      copy.splice(index, 1, s1, s2);
      return { ...p, scenes: recalcStartTimes(copy) };
    });
    onNotify('Scene split into two editable parts.', 'ok');
  };

  const mergeWithNext = (index: number) => {
    if (index >= project.scenes.length - 1) return;
    onUpdateProject((p) => {
      const a = p.scenes[index];
      const b = p.scenes[index + 1];
      const merged: Scene = {
        ...a,
        title: `${a.title} + ${b.title}`,
        durationSec: Number((a.durationSec + b.durationSec).toFixed(2)),
        lineIds: [...a.lineIds, ...b.lineIds],
        narrationExcerpt: [a.narrationExcerpt, b.narrationExcerpt].filter(Boolean).join(' '),
      };
      const copy = [...p.scenes];
      copy.splice(index, 2, merged);
      return { ...p, scenes: recalcStartTimes(copy) };
    });
    onNotify('Merged adjacent scenes.', 'ok');
  };

  const addBlankScene = () => {
    onUpdateProject((p) => {
      const next: Scene = {
        id: `scene_${Date.now()}`,
        order: p.scenes.length,
        title: `Scene ${p.scenes.length + 1}`,
        purpose: 'Story continuation',
        emotionalBeat: 'neutral',
        lineIds: [],
        narrationExcerpt: '',
        environmentAssetId: 'env_cozy_room',
        characters: p.cast.slice(0, 2).map((c, idx) => ({
          characterId: c.id,
          x: idx === 0 ? 350 : 630,
          y: 416,
          facing: idx === 0 ? 1 : -1,
          scale: 1,
          zIndex: 10 + idx,
        })),
        props: [],
        actionSummary: '',
        reactionSummary: '',
        cameraPresetId: 'two_shot',
        startTime: p.durationSec,
        durationSec: 4.0,
        transitionIn: 'cut',
        transitionDurationSec: 0.25,
        confidence: 1.0,
        missingAssets: [],
        unsupportedActions: [],
        partIndex: 1,
      };
      const scenes = recalcStartTimes([...p.scenes, next]);
      return {
        ...p,
        scenes,
        durationSec: scenes.reduce((acc, s) => acc + s.durationSec, 0),
      };
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/[0.08] pb-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-100">
            Storyboard & Scenes
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Merge, split, reorder, rename, and refine proposed scenes while staying faithful to your source script.
          </p>
        </div>
        <button
          onClick={addBlankScene}
          className="flex items-center gap-2 px-4 py-2 text-xs font-semibold text-[#0E1116] bg-[#E5A93C] rounded-md hover:bg-[#F0B84D] cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          Add Scene
        </button>
      </div>

      <div className="space-y-4">
        {project.scenes.map((scene, idx) => (
          <div
            key={scene.id}
            className="bg-[#151921] border border-white/[0.08] rounded-lg p-4 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] pb-3">
              <div className="flex items-center gap-3 min-w-0 flex-1">
                <span className="font-mono text-xs tabular-nums text-[#E5A93C] shrink-0">
                  {String(idx + 1).padStart(2, '0')}
                </span>
                <input
                  value={scene.title}
                  onChange={(e) => updateScene(scene.id, { title: e.target.value })}
                  className="bg-transparent text-base font-semibold text-slate-100 outline-none focus:bg-[#0E1116] px-1.5 rounded min-w-[180px] flex-1"
                />
                <span className="text-xs font-mono tabular-nums text-slate-400 shrink-0">
                  {scene.startTime.toFixed(1)}s → {(scene.startTime + scene.durationSec).toFixed(1)}s · {Math.round(scene.confidence * 100)}% conf.
                </span>
              </div>

              <div className="flex items-center gap-1">
                <button
                  onClick={() => onJumpToTime(scene.startTime)}
                  className="px-2.5 py-1 text-xs text-[#E5A93C] hover:bg-[#E5A93C]/10 rounded cursor-pointer"
                >
                  Preview
                </button>
                <button
                  title="Move up"
                  disabled={idx === 0}
                  onClick={() => moveScene(idx, -1)}
                  className="p-1.5 text-slate-400 hover:text-slate-100 disabled:opacity-30 rounded hover:bg-white/[0.06] cursor-pointer"
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
                <button
                  title="Move down"
                  disabled={idx === project.scenes.length - 1}
                  onClick={() => moveScene(idx, 1)}
                  className="p-1.5 text-slate-400 hover:text-slate-100 disabled:opacity-30 rounded hover:bg-white/[0.06] cursor-pointer"
                >
                  <ArrowDown className="w-3.5 h-3.5" />
                </button>
                <button
                  title="Split scene"
                  onClick={() => splitScene(idx)}
                  className="p-1.5 text-slate-400 hover:text-slate-100 rounded hover:bg-white/[0.06] cursor-pointer"
                >
                  <Split className="w-3.5 h-3.5" />
                </button>
                <button
                  title="Merge with next"
                  disabled={idx === project.scenes.length - 1}
                  onClick={() => mergeWithNext(idx)}
                  className="p-1.5 text-slate-400 hover:text-slate-100 disabled:opacity-30 rounded hover:bg-white/[0.06] cursor-pointer"
                >
                  <Merge className="w-3.5 h-3.5" />
                </button>
                <button
                  title="Delete scene"
                  disabled={project.scenes.length <= 1}
                  onClick={() =>
                    onUpdateProject((p) => {
                      const next = recalcStartTimes(p.scenes.filter((s) => s.id !== scene.id));
                      return { ...p, scenes: next, durationSec: Math.max(1, next.reduce((a, b) => a + b.durationSec, 0)) };
                    })
                  }
                  className="p-1.5 text-slate-400 hover:text-rose-400 disabled:opacity-30 rounded hover:bg-white/[0.06] cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3 text-xs">
              <div className="md:col-span-2">
                <label className="text-slate-400 block mb-1">Source Narration Excerpt</label>
                <textarea
                  value={scene.narrationExcerpt}
                  onChange={(e) => updateScene(scene.id, { narrationExcerpt: e.target.value })}
                  rows={2}
                  className="w-full p-2 bg-[#0E1116] border border-white/[0.08] rounded text-slate-200 outline-none focus:border-[#E5A93C]"
                />
              </div>
              <div>
                <label className="text-slate-400 block mb-1">Environment Kit</label>
                <select
                  value={scene.environmentAssetId || 'env_cozy_room'}
                  onChange={(e) => updateScene(scene.id, { environmentAssetId: e.target.value })}
                  className="w-full p-2 bg-[#0E1116] border border-white/[0.08] rounded text-slate-200"
                >
                  {environments.map((env) => (
                    <option key={env.id} value={env.id}>
                      {env.name}
                    </option>
                  ))}
                </select>
                <div className="mt-2 flex items-center gap-2">
                  <label className="text-slate-400">Duration (s)</label>
                  <input
                    type="number"
                    step={0.5}
                    min={1}
                    max={120}
                    value={scene.durationSec}
                    onChange={(e) =>
                      updateScene(scene.id, { durationSec: Math.max(1, Number(e.target.value) || 1) })
                    }
                    className="w-20 p-1 bg-[#0E1116] border border-white/[0.08] rounded font-mono tabular-nums text-slate-100"
                  />
                </div>
              </div>
              <div>
                <label className="text-slate-400 block mb-1">Camera Framing</label>
                <select
                  value={scene.cameraPresetId}
                  onChange={(e) =>
                    updateScene(scene.id, { cameraPresetId: e.target.value as CameraPresetId })
                  }
                  className="w-full p-2 bg-[#0E1116] border border-white/[0.08] rounded text-slate-200"
                >
                  {CAMERA_PRESETS.map((cp) => (
                    <option key={cp.id} value={cp.id}>
                      {cp.label}
                    </option>
                  ))}
                </select>
                <div className="mt-2 flex items-center gap-2">
                  <label className="text-slate-400">Transition</label>
                  <select
                    value={scene.transitionIn}
                    onChange={(e) =>
                      updateScene(scene.id, { transitionIn: e.target.value as Scene['transitionIn'] })
                    }
                    className="flex-1 p-1 bg-[#0E1116] border border-white/[0.08] rounded text-slate-200"
                  >
                    <option value="cut">Cut</option>
                    <option value="fade">Fade</option>
                    <option value="slide">Slide</option>
                    <option value="wipe">Wipe</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
              <div>
                <label className="text-slate-400 block mb-1">Emotional Beat</label>
                <input
                  value={scene.emotionalBeat}
                  onChange={(e) => updateScene(scene.id, { emotionalBeat: e.target.value })}
                  className="w-full p-1.5 bg-[#0E1116] border border-white/[0.08] rounded text-slate-200"
                />
              </div>
              <div>
                <label className="text-slate-400 block mb-1">Actions Summary</label>
                <input
                  value={scene.actionSummary}
                  onChange={(e) => updateScene(scene.id, { actionSummary: e.target.value })}
                  className="w-full p-1.5 bg-[#0E1116] border border-white/[0.08] rounded text-slate-200"
                />
              </div>
              <div>
                <label className="text-slate-400 block mb-1">Reactions Summary</label>
                <input
                  value={scene.reactionSummary}
                  onChange={(e) => updateScene(scene.id, { reactionSummary: e.target.value })}
                  className="w-full p-1.5 bg-[#0E1116] border border-white/[0.08] rounded text-slate-200"
                />
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
