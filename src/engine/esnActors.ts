import type { CameraPresetId, ExpressionId, Project, SceneCharacterInstance, TimelineTrack, ValidationIssue } from '../types/esn';
import { CORE_MOTION_PRESETS } from './motionLibrary';
import { CAMERA_PRESETS } from './cameraPresets';

type Fields = Record<string, unknown>;
export interface Block { blockType: string; label?: string; fields: Fields; children: Block[] }
export interface Entry { key: string; name: string; fields: Fields }

const norm = (v: unknown) => String(v ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
const isObj = (v: unknown): v is Fields => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const EXPRESSIONS = ['neutral', 'happy', 'sad', 'anxious', 'embarrassed', 'confused', 'surprised', 'angry', 'relieved', 'thoughtful', 'reassuring', 'blink'];

/** Named entries of a block, written either as `lead { }` or `lead: { }`. */
export function namedEntries(block: { fields: Fields; children: Block[] } | undefined): Entry[] {
  if (!block) return [];
  const fromBlocks = block.children.map((c) => ({
    key: c.blockType, name: String(c.label || c.fields.name || c.blockType), fields: c.fields,
  }));
  const fromFields = Object.entries(block.fields)
    .filter(([, v]) => isObj(v))
    .map(([key, v]) => ({ key, name: String((v as Fields).name || key), fields: v as Fields }));
  return [...fromBlocks, ...fromFields];
}

export function normalizeCamera(value: unknown): CameraPresetId {
  const id = String(value || '').trim().toLowerCase().replace(/[^a-z]+/g, '_');
  const wanted = id === 'close' ? 'close_up' : id;
  return CAMERA_PRESETS.find((c) => c.id === wanted)?.id ?? 'two_shot';
}

export function defaultActors(cast: Project['cast']): SceneCharacterInstance[] {
  return cast.map((c, i) => ({
    characterId: c.id,
    x: cast.length === 1 ? 480 : 340 + (i * 280) / Math.max(1, cast.length - 1),
    y: 412,
    facing: (i === 0 ? 1 : -1) as 1 | -1,
    scale: 1,
    zIndex: 10 + i,
  }));
}

/** Applies per-scene actor entries and turns their action/expression into motion clips. */
export function buildActors(
  blocks: Block[],
  scenes: Project['scenes'],
  cast: Project['cast'],
  castKeys: string[],
  issues: ValidationIssue[]
): TimelineTrack[] {
  const tracks = new Map<string, TimelineTrack>();
  scenes.forEach((scene, si) => {
    const block = blocks[si];
    if (!block) return;
    const entries = namedEntries(block).flatMap((e) => {
      if (!['actors', 'characters'].includes(norm(e.key))) return [e];
      const group = block.children.find((c) => c.blockType === e.key);
      return namedEntries(group ?? { fields: e.fields, children: [] });
    });
    for (const entry of entries) {
      if (norm(entry.key) === 'prop') continue;
      const f = entry.fields;
      const ci = cast.findIndex((c, i) =>
        [c.name, c.id, castKeys[i]].some((n) => n && [norm(entry.key), norm(entry.name)].includes(norm(n))));
      if (ci < 0) {
        if (['visible', 'action', 'expression'].some((k) => k in f)) {
          issues.push({ id: `esn_unknown_actor_${scene.id}_${entry.key}`, severity: 'warning', module: 'characters',
            message: `Scene ${scene.id}: "${entry.name}" is not in CAST.` });
        }
        continue;
      }
      const charId = cast[ci].id;
      const actor = scene.characters.find((a) => a.characterId === charId);
      if (!actor) continue;
      if (f.visible !== undefined) actor.visible = f.visible !== false && f.visible !== 'false';
      if (typeof f.x === 'number') actor.x = f.x;
      if (typeof f.y === 'number') actor.y = f.y;

      const action = String(f.action ?? f.pose ?? '').trim();
      const expression = String(f.expression ?? '').trim().toLowerCase();
      if (!action && !expression) continue;
      const words = action.toLowerCase().match(/[a-z]+/g) ?? ['idle'];
      const match = CORE_MOTION_PRESETS.find((p) => p.id === action) ??
        CORE_MOTION_PRESETS.find((p) => words.some((w) => p.id.split('_').includes(w) || p.tags.includes(w)));
      if (!match) {
        issues.push({ id: `esn_action_${scene.id}_${charId}`, severity: 'warning', module: 'motions',
          message: `Scene ${scene.id}: no motion for action "${action}", used idle.` });
      }
      const preset = match ?? CORE_MOTION_PRESETS.find((p) => p.id === 'idle_breathe_soft')!;
      const track = tracks.get(charId) ?? {
        id: `track_${charId}`, kind: 'character' as const, name: cast[ci].name, targetId: charId,
        muted: false, hidden: false, locked: false, order: ci, clips: [],
      };
      track.clips.push({
        id: `clip_${scene.id}_${charId}`, presetId: preset.id, label: preset.name,
        startTime: scene.startTime, durationSec: scene.durationSec, speed: 1, intensity: 1, mirror: false,
        loop: preset.loopable, blendInSec: 0.2, blendOutSec: 0.2, behavior: preset.behavior,
        ...(EXPRESSIONS.includes(expression) ? { expressionOverride: expression as ExpressionId } : {}),
      });
      tracks.set(charId, track);
    }
  });
  return [...tracks.values()];
}
