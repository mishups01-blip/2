import type {
  AnchorMap,
  AttachmentState,
  Character,
  EvaluatedCamera,
  EvaluatedCharacter,
  EvaluatedFrame,
  EvaluatedProp,
  InteractionEvent,
  MotionClip,
  MotionPreset,
  Project,
  PropAsset,
  PropKeyframe,
  RigPose,
  Scene,
  SceneCharacterInstance,
  ScenePropInstance,
} from '../types/esn';
import { applyEasing, clamp, lerp, snapToGrid } from './easing';

export const NEUTRAL_POSE: Required<RigPose> = {
  rootX: 0,
  rootY: 0,
  bodyTilt: 0,
  squash: 1,
  headAngle: 0,
  headOffsetY: 0,
  leftArmAngle: 6,
  rightArmAngle: -6,
  leftArmReach: 0,
  rightArmReach: 0,
  leftLegAngle: 0,
  rightLegAngle: 0,
  eyeShiftX: 0,
  eyeShiftY: 0,
  blink: 0,
  mouthOpen: 0,
  expression: 'neutral',
  facing: 1,
};

const EVENT_ORDER_PRIORITY: Record<InteractionEvent['type'], number> = {
  approach: 1,
  contact: 2,
  grab: 3,
  attach: 3,
  carry: 4,
  release: 5,
  settle: 6,
  custom: 7,
};

export function sortInteractionEvents(events: InteractionEvent[]): InteractionEvent[] {
  return [...events].sort((a, b) => {
    if (a.timeSec !== b.timeSec) return a.timeSec - b.timeSec;
    return EVENT_ORDER_PRIORITY[a.type] - EVENT_ORDER_PRIORITY[b.type];
  });
}

function interpolatePose(a: RigPose, b: RigPose, t: number): RigPose {
  const num = (k: keyof RigPose, fallback: number): number => {
    const va = typeof a[k] === 'number' ? (a[k] as number) : fallback;
    const vb = typeof b[k] === 'number' ? (b[k] as number) : fallback;
    return lerp(va, vb, t);
  };
  return {
    rootX: num('rootX', 0),
    rootY: num('rootY', 0),
    bodyTilt: num('bodyTilt', 0),
    squash: num('squash', 1),
    headAngle: num('headAngle', 0),
    headOffsetY: num('headOffsetY', 0),
    leftArmAngle: num('leftArmAngle', 6),
    rightArmAngle: num('rightArmAngle', -6),
    leftArmReach: num('leftArmReach', 0),
    rightArmReach: num('rightArmReach', 0),
    leftLegAngle: num('leftLegAngle', 0),
    rightLegAngle: num('rightLegAngle', 0),
    eyeShiftX: num('eyeShiftX', 0),
    eyeShiftY: num('eyeShiftY', 0),
    blink: num('blink', 0),
    mouthOpen: num('mouthOpen', 0),
    expression: t < 0.5 ? a.expression : b.expression ?? a.expression,
    facing: t < 0.5 ? a.facing : b.facing ?? a.facing,
  };
}

function mirrorRuntimePose(pose: RigPose): RigPose {
  return {
    ...pose,
    rootX: pose.rootX !== undefined ? -pose.rootX : undefined,
    bodyTilt: pose.bodyTilt !== undefined ? -pose.bodyTilt : undefined,
    headAngle: pose.headAngle !== undefined ? -pose.headAngle : undefined,
    eyeShiftX: pose.eyeShiftX !== undefined ? -pose.eyeShiftX : undefined,
    leftArmAngle: pose.rightArmAngle !== undefined ? -pose.rightArmAngle : undefined,
    rightArmAngle: pose.leftArmAngle !== undefined ? -pose.leftArmAngle : undefined,
    leftArmReach: pose.rightArmReach,
    rightArmReach: pose.leftArmReach,
    leftLegAngle: pose.rightLegAngle !== undefined ? -pose.rightLegAngle : undefined,
    rightLegAngle: pose.leftLegAngle !== undefined ? -pose.leftLegAngle : undefined,
  };
}

export function samplePresetPose(
  preset: MotionPreset,
  normalizedTime: number,
  clip: Pick<MotionClip, 'intensity' | 'mirror' | 'easingOverride'>
): RigPose {
  const kfs = preset.keyframes;
  if (kfs.length === 0) return {};
  if (kfs.length === 1) return kfs[0].pose;

  const t = clamp(normalizedTime, 0, 1);
  let prev = kfs[0];
  let next = kfs[kfs.length - 1];

  for (let i = 0; i < kfs.length - 1; i++) {
    if (t >= kfs[i].t && t <= kfs[i + 1].t) {
      prev = kfs[i];
      next = kfs[i + 1];
      break;
    }
  }

  const span = Math.max(0.0001, next.t - prev.t);
  const localT = clamp((t - prev.t) / span, 0, 1);
  const eased = applyEasing(localT, clip.easingOverride ?? next.easing ?? preset.defaultEasing);
  let pose = interpolatePose(prev.pose, next.pose, eased);

  if (clip.mirror) {
    pose = mirrorRuntimePose(pose);
  }
  const intensity = clamp(clip.intensity ?? 1, 0, 2);
  if (intensity !== 1) {
    pose = {
      ...pose,
      rootX: pose.rootX !== undefined ? pose.rootX * intensity : undefined,
      rootY: pose.rootY !== undefined ? pose.rootY * intensity : undefined,
      bodyTilt: pose.bodyTilt !== undefined ? pose.bodyTilt * intensity : undefined,
      squash: pose.squash !== undefined ? 1 + (pose.squash - 1) * intensity : undefined,
      headAngle: pose.headAngle !== undefined ? pose.headAngle * intensity : undefined,
      headOffsetY: pose.headOffsetY !== undefined ? pose.headOffsetY * intensity : undefined,
      leftArmAngle: pose.leftArmAngle !== undefined ? pose.leftArmAngle * intensity : undefined,
      rightArmAngle: pose.rightArmAngle !== undefined ? pose.rightArmAngle * intensity : undefined,
      leftLegAngle: pose.leftLegAngle !== undefined ? pose.leftLegAngle * intensity : undefined,
      rightLegAngle: pose.rightLegAngle !== undefined ? pose.rightLegAngle * intensity : undefined,
    };
  }

  return pose;
}

function blendPoses(base: Required<RigPose>, overlay: RigPose, weight: number, mode: 'override' | 'additive'): Required<RigPose> {
  const w = clamp(weight, 0, 1);
  if (w <= 0) return base;

  const mix = (a: number, b: number | undefined, neutral: number): number => {
    if (b === undefined) return a;
    if (mode === 'additive') return a + (b - neutral) * w;
    return lerp(a, b, w);
  };

  return {
    rootX: mix(base.rootX, overlay.rootX, 0),
    rootY: mix(base.rootY, overlay.rootY, 0),
    bodyTilt: mix(base.bodyTilt, overlay.bodyTilt, 0),
    squash: mix(base.squash, overlay.squash, 1),
    headAngle: mix(base.headAngle, overlay.headAngle, 0),
    headOffsetY: mix(base.headOffsetY, overlay.headOffsetY, 0),
    leftArmAngle: mix(base.leftArmAngle, overlay.leftArmAngle, 6),
    rightArmAngle: mix(base.rightArmAngle, overlay.rightArmAngle, -6),
    leftArmReach: mix(base.leftArmReach, overlay.leftArmReach, 0),
    rightArmReach: mix(base.rightArmReach, overlay.rightArmReach, 0),
    leftLegAngle: mix(base.leftLegAngle, overlay.leftLegAngle, 0),
    rightLegAngle: mix(base.rightLegAngle, overlay.rightLegAngle, 0),
    eyeShiftX: mix(base.eyeShiftX, overlay.eyeShiftX, 0),
    eyeShiftY: mix(base.eyeShiftY, overlay.eyeShiftY, 0),
    blink: Math.max(base.blink, (overlay.blink ?? 0) * w),
    mouthOpen: mix(base.mouthOpen, overlay.mouthOpen, 0),
    expression: overlay.expression && w > 0.35 ? overlay.expression : base.expression,
    facing: overlay.facing ?? base.facing,
  };
}

/**
 * Computes exact FK world coordinates of every named anchor on a character rig.
 */
export function computeWorldAnchors(
  character: Character,
  instance: SceneCharacterInstance,
  pose: Required<RigPose>
): AnchorMap {
  const s = instance.scale || 1;
  const f = instance.facing;
  const { bodyWidth, bodyHeight, headRadius, limbLength } = character.rig.proportions;
  const squashY = clamp(pose.squash, 0.65, 1.35);
  const stretchX = 1 / Math.sqrt(squashY);

  const rootX = instance.x + pose.rootX * f * s;
  const rootY = instance.y + pose.rootY * s;

  const tiltRad = (pose.bodyTilt * f * Math.PI) / 180;
  const cosT = Math.cos(tiltRad);
  const sinT = Math.sin(tiltRad);

  const transformLocal = (lx: number, ly: number) => {
    const sx = lx * stretchX * s * f;
    const sy = ly * squashY * s;
    return {
      x: rootX + sx * cosT - sy * sinT,
      y: rootY + sx * sinT + sy * cosT,
    };
  };

  const hipY = -20;
  const shoulderY = hipY - bodyHeight + 18;
  const shoulderHalfX = bodyWidth * 0.44;

  const rightArmLen = limbLength * (1 + clamp(pose.rightArmReach, 0, 1.2) * 0.85);
  const leftArmLen = limbLength * (1 + clamp(pose.leftArmReach, 0, 1.2) * 0.85);

  const rightShoulder = transformLocal(shoulderHalfX, shoulderY);
  const leftShoulder = transformLocal(-shoulderHalfX, shoulderY);

  // Angle convention: 0 = hanging straight down; negative rightArmAngle swings forward (+X) & up (-Y)
  const rAngleRad = ((pose.rightArmAngle * -1) * Math.PI) / 180;
  const lAngleRad = (pose.leftArmAngle * Math.PI) / 180;

  const rightHand = {
    x: rightShoulder.x + Math.sin(rAngleRad + tiltRad * f) * rightArmLen * s * f,
    y: rightShoulder.y + Math.cos(rAngleRad + tiltRad * f) * rightArmLen * s,
  };
  const leftHand = {
    x: leftShoulder.x - Math.sin(lAngleRad - tiltRad * f) * leftArmLen * s * f,
    y: leftShoulder.y + Math.cos(lAngleRad - tiltRad * f) * leftArmLen * s,
  };

  const head = transformLocal(0, hipY - bodyHeight - headRadius * 0.8 + pose.headOffsetY);
  const body = transformLocal(0, hipY - bodyHeight * 0.5);

  return {
    root: { x: rootX, y: rootY },
    body,
    head,
    leftHand,
    rightHand,
    leftFoot: transformLocal(-14, 0),
    rightFoot: transformLocal(14, 0),
    ground: { x: rootX, y: instance.y },
  };
}

export function evaluateCamera(
  project: Project,
  timeSec: number
): EvaluatedCamera {
  const track = [...project.cameraTrack].sort((a, b) => a.timeSec - b.timeSec);
  if (track.length === 0) {
    return { x: project.logicalWidth / 2, y: project.logicalHeight / 2, zoom: 1, rotation: 0, presetId: 'wide' };
  }
  if (timeSec <= track[0].timeSec) {
    const k = track[0];
    return { x: k.x, y: k.y, zoom: k.zoom, rotation: k.rotation, presetId: k.presetId };
  }
  if (timeSec >= track[track.length - 1].timeSec) {
    const k = track[track.length - 1];
    return { x: k.x, y: k.y, zoom: k.zoom, rotation: k.rotation, presetId: k.presetId };
  }

  let prev = track[0];
  let next = track[track.length - 1];
  for (let i = 0; i < track.length - 1; i++) {
    if (timeSec >= track[i].timeSec && timeSec <= track[i + 1].timeSec) {
      prev = track[i];
      next = track[i + 1];
      break;
    }
  }
  const span = Math.max(0.0001, next.timeSec - prev.timeSec);
  const u = applyEasing((timeSec - prev.timeSec) / span, next.easing);
  let camX = lerp(prev.x, next.x, u);
  let camY = lerp(prev.y, next.y, u);
  let zoom = lerp(prev.zoom, next.zoom, u);
  const rotation = lerp(prev.rotation, next.rotation, u);

  if (project.renderProfile.pixelArtMode && project.renderProfile.snapCameraToGrid) {
    const grid = Math.max(1, project.renderProfile.pixelScale);
    camX = snapToGrid(camX, grid);
    camY = snapToGrid(camY, grid);
    zoom = snapToGrid(zoom, 0.02);
  }

  return { x: camX, y: camY, zoom, rotation, presetId: u < 0.5 ? prev.presetId : next.presetId };
}

function evaluatePropKeyframes(
  keyframes: PropKeyframe[] | undefined,
  base: ScenePropInstance,
  timeSec: number
): { x: number; y: number; rotation: number; scale: number; opacity: number } {
  if (!keyframes || keyframes.length === 0) {
    return { x: base.x, y: base.y, rotation: base.rotation, scale: base.scale, opacity: 1 };
  }
  const sorted = [...keyframes].sort((a, b) => a.t - b.t);
  if (timeSec <= sorted[0].t) {
    const k = sorted[0];
    return { x: k.x, y: k.y, rotation: k.rotation, scale: k.scale, opacity: k.opacity ?? 1 };
  }
  if (timeSec >= sorted[sorted.length - 1].t) {
    const k = sorted[sorted.length - 1];
    return { x: k.x, y: k.y, rotation: k.rotation, scale: k.scale, opacity: k.opacity ?? 1 };
  }
  let p = sorted[0];
  let n = sorted[sorted.length - 1];
  for (let i = 0; i < sorted.length - 1; i++) {
    if (timeSec >= sorted[i].t && timeSec <= sorted[i + 1].t) {
      p = sorted[i];
      n = sorted[i + 1];
      break;
    }
  }
  const u = applyEasing((timeSec - p.t) / Math.max(0.0001, n.t - p.t), n.easing);
  return {
    x: lerp(p.x, n.x, u),
    y: lerp(p.y, n.y, u),
    rotation: lerp(p.rotation, n.rotation, u),
    scale: lerp(p.scale, n.scale, u),
    opacity: lerp(p.opacity ?? 1, n.opacity ?? 1, u),
  };
}

/**
 * Computes attachment & synchronized physics state for a prop at timestamp `timeSec`.
 */
export function resolvePropAttachmentAtTime(
  propInstance: ScenePropInstance,
  propAsset: PropAsset,
  events: InteractionEvent[],
  charactersMap: Map<string, EvaluatedCharacter>,
  timeSec: number,
  baseTransform: { x: number; y: number; rotation: number; scale: number }
): { x: number; y: number; rotation: number; attachment: AttachmentState } {
  const ordered = sortInteractionEvents(
    events.filter((e) => e.propInstanceId === propInstance.instanceId)
  );

  let state: AttachmentState = {
    propInstanceId: propInstance.instanceId,
    attachedToCharacterId: null,
    anchor: 'rightHand',
    offset: { x: 0, y: 0 },
    phase: 'free',
    surfaceY: propInstance.y,
  };

  let lastAttachedCharId: string | null = null;
  let lastAttachedAnchor: keyof AnchorMap = 'rightHand';
  let lastOffset = { x: 0, y: 0 };

  for (const ev of ordered) {
    if (ev.timeSec > timeSec) break;
    switch (ev.type) {
      case 'approach':
        state = { ...state, phase: 'approaching', attachedToCharacterId: null };
        break;
      case 'contact':
        state = { ...state, phase: 'contact', attachedToCharacterId: null };
        break;
      case 'grab':
      case 'attach':
        lastAttachedCharId = ev.characterId;
        lastAttachedAnchor = ev.anchor;
        lastOffset = ev.offset ?? { x: 0, y: 0 };
        state = {
          propInstanceId: propInstance.instanceId,
          attachedToCharacterId: ev.characterId,
          anchor: ev.anchor,
          offset: lastOffset,
          phase: 'attached',
        };
        break;
      case 'carry':
        lastAttachedCharId = ev.characterId;
        lastAttachedAnchor = ev.anchor;
        lastOffset = ev.offset ?? lastOffset;
        state = {
          propInstanceId: propInstance.instanceId,
          attachedToCharacterId: ev.characterId,
          anchor: ev.anchor,
          offset: lastOffset,
          phase: 'carrying',
        };
        break;
      case 'release': {
        const targetY = ev.targetSurfaceY ?? propInstance.y;
        state = {
          propInstanceId: propInstance.instanceId,
          attachedToCharacterId: null,
          anchor: ev.anchor,
          offset: { x: 0, y: 0 },
          phase: 'released',
          releaseTimeSec: ev.timeSec,
          surfaceY: targetY,
        };
        break;
      }
      case 'settle': {
        state = {
          propInstanceId: propInstance.instanceId,
          attachedToCharacterId: null,
          anchor: 'ground',
          offset: { x: 0, y: 0 },
          phase: 'settled',
          surfaceY: ev.targetSurfaceY ?? propInstance.y,
        };
        break;
      }
    }
  }

  // Attached / carrying: inherit exact world position of character anchor
  if (state.attachedToCharacterId) {
    const owner = charactersMap.get(state.attachedToCharacterId);
    if (owner) {
      const anchorPos = owner.worldAnchors[state.anchor] ?? owner.worldAnchors.rightHand;
      const facing = owner.instance.facing;
      return {
        x: anchorPos.x + state.offset.x * facing,
        y: anchorPos.y + state.offset.y,
        rotation: owner.pose.bodyTilt * 0.45 * facing,
        attachment: state,
      };
    }
  }

  // Released with deterministic gravity + bounce settle onto surfaceY
  if (state.phase === 'released' && state.releaseTimeSec !== undefined) {
    const dt = Math.max(0, timeSec - state.releaseTimeSec);
    const surfaceY = state.surfaceY ?? baseTransform.y;
    const g = propAsset.physics.gravity || 980;
    const bounce = clamp(propAsset.physics.bounce ?? 0.14, 0, 0.7);
    const relX = lastAttachedCharId ? propInstance.x : baseTransform.x;

    // Approximate release drop height gracefully from table offset
    const dropFromY = Math.min(surfaceY - 12, surfaceY - 26);
    const fallY = dropFromY + 0.5 * g * dt * dt;
    if (fallY >= surfaceY) {
      // Damped micro-bounce settle
      const impactTime = Math.sqrt((2 * Math.max(1, surfaceY - dropFromY)) / g);
      const after = Math.max(0, dt - impactTime);
      const vImpact = g * impactTime * bounce;
      const bounceOffset = Math.max(0, vImpact * after - 0.5 * g * after * after) * Math.exp(-after * 5);
      return {
        x: relX,
        y: surfaceY - bounceOffset,
        rotation: Math.sin(after * 22) * bounceOffset * 0.4,
        attachment: bounceOffset < 0.8 ? { ...state, phase: 'settled' } : state,
      };
    }
    return {
      x: relX,
      y: fallY,
      rotation: 0,
      attachment: state,
    };
  }

  // Free or settled
  return {
    x: baseTransform.x,
    y: state.phase === 'settled' && state.surfaceY !== undefined ? state.surfaceY : baseTransform.y,
    rotation: baseTransform.rotation,
    attachment: state,
  };
}

export function findSceneAtTime(project: Project, timeSec: number): {
  scene: Scene | null;
  transitionProgress: number;
} {
  const ordered = [...project.scenes].sort((a, b) => a.startTime - b.startTime);
  if (ordered.length === 0) return { scene: null, transitionProgress: 1 };

  let active = ordered[ordered.length - 1];
  for (const s of ordered) {
    if (timeSec >= s.startTime && timeSec < s.startTime + s.durationSec) {
      active = s;
      break;
    }
  }
  const localT = Math.max(0, timeSec - active.startTime);
  const trDur = Math.max(0.001, active.transitionDurationSec);
  const progress = active.transitionIn === 'cut' ? 1 : clamp(localT / trDur, 0, 1);
  return { scene: active, transitionProgress: progress };
}

export function evaluateFrame(
  project: Project,
  timeSec: number,
  presetsMap: Map<string, MotionPreset>,
  assetsMap: Map<string, PropAsset>
): EvaluatedFrame {
  const safeT = clamp(timeSec, 0, Math.max(0.1, project.durationSec));
  const { scene, transitionProgress } = findSceneAtTime(project, safeT);
  const castMap = new Map(project.cast.map((c) => [c.id, c]));

  const evaluatedChars: EvaluatedCharacter[] = [];
  const charsById = new Map<string, EvaluatedCharacter>();

  if (scene) {
    for (const inst of [...scene.characters].sort((a, b) => a.zIndex - b.zIndex)) {
      const charDef = castMap.get(inst.characterId);
      if (!charDef || inst.visible === false) continue;

      let pose: Required<RigPose> = {
        ...NEUTRAL_POSE,
        expression: charDef.defaultExpression,
        facing: inst.facing,
      };
      const activePresetIds: string[] = [];

      const charTracks = project.tracks
        .filter((tr) => tr.kind === 'character' && tr.targetId === charDef.id && !tr.hidden && !tr.muted)
        .sort((a, b) => a.order - b.order);

      for (const track of charTracks) {
        const activeClips = [...track.clips]
          .filter((c) => safeT >= c.startTime && safeT <= c.startTime + c.durationSec)
          .sort((a, b) => a.startTime - b.startTime);

        for (const clip of activeClips) {
          const preset = presetsMap.get(clip.presetId);
          if (!preset) continue;
          activePresetIds.push(preset.id);

          const elapsed = safeT - clip.startTime;
          const speed = Math.max(0.1, clip.speed || 1);
          const normRaw = (elapsed * speed) / Math.max(0.05, clip.durationSec);
          const norm = clip.loop || preset.loopable ? normRaw % 1 : clamp(normRaw, 0, 1);

          // Blend-in / blend-out weight
          const wIn = clip.blendInSec > 0 ? clamp(elapsed / clip.blendInSec, 0, 1) : 1;
          const wOut =
            clip.blendOutSec > 0 ? clamp((clip.durationSec - elapsed) / clip.blendOutSec, 0, 1) : 1;
          const weight = Math.min(wIn, wOut);

          const sampled = samplePresetPose(preset, norm, clip);
          if (clip.expressionOverride) {
            sampled.expression = clip.expressionOverride;
          }
          pose = blendPoses(pose, sampled, weight, clip.behavior || preset.behavior);
        }
      }

      const worldAnchors = computeWorldAnchors(charDef, inst, pose);
      const evChar: EvaluatedCharacter = {
        character: charDef,
        instance: inst,
        pose,
        worldAnchors,
        activePresetIds,
      };
      evaluatedChars.push(evChar);
      charsById.set(charDef.id, evChar);
    }
  }

  const evaluatedProps: EvaluatedProp[] = [];
  if (scene) {
    for (const pInst of [...scene.props].sort((a, b) => a.zIndex - b.zIndex)) {
      if (!pInst.visible) continue;
      const asset = assetsMap.get(pInst.assetId);
      if (!asset) continue;

      const propTrack = project.tracks.find(
        (tr) => tr.kind === 'prop' && tr.targetId === pInst.instanceId && !tr.hidden
      );
      const baseTransform = evaluatePropKeyframes(propTrack?.propKeyframes, pInst, safeT);
      const resolved = resolvePropAttachmentAtTime(
        pInst,
        asset,
        project.interactionEvents,
        charsById,
        safeT,
        baseTransform
      );

      evaluatedProps.push({
        instance: pInst,
        asset,
        x: resolved.x,
        y: resolved.y,
        rotation: resolved.rotation,
        scale: baseTransform.scale,
        opacity: baseTransform.opacity,
        attachment: resolved.attachment,
      });
    }
  }

  const camera = evaluateCamera(project, safeT);
  const activeCaptions = project.renderProfile.includeCaptions
    ? project.captions.filter((c) => safeT >= c.startTimeSec && safeT <= c.endTimeSec)
    : [];
  const activeEvents = project.interactionEvents.filter(
    (e) => Math.abs(e.timeSec - safeT) < 0.25
  );

  return {
    timeSec: safeT,
    scene,
    sceneTransitionProgress: transitionProgress,
    characters: evaluatedChars,
    props: evaluatedProps,
    camera,
    activeCaptions,
    activeEvents,
  };
}
