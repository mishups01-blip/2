import { useRef, useState } from 'react';
import {
  Upload,
  Volume2,
  Play,
  Square,
  Sparkles,
  ArrowRight,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Clapperboard,
  XCircle,
} from 'lucide-react';
import type {
  AudioTrackData,
  CameraPresetId,
  LanguageCode,
  MotionPreset,
  PipelineStageId,
  PipelineStageInfo,
  Project,
  PropAsset,
  ScriptLine,
  ScriptLineKind,
} from '../../types/esn';
import { buildScriptDocument } from '../../engine/scriptParser';
import {
  applyCompilationToProject,
  compileScriptToAnimation,
} from '../../engine/motionCompiler';
import { computeSha256, writeOpfsFile } from '../../engine/storage';
import { formatBytes } from '../../engine/easing';

interface ScriptAudioViewProps {
  project: Project;
  allPresets: MotionPreset[];
  allAssets: PropAsset[];
  geminiConfigured: boolean;
  onUpdateProject: (updater: (p: Project) => Project) => void;
  onImportProjectFile: (file: File) => Promise<void>;
  onNotify: (msg: string, tone?: 'ok' | 'warn' | 'err') => void;
  onGoToScenes: () => void;
  onGoToTimeline: () => void;
}

const LANG_OPTIONS: Array<{ value: LanguageCode; label: string }> = [
  { value: 'auto', label: 'Auto-Detect' },
  { value: 'tl', label: 'Filipino / Tagalog' },
  { value: 'taglish', label: 'Taglish' },
  { value: 'en', label: 'English' },
  { value: 'es', label: 'Spanish' },
  { value: 'ja', label: 'Japanese' },
  { value: 'other', label: 'Other' },
];

const INITIAL_STAGES = (project: Project): PipelineStageInfo[] => {
  const hasLines = project.script.lines.length > 0;
  const hasBeats = project.script.beats.length > 0;
  const hasScenes = project.scenes.length > 0;
  const clipCount = project.tracks.reduce((sum, tr) => sum + tr.clips.length, 0);
  return [
    { id: 'imported', label: 'Script imported', state: hasLines ? 'done' : 'idle', detail: hasLines ? `${project.script.lines.length} lines` : undefined },
    { id: 'analyzed', label: 'Story analyzed', state: hasBeats ? 'done' : 'idle', detail: hasBeats ? `${project.script.beats.length} beats` : undefined },
    { id: 'scenes_planned', label: 'Scene plan generated', state: hasScenes ? 'done' : 'idle', detail: hasScenes ? `${project.scenes.length} scenes` : undefined },
    { id: 'motion_compiled', label: 'Motion clips generated', state: clipCount > 0 ? 'done' : 'idle', detail: clipCount > 0 ? `${clipCount} clips` : undefined },
    { id: 'timeline_compiled', label: 'Timeline compiled', state: clipCount > 0 && project.cameraTrack.length > 0 ? 'done' : 'idle' },
    { id: 'preview_ready', label: 'Preview ready', state: clipCount > 0 && hasScenes ? 'done' : 'idle' },
  ];
};

export function ScriptAudioView({
  project,
  allPresets,
  allAssets,
  geminiConfigured,
  onUpdateProject,
  onImportProjectFile,
  onNotify,
  onGoToScenes,
  onGoToTimeline,
}: ScriptAudioViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const audioInputRef = useRef<HTMLInputElement | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);

  const [rawPaste, setRawPaste] = useState(project.script.rawSource);
  const [parseErrors, setParseErrors] = useState<string[]>([]);
  const [playingAudioId, setPlayingAudioId] = useState<string | null>(null);
  const [isAiPlanning, setIsAiPlanning] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [speakingRateWps, setSpeakingRateWps] = useState<number>(
    project.script.speakingRateWps ?? 2.4
  );
  const [lipSyncVoiceOver, setLipSyncVoiceOver] = useState<boolean>(
    project.script.lipSyncVoiceOver ?? false
  );
  const [stages, setStages] = useState<PipelineStageInfo[]>(() => INITIAL_STAGES(project));
  const [lastCompileSummary, setLastCompileSummary] = useState<string | null>(null);

  const setStageState = (
    id: PipelineStageId,
    state: PipelineStageInfo['state'],
    detail?: string,
    error?: string
  ) => {
    setStages((prev) =>
      prev.map((s) => (s.id === id ? { ...s, state, detail, error } : s))
    );
  };

  const handleParseText = (
    text: string,
    format: 'txt' | 'md' | 'srt' | 'vtt' | 'json' | 'paste',
    fileName?: string
  ) => {
    const langOverride = project.script.languageOverride;
    setStageState('imported', 'running');
    const { document, errors } = buildScriptDocument({
      title: fileName || project.name,
      rawSource: text,
      sourceFormat: format,
      sourceFileName: fileName,
      languageOverride: langOverride,
      speakingRateWps,
      lipSyncVoiceOver,
    });
    setParseErrors(errors);

    if (document.lines.length === 0) {
      setStageState('imported', 'failed', undefined, 'No usable script lines detected.');
      setStageState('analyzed', 'idle');
      onNotify('Script is empty — add narration or dialogue lines.', 'warn');
      return null;
    }

    onUpdateProject((p) => ({
      ...p,
      language: langOverride && langOverride !== 'auto' ? langOverride : document.detectedLanguage,
      script: document,
    }));

    setStageState('imported', 'done', `${document.lines.length} lines`);
    setStageState(
      'analyzed',
      document.beats.length > 0 ? 'done' : 'failed',
      `${document.beats.length} beats (${document.detectedLanguage.toUpperCase()})`,
      document.beats.length === 0 ? 'No story beats detected.' : undefined
    );
    // Mark downstream stages idle until animation is actually compiled (honest status!)
    setStageState('scenes_planned', 'idle');
    setStageState('motion_compiled', 'idle');
    setStageState('timeline_compiled', 'idle');
    setStageState('preview_ready', 'idle');
    setLastCompileSummary(null);

    if (errors.length > 0) {
      onNotify(`Script imported with ${errors.length} warning(s). Review lines before generating animation.`, 'warn');
    } else {
      onNotify(
        `Script imported (${document.lines.length} lines, ${document.beats.length} beats). Click "Generate Animation" to compile motion clips.`,
        'ok'
      );
    }
    return document;
  };

  const handleScriptFileUpload = async (file: File) => {
    const ext = file.name.split('.').pop()?.toLowerCase() || '';
    // Route audio files to audio importer
    if (['wav', 'mp3', 'm4a', 'aac', 'ogg', 'flac', 'mp4', 'webm'].includes(ext)) {
      await handleAudioUpload(file);
      return;
    }
    // Route native .esn project files to project importer (never flatten to plain text!)
    if (ext === 'esn' || ext === 'zip') {
      await onImportProjectFile(file);
      return;
    }

    const text = await file.text();
    // Auto-detect canonical ESN Studio .json project file vs JSON script file
    if (ext === 'json') {
      try {
        const obj = JSON.parse(text) as Record<string, unknown>;
        if (
          obj.ESN_FORMAT === 'EKALAL_SCENE_NOTATION' ||
          (typeof obj.id === 'string' && typeof obj.name === 'string' && (obj.scenes || obj.cast))
        ) {
          await onImportProjectFile(file);
          return;
        }
      } catch {
        // Fall through to report JSON parse error cleanly in script parser
      }
      setRawPaste(text);
      handleParseText(text, 'json', file.name);
      return;
    }

    setRawPaste(text);
    if (ext === 'srt') handleParseText(text, 'srt', file.name);
    else if (ext === 'vtt') handleParseText(text, 'vtt', file.name);
    else if (ext === 'md') handleParseText(text, 'md', file.name);
    else if (ext === 'docx' || ext === 'pdf') {
      setParseErrors([
        `${ext.toUpperCase()} binary document parsing is not bundled in this browser runtime. Export as TXT, MD, SRT, VTT, or paste the script text directly.`,
      ]);
      onNotify(`${ext.toUpperCase()} requires text paste or TXT/SRT export.`, 'warn');
    } else {
      handleParseText(text, 'txt', file.name);
    }
  };

  const handleAudioUpload = async (file: File) => {
    try {
      const buf = await file.arrayBuffer();
      const hash = await computeSha256(buf);
      const opfsKey = `audio_${hash.slice(0, 12)}_${file.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
      const savedOpfs = await writeOpfsFile(opfsKey, buf);
      const objectUrl = URL.createObjectURL(file);

      let durationSec = 0;
      let sampleRate = 44100;
      let waveformPeaks: number[] = [];

      try {
        const audioCtx = new AudioContext();
        const decoded = await audioCtx.decodeAudioData(buf.slice(0));
        durationSec = Number(decoded.duration.toFixed(2));
        sampleRate = decoded.sampleRate;
        const ch = decoded.getChannelData(0);
        const bars = 96;
        const block = Math.max(1, Math.floor(ch.length / bars));
        for (let i = 0; i < bars; i++) {
          let max = 0;
          const start = i * block;
          for (let j = 0; j < block && start + j < ch.length; j += 16) {
            const v = Math.abs(ch[start + j]);
            if (v > max) max = v;
          }
          waveformPeaks.push(Number(max.toFixed(3)));
        }
        await audioCtx.close();
      } catch {
        onNotify('Browser could not decode waveform peaks, but audio file was stored.', 'warn');
      }

      const track: AudioTrackData = {
        id: `aud_${Date.now()}`,
        name: file.name.replace(/\.[^.]+$/, ''),
        fileName: file.name,
        mimeType: file.type || 'audio/wav',
        durationSec,
        sampleRate,
        waveformPeaks,
        startTimeSec: 0,
        volume: 1,
        muted: false,
        opfsKey: savedOpfs ? opfsKey : undefined,
        objectUrl,
        storageLocation: savedOpfs ? 'opfs' : 'memory',
        byteSize: file.size,
        contentHash: hash,
      };

      onUpdateProject((p) => ({
        ...p,
        durationSec: durationSec > 0 ? Math.max(p.durationSec, durationSec) : p.durationSec,
        script: {
          ...p.script,
          audioAssetId: track.id,
          audioDurationSec: durationSec > 0 ? durationSec : p.script.audioDurationSec,
          timingIsProvisional: durationSec > 0 ? false : p.script.timingIsProvisional,
        },
        audioTracks: [...p.audioTracks, track],
      }));
      onNotify(
        `Imported narration "${file.name}" (${durationSec > 0 ? `${durationSec.toFixed(2)}s @ ${sampleRate}Hz` : 'duration pending'}). Stored in ${savedOpfs ? 'OPFS' : 'session memory'}.`,
        'ok'
      );
    } catch (err) {
      onNotify(`Audio import failed: ${err instanceof Error ? err.message : String(err)}`, 'err');
    }
  };

  const handleUpdateLineKind = (lineId: string, kind: ScriptLineKind) => {
    onUpdateProject((p) => ({
      ...p,
      script: {
        ...p.script,
        lines: p.script.lines.map((l) =>
          l.id === lineId ? { ...l, kind, voiceOver: kind !== 'dialogue' } : l
        ),
      },
    }));
  };

  const handleUpdateLineField = (lineId: string, patch: Partial<ScriptLine>) => {
    onUpdateProject((p) => ({
      ...p,
      script: {
        ...p.script,
        lines: p.script.lines.map((l) => (l.id === lineId ? { ...l, ...patch } : l)),
      },
    }));
  };

  const runCompilation = (
    scriptDoc: Project['script'],
    proposedScenes?: Array<{
      title: string;
      purpose?: string;
      emotionalBeat?: string;
      lineIds: string[];
      characters?: string[];
      environmentAssetId?: string;
      suggestedProps?: string[];
      actionSummary?: string;
      reactionSummary?: string;
      cameraPresetId?: CameraPresetId;
      estimatedDurationSec?: number;
      confidence?: number;
    }>,
    redirectTarget: 'scenes' | 'timeline' = 'timeline'
  ) => {
    setStageState('scenes_planned', 'running');
    setStageState('motion_compiled', 'running');
    setStageState('timeline_compiled', 'running');

    const activeAudio = project.audioTracks.find((a) => !a.muted && a.durationSec > 0);
    const compiled = compileScriptToAnimation(scriptDoc, project.cast, {
      availablePresets: allPresets,
      availableAssets: allAssets,
      audioDurationSec: activeAudio?.durationSec || scriptDoc.audioDurationSec,
      speakingRateWps,
      lipSyncVoiceOver,
      proposedScenes,
    });

    const hasErrors = compiled.issues.some((i) => i.severity === 'error');
    if (hasErrors || compiled.stats.sceneCount === 0) {
      const errMsg = compiled.issues.find((i) => i.severity === 'error')?.message || 'Failed to generate scenes.';
      setStageState('scenes_planned', 'failed', undefined, errMsg);
      setStageState('motion_compiled', 'failed', undefined, 'Aborted due to scene error.');
      setStageState('timeline_compiled', 'failed');
      setStageState('preview_ready', 'failed');
      onNotify(errMsg, 'err');
      return;
    }

    if (project.cast.length > 0 && compiled.stats.motionClipCount === 0) {
      setStageState('scenes_planned', 'done', `${compiled.stats.sceneCount} scenes`);
      setStageState('motion_compiled', 'failed', undefined, 'Zero executable motion clips produced.');
      setStageState('timeline_compiled', 'failed');
      setStageState('preview_ready', 'failed');
      onNotify('Scenes generated, but motion clip compilation failed (0 clips).', 'err');
      return;
    }

    onUpdateProject((p) =>
      applyCompilationToProject(
        {
          ...p,
          script: {
            ...scriptDoc,
            speakingRateWps,
            lipSyncVoiceOver,
          },
        },
        compiled
      )
    );

    setStageState('scenes_planned', 'done', `${compiled.stats.sceneCount} scenes`);
    setStageState('motion_compiled', 'done', `${compiled.stats.motionClipCount} clips`);
    setStageState(
      'timeline_compiled',
      'done',
      `${compiled.stats.cameraKeyframeCount} cam · ${compiled.stats.propInstanceCount} props · ${compiled.stats.interactionEventCount} events`
    );
    setStageState('preview_ready', 'done', `${compiled.durationSec.toFixed(1)}s${compiled.timingIsProvisional ? ' (est.)' : ''}`);

    const summary =
      `${compiled.stats.sceneCount} scenes, ${compiled.stats.motionClipCount} motion clips, ` +
      `${compiled.stats.propInstanceCount} props, ${compiled.stats.interactionEventCount} interaction events, ` +
      `${compiled.stats.cameraKeyframeCount} camera keyframes, ${compiled.stats.captionCount} captions`;
    setLastCompileSummary(summary);
    onNotify(`Animation compiled: ${summary}.`, 'ok');

    if (redirectTarget === 'scenes') onGoToScenes();
    else onGoToTimeline();
  };

  const handleGenerateAnimationLocal = () => {
    let doc = project.script;
    // If user pasted new text without clicking Parse first, parse it now automatically
    if (rawPaste.trim() && rawPaste !== project.script.rawSource) {
      const parsed = handleParseText(rawPaste, 'paste');
      if (!parsed) return;
      doc = parsed;
    }
    if (doc.lines.length === 0) {
      onNotify('Paste or import a script first.', 'warn');
      return;
    }
    runCompilation(doc, undefined, 'timeline');
  };

  const handleGenerateScenesAI = async () => {
    let doc = project.script;
    if (rawPaste.trim() && rawPaste !== project.script.rawSource) {
      const parsed = handleParseText(rawPaste, 'paste');
      if (!parsed) return;
      doc = parsed;
    }
    if (doc.lines.length === 0) {
      onNotify('Paste or import a script first.', 'warn');
      return;
    }
    setIsAiPlanning(true);
    setStageState('scenes_planned', 'running', 'Requesting AI scene plan...');
    try {
      const resp = await fetch('/api/ai/plan-scenes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          lines: doc.lines.map((l) => ({
            id: l.id,
            lineNumber: l.lineNumber,
            spokenText: l.spokenText || l.rawText,
            kind: l.kind,
            speaker: l.speaker,
          })),
          language: doc.languageOverride || doc.detectedLanguage,
          castNames: project.cast.map((c) => c.name),
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(data.error || 'AI planning request failed');
      }
      if (!Array.isArray(data.scenes) || data.scenes.length === 0) {
        throw new Error('No scenes returned by AI.');
      }
      // Route AI scene plan strictly through our executable motion compiler!
      runCompilation(doc, data.scenes, 'scenes');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'AI planning unavailable.';
      setStageState('scenes_planned', 'failed', undefined, msg);
      onNotify(`${msg} You can still click "Generate Animation" for local deterministic compilation.`, 'err');
    } finally {
      setIsAiPlanning(false);
    }
  };

  const hasFailedStage = stages.some((s) => s.state === 'failed');

  return (
    <div
      className="space-y-6"
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setIsDragging(false);
        const f = e.dataTransfer.files?.[0];
        if (f) void handleScriptFileUpload(f);
      }}
    >
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/[0.08] pb-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-100">
            Script & Audio Import
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Paste or drop narration (.txt, .md, .srt, .vtt), project files (.esn, .json), or audio. Source wording is preserved verbatim and compiled into executable motion clips.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept=".txt,.md,.srt,.vtt,.json,.esn,.zip,.docx,.pdf"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleScriptFileUpload(f);
              e.target.value = '';
            }}
          />
          <button
            onClick={() => fileInputRef.current?.click()}
            className="flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-200 bg-[#1B2230] border border-white/[0.1] rounded-md hover:bg-[#232C3D] cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            Import Script / .esn
          </button>
          <input
            ref={audioInputRef}
            type="file"
            accept="audio/*,video/mp4,video/webm,.wav,.mp3,.m4a,.aac,.ogg,.flac"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleAudioUpload(f);
              e.target.value = '';
            }}
          />
          <button
            onClick={() => audioInputRef.current?.click()}
            className="flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-200 bg-[#1B2230] border border-white/[0.1] rounded-md hover:bg-[#232C3D] cursor-pointer"
          >
            <Volume2 className="w-3.5 h-3.5" />
            Import Narration Audio
          </button>
        </div>
      </div>

      {/* Explicit Staged Pipeline Bar */}
      <div className="bg-[#151921] border border-white/[0.08] rounded-lg p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
          <div className="text-xs font-semibold text-slate-200">
            Script → Executable Animation Pipeline
          </div>
          {hasFailedStage && (
            <button
              onClick={handleGenerateAnimationLocal}
              className="flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium bg-rose-500/15 border border-rose-500/30 text-rose-200 rounded hover:bg-rose-500/25 cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" />
              Retry Failed Stage
            </button>
          )}
        </div>
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-2 text-[11px]">
          {stages.map((st, idx) => (
            <div
              key={st.id}
              className={`p-2 rounded border ${
                st.state === 'done'
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
                  : st.state === 'failed'
                  ? 'bg-rose-500/10 border-rose-500/30 text-rose-200'
                  : st.state === 'running'
                  ? 'bg-amber-500/10 border-amber-500/30 text-amber-200'
                  : 'bg-[#0E1116] border-white/[0.07] text-slate-400'
              }`}
            >
              <div className="flex items-center gap-1.5 font-medium">
                {st.state === 'done' ? (
                  <CheckCircle2 className="w-3 h-3 text-emerald-400 shrink-0" />
                ) : st.state === 'failed' ? (
                  <XCircle className="w-3 h-3 text-rose-400 shrink-0" />
                ) : (
                  <span className="font-mono text-[10px] opacity-70">{idx + 1}</span>
                )}
                <span className="truncate">{st.label}</span>
              </div>
              <div className="mt-0.5 text-[10px] font-mono tabular-nums opacity-80 truncate">
                {st.error || st.detail || (st.state === 'idle' ? 'Pending' : st.state)}
              </div>
            </div>
          ))}
        </div>
        {lastCompileSummary && (
          <div className="mt-2.5 text-[11px] text-emerald-300/90 flex items-center gap-2">
            <Clapperboard className="w-3.5 h-3.5 shrink-0" />
            <span>Compiled: {lastCompileSummary}</span>
          </div>
        )}
      </div>

      {isDragging && (
        <div className="p-4 border-2 border-dashed border-[#E5A93C] bg-[#E5A93C]/10 rounded-lg text-center text-xs font-medium text-[#E5A93C]">
          Drop .txt, .md, .srt, .vtt, .esn, .json, or audio file to import
        </div>
      )}

      {/* Paste & Language bar */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <div className="xl:col-span-5 bg-[#151921] border border-white/[0.08] rounded-lg p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-100">Source Script</h2>
            <div className="flex items-center gap-2">
              <span className="text-xs text-slate-400">
                Detected: <strong className="text-slate-200">{project.script.detectedLanguage.toUpperCase()}</strong>
              </span>
              <select
                value={project.script.languageOverride || 'auto'}
                onChange={(e) =>
                  onUpdateProject((p) => ({
                    ...p,
                    language: e.target.value === 'auto' ? p.script.detectedLanguage : (e.target.value as LanguageCode),
                    script: { ...p.script, languageOverride: e.target.value as LanguageCode },
                  }))
                }
                className="px-2 py-1 text-xs bg-[#0E1116] border border-white/[0.12] rounded text-slate-200"
              >
                {LANG_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <textarea
            value={rawPaste}
            onChange={(e) => setRawPaste(e.target.value)}
            rows={11}
            placeholder="Paste ordinary narration (Tagalog, English, Taglish, [emotion] tags, emoji) or dialogue..."
            className="w-full p-3 text-xs font-mono leading-relaxed bg-[#0E1116] border border-white/[0.08] rounded-md text-slate-200 outline-none focus:border-[#E5A93C]"
          />

          {/* Timing & Voice-Over Controls */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[11px] bg-[#0E1116] border border-white/[0.06] rounded p-2.5">
            <label className="flex flex-col gap-1">
              <span className="text-slate-400">Provisional Pace (words/sec)</span>
              <div className="flex items-center gap-2">
                <input
                  type="range"
                  min={1.4}
                  max={4.0}
                  step={0.1}
                  value={speakingRateWps}
                  onChange={(e) => setSpeakingRateWps(Number(e.target.value))}
                  className="flex-1 accent-[#E5A93C]"
                />
                <span className="font-mono tabular-nums text-slate-200 w-9 text-right">
                  {speakingRateWps.toFixed(1)}
                </span>
              </div>
            </label>
            <label className="flex items-center gap-2 text-slate-300 cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={lipSyncVoiceOver}
                onChange={(e) => setLipSyncVoiceOver(e.target.checked)}
                className="accent-[#E5A93C]"
              />
              <span>Lip-sync voice-over lines (default off)</span>
            </label>
          </div>

          {parseErrors.length > 0 && (
            <div className="p-3 rounded-md bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300 space-y-1">
              {parseErrors.map((err, i) => (
                <div key={i} className="flex items-start gap-2">
                  <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                  <span>{err}</span>
                </div>
              ))}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              onClick={() => handleParseText(rawPaste, 'paste')}
              className="px-3.5 py-2 text-xs font-medium text-slate-100 bg-[#1B2230] border border-white/[0.12] rounded-md hover:bg-[#232C3D] cursor-pointer"
            >
              Analyze Script
            </button>
            <button
              onClick={handleGenerateAnimationLocal}
              className="flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#0E1116] bg-[#E5A93C] rounded-md hover:bg-[#F0B84D] cursor-pointer"
            >
              Generate Animation
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => handleParseText(rawPaste, 'srt')}
              className="px-2.5 py-2 text-xs font-medium text-slate-300 bg-[#1B2230] border border-white/[0.08] rounded-md hover:bg-[#232C3D] cursor-pointer"
            >
              SRT
            </button>
            <button
              onClick={() => handleParseText(rawPaste, 'vtt')}
              className="px-2.5 py-2 text-xs font-medium text-slate-300 bg-[#1B2230] border border-white/[0.08] rounded-md hover:bg-[#232C3D] cursor-pointer"
            >
              VTT
            </button>
          </div>
        </div>

        {/* Parsed lines segmentation review */}
        <div className="xl:col-span-7 bg-[#151921] border border-white/[0.08] rounded-lg p-4 flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-white/[0.08]">
            <div>
              <h2 className="text-sm font-semibold text-slate-100">Parsed Segmentation Review</h2>
              <p className="text-xs text-slate-400">
                {project.script.lines.length} lines · {project.script.beats.length} detected beats ·{' '}
                {project.script.timingIsProvisional ? 'Provisional estimates' : 'Timed from audio/SRT'} · No words rewritten
              </p>
            </div>
            <div className="flex items-center gap-2">
              {geminiConfigured && (
                <button
                  disabled={isAiPlanning || project.script.lines.length === 0}
                  onClick={handleGenerateScenesAI}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-100 bg-[#1B2230] border border-white/[0.12] rounded-md hover:border-[#E5A93C] disabled:opacity-50 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#E5A93C]" />
                  {isAiPlanning ? 'Planning...' : 'AI Plan & Animate'}
                </button>
              )}
              <button
                onClick={handleGenerateAnimationLocal}
                className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-[#0E1116] bg-[#E5A93C] rounded-md hover:bg-[#F0B84D] cursor-pointer"
              >
                Compile Timeline
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="mt-3 max-h-[340px] overflow-y-auto divide-y divide-white/[0.06]">
            {project.script.lines.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-500">
                No parsed lines yet. Paste text or drop a script file on the left.
              </div>
            ) : (
              project.script.lines.map((line) => (
                <div key={line.id} className="py-2.5 flex items-start gap-3 text-xs">
                  <span className="font-mono tabular-nums text-slate-500 w-7 shrink-0 pt-0.5">
                    L{line.lineNumber}
                  </span>
                  <select
                    value={line.kind}
                    onChange={(e) => handleUpdateLineKind(line.id, e.target.value as ScriptLineKind)}
                    className="px-2 py-0.5 bg-[#0E1116] border border-white/[0.1] rounded text-slate-300 shrink-0"
                  >
                    <option value="dialogue">dialogue</option>
                    <option value="narration">narration</option>
                    <option value="direction">direction</option>
                    <option value="heading">heading</option>
                    <option value="sound_cue">sound_cue</option>
                    <option value="note">note</option>
                  </select>
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-[11px]">
                      {line.speaker && (
                        <span className="text-[#E5A93C] font-medium">{line.speaker}</span>
                      )}
                      {line.kind === 'narration' && (
                        <span className="text-slate-500">VO · {lipSyncVoiceOver ? 'lip-sync on' : 'no lip-sync'}</span>
                      )}
                      {line.inlineTags && line.inlineTags.length > 0 && (
                        <span className="text-sky-300/90 font-mono text-[10px]">
                          [{line.inlineTags.join(', ')}]
                        </span>
                      )}
                      {line.ambiguous && (
                        <span className="text-amber-400 flex items-center gap-1 text-[10px]">
                          <AlertTriangle className="w-3 h-3" />
                          Review
                        </span>
                      )}
                    </div>
                    <input
                      value={line.kind === 'dialogue' || line.kind === 'narration' ? line.spokenText : line.rawText}
                      onChange={(e) =>
                        handleUpdateLineField(
                          line.id,
                          line.kind === 'dialogue' || line.kind === 'narration'
                            ? { spokenText: e.target.value }
                            : { rawText: e.target.value }
                        )
                      }
                      className="w-full bg-transparent text-slate-200 outline-none focus:bg-[#0E1116] px-1 rounded"
                    />
                    {(line.startTime !== undefined || line.endTime !== undefined) && (
                      <div className="font-mono text-[11px] tabular-nums text-slate-500">
                        {line.startTime?.toFixed(2)}s → {line.endTime?.toFixed(2)}s
                      </div>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="mt-3 pt-3 border-t border-white/[0.08] flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={project.script.transcriptConfirmed}
                onChange={(e) =>
                  onUpdateProject((p) => ({
                    ...p,
                    script: { ...p.script, transcriptConfirmed: e.target.checked },
                  }))
                }
                className="accent-[#E5A93C]"
              />
              <span>I have reviewed and confirmed the transcript wording</span>
            </label>
            {project.script.transcriptConfirmed && (
              <span className="flex items-center gap-1 text-emerald-400">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Confirmed
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Audio Narration Tracks & Waveform */}
      <div className="bg-[#151921] border border-white/[0.08] rounded-lg p-4">
        <div className="flex items-center justify-between mb-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-100">Narration Audio Tracks</h2>
            <p className="text-xs text-slate-400">
              Real audio duration scales scene timing when uploaded. No transcripts or timestamps are ever fabricated.
            </p>
          </div>
          <span className="text-xs font-mono tabular-nums text-slate-400">
            {project.audioTracks.length} track(s)
          </span>
        </div>

        <audio ref={audioElRef} onEnded={() => setPlayingAudioId(null)} className="hidden" />

        {project.audioTracks.length === 0 ? (
          <div className="py-6 text-center text-xs text-slate-500 border border-dashed border-white/[0.1] rounded-md">
            No narration audio imported yet. Upload or drop WAV, MP3, M4A, AAC, OGG, FLAC, MP4, or WebM to inspect waveform & duration.
          </div>
        ) : (
          <div className="space-y-3">
            {project.audioTracks.map((aud) => (
              <div key={aud.id} className="p-3 bg-[#0E1116] border border-white/[0.06] rounded-md space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-3">
                    <button
                      onClick={() => {
                        if (!aud.objectUrl || !audioElRef.current) return;
                        if (playingAudioId === aud.id) {
                          audioElRef.current.pause();
                          setPlayingAudioId(null);
                        } else {
                          audioElRef.current.src = aud.objectUrl;
                          void audioElRef.current.play();
                          setPlayingAudioId(aud.id);
                        }
                      }}
                      className="p-2 bg-[#1B2230] hover:bg-[#232C3D] rounded text-slate-200 cursor-pointer"
                    >
                      {playingAudioId === aud.id ? (
                        <Square className="w-3.5 h-3.5" />
                      ) : (
                        <Play className="w-3.5 h-3.5" />
                      )}
                    </button>
                    <div>
                      <div className="text-xs font-medium text-slate-100">{aud.fileName}</div>
                      <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                        {aud.durationSec > 0 ? `${aud.durationSec.toFixed(2)}s` : 'Duration unknown'}
                        {aud.sampleRate ? ` · ${aud.sampleRate} Hz` : ''} · {formatBytes(aud.byteSize)} · {aud.storageLocation.toUpperCase()}
                      </div>
                    </div>
                  </div>
                </div>
                {aud.waveformPeaks.length > 0 && (
                  <div className="h-12 flex items-center gap-[2px] px-1">
                    {aud.waveformPeaks.map((peak, i) => (
                      <div
                        key={i}
                        className="flex-1 bg-[#E5A93C]/70 rounded-xs"
                        style={{ height: `${Math.max(8, Math.round(peak * 100))}%` }}
                      />
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
