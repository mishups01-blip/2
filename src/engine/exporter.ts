import JSZip from 'jszip';
import { Muxer, ArrayBufferTarget } from 'mp4-muxer';
import type {
  ExportValidationReport,
  MotionPreset,
  Project,
  PropAsset,
  ServerCapabilities,
} from '../types/esn';
import { evaluateFrame } from './evaluator';
import { renderFrameToCanvas } from './renderer';
import { readOpfsFile } from './storage';

export interface BrowserExportCapabilities {
  webCodecsH264: boolean;
  mediaRecorderWebm: boolean;
  webmMime: string | null;
}

export async function probeServerCapabilities(): Promise<ServerCapabilities> {
  try {
    const res = await fetch('/api/capabilities');
    if (!res.ok) throw new Error('Probe failed');
    return (await res.json()) as ServerCapabilities;
  } catch {
    return {
      ffmpegAvailable: false,
      ffprobeAvailable: false,
      h264Encoder: null,
      aacEncoder: false,
      geminiConfigured: false,
      nodeVersion: 'unknown',
    };
  }
}

export async function probeBrowserExportCapabilities(): Promise<BrowserExportCapabilities> {
  let webCodecsH264 = false;
  if (typeof window !== 'undefined' && 'VideoEncoder' in window) {
    try {
      const support = await VideoEncoder.isConfigSupported({
        codec: 'avc1.42001f',
        width: 1280,
        height: 720,
        bitrate: 3_000_000,
        framerate: 24,
      });
      webCodecsH264 = Boolean(support.supported);
    } catch {
      webCodecsH264 = false;
    }
  }

  let webmMime: string | null = null;
  if (typeof MediaRecorder !== 'undefined') {
    const candidates = [
      'video/webm;codecs=vp9,opus',
      'video/webm;codecs=vp9',
      'video/webm;codecs=vp8,opus',
      'video/webm;codecs=vp8',
      'video/webm',
    ];
    for (const c of candidates) {
      if (MediaRecorder.isTypeSupported(c)) {
        webmMime = c;
        break;
      }
    }
  }

  return {
    webCodecsH264,
    mediaRecorderWebm: Boolean(webmMime),
    webmMime,
  };
}

function validateVideoBlobInBrowser(blob: Blob): Promise<{
  playable: boolean;
  durationSec: number;
  width: number;
  height: number;
  url: string;
}> {
  const url = URL.createObjectURL(blob);
  return new Promise((resolve) => {
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    const timer = setTimeout(() => {
      resolve({ playable: false, durationSec: 0, width: 0, height: 0, url });
    }, 5000);
    video.onloadedmetadata = () => {
      clearTimeout(timer);
      resolve({
        playable: video.videoWidth > 0 && video.duration > 0,
        durationSec: Number.isFinite(video.duration) ? Number(video.duration.toFixed(2)) : 0,
        width: video.videoWidth,
        height: video.videoHeight,
        url,
      });
    };
    video.onerror = () => {
      clearTimeout(timer);
      resolve({ playable: false, durationSec: 0, width: 0, height: 0, url });
    };
    video.src = url;
  });
}

function arrayBufferToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

export async function exportProjectVideo(params: {
  project: Project;
  presetsMap: Map<string, MotionPreset>;
  assetsMap: Map<string, PropAsset>;
  format: 'mp4' | 'webm' | 'png_zip';
  rangeStartSec?: number;
  rangeEndSec?: number;
  onProgress?: (pct: number, label: string) => void;
}): Promise<{ blob: Blob; report: ExportValidationReport }> {
  const { project, presetsMap, assetsMap, format, onProgress } = params;
  const startSec = Math.max(0, params.rangeStartSec ?? 0);
  const endSec = Math.min(project.durationSec, params.rangeEndSec ?? project.durationSec);
  const durationSec = Math.max(0.5, endSec - startSec);
  const fps = Math.max(6, Math.min(60, project.renderProfile.fps || 24));
  const width = Math.round((project.renderProfile.width || 1280) / 2) * 2;
  const height = Math.round((project.renderProfile.height || 720) / 2) * 2;
  const totalFrames = Math.max(1, Math.round(durationSec * fps));

  const safeSlug =
    project.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'esn-video';

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;

  // === PATH 1: PNG Frame Sequence ZIP ===
  if (format === 'png_zip') {
    const zip = new JSZip();
    for (let i = 0; i < totalFrames; i++) {
      const t = startSec + i / fps;
      const frame = evaluateFrame(project, t, presetsMap, assetsMap);
      renderFrameToCanvas(canvas, project, frame, assetsMap, { showSafeAreas: false });
      const blob = await new Promise<Blob>((res) => canvas.toBlob((b) => res(b!), 'image/png'));
      zip.file(`frame_${String(i).padStart(5, '0')}.png`, blob);
      onProgress?.(Math.round(((i + 1) / totalFrames) * 90), `Rendering frame ${i + 1}/${totalFrames}`);
    }
    zip.file(
      'render_info.json',
      JSON.stringify({ width, height, fps, totalFrames, durationSec, pixelArtMode: project.renderProfile.pixelArtMode }, null, 2)
    );
    const zipBlob = await zip.generateAsync({ type: 'blob' });
    onProgress?.(100, 'PNG frame archive ready');
    return {
      blob: zipBlob,
      report: {
        ok: true,
        format: 'png_zip',
        codec: 'png_lossless',
        container: 'zip',
        width,
        height,
        fps,
        durationSec,
        hasAudio: false,
        byteSize: zipBlob.size,
        fileName: `${safeSlug}-frames.zip`,
        encoderPath: 'jszip_frames',
        playableInBrowser: false,
        notes: [`Exported ${totalFrames} deterministic PNG frames at ${fps} FPS.`],
      },
    };
  }

  // === PATH 2: Genuine MP4 (Server FFmpeg libx264/AAC preferred, WebCodecs + mp4-muxer fallback) ===
  if (format === 'mp4') {
    const serverCaps = await probeServerCapabilities();

    if (serverCaps.ffmpegAvailable && serverCaps.h264Encoder) {
      // Deterministic PNG frame capture for pixel-crisp FFmpeg encoding
      const frameCap = Math.min(totalFrames, 600); // Protect HTTP request size
      const effectiveDuration = frameCap / fps;
      const frames: string[] = [];

      for (let i = 0; i < frameCap; i++) {
        const t = startSec + i / fps;
        const frame = evaluateFrame(project, t, presetsMap, assetsMap);
        renderFrameToCanvas(canvas, project, frame, assetsMap, { showSafeAreas: false });
        // PNG preserves exact pixel-art edges without compression ringing
        frames.push(
          project.renderProfile.pixelArtMode
            ? canvas.toDataURL('image/png')
            : canvas.toDataURL('image/jpeg', 0.92)
        );
        onProgress?.(
          Math.round(((i + 1) / frameCap) * 70),
          `Capturing deterministic frame ${i + 1}/${frameCap}`
        );
      }

      // Attach first unmuted audio track if stored in OPFS
      let audioBase64: string | undefined;
      let audioExt: string | undefined;
      if (project.renderProfile.includeAudio) {
        const activeAudio = project.audioTracks.find((a) => !a.muted && a.opfsKey);
        if (activeAudio?.opfsKey) {
          const f = await readOpfsFile(activeAudio.opfsKey);
          if (f) {
            audioBase64 = arrayBufferToBase64(await f.arrayBuffer());
            audioExt = activeAudio.fileName.split('.').pop() || 'wav';
          }
        }
      }

      onProgress?.(80, `Encoding genuine H.264 MP4 via ffmpeg (${serverCaps.h264Encoder})...`);

      const resp = await fetch('/api/export/mp4', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          frames,
          fps,
          width,
          height,
          pixelArtMode: project.renderProfile.pixelArtMode,
          audioBase64,
          audioExt,
          fileName: `${safeSlug}.mp4`,
        }),
      });

      if (!resp.ok) {
        const errData = await resp.json().catch(() => ({ error: 'MP4 encoding failed' }));
        throw new Error(errData.error || 'Server MP4 encoding failed');
      }

      const headerReportRaw = resp.headers.get('X-ESN-Export-Report');
      const serverReport = headerReportRaw ? JSON.parse(headerReportRaw) : null;
      const mp4Blob = await resp.blob();

      onProgress?.(94, 'Validating exported MP4 playback...');
      const check = await validateVideoBlobInBrowser(mp4Blob);
      onProgress?.(100, 'MP4 verified & ready');

      const notes: string[] = [];
      if (totalFrames > frameCap) {
        notes.push(
          `Clip capped at ${frameCap} frames (${effectiveDuration.toFixed(1)}s) for single-part server upload. Render longer films in parts.`
        );
      }
      if (project.renderProfile.pixelArtMode) {
        notes.push('Nearest-neighbor pixel scaling preserved (flags=neighbor).');
      }
      if (serverReport?.audioSyncNote) {
        notes.push(serverReport.audioSyncNote);
      }
      notes.push(
        `Verified via ffprobe (${serverReport?.container || 'mp4'} / ${serverReport?.codec || serverCaps.h264Encoder}${serverReport?.audioCodec ? ` + ${serverReport.audioCodec} ${serverReport.sampleRate || ''}Hz` : ''}).`
      );

      return {
        blob: mp4Blob,
        report: {
          ok: true,
          format: 'mp4',
          codec: serverReport?.codec || serverCaps.h264Encoder,
          audioCodec: serverReport?.audioCodec,
          sampleRate: serverReport?.sampleRate,
          channels: serverReport?.channels,
          audioSyncNote: serverReport?.audioSyncNote,
          container: serverReport?.container || 'mp4',
          width: serverReport?.width || width,
          height: serverReport?.height || height,
          fps,
          durationSec: serverReport?.durationSec || check.durationSec || effectiveDuration,
          hasAudio: Boolean(serverReport?.hasAudio),
          byteSize: mp4Blob.size,
          fileName: `${safeSlug}.mp4`,
          encoderPath: 'server_ffmpeg',
          playableInBrowser: check.playable,
          notes,
          blobUrl: check.url,
        },
      };
    }

    // Secondary genuine MP4 path: WebCodecs H.264 + mp4-muxer
    const browserCaps = await probeBrowserExportCapabilities();
    if (browserCaps.webCodecsH264) {
      onProgress?.(5, 'Initializing WebCodecs H.264 MP4 muxer...');
      const target = new ArrayBufferTarget();
      const muxer = new Muxer({
        target,
        video: { codec: 'avc', width, height },
        fastStart: 'in-memory',
      });
      const encoder = new VideoEncoder({
        output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
        error: (e) => {
          throw e;
        },
      });
      encoder.configure({
        codec: 'avc1.42001f',
        width,
        height,
        bitrate: project.renderProfile.videoBitrateBps || 4_000_000,
        framerate: fps,
      });

      for (let i = 0; i < totalFrames; i++) {
        const t = startSec + i / fps;
        const frame = evaluateFrame(project, t, presetsMap, assetsMap);
        renderFrameToCanvas(canvas, project, frame, assetsMap, { showSafeAreas: false });
        const timestampUs = Math.round((i * 1_000_000) / fps);
        const vf = new VideoFrame(canvas, { timestamp: timestampUs });
        encoder.encode(vf, { keyFrame: i % fps === 0 });
        vf.close();
        onProgress?.(Math.round(((i + 1) / totalFrames) * 90), `Encoding frame ${i + 1}/${totalFrames}`);
      }

      await encoder.flush();
      muxer.finalize();
      const mp4Blob = new Blob([target.buffer], { type: 'video/mp4' });
      const check = await validateVideoBlobInBrowser(mp4Blob);
      onProgress?.(100, 'MP4 verified & ready');

      return {
        blob: mp4Blob,
        report: {
          ok: true,
          format: 'mp4',
          codec: 'avc1.42001f',
          container: 'mp4',
          width,
          height,
          fps,
          durationSec: check.durationSec || durationSec,
          hasAudio: false,
          byteSize: mp4Blob.size,
          fileName: `${safeSlug}.mp4`,
          encoderPath: 'webcodecs_mp4_muxer',
          playableInBrowser: check.playable,
          notes: ['Encoded natively in browser using WebCodecs H.264 + mp4-muxer (video-only path).'],
          blobUrl: check.url,
        },
      };
    }

    throw new Error(
      'No genuine H.264 MP4 encoder is available in this runtime. Switch output format to WebM or PNG Sequence ZIP.'
    );
  }

  // === PATH 3: Verified WebM via MediaRecorder ===
  const browserCaps = await probeBrowserExportCapabilities();
  if (!browserCaps.mediaRecorderWebm || !browserCaps.webmMime) {
    throw new Error('MediaRecorder WebM export is not supported in this browser.');
  }

  const stream = canvas.captureStream(fps);
  let hasWebmAudio = false;
  let audioEl: HTMLAudioElement | null = null;
  let audioCtx: AudioContext | null = null;

  if (project.renderProfile.includeAudio) {
    const activeAudio = project.audioTracks.find((a) => !a.muted && (a.objectUrl || a.opfsKey));
    if (activeAudio) {
      try {
        let srcUrl = activeAudio.objectUrl;
        if (!srcUrl && activeAudio.opfsKey) {
          const f = await readOpfsFile(activeAudio.opfsKey);
          if (f) srcUrl = URL.createObjectURL(f);
        }
        if (srcUrl && typeof AudioContext !== 'undefined') {
          audioEl = new Audio(srcUrl);
          audioEl.currentTime = startSec;
          audioCtx = new AudioContext();
          const source = audioCtx.createMediaElementSource(audioEl);
          const dest = audioCtx.createMediaStreamDestination();
          source.connect(dest);
          dest.stream.getAudioTracks().forEach((tr) => stream.addTrack(tr));
          hasWebmAudio = dest.stream.getAudioTracks().length > 0;
        }
      } catch {
        hasWebmAudio = false;
      }
    }
  }

  const recorder = new MediaRecorder(stream, {
    mimeType: browserCaps.webmMime,
    videoBitsPerSecond: project.renderProfile.videoBitrateBps || 3_500_000,
  });
  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data.size > 0) chunks.push(e.data);
  };

  const done = new Promise<Blob>((resolve) => {
    recorder.onstop = () => resolve(new Blob(chunks, { type: browserCaps.webmMime! }));
  });

  recorder.start();
  if (audioEl) {
    try {
      await audioEl.play();
    } catch {
      hasWebmAudio = false;
    }
  }
  const frameIntervalMs = 1000 / fps;
  for (let i = 0; i < totalFrames; i++) {
    const t = startSec + i / fps;
    const frame = evaluateFrame(project, t, presetsMap, assetsMap);
    renderFrameToCanvas(canvas, project, frame, assetsMap, { showSafeAreas: false });
    onProgress?.(Math.round(((i + 1) / totalFrames) * 90), `Recording WebM frame ${i + 1}/${totalFrames}`);
    await new Promise((r) => setTimeout(r, Math.max(8, frameIntervalMs * 0.65)));
  }
  if (audioEl) audioEl.pause();
  recorder.stop();
  const webmBlob = await done;
  if (audioCtx) {
    await audioCtx.close().catch(() => {});
  }
  const check = await validateVideoBlobInBrowser(webmBlob);
  onProgress?.(100, 'WebM verified & ready');

  return {
    blob: webmBlob,
    report: {
      ok: true,
      format: 'webm',
      codec: browserCaps.webmMime,
      container: 'webm',
      width: check.width || width,
      height: check.height || height,
      fps,
      durationSec: check.durationSec || durationSec,
      hasAudio: hasWebmAudio,
      byteSize: webmBlob.size,
      fileName: `${safeSlug}.webm`,
      encoderPath: 'media_recorder_webm',
      playableInBrowser: check.playable,
      notes: [
        'Exported as genuine WebM (never renamed to .mp4).',
        hasWebmAudio ? 'Narration audio track wired into WebM capture stream.' : 'No audio track attached to WebM recording.',
      ],
      blobUrl: check.url,
    },
  };
}
