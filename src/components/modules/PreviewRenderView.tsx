import { useEffect, useState } from 'react';
import { Download, Film, Play, Pause, CheckCircle2, AlertTriangle } from 'lucide-react';
import type {
  ExportValidationReport,
  MotionPreset,
  Project,
  PropAsset,
  ServerCapabilities,
} from '../../types/esn';
import {
  exportProjectVideo,
  probeBrowserExportCapabilities,
  type BrowserExportCapabilities,
} from '../../engine/exporter';
import { formatBytes, formatTimecode } from '../../engine/easing';
import { triggerBlobDownload } from '../../engine/storage';
import { StudioCanvas } from '../StudioCanvas';

interface PreviewRenderViewProps {
  project: Project;
  presetsMap: Map<string, MotionPreset>;
  assetsMap: Map<string, PropAsset>;
  serverCaps: ServerCapabilities | null;
  currentTime: number;
  isPlaying: boolean;
  onTogglePlay: () => void;
  onTimeChange: (t: number) => void;
  onUpdateProject: (updater: (p: Project) => Project) => void;
  onExportComplete: (report: ExportValidationReport) => void;
  onNotify: (msg: string, tone?: 'ok' | 'warn' | 'err') => void;
}

export function PreviewRenderView({
  project,
  presetsMap,
  assetsMap,
  serverCaps,
  currentTime,
  isPlaying,
  onTogglePlay,
  onTimeChange,
  onUpdateProject,
  onExportComplete,
  onNotify,
}: PreviewRenderViewProps) {
  const [browserCaps, setBrowserCaps] = useState<BrowserExportCapabilities | null>(null);
  const [isExporting, setIsExporting] = useState(false);
  const [progressPct, setProgressPct] = useState(0);
  const [progressLabel, setProgressLabel] = useState('');
  const [lastReport, setLastReport] = useState<ExportValidationReport | null>(null);
  const [lastBlob, setLastBlob] = useState<Blob | null>(null);
  const [rangeStart, setRangeStart] = useState<number>(0);
  const [rangeEnd, setRangeEnd] = useState<number>(Math.min(project.durationSec, 25.0));

  useEffect(() => {
    setRangeEnd((prev) => (prev > project.durationSec ? project.durationSec : prev));
  }, [project.durationSec]);

  useEffect(() => {
    void probeBrowserExportCapabilities().then(setBrowserCaps);
  }, []);

  const mp4Supported = Boolean(
    (serverCaps?.ffmpegAvailable && serverCaps?.h264Encoder) || browserCaps?.webCodecsH264
  );

  const handleRunExport = async () => {
    setIsExporting(true);
    setProgressPct(0);
    setProgressLabel('Preparing deterministic frame renderer...');
    try {
      const safeStart = Math.max(0, Math.min(project.durationSec - 0.5, rangeStart));
      const safeEnd = Math.min(project.durationSec, Math.max(safeStart + 0.5, rangeEnd));
      const { blob, report } = await exportProjectVideo({
        project,
        presetsMap,
        assetsMap,
        format: project.renderProfile.preferredFormat,
        rangeStartSec: safeStart,
        rangeEndSec: safeEnd,
        onProgress: (pct, label) => {
          setProgressPct(pct);
          setProgressLabel(label);
        },
      });
      setLastBlob(blob);
      setLastReport(report);
      onExportComplete(report);
      triggerBlobDownload(blob, report.fileName);
      onNotify(`Exported & validated ${report.fileName} (${report.codec}).`, 'ok');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Export failed.', 'err');
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/[0.08] pb-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-100">
            Preview & Verified Export
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Deterministic frame-by-frame rendering with honest codec detection, post-export validation, and crisp pixel-art scaling.
          </p>
        </div>
      </div>

      {/* Encoder Capability Matrix */}
      <div className="grid grid-cols-1 md:grid-cols-3 border border-white/[0.08] bg-[#151921] rounded-lg divide-y md:divide-y-0 md:divide-x divide-white/[0.08] text-xs">
        <div className="p-4">
          <div className="text-slate-400">Server FFmpeg (H.264 / AAC)</div>
          <div className="mt-1 text-sm font-semibold text-slate-100">
            {serverCaps?.ffmpegAvailable
              ? `Available (${serverCaps.h264Encoder})`
              : 'Unavailable on host'}
          </div>
          <div className="mt-0.5 text-slate-500">
            {serverCaps?.ffprobeAvailable ? 'ffprobe verification active' : 'No ffprobe binary'}
            {serverCaps?.aacEncoder ? ' · AAC audio ready' : ''}
          </div>
        </div>
        <div className="p-4">
          <div className="text-slate-400">Browser WebCodecs (avc1 MP4)</div>
          <div className="mt-1 text-sm font-semibold text-slate-100">
            {browserCaps?.webCodecsH264 ? 'Supported' : 'Not available here'}
          </div>
          <div className="mt-0.5 text-slate-500">Client-side mp4-muxer fallback path</div>
        </div>
        <div className="p-4">
          <div className="text-slate-400">Browser MediaRecorder (WebM)</div>
          <div className="mt-1 text-sm font-semibold text-slate-100">
            {browserCaps?.mediaRecorderWebm ? 'Supported' : 'Unsupported'}
          </div>
          <div className="mt-0.5 font-mono text-[11px] text-slate-500 truncate">
            {browserCaps?.webmMime || 'None'}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Live preview stage */}
        <div className="xl:col-span-7 bg-[#151921] border border-white/[0.08] rounded-lg p-4 space-y-3">
          <StudioCanvas
            project={project}
            presetsMap={presetsMap}
            assetsMap={assetsMap}
            currentTime={currentTime}
          />
          <div className="flex items-center gap-3">
            <button
              onClick={onTogglePlay}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#E5A93C] text-[#0E1116] rounded hover:bg-[#F0B84D] cursor-pointer"
            >
              {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              {isPlaying ? 'Pause' : 'Play'}
            </button>
            <input
              type="range"
              min={0}
              max={project.durationSec}
              step={0.04}
              value={currentTime}
              onChange={(e) => onTimeChange(Number(e.target.value))}
              className="flex-1 accent-[#E5A93C]"
            />
            <span className="font-mono text-xs tabular-nums text-slate-300">
              {formatTimecode(currentTime, project.renderProfile.fps)}
            </span>
          </div>
        </div>

        {/* Export settings */}
        <div className="xl:col-span-5 bg-[#151921] border border-white/[0.08] rounded-lg p-5 space-y-4">
          <h2 className="text-sm font-semibold text-slate-100">Render & Output Settings</h2>

          <div className="space-y-3 text-xs">
            <label className="block">
              <span className="text-slate-400 block mb-1">Container Format</span>
              <select
                value={project.renderProfile.preferredFormat}
                onChange={(e) =>
                  onUpdateProject((p) => ({
                    ...p,
                    renderProfile: {
                      ...p.renderProfile,
                      preferredFormat: e.target.value as Project['renderProfile']['preferredFormat'],
                    },
                  }))
                }
                className="w-full p-2 bg-[#0E1116] border border-white/[0.1] rounded text-slate-200"
              >
                <option value="mp4">MP4 (H.264 + AAC) {mp4Supported ? '— Available' : '— Unavailable'}</option>
                <option value="webm">WebM (VP9/VP8)</option>
                <option value="png_zip">PNG Frame Sequence (ZIP)</option>
              </select>
            </label>

            <div className="grid grid-cols-2 gap-3">
              <label>
                <span className="text-slate-400 block mb-1">Resolution</span>
                <select
                  value={`${project.renderProfile.width}x${project.renderProfile.height}`}
                  onChange={(e) => {
                    const [w, h] = e.target.value.split('x').map(Number);
                    onUpdateProject((p) => ({
                      ...p,
                      renderProfile: { ...p.renderProfile, width: w, height: h },
                    }));
                  }}
                  className="w-full p-2 bg-[#0E1116] border border-white/[0.1] rounded font-mono text-slate-200"
                >
                  <option value="960x540">960 × 540</option>
                  <option value="1280x720">1280 × 720 (HD)</option>
                  <option value="1920x1080">1920 × 1080 (FHD)</option>
                </select>
              </label>

              <label>
                <span className="text-slate-400 block mb-1">Frame Rate (FPS)</span>
                <select
                  value={project.renderProfile.fps}
                  onChange={(e) =>
                    onUpdateProject((p) => ({
                      ...p,
                      renderProfile: { ...p.renderProfile, fps: Number(e.target.value) },
                    }))
                  }
                  className="w-full p-2 bg-[#0E1116] border border-white/[0.1] rounded font-mono text-slate-200"
                >
                  <option value={12}>12 FPS</option>
                  <option value={24}>24 FPS</option>
                  <option value={30}>30 FPS</option>
                  <option value={60}>60 FPS</option>
                </select>
              </label>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label>
                <span className="text-slate-400 block mb-1">Range Start (s)</span>
                <input
                  type="number"
                  step={0.5}
                  min={0}
                  max={Math.max(0, project.durationSec - 0.5)}
                  value={rangeStart}
                  onChange={(e) => setRangeStart(Math.max(0, Math.min(project.durationSec - 0.5, Number(e.target.value) || 0)))}
                  className="w-full p-2 bg-[#0E1116] border border-white/[0.1] rounded font-mono tabular-nums text-slate-200"
                />
              </label>
              <label>
                <span className="text-slate-400 block mb-1">Range End (s)</span>
                <input
                  type="number"
                  step={0.5}
                  min={0.5}
                  max={project.durationSec}
                  value={rangeEnd}
                  onChange={(e) => setRangeEnd(Math.min(project.durationSec, Math.max(rangeStart + 0.5, Number(e.target.value) || 2)))}
                  className="w-full p-2 bg-[#0E1116] border border-white/[0.1] rounded font-mono tabular-nums text-slate-200"
                />
              </label>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="col-span-2">
                <span className="text-slate-400 block mb-1">Preview Quality</span>
                <select
                  value={project.renderProfile.previewQuality}
                  onChange={(e) =>
                    onUpdateProject((p) => ({
                      ...p,
                      renderProfile: {
                        ...p.renderProfile,
                        previewQuality: e.target.value as Project['renderProfile']['previewQuality'],
                      },
                    }))
                  }
                  className="w-full p-2 bg-[#0E1116] border border-white/[0.1] rounded text-slate-200"
                >
                  <option value="full">Full (100%)</option>
                  <option value="half">Half (70%)</option>
                  <option value="proxy">Proxy (50%)</option>
                </select>
              </label>
            </div>

            <div className="flex flex-wrap gap-4 pt-1 text-slate-300">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={project.renderProfile.pixelArtMode}
                  onChange={(e) =>
                    onUpdateProject((p) => ({
                      ...p,
                      renderProfile: { ...p.renderProfile, pixelArtMode: e.target.checked },
                    }))
                  }
                  className="accent-[#E5A93C]"
                />
                Pixel-Crisp Mode
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={project.renderProfile.includeCaptions}
                  onChange={(e) =>
                    onUpdateProject((p) => ({
                      ...p,
                      renderProfile: { ...p.renderProfile, includeCaptions: e.target.checked },
                    }))
                  }
                  className="accent-[#E5A93C]"
                />
                Burn Captions
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={project.renderProfile.includeAudio}
                  onChange={(e) =>
                    onUpdateProject((p) => ({
                      ...p,
                      renderProfile: { ...p.renderProfile, includeAudio: e.target.checked },
                    }))
                  }
                  className="accent-[#E5A93C]"
                />
                Include Audio
              </label>
            </div>
          </div>

          {isExporting && (
            <div className="space-y-1.5 pt-2">
              <div className="flex justify-between text-xs text-slate-300">
                <span>{progressLabel}</span>
                <span className="font-mono tabular-nums">{progressPct}%</span>
              </div>
              <div className="h-2 bg-[#0E1116] rounded overflow-hidden">
                <div
                  className="h-full bg-[#E5A93C] transition-all duration-150"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>
          )}

          <button
            disabled={isExporting}
            onClick={handleRunExport}
            className="w-full flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-[#0E1116] bg-[#E5A93C] rounded-md hover:bg-[#F0B84D] disabled:opacity-50 cursor-pointer"
          >
            <Film className="w-4 h-4" />
            {isExporting
              ? 'Rendering & Validating...'
              : `Render & Export ${project.renderProfile.preferredFormat.toUpperCase()}`}
          </button>

          {!mp4Supported && project.renderProfile.preferredFormat === 'mp4' && (
            <div className="p-2.5 rounded bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-300 flex items-start gap-2">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>
                MP4 encoding is unavailable here. Switch to WebM or PNG Sequence ZIP—ESN Studio never renames WebM files to .mp4.
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Post-Export Verification Card */}
      {lastReport && (
        <div className="bg-[#151921] border border-white/[0.08] rounded-lg p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-emerald-400">
              <CheckCircle2 className="w-4 h-4" />
              Verified Export Report — {lastReport.fileName}
            </div>
            {lastBlob && (
              <button
                onClick={() => triggerBlobDownload(lastBlob, lastReport.fileName)}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs bg-[#1B2230] border border-white/[0.1] rounded text-slate-200 hover:bg-[#232C3D] cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Download Again
              </button>
            )}
          </div>
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3 text-xs font-mono tabular-nums">
            <div><span className="text-slate-500 block">Container / Codec</span>{lastReport.container} / {lastReport.codec}</div>
            <div><span className="text-slate-500 block">Dimensions</span>{lastReport.width} × {lastReport.height}</div>
            <div><span className="text-slate-500 block">Duration / FPS</span>{lastReport.durationSec.toFixed(2)}s @ {lastReport.fps}fps</div>
            <div>
              <span className="text-slate-500 block">Audio Track</span>
              {lastReport.hasAudio
                ? `${lastReport.audioCodec || 'aac'}${lastReport.sampleRate ? ` · ${lastReport.sampleRate}Hz` : ''}${lastReport.channels ? ` · ${lastReport.channels}ch` : ''}`
                : 'Silent'}
            </div>
            <div><span className="text-slate-500 block">File Size</span>{formatBytes(lastReport.byteSize)}</div>
          </div>
          {lastReport.notes.length > 0 && (
            <div className="text-xs text-slate-400 space-y-0.5">
              {lastReport.notes.map((n, i) => (
                <div key={i}>· {n}</div>
              ))}
            </div>
          )}
          {lastReport.blobUrl && lastReport.playableInBrowser && (
            <video src={lastReport.blobUrl} controls className="w-full max-w-xl rounded border border-white/[0.1] bg-black" />
          )}
        </div>
      )}
    </div>
  );
}
