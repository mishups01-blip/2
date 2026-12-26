import express from 'express';
import path from 'path';
import fs from 'fs';
import os from 'os';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { GoogleGenAI } from '@google/genai';

dotenv.config();

const execFileAsync = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

// Shared server-side Gemini client
function getGeminiClient(): GoogleGenAI {
  if (!process.env.GEMINI_API_KEY) {
    throw new Error('Gemini API key is not configured in server secrets.');
  }
  return new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

interface CapabilitiesCache {
  ffmpegAvailable: boolean;
  ffprobeAvailable: boolean;
  h264Encoder: string | null;
  aacEncoder: boolean;
  geminiConfigured: boolean;
  nodeVersion: string;
}

let cachedCaps: CapabilitiesCache | null = null;

async function probeCapabilities(): Promise<CapabilitiesCache> {
  if (cachedCaps) {
    return { ...cachedCaps, geminiConfigured: Boolean(process.env.GEMINI_API_KEY) };
  }
  let ffmpegAvailable = false;
  let ffprobeAvailable = false;
  let h264Encoder: string | null = null;
  let aacEncoder = false;

  try {
    await execFileAsync('ffmpeg', ['-version'], { timeout: 5000 });
    ffmpegAvailable = true;
    const { stdout } = await execFileAsync('ffmpeg', ['-hide_banner', '-encoders'], {
      timeout: 5000,
    });
    if (/\blibx264\b/.test(stdout)) h264Encoder = 'libx264';
    else if (/\blibopenh264\b/.test(stdout)) h264Encoder = 'libopenh264';
    else if (/\bmpeg4\b/.test(stdout)) h264Encoder = 'mpeg4';
    aacEncoder = /\baac\b/.test(stdout);
  } catch {
    ffmpegAvailable = false;
  }

  try {
    await execFileAsync('ffprobe', ['-version'], { timeout: 5000 });
    ffprobeAvailable = true;
  } catch {
    ffprobeAvailable = false;
  }

  cachedCaps = {
    ffmpegAvailable,
    ffprobeAvailable,
    h264Encoder,
    aacEncoder,
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
    nodeVersion: process.version,
  };
  return cachedCaps;
}

async function probeMediaFile(filePath: string) {
  try {
    const { stdout } = await execFileAsync(
      'ffprobe',
      [
        '-v',
        'error',
        '-print_format',
        'json',
        '-show_format',
        '-show_streams',
        filePath,
      ],
      { timeout: 10000 }
    );
    return JSON.parse(stdout) as {
      format?: { format_name?: string; duration?: string; size?: string };
      streams?: Array<{
        codec_type?: string;
        codec_name?: string;
        width?: number;
        height?: number;
        r_frame_rate?: string;
        sample_rate?: string;
        channels?: number;
        duration?: string;
      }>;
    };
  } catch {
    return null;
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '150mb' }));

  app.get('/api/capabilities', async (_req, res) => {
    try {
      const caps = await probeCapabilities();
      res.json(caps);
    } catch (err) {
      res.status(500).json({ error: String(err) });
    }
  });

  // Optional Gemini-assisted scene breakdown (preserves exact source script wording)
  app.post('/api/ai/plan-scenes', async (req, res) => {
    try {
      const { lines, language, castNames } = req.body as {
        lines?: Array<{ id: string; lineNumber: number; spokenText: string; kind: string; speaker?: string }>;
        language?: string;
        castNames?: string[];
      };

      if (!Array.isArray(lines) || lines.length === 0) {
        return res.status(400).json({ error: 'Provide at least one parsed script line.' });
      }

      const ai = getGeminiClient();
      const formattedLines = lines
        .slice(0, 120)
        .map(
          (l) =>
            `[${l.id}] L${l.lineNumber} (${l.kind}${l.speaker ? ` · ${l.speaker}` : ''}): ${l.spokenText}`
        )
        .join('\n');

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        store: false,
        system_instruction:
          'You are an animation story-beat and scene planner for EKALAL Scene Notation Studio. ' +
          'Divide the provided script lines into faithful visual scenes without inventing new plot points, ' +
          'without rewriting or translating any narration, and keeping line order intact. ' +
          'Suggest camera framing, emotional beat, concise action/reaction notes, and character presence from the given cast. ' +
          'Use only valid line IDs from the input.',
        input:
          `Language: ${language || 'auto'}\n` +
          `Available Cast: ${(castNames || []).join(', ') || 'None'}\n\n` +
          `Script Lines:\n${formattedLines}`,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              scenes: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    title: { type: 'string' },
                    purpose: { type: 'string' },
                    emotionalBeat: { type: 'string' },
                    lineIds: { type: 'array', items: { type: 'string' } },
                    characters: { type: 'array', items: { type: 'string' } },
                    actionSummary: { type: 'string' },
                    reactionSummary: { type: 'string' },
                    cameraPresetId: {
                      type: 'string',
                      enum: [
                        'wide',
                        'two_shot',
                        'medium',
                        'close_up',
                        'push_in',
                        'pull_out',
                        'pan_left',
                        'pan_right',
                        'tilt_up',
                        'track',
                        'profile',
                        'low_angle',
                        'high_angle',
                        'over_shoulder',
                        'pov',
                      ],
                    },
                    estimatedDurationSec: { type: 'number' },
                    confidence: { type: 'number' },
                    suggestedProps: { type: 'array', items: { type: 'string' } },
                  },
                  required: [
                    'title',
                    'purpose',
                    'emotionalBeat',
                    'lineIds',
                    'characters',
                    'actionSummary',
                    'reactionSummary',
                    'cameraPresetId',
                    'estimatedDurationSec',
                    'confidence',
                  ],
                },
              },
            },
            required: ['scenes'],
          },
        },
      });

      const raw = interaction.output_text?.trim();
      if (!raw) {
        return res.status(502).json({ error: 'Gemini returned an empty response.' });
      }
      const parsed = JSON.parse(raw);
      return res.json(parsed);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return res.status(500).json({ error: `AI scene planning failed: ${msg}` });
    }
  });

  // Optional Gemini motion reference observation (never claims model training)
  app.post('/api/ai/analyze-reference', async (req, res) => {
    try {
      const { imageBase64, mimeType, notes, clipDurationSec } = req.body as {
        imageBase64?: string;
        mimeType?: string;
        notes?: string;
        clipDurationSec?: number;
      };
      if (!imageBase64 && !notes) {
        return res.status(400).json({ error: 'Provide a reference frame image or timing notes.' });
      }

      const ai = getGeminiClient();
      const inputBlocks: Array<
        { type: 'image'; mime_type: string; data: string } | { type: 'text'; text: string }
      > = [];

      if (imageBase64) {
        const cleanData = imageBase64.replace(/^data:[^;]+;base64,/, '');
        inputBlocks.push({
          type: 'image',
          mime_type: mimeType || 'image/png',
          data: cleanData,
        });
      }
      inputBlocks.push({
        type: 'text',
        text:
          `Analyze this animation motion reference for reusable calibration profile settings ` +
          `(timing, easing, spacing, acting intensity, suggested markers). ` +
          `Do NOT claim to train any model. ` +
          `Clip duration: ${clipDurationSec ?? 'unknown'}s. Creator notes: ${notes || 'none'}.`,
      });

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        store: false,
        system_instruction:
          'You are an animation director analyzing a motion reference frame and notes. ' +
          'Return structured calibration observations (timingStyle, defaultEasing, spacingRatio, actingIntensity, summary, suggestedMarkers). ' +
          'Always frame results as editable calibration suggestions, never model fine-tuning.',
        input: inputBlocks,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              summary: { type: 'string' },
              timingStyle: {
                type: 'string',
                enum: ['snappy', 'balanced', 'deliberate', 'bouncy'],
              },
              defaultEasing: {
                type: 'string',
                enum: ['linear', 'easeIn', 'easeOut', 'easeInOut', 'easeOutCubic', 'backOut', 'bounceOut'],
              },
              spacingRatio: { type: 'number' },
              actingIntensity: { type: 'number' },
              suggestedMarkers: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    timeSec: { type: 'number' },
                    kind: {
                      type: 'string',
                      enum: ['pose', 'action_start', 'contact', 'follow_through', 'settle', 'camera_cut'],
                    },
                    label: { type: 'string' },
                    note: { type: 'string' },
                  },
                  required: ['timeSec', 'kind', 'label', 'note'],
                },
              },
            },
            required: ['summary', 'timingStyle', 'defaultEasing', 'spacingRatio', 'actingIntensity', 'suggestedMarkers'],
          },
        },
      });

      const raw = interaction.output_text?.trim();
      if (!raw) {
        return res.status(502).json({ error: 'Gemini returned an empty response.' });
      }
      return res.json(JSON.parse(raw));
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return res.status(500).json({ error: `AI reference analysis failed: ${msg}` });
    }
  });

  // Genuine server-side FFmpeg H.264/AAC MP4 encoder + ffprobe validator
  app.post('/api/export/mp4', async (req, res) => {
    const caps = await probeCapabilities();
    if (!caps.ffmpegAvailable || !caps.h264Encoder) {
      return res.status(501).json({
        error: 'Server-side ffmpeg with an H.264 encoder is unavailable on this host.',
      });
    }

    const {
      frames,
      fps,
      width,
      height,
      pixelArtMode,
      audioBase64,
      audioExt,
      fileName,
      webmBase64,
    } = req.body as {
      frames?: string[];
      fps?: number;
      width?: number;
      height?: number;
      pixelArtMode?: boolean;
      audioBase64?: string;
      audioExt?: string;
      fileName?: string;
      webmBase64?: string;
    };

    const safeFps = Math.max(1, Math.min(60, Math.round(Number(fps) || 24)));
    const safeWidth = Math.max(160, Math.min(3840, Math.round((Number(width) || 960) / 2) * 2));
    const safeHeight = Math.max(90, Math.min(2160, Math.round((Number(height) || 540) / 2) * 2));
    const safeName = String(fileName || 'esn-export.mp4')
      .replace(/[^a-zA-Z0-9._-]/g, '_')
      .replace(/\.mp4$/i, '') + '.mp4';

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'esn-mp4-'));
    const outPath = path.join(tmpDir, safeName);

    try {
      let audioPath: string | null = null;
      if (audioBase64) {
        const cleanExt = String(audioExt || 'wav').replace(/[^a-z0-9]/gi, '').toLowerCase() || 'wav';
        audioPath = path.join(tmpDir, `audio.${cleanExt}`);
        const cleanAudio = audioBase64.replace(/^data:[^;]+;base64,/, '');
        fs.writeFileSync(audioPath, Buffer.from(cleanAudio, 'base64'));
      }

      const args: string[] = ['-y', '-hide_banner'];
      const scaleFilter = pixelArtMode
        ? `scale=${safeWidth}:${safeHeight}:flags=neighbor`
        : `scale=${safeWidth}:${safeHeight}`;

      if (Array.isArray(frames) && frames.length > 0) {
        if (frames.length > 2400) {
          return res.status(400).json({ error: 'Frame count exceeds server cap (2400 frames per part).' });
        }
        for (let i = 0; i < frames.length; i++) {
          const dataUrl = frames[i];
          const isJpeg = dataUrl.startsWith('data:image/jpeg');
          const clean = dataUrl.replace(/^data:image\/[^;]+;base64,/, '');
          const ext = isJpeg ? 'jpg' : 'png';
          fs.writeFileSync(
            path.join(tmpDir, `frame_${String(i).padStart(5, '0')}.${ext}`),
            Buffer.from(clean, 'base64')
          );
        }
        const firstIsJpeg = frames[0].startsWith('data:image/jpeg');
        args.push(
          '-framerate',
          String(safeFps),
          '-i',
          path.join(tmpDir, `frame_%05d.${firstIsJpeg ? 'jpg' : 'png'}`)
        );
      } else if (webmBase64) {
        const inWebm = path.join(tmpDir, 'input.webm');
        const clean = webmBase64.replace(/^data:[^;]+;base64,/, '');
        fs.writeFileSync(inWebm, Buffer.from(clean, 'base64'));
        args.push('-i', inWebm);
      } else {
        return res.status(400).json({ error: 'No frames or WebM input supplied for MP4 encoding.' });
      }

      if (audioPath && caps.aacEncoder) {
        args.push('-i', audioPath);
      }

      let audioDurationSec = 0;
      let audioSyncNote: string | undefined;
      let videoDurationSec = 0;
      if (Array.isArray(frames) && frames.length > 0) {
        videoDurationSec = frames.length / safeFps;
      }
      if (audioPath && caps.ffprobeAvailable) {
        const audioProbe = await probeMediaFile(audioPath);
        audioDurationSec = audioProbe?.format?.duration ? Number(audioProbe.format.duration) : 0;
      }

      let finalScaleFilter = scaleFilter;
      if (audioPath && caps.aacEncoder && audioDurationSec > 0 && videoDurationSec > 0) {
        const diff = audioDurationSec - videoDurationSec;
        if (diff > 0.15) {
          // Hold last frame up to +15s so full narration audio is NEVER silently cut off
          const padSec = Math.min(15, diff);
          finalScaleFilter = `${scaleFilter},tpad=stop_mode=clone:stop_duration=${padSec.toFixed(2)}`;
          audioSyncNote =
            diff > 15
              ? `Narration audio (${audioDurationSec.toFixed(2)}s) exceeds video (${videoDurationSec.toFixed(2)}s); padded +15.0s.`
              : `Extended final frame by +${padSec.toFixed(2)}s to preserve full narration audio (${audioDurationSec.toFixed(2)}s).`;
        } else if (diff < -0.25) {
          audioSyncNote = `Video (${videoDurationSec.toFixed(2)}s) is longer than audio (${audioDurationSec.toFixed(2)}s); audio plays from 0.00s.`;
        } else {
          audioSyncNote = `Audio and video durations match closely (Δ ${Math.abs(diff).toFixed(2)}s).`;
        }
      }

      args.push(
        '-vf',
        finalScaleFilter,
        '-c:v',
        caps.h264Encoder,
        '-pix_fmt',
        'yuv420p',
        '-movflags',
        '+faststart',
        '-r',
        String(safeFps)
      );

      if (caps.h264Encoder === 'libx264') {
        args.push('-preset', 'veryfast', '-crf', '18');
      }

      if (audioPath && caps.aacEncoder) {
        args.push('-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2');
        // Keep full padded video & narration audio instead of silently truncating with -shortest
      } else {
        args.push('-an');
      }

      args.push(outPath);

      await execFileAsync('ffmpeg', args, { timeout: 120000, maxBuffer: 10 * 1024 * 1024 });

      const stats = fs.statSync(outPath);
      const probe = caps.ffprobeAvailable ? await probeMediaFile(outPath) : null;
      const videoStream = probe?.streams?.find((s) => s.codec_type === 'video');
      const audioStream = probe?.streams?.find((s) => s.codec_type === 'audio');

      const report = {
        ok: true,
        container: probe?.format?.format_name || 'mp4',
        codec: videoStream?.codec_name || caps.h264Encoder,
        audioCodec: audioStream?.codec_name || undefined,
        sampleRate: audioStream?.sample_rate ? Number(audioStream.sample_rate) : undefined,
        channels: audioStream?.channels || undefined,
        audioSyncNote,
        width: videoStream?.width || safeWidth,
        height: videoStream?.height || safeHeight,
        fps: safeFps,
        durationSec: probe?.format?.duration ? Number(probe.format.duration) : 0,
        hasAudio: Boolean(audioStream),
        byteSize: stats.size,
        fileName: safeName,
        encoderPath: 'server_ffmpeg',
      };

      const fileBuf = fs.readFileSync(outPath);
      res.setHeader('Content-Type', 'video/mp4');
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
      res.setHeader('X-ESN-Export-Report', JSON.stringify(report));
      return res.send(fileBuf);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return res.status(500).json({ error: `FFmpeg MP4 encoding failed: ${msg}` });
    } finally {
      try {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      } catch {
        // Ignore cleanup failure
      }
    }
  });

  // Serve Vite middleware in development, static dist in production
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ESN Studio server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start ESN Studio server:', err);
  process.exit(1);
});
