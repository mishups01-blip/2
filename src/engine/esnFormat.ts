import type { Project, ValidationIssue } from '../types/esn';
import {
  isNativeESNBlockSyntax,
  parseNativeESN,
  serializeProjectToNativeESN,
} from './esnNativeParser';
import { buildScriptDocument } from './scriptParser';

export const ESN_SCHEMA_VERSION = '1.0.0';

/**
 * Serializes canonical Project data into genuine native ESN block syntax (.esn).
 */
export function exportProjectToESN(project: Project): string {
  return serializeProjectToNativeESN(project);
}

/**
 * Serializes canonical Project data into clean JSON (.json) for interoperable project backups.
 */
export function exportProjectToJSON(project: Project): string {
  return JSON.stringify(
    {
      ...project,
      schemaVersion: project.schemaVersion || ESN_SCHEMA_VERSION,
      audioTracks: project.audioTracks.map((a) => ({
        ...a,
        objectUrl: undefined,
      })),
    },
    null,
    2
  );
}

/**
 * Legacy v1.0 JSON-wrapped ESN serializer kept for backwards-compatibility testing.
 */
export function exportProjectToLegacyEsnJson(project: Project): string {
  const assetIds = Array.from(
    new Set(
      project.scenes.flatMap((s) => [
        ...(s.environmentAssetId ? [s.environmentAssetId] : []),
        ...s.props.map((p) => p.assetId),
      ])
    )
  );
  const presetIds = Array.from(
    new Set(project.tracks.flatMap((t) => t.clips.map((c) => c.presetId)))
  );

  const esnPayload = {
    ESN_FORMAT: 'EKALAL_SCENE_NOTATION',
    SCHEMA_VERSION: ESN_SCHEMA_VERSION,
    PROJECT: {
      id: project.id,
      name: project.name,
      description: project.description,
      archived: project.archived,
      createdAt: project.createdAt,
      updatedAt: project.updatedAt,
    },
    METADATA: {
      language: project.language,
      visualProfile: project.visualProfile,
      logicalWidth: project.logicalWidth,
      logicalHeight: project.logicalHeight,
      durationSec: project.durationSec,
      activeReferenceProfileId: project.activeReferenceProfileId ?? null,
      unknownFields: project.unknownFields ?? {},
    },
    SCRIPT: project.script,
    CAST: project.cast,
    ASSET_REFERENCES: {
      assetIds,
      presetIds,
      audioTracks: project.audioTracks.map((a) => ({
        id: a.id,
        name: a.name,
        fileName: a.fileName,
        mimeType: a.mimeType,
        durationSec: a.durationSec,
        startTimeSec: a.startTimeSec,
        volume: a.volume,
        muted: a.muted,
        contentHash: a.contentHash,
        byteSize: a.byteSize,
        storageLocation: a.storageLocation,
        waveformPeaks: a.waveformPeaks,
      })),
    },
    SCENES: project.scenes,
    TRACKS: project.tracks,
    EVENTS: {
      interactionEvents: project.interactionEvents,
      cameraTrack: project.cameraTrack,
      captions: project.captions,
    },
    RENDER_PROFILE: project.renderProfile,
  };

  return `# EKALAL SCENE NOTATION (ESN v${ESN_SCHEMA_VERSION})\n# Generated from canonical project data — preserves verbatim script wording.\n${JSON.stringify(esnPayload, null, 2)}\n`;
}

export interface EsnParseResult {
  ok: boolean;
  project?: Project;
  issues: ValidationIssue[];
  migratedFrom?: string;
  sourceKind?: 'native_esn' | 'legacy_esn_json' | 'canonical_json';
}

function findLineNumber(rawText: string, needle: string): number | undefined {
  if (!needle) return undefined;
  const rows = rawText.split('\n');
  for (let i = 0; i < rows.length; i++) {
    if (rows[i].includes(needle)) return i + 1;
  }
  return undefined;
}

function validateRefs(
  project: Project,
  rawText: string,
  knownPresetIds: Set<string> | undefined,
  knownAssetIds: Set<string> | undefined,
  issues: ValidationIssue[]
) {
  if (knownPresetIds) {
    for (const track of project.tracks || []) {
      for (const clip of track.clips || []) {
        if (!knownPresetIds.has(clip.presetId)) {
          issues.push({
            id: `esn_missing_preset_${clip.id}`,
            severity: 'warning',
            module: 'motions',
            line: findLineNumber(rawText, `"${clip.presetId}"`),
            field: `TRACKS.${track.id}.clips.${clip.id}.presetId`,
            message: `Referenced motion preset "${clip.presetId}" is not in the active library.`,
            suggestion: 'Import the matching preset pack or remap this clip manually.',
          });
        }
      }
    }
  }
  if (knownAssetIds) {
    for (const scene of project.scenes || []) {
      for (const prop of scene.props || []) {
        if (!knownAssetIds.has(prop.assetId)) {
          issues.push({
            id: `esn_missing_asset_${prop.instanceId}`,
            severity: 'warning',
            module: 'assets',
            line: findLineNumber(rawText, `"${prop.assetId}"`),
            field: `SCENES.${scene.id}.props.${prop.instanceId}.assetId`,
            message: `Referenced prop asset "${prop.assetId}" is missing from the local catalog.`,
            suggestion: 'Import the asset pack or replace it in Props & Materials.',
          });
        }
      }
    }
  }
}

/**
 * Parses and strictly validates:
 * 1. Native .esn block syntax (PROJECT { ... }, SCENE { ... }, etc.) — NEVER passed to JSON.parse
 * 2. Legacy v1.0/0.9 # comment + JSON .esn files
 * 3. Canonical plain .json ESN Studio project files
 * Preserves unknown fields and never executes eval/new Function.
 */
export function parseAndValidateESN(
  rawText: string,
  knownPresetIds?: Set<string>,
  knownAssetIds?: Set<string>
): EsnParseResult {
  const issues: ValidationIssue[] = [];
  const trimmed = rawText.trim();

  if (!trimmed) {
    return {
      ok: false,
      issues: [
        {
          id: 'esn_empty',
          severity: 'error',
          module: 'script',
          line: 1,
          column: 1,
          field: 'root',
          message: 'Project file is empty.',
          suggestion: 'Provide a valid .esn or .json project file.',
        },
      ],
    };
  }

  // PATH 1: Native ESN block syntax (never sent to JSON.parse!)
  if (isNativeESNBlockSyntax(rawText)) {
    const nativeRes = parseNativeESN(rawText);
    if (!nativeRes.ok || !nativeRes.project) {
      return { ok: false, issues: nativeRes.issues, sourceKind: 'native_esn' };
    }
    const mergedIssues = [...nativeRes.issues];
    validateRefs(nativeRes.project, rawText, knownPresetIds, knownAssetIds, mergedIssues);
    return {
      ok: true,
      project: nativeRes.project,
      issues: mergedIssues,
      sourceKind: 'native_esn',
    };
  }

  // Strip optional leading # comment lines while tracking line offset
  const lines = rawText.split('\n');
  let offset = 0;
  const jsonLines: string[] = [];
  let inHeader = true;
  for (const l of lines) {
    if (inHeader && (l.trim().startsWith('#') || l.trim() === '')) {
      offset++;
      continue;
    }
    inHeader = false;
    jsonLines.push(l);
  }

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(jsonLines.join('\n'));
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const posMatch = msg.match(/position\s+(\d+)/i);
    let line = offset + 1;
    let column = 1;
    if (posMatch) {
      const idx = Number(posMatch[1]);
      const before = jsonLines.join('\n').slice(0, idx).split('\n');
      line = offset + before.length;
      column = (before[before.length - 1]?.length || 0) + 1;
    }
    return {
      ok: false,
      issues: [
        {
          id: 'esn_json_syntax',
          severity: 'error',
          module: 'script',
          line,
          column,
          field: 'syntax',
          message: `Malformed JSON syntax at line ${line}, col ${column}: ${msg}`,
          suggestion: 'Check commas, quotes, and closing braces near the reported line.',
        },
      ],
    };
  }

  // PATH 2: Plain canonical ESN Studio Project .json file (no ESN_FORMAT wrapper)
  if (
    parsed.ESN_FORMAT !== 'EKALAL_SCENE_NOTATION' &&
    typeof parsed.id === 'string' &&
    typeof parsed.name === 'string' &&
    (parsed.script !== undefined || Array.isArray(parsed.scenes) || Array.isArray(parsed.cast))
  ) {
    const now = new Date().toISOString();
    const rawScript = parsed.script as Partial<Project['script']> | undefined;
    const normalizedScript: Project['script'] =
      rawScript && Array.isArray(rawScript.lines)
        ? {
            id: String(rawScript.id || `script_${Date.now()}`),
            title: String(rawScript.title || parsed.name),
            sourceFileName: rawScript.sourceFileName,
            sourceFormat: rawScript.sourceFormat || 'json',
            detectedLanguage: rawScript.detectedLanguage || 'auto',
            languageOverride: rawScript.languageOverride,
            rawSource: String(rawScript.rawSource || ''),
            lines: rawScript.lines,
            beats: Array.isArray(rawScript.beats) ? rawScript.beats : [],
            audioAssetId: rawScript.audioAssetId,
            audioDurationSec: rawScript.audioDurationSec,
            speakingRateWps: rawScript.speakingRateWps,
            timingIsProvisional: rawScript.timingIsProvisional,
            lipSyncVoiceOver: rawScript.lipSyncVoiceOver,
            transcriptConfirmed: Boolean(rawScript.transcriptConfirmed),
            updatedAt: String(rawScript.updatedAt || now),
          }
        : buildScriptDocument({
            title: String(parsed.name),
            rawSource: '',
            sourceFormat: 'json',
          }).document;

    const project: Project = {
      id: String(parsed.id),
      schemaVersion: String(parsed.schemaVersion || ESN_SCHEMA_VERSION),
      name: String(parsed.name),
      description: String(parsed.description || ''),
      archived: Boolean(parsed.archived),
      createdAt: String(parsed.createdAt || now),
      updatedAt: now,
      language: (parsed.language as Project['language']) || normalizedScript.detectedLanguage || 'en',
      visualProfile: (parsed.visualProfile as Project['visualProfile']) || 'pixel',
      logicalWidth: Number(parsed.logicalWidth) || 960,
      logicalHeight: Number(parsed.logicalHeight) || 540,
      durationSec: Number(parsed.durationSec) || 12,
      script: normalizedScript,
      cast: Array.isArray(parsed.cast) ? (parsed.cast as Project['cast']) : [],
      scenes: Array.isArray(parsed.scenes) ? (parsed.scenes as Project['scenes']) : [],
      tracks: Array.isArray(parsed.tracks) ? (parsed.tracks as Project['tracks']) : [],
      interactionEvents: Array.isArray(parsed.interactionEvents)
        ? (parsed.interactionEvents as Project['interactionEvents'])
        : [],
      cameraTrack: Array.isArray(parsed.cameraTrack)
        ? (parsed.cameraTrack as Project['cameraTrack'])
        : [],
      audioTracks: Array.isArray(parsed.audioTracks)
        ? (parsed.audioTracks as Project['audioTracks'])
        : [],
      captions: Array.isArray(parsed.captions)
        ? (parsed.captions as Project['captions'])
        : [],
      renderProfile: (parsed.renderProfile as Project['renderProfile']) || {
        width: 1280,
        height: 720,
        fps: 24,
        pixelArtMode: true,
        pixelScale: 3,
        snapCameraToGrid: true,
        showSafeAreas: true,
        preferredFormat: 'mp4',
        videoBitrateBps: 4_000_000,
        includeAudio: true,
        includeCaptions: true,
        previewQuality: 'full',
      },
      activeReferenceProfileId:
        typeof parsed.activeReferenceProfileId === 'string'
          ? parsed.activeReferenceProfileId
          : undefined,
      unknownFields:
        parsed.unknownFields && typeof parsed.unknownFields === 'object'
          ? (parsed.unknownFields as Record<string, unknown>)
          : undefined,
    };

    // Preserve any extra top-level keys on plain JSON import
    const canonicalKeys = new Set([
      'id', 'schemaVersion', 'name', 'description', 'archived', 'createdAt', 'updatedAt',
      'language', 'visualProfile', 'logicalWidth', 'logicalHeight', 'durationSec',
      'script', 'cast', 'scenes', 'tracks', 'interactionEvents', 'cameraTrack',
      'audioTracks', 'captions', 'renderProfile', 'activeReferenceProfileId', 'unknownFields',
    ]);
    const extra: Record<string, unknown> = { ...(project.unknownFields || {}) };
    for (const k of Object.keys(parsed)) {
      if (!canonicalKeys.has(k)) extra[k] = parsed[k];
    }
    if (Object.keys(extra).length > 0) project.unknownFields = extra;

    validateRefs(project, rawText, knownPresetIds, knownAssetIds, issues);
    return {
      ok: true,
      project,
      issues,
      sourceKind: 'canonical_json',
    };
  }

  // PATH 3: Legacy v1.0/0.9 ESN-JSON format
  if (parsed.ESN_FORMAT !== 'EKALAL_SCENE_NOTATION') {
    issues.push({
      id: 'esn_magic',
      severity: 'error',
      module: 'script',
      line: findLineNumber(rawText, 'ESN_FORMAT') ?? offset + 1,
      column: 1,
      field: 'ESN_FORMAT',
      message: 'Unrecognized project file: expected native ESN blocks, ESN_FORMAT header, or a canonical ESN Studio .json project.',
      suggestion: 'Import plain TXT/SRT/VTT scripts through Script Import, or export from ESN Studio.',
    });
    return { ok: false, issues };
  }

  const version = String(parsed.SCHEMA_VERSION || '0.0.0');
  let migratedFrom: string | undefined;

  if (version.startsWith('0.')) {
    migratedFrom = version;
    issues.push({
      id: 'esn_migrated',
      severity: 'info',
      module: 'settings',
      line: findLineNumber(rawText, 'SCHEMA_VERSION'),
      field: 'SCHEMA_VERSION',
      message: `Migrated legacy ESN schema from v${version} to v${ESN_SCHEMA_VERSION}.`,
    });
  } else if (version !== ESN_SCHEMA_VERSION) {
    issues.push({
      id: 'esn_version_mismatch',
      severity: 'warning',
      module: 'settings',
      line: findLineNumber(rawText, 'SCHEMA_VERSION'),
      field: 'SCHEMA_VERSION',
      message: `ESN schema v${version} differs from current v${ESN_SCHEMA_VERSION}; unknown fields will be preserved.`,
    });
  }

  const proj = parsed.PROJECT as Record<string, unknown> | undefined;
  const meta = parsed.METADATA as Record<string, unknown> | undefined;
  const script = parsed.SCRIPT as Project['script'] | undefined;
  const cast = Array.isArray(parsed.CAST) ? (parsed.CAST as Project['cast']) : [];
  const scenes = Array.isArray(parsed.SCENES) ? (parsed.SCENES as Project['scenes']) : [];
  const tracks = Array.isArray(parsed.TRACKS) ? (parsed.TRACKS as Project['tracks']) : [];
  const eventsBlock = (parsed.EVENTS as Record<string, unknown> | undefined) || {};
  const assetRefs = (parsed.ASSET_REFERENCES as Record<string, unknown> | undefined) || {};
  const renderProfile = parsed.RENDER_PROFILE as Project['renderProfile'] | undefined;

  if (!proj || typeof proj.id !== 'string' || typeof proj.name !== 'string') {
    issues.push({
      id: 'esn_missing_project',
      severity: 'error',
      module: 'dashboard',
      line: findLineNumber(rawText, '"PROJECT"'),
      field: 'PROJECT.id / PROJECT.name',
      message: 'PROJECT section must include string fields "id" and "name".',
    });
  }

  if (!script || !Array.isArray(script.lines)) {
    issues.push({
      id: 'esn_missing_script',
      severity: 'error',
      module: 'script',
      line: findLineNumber(rawText, '"SCRIPT"'),
      field: 'SCRIPT.lines',
      message: 'SCRIPT section must contain a valid "lines" array.',
    });
  }

  // Forward-compatible unknown top-level field capture
  const knownKeys = new Set([
    'ESN_FORMAT',
    'SCHEMA_VERSION',
    'PROJECT',
    'METADATA',
    'SCRIPT',
    'CAST',
    'ASSET_REFERENCES',
    'SCENES',
    'TRACKS',
    'EVENTS',
    'RENDER_PROFILE',
  ]);
  const unknownFields: Record<string, unknown> = {
    ...((meta?.unknownFields as Record<string, unknown>) || {}),
  };
  for (const key of Object.keys(parsed)) {
    if (!knownKeys.has(key)) {
      unknownFields[key] = parsed[key];
      issues.push({
        id: `esn_unknown_${key}`,
        severity: 'info',
        module: 'settings',
        line: findLineNumber(rawText, `"${key}"`),
        field: key,
        message: `Preserved unknown optional field "${key}" for forward compatibility.`,
      });
    }
  }

  // Validate referenced preset IDs & asset IDs if registries provided
  if (knownPresetIds) {
    for (const track of tracks) {
      for (const clip of track.clips || []) {
        if (!knownPresetIds.has(clip.presetId)) {
          issues.push({
            id: `esn_missing_preset_${clip.id}`,
            severity: 'warning',
            module: 'motions',
            line: findLineNumber(rawText, `"${clip.presetId}"`),
            field: `TRACKS.${track.id}.clips.${clip.id}.presetId`,
            message: `Referenced motion preset "${clip.presetId}" is not in the active library.`,
            suggestion: 'Import the matching preset pack or remap this clip manually.',
          });
        }
      }
    }
  }

  if (knownAssetIds) {
    for (const scene of scenes) {
      for (const prop of scene.props || []) {
        if (!knownAssetIds.has(prop.assetId)) {
          issues.push({
            id: `esn_missing_asset_${prop.instanceId}`,
            severity: 'warning',
            module: 'assets',
            line: findLineNumber(rawText, `"${prop.assetId}"`),
            field: `SCENES.${scene.id}.props.${prop.instanceId}.assetId`,
            message: `Referenced prop asset "${prop.assetId}" is missing from the local catalog.`,
            suggestion: 'Import the asset pack or replace it in Props & Materials.',
          });
        }
      }
    }
  }

  if (issues.some((i) => i.severity === 'error')) {
    return { ok: false, issues };
  }

  const project: Project = {
    id: String(proj!.id),
    schemaVersion: ESN_SCHEMA_VERSION,
    name: String(proj!.name),
    description: String(proj!.description || ''),
    archived: Boolean(proj!.archived),
    createdAt: String(proj!.createdAt || new Date().toISOString()),
    updatedAt: new Date().toISOString(),
    language: (meta?.language as Project['language']) || 'en',
    visualProfile: (meta?.visualProfile as Project['visualProfile']) || 'pixel',
    logicalWidth: Number(meta?.logicalWidth) || 960,
    logicalHeight: Number(meta?.logicalHeight) || 540,
    durationSec: Number(meta?.durationSec) || 12,
    script: script!,
    cast,
    scenes,
    tracks,
    interactionEvents: Array.isArray(eventsBlock.interactionEvents)
      ? (eventsBlock.interactionEvents as Project['interactionEvents'])
      : [],
    cameraTrack: Array.isArray(eventsBlock.cameraTrack)
      ? (eventsBlock.cameraTrack as Project['cameraTrack'])
      : [],
    audioTracks: Array.isArray(assetRefs.audioTracks)
      ? (assetRefs.audioTracks as Project['audioTracks'])
      : [],
    captions: Array.isArray(eventsBlock.captions)
      ? (eventsBlock.captions as Project['captions'])
      : [],
    renderProfile: renderProfile || {
      width: 1280,
      height: 720,
      fps: 24,
      pixelArtMode: true,
      pixelScale: 3,
      snapCameraToGrid: true,
      showSafeAreas: true,
      preferredFormat: 'mp4',
      videoBitrateBps: 4_000_000,
      includeAudio: true,
      includeCaptions: true,
      previewQuality: 'full',
    },
    activeReferenceProfileId:
      typeof meta?.activeReferenceProfileId === 'string'
        ? meta.activeReferenceProfileId
        : undefined,
    unknownFields: Object.keys(unknownFields).length > 0 ? unknownFields : undefined,
  };

  return { ok: true, project, issues, migratedFrom };
}

export function validateProjectHealth(
  project: Project,
  knownPresetIds: Set<string>,
  knownAssetIds: Set<string>
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];

  if (project.cast.length === 0) {
    issues.push({
      id: 'val_no_cast',
      severity: 'warning',
      module: 'characters',
      message: 'Project has no characters defined.',
      suggestion: 'Add or import at least one character in Characters.',
    });
  }
  if (project.scenes.length === 0) {
    issues.push({
      id: 'val_no_scenes',
      severity: 'warning',
      module: 'scenes',
      message: 'Project has no scenes yet.',
      suggestion: 'Generate scenes from your script in Script & Audio or Storyboard.',
    });
  }
  for (const scene of project.scenes) {
    if (scene.durationSec <= 0) {
      issues.push({
        id: `val_scene_dur_${scene.id}`,
        severity: 'error',
        module: 'scenes',
        field: scene.title,
        message: `Scene "${scene.title}" has non-positive duration.`,
      });
    }
    for (const prop of scene.props) {
      if (!knownAssetIds.has(prop.assetId)) {
        issues.push({
          id: `val_missing_prop_${prop.instanceId}`,
          severity: 'warning',
          module: 'assets',
          field: prop.label,
          message: `Missing asset "${prop.assetId}" for prop "${prop.label}".`,
        });
      }
    }
  }
  for (const track of project.tracks) {
    for (const clip of track.clips) {
      if (!knownPresetIds.has(clip.presetId)) {
        issues.push({
          id: `val_missing_preset_${clip.id}`,
          severity: 'warning',
          module: 'motions',
          field: clip.label,
          message: `Missing motion preset "${clip.presetId}" used in track "${track.name}".`,
        });
      }
    }
  }
  // Check interaction events referencing valid prop instances & characters
  const charIds = new Set(project.cast.map((c) => c.id));
  const propInstIds = new Set(project.scenes.flatMap((s) => s.props.map((p) => p.instanceId)));
  for (const ev of project.interactionEvents) {
    if (!charIds.has(ev.characterId)) {
      issues.push({
        id: `val_ev_char_${ev.id}`,
        severity: 'error',
        module: 'timeline',
        field: ev.id,
        message: `Interaction event "${ev.type}" references unknown character "${ev.characterId}".`,
      });
    }
    if (!propInstIds.has(ev.propInstanceId)) {
      issues.push({
        id: `val_ev_prop_${ev.id}`,
        severity: 'warning',
        module: 'timeline',
        field: ev.id,
        message: `Interaction event "${ev.type}" references missing prop instance "${ev.propInstanceId}".`,
      });
    }
  }
  for (const audio of project.audioTracks) {
    if (audio.durationSec > project.durationSec + 0.5) {
      issues.push({
        id: `val_audio_longer_${audio.id}`,
        severity: 'info',
        module: 'timeline',
        field: audio.name,
        message: `Audio "${audio.name}" (${audio.durationSec.toFixed(1)}s) extends past project end (${project.durationSec.toFixed(1)}s).`,
      });
    }
  }

  return issues;
}
