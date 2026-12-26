import { useState } from 'react';
import {
  Play,
  Pause,
  SkipBack,
  Undo2,
  Redo2,
  Lock,
  Unlock,
  Eye,
  EyeOff,
  Volume2,
  VolumeX,
  Plus,
  Trash2,
  Split,
} from 'lucide-react';
import type {
  EvaluatedFrame,
  InteractionEvent,
  MotionClip,
  MotionPreset,
  Project,
  PropAsset,
} from '../../types/esn';
import { formatTimecode } from '../../engine/easing';
import { StudioCanvas } from '../StudioCanvas';

interface TimelineViewProps {
  project: Project;
  presets: MotionPreset[];
  presetsMap: Map<string, MotionPreset>;
  assetsMap: Map<string, PropAsset>;
  currentTime: number;
  isPlaying: boolean;
  canUndo: boolean;
  canRedo: boolean;
  onTogglePlay: () => void;
  onTimeChange: (t: number) => void;
  onUndo: () => void;
  onRedo: () => void;
  onUpdateProject: (updater: (p: Project) => Project) => void;
  onNotify: (msg: string, tone?: 'ok' | 'warn' | 'err') => void;
}

export function TimelineView({
  project,
  presets,
  presetsMap,
  assetsMap,
  currentTime,
  isPlaying,
  canUndo,
  canRedo,
  onTogglePlay,
  onTimeChange,
  onUndo,
  onRedo,
  onUpdateProject,
  onNotify,
}: TimelineViewProps) {
  const [selectedTrackId, setSelectedTrackId] = useState<string>(project.tracks[0]?.id || '');
  const [selectedClipId, setSelectedClipId] = useState<string | null>(null);
  const [showAnchors, setShowAnchors] = useState(true);
  const [snapSec, setSnapSec] = useState(0.1);
  const [lastFrame, setLastFrame] = useState<EvaluatedFrame | null>(null);

  const selectedTrack = project.tracks.find((t) => t.id === selectedTrackId);
  const selectedClip = selectedTrack?.clips.find((c) => c.id === selectedClipId) || null;
  const mugProp = lastFrame?.props.find((p) => p.instance.instanceId === 'inst_mug_1');

  const updateClip = (trackId: string, clipId: string, patch: Partial<MotionClip>) => {
    onUpdateProject((p) => ({
      ...p,
      tracks: p.tracks.map((tr) =>
        tr.id !== trackId
          ? tr
          : {
              ...tr,
              clips: tr.clips.map((c) => (c.id === clipId ? { ...c, ...patch } : c)),
            }
      ),
    }));
  };

  const splitSelectedClip = () => {
    if (!selectedTrack || !selectedClip) return;
    if (currentTime <= selectedClip.startTime + 0.1 || currentTime >= selectedClip.startTime + selectedClip.durationSec - 0.1) {
      onNotify('Place playhead inside the selected clip to split it.', 'warn');
      return;
    }
    const leftDur = Number((currentTime - selectedClip.startTime).toFixed(2));
    const rightDur = Number((selectedClip.durationSec - leftDur).toFixed(2));
    const c1: MotionClip = { ...selectedClip, durationSec: leftDur };
    const c2: MotionClip = {
      ...selectedClip,
      id: `clip_${Date.now()}`,
      startTime: Number(currentTime.toFixed(2)),
      durationSec: rightDur,
      label: `${selectedClip.label} B`,
    };
    onUpdateProject((p) => ({
      ...p,
      tracks: p.tracks.map((tr) =>
        tr.id !== selectedTrack.id
          ? tr
          : {
              ...tr,
              clips: tr.clips.flatMap((c) => (c.id === selectedClip.id ? [c1, c2] : [c])),
            }
      ),
    }));
    onNotify('Split clip at playhead.', 'ok');
  };

  const addInteractionEvent = () => {
    const firstChar = project.cast[0]?.id || '';
    const firstProp = project.scenes[0]?.props.find((p) => p.assetId === 'prop_ceramic_mug')?.instanceId || project.scenes[0]?.props[0]?.instanceId || '';
    if (!firstChar || !firstProp) return;
    const ev: InteractionEvent = {
      id: `ev_${Date.now()}`,
      timeSec: Number(currentTime.toFixed(2)),
      type: 'contact',
      characterId: firstChar,
      propInstanceId: firstProp,
      anchor: 'rightHand',
      note: 'Added at playhead',
    };
    onUpdateProject((p) => ({
      ...p,
      interactionEvents: [...p.interactionEvents, ev].sort((a, b) => a.timeSec - b.timeSec),
    }));
  };

  const totalDur = Math.max(1, project.durationSec);
  const playheadPct = Math.min(100, Math.max(0, (currentTime / totalDur) * 100));

  return (
    <div className="space-y-4">
      {/* Top Preview Stage + Live Attachment Telemetry */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <div className="xl:col-span-8 bg-[#151921] border border-white/[0.08] rounded-lg p-3 space-y-2.5">
          <StudioCanvas
            project={project}
            presetsMap={presetsMap}
            assetsMap={assetsMap}
            currentTime={currentTime}
            showAnchors={showAnchors}
            onFrameEvaluated={setLastFrame}
          />
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex items-center gap-2">
              <button
                onClick={() => onTimeChange(0)}
                className="p-1.5 bg-[#0E1116] border border-white/[0.1] rounded text-slate-300 hover:text-slate-100 cursor-pointer"
                title="Jump to start"
              >
                <SkipBack className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={onTogglePlay}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-[#E5A93C] text-[#0E1116] font-semibold text-xs rounded hover:bg-[#F0B84D] cursor-pointer"
              >
                {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                {isPlaying ? 'Pause' : 'Play'}
              </button>
              <span className="font-mono text-xs tabular-nums text-slate-100 ml-1">
                {formatTimecode(currentTime, project.renderProfile.fps)}
                <span className="text-slate-500"> / {formatTimecode(totalDur, project.renderProfile.fps)}</span>
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                disabled={!canUndo}
                onClick={onUndo}
                className="p-1.5 bg-[#0E1116] border border-white/[0.1] rounded text-slate-300 disabled:opacity-30 cursor-pointer"
                title="Undo"
              >
                <Undo2 className="w-3.5 h-3.5" />
              </button>
              <button
                disabled={!canRedo}
                onClick={onRedo}
                className="p-1.5 bg-[#0E1116] border border-white/[0.1] rounded text-slate-300 disabled:opacity-30 cursor-pointer"
                title="Redo"
              >
                <Redo2 className="w-3.5 h-3.5" />
              </button>
              <label className="flex items-center gap-1.5 text-xs text-slate-400 ml-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showAnchors}
                  onChange={(e) => setShowAnchors(e.target.checked)}
                  className="accent-[#E5A93C]"
                />
                Anchors
              </label>
              <select
                value={snapSec}
                onChange={(e) => setSnapSec(Number(e.target.value))}
                className="px-2 py-1 text-xs bg-[#0E1116] border border-white/[0.1] rounded text-slate-300"
              >
                <option value={0}>No Snap</option>
                <option value={0.1}>Snap 0.1s</option>
                <option value={0.25}>Snap 0.25s</option>
                <option value={0.5}>Snap 0.5s</option>
              </select>
            </div>
          </div>
        </div>

        {/* Right Inspector: Selected Clip OR Synchronized Object Events */}
        <div className="xl:col-span-4 bg-[#151921] border border-white/[0.08] rounded-lg p-4 space-y-4">
          {mugProp && (
            <div className="pb-3 border-b border-white/[0.08] text-xs space-y-1">
              <div className="font-semibold text-slate-100">Live Prop Synchronization</div>
              <div className="flex justify-between font-mono tabular-nums text-slate-400">
                <span>{mugProp.instance.label} phase</span>
                <span className="text-[#E5A93C] uppercase">{mugProp.attachment.phase}</span>
              </div>
              <div className="flex justify-between font-mono tabular-nums text-slate-400">
                <span>Attached to</span>
                <span className="text-slate-200">
                  {mugProp.attachment.attachedToCharacterId
                    ? `${mugProp.attachment.attachedToCharacterId} · ${mugProp.attachment.anchor}`
                    : 'World / Surface'}
                </span>
              </div>
              <div className="flex justify-between font-mono tabular-nums text-slate-400">
                <span>World X / Y</span>
                <span className="text-slate-200">
                  {mugProp.x.toFixed(1)} / {mugProp.y.toFixed(1)}
                </span>
              </div>
            </div>
          )}

          {selectedClip && selectedTrack ? (
            <div className="space-y-2.5 text-xs">
              <div className="flex items-center justify-between">
                <div className="font-semibold text-slate-100">Selected Clip</div>
                <div className="flex gap-1">
                  <button
                    onClick={splitSelectedClip}
                    className="p-1 text-slate-300 hover:text-[#E5A93C] cursor-pointer"
                    title="Split at playhead"
                  >
                    <Split className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => {
                      onUpdateProject((p) => ({
                        ...p,
                        tracks: p.tracks.map((tr) =>
                          tr.id !== selectedTrack.id
                            ? tr
                            : { ...tr, clips: tr.clips.filter((c) => c.id !== selectedClip.id) }
                        ),
                      }));
                      setSelectedClipId(null);
                    }}
                    className="p-1 text-slate-400 hover:text-rose-400 cursor-pointer"
                    title="Delete clip"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
              <label className="block">
                <span className="text-slate-400 block mb-1">Preset</span>
                <select
                  value={selectedClip.presetId}
                  onChange={(e) => {
                    const p = presetsMap.get(e.target.value);
                    updateClip(selectedTrack.id, selectedClip.id, {
                      presetId: e.target.value,
                      label: p?.name || selectedClip.label,
                    });
                  }}
                  className="w-full p-1.5 bg-[#0E1116] border border-white/[0.1] rounded text-slate-200"
                >
                  {presets.map((pr) => (
                    <option key={pr.id} value={pr.id}>
                      {pr.name}
                    </option>
                  ))}
                </select>
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label>
                  <span className="text-slate-400 block mb-1">Start (s)</span>
                  <input
                    type="number"
                    step={0.1}
                    min={0}
                    value={selectedClip.startTime}
                    onChange={(e) =>
                      updateClip(selectedTrack.id, selectedClip.id, {
                        startTime: Math.max(0, Number(e.target.value) || 0),
                      })
                    }
                    className="w-full p-1.5 bg-[#0E1116] border border-white/[0.1] rounded font-mono tabular-nums text-slate-200"
                  />
                </label>
                <label>
                  <span className="text-slate-400 block mb-1">Duration (s)</span>
                  <input
                    type="number"
                    step={0.1}
                    min={0.2}
                    value={selectedClip.durationSec}
                    onChange={(e) =>
                      updateClip(selectedTrack.id, selectedClip.id, {
                        durationSec: Math.max(0.2, Number(e.target.value) || 0.2),
                      })
                    }
                    className="w-full p-1.5 bg-[#0E1116] border border-white/[0.1] rounded font-mono tabular-nums text-slate-200"
                  />
                </label>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <label>
                  <span className="text-slate-400 block mb-1">Intensity</span>
                  <input
                    type="number"
                    step={0.1}
                    min={0.2}
                    max={2}
                    value={selectedClip.intensity}
                    onChange={(e) =>
                      updateClip(selectedTrack.id, selectedClip.id, {
                        intensity: Number(e.target.value) || 1,
                      })
                    }
                    className="w-full p-1.5 bg-[#0E1116] border border-white/[0.1] rounded font-mono tabular-nums text-slate-200"
                  />
                </label>
                <label>
                  <span className="text-slate-400 block mb-1">Blend In (s)</span>
                  <input
                    type="number"
                    step={0.05}
                    min={0}
                    max={1}
                    value={selectedClip.blendInSec}
                    onChange={(e) =>
                      updateClip(selectedTrack.id, selectedClip.id, {
                        blendInSec: Number(e.target.value) || 0,
                      })
                    }
                    className="w-full p-1.5 bg-[#0E1116] border border-white/[0.1] rounded font-mono tabular-nums text-slate-200"
                  />
                </label>
              </div>
              <div className="flex items-center gap-4 pt-1">
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={selectedClip.loop}
                    onChange={(e) =>
                      updateClip(selectedTrack.id, selectedClip.id, { loop: e.target.checked })
                    }
                    className="accent-[#E5A93C]"
                  />
                  Loop
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={selectedClip.mirror}
                    onChange={(e) =>
                      updateClip(selectedTrack.id, selectedClip.id, { mirror: e.target.checked })
                    }
                    className="accent-[#E5A93C]"
                  />
                  Mirror
                </label>
              </div>
            </div>
          ) : (
            <div className="text-xs text-slate-400">
              Click any motion clip on the timeline below to trim, adjust blend-in, mirror, or split it at the playhead.
            </div>
          )}

          {/* Attachment / Interaction Events */}
          <div className="border-t border-white/[0.08] pt-3 space-y-2">
            <div className="flex items-center justify-between">
              <div className="text-xs font-semibold text-slate-200">Interaction Events</div>
              <button
                onClick={addInteractionEvent}
                className="flex items-center gap-1 text-[11px] text-[#E5A93C] hover:underline cursor-pointer"
              >
                <Plus className="w-3 h-3" /> Add at playhead
              </button>
            </div>
            <div className="max-h-36 overflow-y-auto divide-y divide-white/[0.06] text-[11px]">
              {project.interactionEvents.map((ev) => (
                <div key={ev.id} className="py-1.5 flex items-center justify-between gap-2">
                  <button
                    onClick={() => onTimeChange(ev.timeSec)}
                    className="text-left hover:text-[#E5A93C] cursor-pointer truncate"
                  >
                    <span className="font-mono tabular-nums text-[#E5A93C] mr-1.5">
                      {ev.timeSec.toFixed(2)}s
                    </span>
                    <span className="font-medium text-slate-200">{ev.type}</span>
                    <span className="text-slate-500 ml-1">({ev.anchor})</span>
                  </button>
                  <button
                    onClick={() =>
                      onUpdateProject((p) => ({
                        ...p,
                        interactionEvents: p.interactionEvents.filter((x) => x.id !== ev.id),
                      }))
                    }
                    className="text-slate-500 hover:text-rose-400 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Multi-Track Timeline Grid */}
      <div className="bg-[#151921] border border-white/[0.08] rounded-lg overflow-hidden">
        {/* Scrubber ruler */}
        <div className="flex border-b border-white/[0.08] bg-[#11151C]">
          <div className="w-48 shrink-0 px-3 py-2 text-[11px] text-slate-500 border-r border-white/[0.08]">
            Tracks ({project.tracks.length})
          </div>
          <div
            className="flex-1 relative h-8 cursor-pointer select-none"
            onClick={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
              let t = ratio * totalDur;
              if (snapSec > 0) t = Math.round(t / snapSec) * snapSec;
              onTimeChange(Number(t.toFixed(2)));
            }}
          >
            {Array.from({ length: Math.ceil(totalDur) + 1 }).map((_, sec) => {
              const leftPct = (sec / totalDur) * 100;
              if (leftPct > 100) return null;
              return (
                <div
                  key={sec}
                  className="absolute top-0 bottom-0 border-l border-white/[0.08] pl-1 pt-1 font-mono text-[10px] tabular-nums text-slate-500"
                  style={{ left: `${leftPct}%` }}
                >
                  {sec}s
                </div>
              );
            })}
            {/* Event diamonds on ruler */}
            {project.interactionEvents.map((ev) => (
              <div
                key={ev.id}
                title={`${ev.type} @ ${ev.timeSec}s`}
                style={{ left: `${(ev.timeSec / totalDur) * 100}%` }}
                className="absolute bottom-0.5 -translate-x-1/2 w-2 h-2 rotate-45 bg-[#E5A93C]"
              />
            ))}
            {/* Playhead */}
            <div
              className="absolute top-0 bottom-0 w-0.5 bg-[#E5A93C] z-20 pointer-events-none"
              style={{ left: `${playheadPct}%` }}
            />
          </div>
        </div>

        {/* Track rows */}
        <div className="divide-y divide-white/[0.06]">
          {project.tracks.map((track) => (
            <div key={track.id} className="flex min-h-[44px]">
              <div className="w-48 shrink-0 px-3 py-2 border-r border-white/[0.08] flex items-center justify-between gap-1 bg-[#12161E]">
                <button
                  onClick={() => setSelectedTrackId(track.id)}
                  className={`text-xs font-medium truncate text-left cursor-pointer ${
                    selectedTrackId === track.id ? 'text-[#E5A93C]' : 'text-slate-300'
                  }`}
                >
                  {track.name}
                </button>
                <div className="flex items-center gap-0.5 shrink-0">
                  <button
                    onClick={() =>
                      onUpdateProject((p) => ({
                        ...p,
                        tracks: p.tracks.map((t) =>
                          t.id === track.id ? { ...t, muted: !t.muted } : t
                        ),
                      }))
                    }
                    className="p-1 text-slate-500 hover:text-slate-200 cursor-pointer"
                  >
                    {track.muted ? <VolumeX className="w-3 h-3 text-rose-400" /> : <Volume2 className="w-3 h-3" />}
                  </button>
                  <button
                    onClick={() =>
                      onUpdateProject((p) => ({
                        ...p,
                        tracks: p.tracks.map((t) =>
                          t.id === track.id ? { ...t, hidden: !t.hidden } : t
                        ),
                      }))
                    }
                    className="p-1 text-slate-500 hover:text-slate-200 cursor-pointer"
                  >
                    {track.hidden ? <EyeOff className="w-3 h-3 text-amber-400" /> : <Eye className="w-3 h-3" />}
                  </button>
                  <button
                    onClick={() =>
                      onUpdateProject((p) => ({
                        ...p,
                        tracks: p.tracks.map((t) =>
                          t.id === track.id ? { ...t, locked: !t.locked } : t
                        ),
                      }))
                    }
                    className="p-1 text-slate-500 hover:text-slate-200 cursor-pointer"
                  >
                    {track.locked ? <Lock className="w-3 h-3 text-[#E5A93C]" /> : <Unlock className="w-3 h-3" />}
                  </button>
                </div>
              </div>

              <div className="flex-1 relative bg-[#0E1116]">
                {track.kind === 'character' &&
                  track.clips.map((clip) => {
                    const leftPct = (clip.startTime / totalDur) * 100;
                    const widthPct = Math.max(2, (clip.durationSec / totalDur) * 100);
                    const isSel = clip.id === selectedClipId;
                    return (
                      <button
                        key={clip.id}
                        onClick={() => {
                          setSelectedTrackId(track.id);
                          setSelectedClipId(clip.id);
                        }}
                        style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                        className={`absolute top-1.5 bottom-1.5 rounded px-2 text-left text-[11px] font-medium truncate border transition-colors cursor-pointer ${
                          isSel
                            ? 'bg-[#E5A93C]/30 border-[#E5A93C] text-slate-100'
                            : 'bg-[#1D2738] border-white/[0.12] text-slate-200 hover:border-[#E5A93C]/60'
                        }`}
                      >
                        {clip.label}
                      </button>
                    );
                  })}

                {track.kind === 'prop' &&
                  project.interactionEvents.map((ev) => (
                    <button
                      key={ev.id}
                      onClick={() => onTimeChange(ev.timeSec)}
                      style={{ left: `${(ev.timeSec / totalDur) * 100}%` }}
                      className="absolute top-2.5 -translate-x-1/2 px-1.5 py-0.5 text-[10px] font-mono bg-[#2B2418] border border-[#E5A93C]/50 text-[#E5A93C] rounded cursor-pointer whitespace-nowrap"
                    >
                      {ev.type}
                    </button>
                  ))}

                {track.kind === 'camera' &&
                  project.cameraTrack.map((ck) => (
                    <button
                      key={ck.id}
                      onClick={() => onTimeChange(ck.timeSec)}
                      style={{ left: `${(ck.timeSec / totalDur) * 100}%` }}
                      className="absolute top-2.5 -translate-x-1/2 px-1.5 py-0.5 text-[10px] font-mono bg-[#1A2636] border border-sky-400/50 text-sky-300 rounded cursor-pointer whitespace-nowrap"
                    >
                      {ck.presetId}
                    </button>
                  ))}

                {track.kind === 'caption' &&
                  project.captions.map((cap) => (
                    <div
                      key={cap.id}
                      style={{
                        left: `${(cap.startTimeSec / totalDur) * 100}%`,
                        width: `${Math.max(2, ((cap.endTimeSec - cap.startTimeSec) / totalDur) * 100)}%`,
                      }}
                      className="absolute top-2 bottom-2 px-1.5 text-[10px] truncate bg-[#1F242E] border border-white/[0.1] rounded text-slate-300 flex items-center"
                    >
                      {cap.text}
                    </div>
                  ))}

                {/* Playhead line */}
                <div
                  className="absolute top-0 bottom-0 w-0.5 bg-[#E5A93C]/80 z-10 pointer-events-none"
                  style={{ left: `${playheadPct}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
