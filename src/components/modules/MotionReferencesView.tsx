import { useRef, useState } from 'react';
import { Plus, Sparkles, Upload, Check } from 'lucide-react';
import type { EasingType, Project, ReferenceMarker, ReferenceMotionProfile } from '../../types/esn';

interface MotionReferencesViewProps {
  project: Project;
  profiles: ReferenceMotionProfile[];
  geminiConfigured: boolean;
  onSaveProfile: (profile: ReferenceMotionProfile) => void;
  onApplyProfile: (profile: ReferenceMotionProfile) => void;
  onNotify: (msg: string, tone?: 'ok' | 'warn' | 'err') => void;
}

export function MotionReferencesView({
  project,
  profiles,
  geminiConfigured,
  onSaveProfile,
  onApplyProfile,
  onNotify,
}: MotionReferencesViewProps) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const [selectedId, setSelectedId] = useState<string>(profiles[0]?.id || '');
  const [clipUrl, setClipUrl] = useState<string | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);

  const active = profiles.find((p) => p.id === selectedId) ?? profiles[0];

  const handleLoadClip = (file: File) => {
    const url = URL.createObjectURL(file);
    setClipUrl(url);
    if (active) {
      onSaveProfile({ ...active, sourceClipName: file.name, updatedAt: new Date().toISOString() });
    }
    onNotify(`Loaded reference clip "${file.name}" locally.`, 'ok');
  };

  const handleAddMarker = (kind: ReferenceMarker['kind']) => {
    if (!active) return;
    const t = videoRef.current ? Number(videoRef.current.currentTime.toFixed(2)) : 1.0;
    const next: ReferenceMotionProfile = {
      ...active,
      markers: [
        ...active.markers,
        {
          id: `rm_${Date.now()}`,
          timeSec: t,
          kind,
          label: kind.replace('_', ' '),
          note: 'Manual marker',
          source: 'manual' as const,
        },
      ].sort((a, b) => a.timeSec - b.timeSec),
      updatedAt: new Date().toISOString(),
    };
    onSaveProfile(next);
  };

  const handleAnalyzeFrameAI = async () => {
    if (!active) return;
    setIsAnalyzing(true);
    try {
      let imageBase64: string | undefined;
      if (videoRef.current && videoRef.current.videoWidth > 0) {
        const c = document.createElement('canvas');
        c.width = 480;
        c.height = Math.round((videoRef.current.videoHeight / videoRef.current.videoWidth) * 480);
        c.getContext('2d')?.drawImage(videoRef.current, 0, 0, c.width, c.height);
        imageBase64 = c.toDataURL('image/png');
      }

      const resp = await fetch('/api/ai/analyze-reference', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64,
          mimeType: 'image/png',
          notes: active.notes,
          clipDurationSec: videoRef.current?.duration || active.clipDurationSec,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Analysis failed');

      const aiMarkers: ReferenceMarker[] = (data.suggestedMarkers || []).map(
        (m: Record<string, unknown>, i: number) => ({
          id: `rm_ai_${Date.now()}_${i}`,
          timeSec: Number(m.timeSec) || 0,
          kind: (m.kind as ReferenceMarker['kind']) || 'pose',
          label: String(m.label || 'Suggested pose'),
          note: String(m.note || ''),
          source: 'gemini',
        })
      );

      onSaveProfile({
        ...active,
        timingStyle: data.timingStyle || active.timingStyle,
        defaultEasing: data.defaultEasing || active.defaultEasing,
        spacingRatio: Number(data.spacingRatio) || active.spacingRatio,
        actingIntensity: Number(data.actingIntensity) || active.actingIntensity,
        aiObservations: data.summary,
        markers: [...active.markers, ...aiMarkers].sort((a, b) => a.timeSec - b.timeSec),
        updatedAt: new Date().toISOString(),
      });
      onNotify('Added editable Gemini calibration observations.', 'ok');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'AI analysis unavailable.', 'err');
    } finally {
      setIsAnalyzing(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/[0.08] pb-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-100">
            Motion Reference Studio
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Build reusable timing, easing, and camera-rhythm calibration profiles from sample videos. Never claims model fine-tuning.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => {
              const id = `ref_${Date.now()}`;
              onSaveProfile({
                id,
                name: `Motion Profile ${profiles.length + 1}`,
                markers: [],
                notes: '',
                shotBreakdown: '',
                timingStyle: 'balanced',
                defaultEasing: 'easeInOut',
                spacingRatio: 0.55,
                cameraRhythmSec: 3.0,
                transitionStyle: 'cut',
                actingIntensity: 1.0,
                disclaimer: 'calibration_profile_only',
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
              });
              setSelectedId(id);
            }}
            className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#0E1116] bg-[#E5A93C] rounded-md hover:bg-[#F0B84D] cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            New Profile
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Saved profiles */}
        <div className="xl:col-span-4 space-y-2">
          {profiles.map((prof) => (
            <button
              key={prof.id}
              onClick={() => setSelectedId(prof.id)}
              className={`w-full text-left p-3.5 rounded-lg border transition-colors cursor-pointer ${
                active?.id === prof.id
                  ? 'bg-[#1C2330] border-[#E5A93C]/70'
                  : 'bg-[#151921] border-white/[0.08] hover:border-white/[0.18]'
              }`}
            >
              <div className="text-sm font-semibold text-slate-100">{prof.name}</div>
              <div className="mt-1 text-xs text-slate-400">
                {prof.timingStyle} · {prof.defaultEasing} · {prof.markers.length} markers
              </div>
              {project.activeReferenceProfileId === prof.id && (
                <div className="mt-1 text-[11px] text-[#E5A93C] flex items-center gap-1">
                  <Check className="w-3 h-3" /> Active on project
                </div>
              )}
            </button>
          ))}
        </div>

        {/* Reference clip & calibration controls */}
        {active && (
          <div className="xl:col-span-8 bg-[#151921] border border-white/[0.08] rounded-lg p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <input
                value={active.name}
                onChange={(e) => onSaveProfile({ ...active, name: e.target.value })}
                className="text-base font-semibold bg-transparent text-slate-100 outline-none focus:bg-[#0E1116] px-1.5 rounded"
              />
              <div className="flex items-center gap-2">
                <input
                  ref={fileRef}
                  type="file"
                  accept="video/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleLoadClip(f);
                    e.target.value = '';
                  }}
                />
                <button
                  onClick={() => fileRef.current?.click()}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs bg-[#1B2230] border border-white/[0.1] rounded text-slate-200 hover:bg-[#232C3D] cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Load Clip
                </button>
                {geminiConfigured && (
                  <button
                    disabled={isAnalyzing}
                    onClick={handleAnalyzeFrameAI}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs bg-[#1B2230] border border-white/[0.12] rounded text-slate-100 hover:border-[#E5A93C] cursor-pointer disabled:opacity-50"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-[#E5A93C]" />
                    {isAnalyzing ? 'Analyzing...' : 'Observe Frame'}
                  </button>
                )}
                <button
                  onClick={() => onApplyProfile(active)}
                  className="px-3.5 py-1.5 text-xs font-semibold text-[#0E1116] bg-[#E5A93C] rounded hover:bg-[#F0B84D] cursor-pointer"
                >
                  Apply to Project
                </button>
              </div>
            </div>

            {clipUrl ? (
              <video ref={videoRef} src={clipUrl} controls className="w-full max-h-60 rounded bg-black" />
            ) : (
              <div className="p-6 text-center text-xs text-slate-400 border border-dashed border-white/[0.12] rounded-md">
                {active.sourceClipName
                  ? `Reference metadata: ${active.sourceClipName}. Load a local video file to scrub live.`
                  : 'Import a local MP4/WebM reference clip to place frame-accurate motion markers.'}
              </div>
            )}

            {/* Quick marker buttons */}
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="text-slate-400 mr-1">Add marker:</span>
              {(['pose', 'action_start', 'contact', 'follow_through', 'settle'] as const).map((kind) => (
                <button
                  key={kind}
                  onClick={() => handleAddMarker(kind)}
                  className="px-2.5 py-1 bg-[#0E1116] border border-white/[0.1] rounded hover:border-[#E5A93C] text-slate-300 cursor-pointer"
                >
                  {kind.replace('_', ' ')}
                </button>
              ))}
            </div>

            {/* Calibration params */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs pt-2 border-t border-white/[0.08]">
              <label>
                <span className="text-slate-400 block mb-1">Timing Style</span>
                <select
                  value={active.timingStyle}
                  onChange={(e) =>
                    onSaveProfile({ ...active, timingStyle: e.target.value as ReferenceMotionProfile['timingStyle'] })
                  }
                  className="w-full p-1.5 bg-[#0E1116] border border-white/[0.1] rounded text-slate-200"
                >
                  <option value="snappy">snappy</option>
                  <option value="balanced">balanced</option>
                  <option value="deliberate">deliberate</option>
                  <option value="bouncy">bouncy</option>
                </select>
              </label>
              <label>
                <span className="text-slate-400 block mb-1">Default Easing</span>
                <select
                  value={active.defaultEasing}
                  onChange={(e) =>
                    onSaveProfile({ ...active, defaultEasing: e.target.value as EasingType })
                  }
                  className="w-full p-1.5 bg-[#0E1116] border border-white/[0.1] rounded text-slate-200"
                >
                  <option value="linear">linear</option>
                  <option value="easeInOut">easeInOut</option>
                  <option value="easeOutCubic">easeOutCubic</option>
                  <option value="backOut">backOut</option>
                  <option value="bounceOut">bounceOut</option>
                </select>
              </label>
              <label>
                <span className="text-slate-400 block mb-1">Acting Intensity</span>
                <input
                  type="number"
                  step={0.1}
                  min={0.3}
                  max={1.8}
                  value={active.actingIntensity}
                  onChange={(e) =>
                    onSaveProfile({ ...active, actingIntensity: Number(e.target.value) || 1 })
                  }
                  className="w-full p-1.5 bg-[#0E1116] border border-white/[0.1] rounded font-mono tabular-nums text-slate-200"
                />
              </label>
              <label>
                <span className="text-slate-400 block mb-1">Camera Rhythm (s)</span>
                <input
                  type="number"
                  step={0.5}
                  min={0.5}
                  max={15}
                  value={active.cameraRhythmSec}
                  onChange={(e) =>
                    onSaveProfile({ ...active, cameraRhythmSec: Number(e.target.value) || 3 })
                  }
                  className="w-full p-1.5 bg-[#0E1116] border border-white/[0.1] rounded font-mono tabular-nums text-slate-200"
                />
              </label>
            </div>

            {active.aiObservations && (
              <div className="p-3 bg-[#0E1116] border border-white/[0.08] rounded text-xs text-slate-300">
                <strong className="text-[#E5A93C] block mb-1">Editable AI Calibration Observation</strong>
                {active.aiObservations}
              </div>
            )}

            {/* Side-by-side comparison vs project timeline */}
            <div className="border-t border-white/[0.08] pt-3">
              <div className="text-xs font-semibold text-slate-200 mb-2">
                Reference Markers vs. Active Project Duration ({project.durationSec.toFixed(1)}s)
              </div>
              <div className="divide-y divide-white/[0.06] text-xs">
                {active.markers.map((m) => (
                  <div key={m.id} className="py-1.5 flex items-center justify-between gap-4">
                    <div>
                      <span className="font-mono tabular-nums text-[#E5A93C] mr-3">
                        {m.timeSec.toFixed(2)}s
                      </span>
                      <span className="text-slate-200 font-medium">{m.label}</span>
                      <span className="text-slate-500 ml-2">{m.note}</span>
                    </div>
                    <span className="text-[11px] text-slate-500">{m.source}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
