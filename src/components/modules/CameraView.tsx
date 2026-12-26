import { Plus, Trash2 } from 'lucide-react';
import type { EasingType, MotionPreset, Project, PropAsset } from '../../types/esn';
import { CAMERA_PRESETS, createCameraKeyframeFromPreset } from '../../engine/cameraPresets';
import { StudioCanvas } from '../StudioCanvas';

interface CameraViewProps {
  project: Project;
  presetsMap: Map<string, MotionPreset>;
  assetsMap: Map<string, PropAsset>;
  currentTime: number;
  onTimeChange: (t: number) => void;
  onUpdateProject: (updater: (p: Project) => Project) => void;
  onNotify: (msg: string, tone?: 'ok' | 'warn' | 'err') => void;
}

export function CameraView({
  project,
  presetsMap,
  assetsMap,
  currentTime,
  onTimeChange,
  onUpdateProject,
  onNotify,
}: CameraViewProps) {
  const sorted = [...project.cameraTrack].sort((a, b) => a.timeSec - b.timeSec);

  const addPresetKeyframe = (presetId: (typeof CAMERA_PRESETS)[number]['id']) => {
    const kf = createCameraKeyframeFromPreset(presetId, currentTime);
    onUpdateProject((p) => ({
      ...p,
      cameraTrack: [...p.cameraTrack, kf].sort((a, b) => a.timeSec - b.timeSec),
    }));
    onNotify(`Added "${kf.note}" camera keyframe at ${currentTime.toFixed(2)}s.`, 'ok');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/[0.08] pb-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-100">
            Camera & Scene Composition
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Deterministic timeline camera framing with caption safe-area guides and pixel-grid snapping.
          </p>
        </div>
        <div className="flex items-center gap-4 text-xs text-slate-300">
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={project.renderProfile.snapCameraToGrid}
              onChange={(e) =>
                onUpdateProject((p) => ({
                  ...p,
                  renderProfile: { ...p.renderProfile, snapCameraToGrid: e.target.checked },
                }))
              }
              className="accent-[#E5A93C]"
            />
            Snap Camera to Pixel Grid
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={project.renderProfile.showSafeAreas}
              onChange={(e) =>
                onUpdateProject((p) => ({
                  ...p,
                  renderProfile: { ...p.renderProfile, showSafeAreas: e.target.checked },
                }))
              }
              className="accent-[#E5A93C]"
            />
            Safe-Area Guides
          </label>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Live Viewport */}
        <div className="xl:col-span-7 bg-[#151921] border border-white/[0.08] rounded-lg p-4 space-y-3">
          <StudioCanvas
            project={project}
            presetsMap={presetsMap}
            assetsMap={assetsMap}
            currentTime={currentTime}
          />
          <div className="flex items-center gap-3">
            <span className="font-mono text-xs tabular-nums text-[#E5A93C] w-14">
              {currentTime.toFixed(2)}s
            </span>
            <input
              type="range"
              min={0}
              max={project.durationSec}
              step={0.04}
              value={currentTime}
              onChange={(e) => onTimeChange(Number(e.target.value))}
              className="flex-1 accent-[#E5A93C]"
            />
            <span className="font-mono text-xs tabular-nums text-slate-500 w-14 text-right">
              {project.durationSec.toFixed(1)}s
            </span>
          </div>
        </div>

        {/* Reusable Camera Presets */}
        <div className="xl:col-span-5 bg-[#151921] border border-white/[0.08] rounded-lg p-4">
          <h2 className="text-sm font-semibold text-slate-100 mb-3">
            Add Camera Preset at {currentTime.toFixed(2)}s
          </h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {CAMERA_PRESETS.map((cp) => (
              <button
                key={cp.id}
                onClick={() => addPresetKeyframe(cp.id)}
                className="text-left p-2.5 bg-[#0E1116] border border-white/[0.08] rounded hover:border-[#E5A93C] transition-colors cursor-pointer"
              >
                <div className="text-xs font-medium text-slate-100 flex items-center justify-between">
                  <span className="truncate">{cp.label}</span>
                  <Plus className="w-3 h-3 text-[#E5A93C] shrink-0" />
                </div>
                <div className="text-[10px] font-mono tabular-nums text-slate-500 mt-1">
                  {cp.zoom.toFixed(2)}× · ({cp.x},{cp.y})
                </div>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Keyframe list */}
      <div className="bg-[#151921] border border-white/[0.08] rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-white/[0.08] flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-100">Camera Track Keyframes</h2>
          <span className="text-xs font-mono tabular-nums text-slate-400">
            {sorted.length} keyframe(s)
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#12161E] text-slate-400 border-b border-white/[0.08]">
              <tr>
                <th className="py-2 px-4 font-medium">Time (s)</th>
                <th className="py-2 px-4 font-medium">Preset</th>
                <th className="py-2 px-4 font-medium text-right">Center X / Y</th>
                <th className="py-2 px-4 font-medium text-right">Zoom</th>
                <th className="py-2 px-4 font-medium">Easing</th>
                <th className="py-2 px-4 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {sorted.map((kf) => (
                <tr key={kf.id} className="hover:bg-white/[0.03]">
                  <td className="py-2 px-4 font-mono tabular-nums text-[#E5A93C]">
                    <button onClick={() => onTimeChange(kf.timeSec)} className="hover:underline cursor-pointer">
                      {kf.timeSec.toFixed(2)}s
                    </button>
                  </td>
                  <td className="py-2 px-4 text-slate-200">{kf.note || kf.presetId}</td>
                  <td className="py-2 px-4 text-right font-mono tabular-nums text-slate-300">
                    {kf.x} / {kf.y}
                  </td>
                  <td className="py-2 px-4 text-right font-mono tabular-nums text-slate-300">
                    {kf.zoom.toFixed(2)}×
                  </td>
                  <td className="py-2 px-4">
                    <select
                      value={kf.easing}
                      onChange={(e) =>
                        onUpdateProject((p) => ({
                          ...p,
                          cameraTrack: p.cameraTrack.map((c) =>
                            c.id === kf.id ? { ...c, easing: e.target.value as EasingType } : c
                          ),
                        }))
                      }
                      className="px-2 py-0.5 bg-[#0E1116] border border-white/[0.1] rounded text-slate-300"
                    >
                      <option value="linear">linear</option>
                      <option value="easeIn">easeIn</option>
                      <option value="easeOut">easeOut</option>
                      <option value="easeInOut">easeInOut</option>
                      <option value="easeOutCubic">easeOutCubic</option>
                      <option value="step">step</option>
                    </select>
                  </td>
                  <td className="py-2 px-4 text-right">
                    <button
                      onClick={() =>
                        onUpdateProject((p) => ({
                          ...p,
                          cameraTrack: p.cameraTrack.filter((c) => c.id !== kf.id),
                        }))
                      }
                      className="p-1 text-slate-400 hover:text-rose-400 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
