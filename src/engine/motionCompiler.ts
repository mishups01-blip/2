import type {
  CameraKeyframe,
  CameraPresetId,
  CaptionCue,
  Character,
  ExpressionId,
  InteractionEvent,
  MotionClip,
  MotionPreset,
  Project,
  PropAsset,
  Scene,
  ScenePropInstance,
  ScriptDocument,
  ScriptLine,
  TimelineTrack,
  ValidationIssue,
} from '../types/esn';
import { createCameraKeyframeFromPreset } from './cameraPresets';
import { detectStoryBeats, estimateSpokenDuration, inferEmotionFromText } from './scriptParser';

export interface CompilationOptions {
  availablePresets: MotionPreset[];
  availableAssets: PropAsset[];
  audioDurationSec?: number;
  speakingRateWps?: number;
  lipSyncVoiceOver?: boolean;
  /** Optional scene plan override (e.g., from Gemini) — validated against real registered IDs */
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
  }>;
}

export interface CompilationResult {
  scenes: Scene[];
  tracks: TimelineTrack[];
  interactionEvents: InteractionEvent[];
  cameraTrack: CameraKeyframe[];
  captions: CaptionCue[];
  durationSec: number;
  timingIsProvisional: boolean;
  stats: {
    sceneCount: number;
    motionClipCount: number;
    propInstanceCount: number;
    interactionEventCount: number;
    cameraKeyframeCount: number;
    captionCount: number;
    voiceOverLineCount: number;
    dialogueLineCount: number;
    lipSyncClipsDisabledForVO: number;
  };
  issues: ValidationIssue[];
}

const PROP_KEYWORD_MAP: Array<{ assetId: string; label: string; regex: RegExp; x: number; y: number; grabbable?: boolean }> = [
  { assetId: 'prop_ceramic_mug', label: 'Warm Ceramic Mug', regex: /\b(mug|cup|coffee|kape|tea|tsaa|drink|inom)\b/i, x: 472, y: 342, grabbable: true },
  { assetId: 'prop_smartphone', label: 'Smartphone', regex: /\b(phone|cellphone|celpon|smartphone|text|message|call|tawag|screen|scroll)\b/i, x: 468, y: 346, grabbable: true },
  { assetId: 'prop_laptop', label: 'Open Laptop', regex: /\b(laptop|computer|kompyuter|type|work|trabaho|deadline|email)\b/i, x: 482, y: 334, grabbable: false },
  { assetId: 'prop_open_notebook', label: 'Open Notebook', regex: /\b(book|notebook|journal|libro|notes|sulat|study|aral|diary)\b/i, x: 486, y: 342, grabbable: true },
  { assetId: 'prop_backpack', label: 'Canvas Backpack', regex: /\b(bag|backpack|school|eskuwela|biyahe|travel|alis|uwi)\b/i, x: 256, y: 392, grabbable: false },
  { assetId: 'prop_water_bottle', label: 'Water Bottle', regex: /\b(water|tubig|bottle|bote)\b/i, x: 505, y: 336, grabbable: true },
  { assetId: 'prop_headphones', label: 'Headphones', regex: /\b(headphone|music|kanta|musika|audio|podcast)\b/i, x: 492, y: 344, grabbable: true },
  { assetId: 'prop_potted_plant', label: 'Potted Plant', regex: /\b(plant|halaman|leaf|dahon|grow|tanim)\b/i, x: 185, y: 392, grabbable: false },
  { assetId: 'prop_desk_lamp', label: 'Desk Lamp', regex: /\b(lamp|ilaw|light|liwanag|night|gabi)\b/i, x: 745, y: 368, grabbable: false },
  { assetId: 'fx_rain_curtain', label: 'Soft Rain', regex: /\b(rain|ulan|storm|bagyo|wet|basa|🌧)\b/i, x: 480, y: 270, grabbable: false },
  { assetId: 'fx_light_rays', label: 'Window Light Rays', regex: /\b(sun|araw|morning|umaga|warm|init|liwanag|shine|hope|pag-asa|☀|🌅)\b/i, x: 340, y: 240, grabbable: false },
  { assetId: 'sym_heart', label: 'Warm Heart', regex: /\b(heart|puso|love|mahal|care|alaga|kind|bait|comfort|💛|❤|❤️)\b/i, x: 480, y: 210, grabbable: false },
  { assetId: 'sym_heavy_weight', label: 'Heavy Weight', regex: /\b(heavy|bigat|weight|stress|burden|pagod|tired|pressure|pasan)\b/i, x: 480, y: 356, grabbable: false },
  { assetId: 'sym_question', label: 'Question Bubble', regex: /\b(why|bakit|how|paano|wonder|lito|confused|question|tanong|\?)\b/i, x: 355, y: 208, grabbable: false },
  { assetId: 'sym_thought_cloud', label: 'Thought Cloud', regex: /\b(think|isip|mind|utak|memory|alaala|thought|idea|realize|napagtanto|🤔|💭)\b/i, x: 355, y: 190, grabbable: false },
];

const ENV_KEYWORD_MAP: Array<{ assetId: string; regex: RegExp }> = [
  { assetId: 'env_cafe_corner', regex: /\b(cafe|café|coffee shop|kapihan|barista|table|lamesa)\b/i },
  { assetId: 'env_evening_park', regex: /\b(park|parke|outside|labas|walk|lakad|street|kalye|night|gabi|ulan|rain|tree|puno)\b/i },
  { assetId: 'env_minimal_stage', regex: /\b(explain|paliwanag|lesson|aral|fact|concept|stage|minimal)\b/i },
  { assetId: 'env_cozy_room', regex: /\b(room|kuwarto|home|bahay|desk|bed|window|bintana|morning|umaga)\b/i },
];

const VALID_CAMERA_IDS = new Set<CameraPresetId>([
  'wide', 'two_shot', 'medium', 'close_up', 'push_in', 'pull_out',
  'pan_left', 'pan_right', 'tilt_up', 'track', 'profile',
  'low_angle', 'high_angle', 'over_shoulder', 'pov',
]);

function normalizeEmotionToExpression(raw: string | undefined): ExpressionId {
  const e = (raw || '').toLowerCase();
  if (/happy|joy|saya|smile|ngiti|excited|bright|cheer/.test(e)) return 'happy';
  if (/reassur|warm|comfort|care|kalma|soft|mahinahon|kind|gentle/.test(e)) return 'reassuring';
  if (/reliev|exhale|hinga|peace|light|gaan|better/.test(e)) return 'relieved';
  if (/sad|lungkot|cry|iyak|down|heavy|bigat|tired|pagod|mahina/.test(e)) return 'sad';
  if (/anxi|nerv|kaba|worr|alala|stress|takot|scared|panic/.test(e)) return 'anxious';
  if (/embarrass|hiya|shy/.test(e)) return 'embarrassed';
  if (/confus|lito|unsure|wonder/.test(e)) return 'confused';
  if (/surpris|gulat|shock|realize|aha/.test(e)) return 'surprised';
  if (/angr|galit|frustrat|inis/.test(e)) return 'angry';
  if (/thought|think|reflect|isip|quiet|tahimik|ponder/.test(e)) return 'thoughtful';
  return 'neutral';
}

function choosePrimaryPresetId(
  text: string,
  emotion: ExpressionId,
  hasGrabbableProp: boolean,
  isSpeakerTurn: boolean,
  isListener: boolean,
  sceneIndex: number,
  presetSet: Set<string>,
  fallbackId: string
): string {
  const pick = (...ids: string[]): string => {
    for (const id of ids) {
      if (presetSet.has(id)) return id;
    }
    return fallbackId;
  };

  const t = text.toLowerCase();

  // Listener reacts attentively instead of freezing
  if (isListener) {
    if (emotion === 'reassuring' || emotion === 'happy') {
      return pick('idle_listening_warm', 'head_nod_yes', 'idle_breathe_soft');
    }
    if (emotion === 'sad' || emotion === 'anxious') {
      return pick('body_lean_in', 'social_comfort_pat', 'idle_listening_warm');
    }
    return pick(sceneIndex % 2 === 0 ? 'idle_listening_warm' : 'head_tilt_curious', 'idle_breathe_soft');
  }

  // Explicit physical actions mentioned in script
  if (hasGrabbableProp && /\b(reach|abot|grab|kuha|pick|dampot|hold|hawak|coffee|kape|mug|sip|inom|phone)\b/i.test(t)) {
    return pick('obj_reach_grab', 'gesture_open_hand_offer');
  }
  if (/\b(walk|lakad|step|hakbang|approach|lapit|punta|come|alis|go)\b/i.test(t)) {
    return pick('loco_approach_right', 'loco_walk_cycle');
  }
  if (/\b(run|takbo|jog|hurry|dali|bilis)\b/i.test(t)) {
    return pick('loco_jog_bounce', 'loco_walk_cycle');
  }
  if (/\b(jump|talon|leap|yay|hooray)\b/i.test(t)) {
    return pick('body_jump_land', 'emo_happy_bounce');
  }
  if (/\b(wave|kaway|hello|hi\b|kumusta|kamusta|hey)\b/i.test(t)) {
    return pick('gesture_wave_friendly', 'social_greet_bow');
  }
  if (/\b(shrug|ewan|ambot|not sure|di ko alam|hindi ko alam|maybe|siguro)\b/i.test(t)) {
    return pick('gesture_shrug_unsure', 'head_tilt_curious');
  }
  if (/\b(point|turo|look|tingin|see|kita|here|dito|that|iyan|iyon)\b/i.test(t)) {
    return pick('gesture_point_forward', 'gesture_open_hand_offer');
  }
  if (/\b(stretch|inat|breathe|hinga|relief|exhale|phew)\b/i.test(t)) {
    return pick('body_stretch_relief', 'emo_relieved_exhale');
  }
  if (/\b(push|tulak|move|galaw)\b/i.test(t)) {
    return pick('obj_push_effort', 'body_lean_in');
  }
  if (/\b(nod|oo|yes|tama|agree|sure)\b/i.test(t)) {
    return pick('head_nod_yes', 'idle_listening_warm');
  }
  if (/\b(no\b|hindi|wag|huwag|don'?t|never)\b/i.test(t)) {
    return pick('head_shake_no', 'gesture_open_hand_offer');
  }
  if (/\b(offer|bigay|share|hand|abot|comfort|dito lang)\b/i.test(t)) {
    return pick('social_comfort_pat', 'gesture_open_hand_offer');
  }

  // Emotion-driven acting fallback so characters never freeze
  switch (emotion) {
    case 'happy':
      return pick(isSpeakerTurn ? 'gesture_wave_friendly' : 'emo_happy_bounce', 'idle_breathe_soft');
    case 'reassuring':
      return pick('gesture_open_hand_offer', 'social_comfort_pat', 'idle_listening_warm');
    case 'relieved':
      return pick('emo_relieved_exhale', 'body_stretch_relief');
    case 'sad':
      return pick('emo_sad_slump', 'head_lower_sigh');
    case 'anxious':
      return pick('emo_anxious_fidget', 'loco_step_back');
    case 'embarrassed':
      return pick('react_recoil_shy', 'head_lower_sigh');
    case 'confused':
      return pick('gesture_shrug_unsure', 'head_tilt_curious');
    case 'surprised':
      return pick('react_surprised_hop', 'react_notice_turn');
    case 'thoughtful':
      return pick('emo_thoughtful_pause', 'body_lean_in');
    default:
      return pick(
        sceneIndex % 3 === 0 ? 'gesture_open_hand_offer' : sceneIndex % 3 === 1 ? 'body_lean_in' : 'idle_look_around',
        'idle_breathe_soft'
      );
  }
}

function chooseEnvironment(text: string, assetSet: Set<string>, requestedId?: string): string {
  if (requestedId && assetSet.has(requestedId)) return requestedId;
  for (const rule of ENV_KEYWORD_MAP) {
    if (rule.regex.test(text) && assetSet.has(rule.assetId)) return rule.assetId;
  }
  return assetSet.has('env_cozy_room') ? 'env_cozy_room' : 'env_minimal_stage';
}

function extractSceneProps(
  text: string,
  sceneId: string,
  assetMap: Map<string, PropAsset>,
  suggestedProps?: string[]
): { props: ScenePropInstance[]; grabbablePropId?: string; unsupported: string[] } {
  const props: ScenePropInstance[] = [];
  const addedAssets = new Set<string>();
  const unsupported: string[] = [];
  let grabbablePropId: string | undefined;

  const addAsset = (assetId: string, label: string, x: number, y: number, grabbable = false) => {
    const asset = assetMap.get(assetId);
    if (!asset || addedAssets.has(assetId)) return;
    addedAssets.add(assetId);
    const instanceId = `inst_${sceneId}_${assetId}`;
    props.push({
      instanceId,
      assetId,
      label,
      x,
      y,
      rotation: 0,
      scale: 1,
      zIndex: asset.layerDepth,
      visible: true,
    });
    if (grabbable && !grabbablePropId) {
      grabbablePropId = instanceId;
    }
  };

  for (const rule of PROP_KEYWORD_MAP) {
    if (rule.regex.test(text)) {
      addAsset(rule.assetId, rule.label, rule.x, rule.y, rule.grabbable);
    }
  }

  // Also map optional suggested props from AI scene planning
  if (Array.isArray(suggestedProps)) {
    for (const rawProp of suggestedProps) {
      const s = String(rawProp || '').trim();
      if (!s) continue;
      if (assetMap.has(s)) {
        const a = assetMap.get(s)!;
        addAsset(a.id, a.name, 480, 342, a.tags.includes('grab') || a.tags.includes('carry'));
        continue;
      }
      const match = PROP_KEYWORD_MAP.find((r) => r.regex.test(s));
      if (match) {
        addAsset(match.assetId, match.label, match.x, match.y, match.grabbable);
      } else {
        unsupported.push(`Unregistered prop suggestion: "${s}"`);
      }
    }
  }

  // Ensure a supporting wooden table exists when a tabletop prop is placed
  const hasTabletopProp = props.some((p) =>
    ['prop_ceramic_mug', 'prop_laptop', 'prop_open_notebook', 'prop_water_bottle', 'prop_smartphone'].includes(p.assetId)
  );
  if (hasTabletopProp && !addedAssets.has('prop_wood_table') && assetMap.has('prop_wood_table')) {
    addAsset('prop_wood_table', 'Low Wooden Side Table', 480, 382, false);
  }

  return { props, grabbablePropId, unsupported };
}

function chooseCameraForScene(
  emotion: ExpressionId,
  castCount: number,
  sceneIndex: number,
  hasProp: boolean,
  requested?: CameraPresetId
): CameraPresetId {
  if (requested && VALID_CAMERA_IDS.has(requested)) return requested;
  if (sceneIndex === 0) return castCount >= 2 ? 'wide' : 'medium';
  if (hasProp) return 'push_in';
  if (emotion === 'sad' || emotion === 'thoughtful' || emotion === 'anxious') return 'close_up';
  if (emotion === 'surprised') return 'low_angle';
  const cycle: CameraPresetId[] = castCount >= 2
    ? ['two_shot', 'medium', 'over_shoulder', 'push_in', 'pull_out']
    : ['medium', 'close_up', 'push_in', 'wide'];
  return cycle[sceneIndex % cycle.length];
}

function makeClip(params: {
  id: string;
  preset: MotionPreset;
  startTime: number;
  durationSec: number;
  expressionOverride?: ExpressionId;
  mirror?: boolean;
  intensity?: number;
  label?: string;
}): MotionClip {
  const dur = Math.max(0.45, Number(params.durationSec.toFixed(2)));
  return {
    id: params.id,
    presetId: params.preset.id,
    label: params.label || params.preset.name,
    startTime: Number(params.startTime.toFixed(2)),
    durationSec: dur,
    speed: 1,
    intensity: params.intensity ?? 1,
    mirror: Boolean(params.mirror),
    loop: params.preset.loopable,
    blendInSec: Math.min(params.preset.blendInSec, dur * 0.25),
    blendOutSec: Math.min(params.preset.blendOutSec, dur * 0.25),
    behavior: params.preset.behavior,
    expressionOverride: params.expressionOverride,
  };
}

/**
 * Compiles a ScriptDocument + Cast into executable scenes, non-frozen MotionClips,
 * prop instances & interaction events, camera keyframes, and synchronized captions.
 * Uses ONLY registered preset & asset IDs. Never uses eval/new Function.
 */
export function compileScriptToAnimation(
  script: ScriptDocument,
  cast: Character[],
  options: CompilationOptions
): CompilationResult {
  const issues: ValidationIssue[] = [];
  const presetMap = new Map(options.availablePresets.map((p) => [p.id, p]));
  const presetSet = new Set(presetMap.keys());
  const assetMap = new Map(options.availableAssets.map((a) => [a.id, a]));
  const assetSet = new Set(assetMap.keys());

  const fallbackPreset =
    presetMap.get('idle_breathe_soft') ?? options.availablePresets[0];

  if (!fallbackPreset) {
    return {
      scenes: [],
      tracks: [],
      interactionEvents: [],
      cameraTrack: [],
      captions: [],
      durationSec: 4,
      timingIsProvisional: true,
      stats: {
        sceneCount: 0,
        motionClipCount: 0,
        propInstanceCount: 0,
        interactionEventCount: 0,
        cameraKeyframeCount: 0,
        captionCount: 0,
        voiceOverLineCount: 0,
        dialogueLineCount: 0,
        lipSyncClipsDisabledForVO: 0,
      },
      issues: [
        {
          id: 'compile_no_presets',
          severity: 'error',
          module: 'motions',
          message: 'No motion presets are registered; cannot compile executable animation.',
        },
      ],
    };
  }

  const activeCast = cast.length > 0 ? cast : [];
  if (activeCast.length === 0) {
    issues.push({
      id: 'compile_no_cast',
      severity: 'warning',
      module: 'characters',
      message: 'Project has no characters. Add a character to see animated acting.',
    });
  }

  const wps = Math.max(1.0, Math.min(5.0, options.speakingRateWps ?? script.speakingRateWps ?? 2.4));
  const lipSyncVO = options.lipSyncVoiceOver ?? script.lipSyncVoiceOver ?? false;
  const hasExplicitLineTiming = script.lines.some(
    (l) => l.startTime !== undefined && l.endTime !== undefined
  );
  const timingIsProvisional = !hasExplicitLineTiming && !options.audioDurationSec;

  // Build scene blueprints either from AI-proposed plan or deterministic beat detection
  const rawBeats = script.beats.length > 0 ? script.beats : detectStoryBeats(script.lines, wps);
  const blueprints =
    options.proposedScenes && options.proposedScenes.length > 0
      ? options.proposedScenes.map((ps, idx) => ({
          id: `beat_ai_${idx + 1}`,
          title: ps.title || `Scene ${idx + 1}`,
          purpose: ps.purpose || 'Story beat',
          emotion: ps.emotionalBeat || 'neutral',
          lineIds: ps.lineIds.length > 0 ? ps.lineIds : rawBeats[idx]?.lineIds || [],
          characters: ps.characters,
          environmentAssetId: ps.environmentAssetId,
          suggestedProps: ps.suggestedProps,
          actionSummary: ps.actionSummary,
          reactionSummary: ps.reactionSummary,
          cameraPresetId: ps.cameraPresetId,
          estimatedDurationSec: Math.max(2, Number(ps.estimatedDurationSec) || 3),
          confidence: Number(ps.confidence) || 0.85,
          partIndex: rawBeats[idx]?.partIndex ?? 1,
        }))
      : rawBeats.map((b) => ({
          ...b,
          characters: undefined as string[] | undefined,
          environmentAssetId: undefined as string | undefined,
          suggestedProps: undefined as string[] | undefined,
          actionSummary: undefined as string | undefined,
          reactionSummary: undefined as string | undefined,
          cameraPresetId: undefined as CameraPresetId | undefined,
        }));

  // Guarantee at least one scene even if script only had headings/directions
  if (blueprints.length === 0 && script.rawSource.trim().length > 0) {
    blueprints.push({
      id: 'beat_fallback_1',
      title: 'Opening Scene',
      purpose: 'Setup',
      emotion: inferEmotionFromText(script.rawSource),
      lineIds: script.lines.map((l) => l.id),
      characters: undefined,
      environmentAssetId: undefined,
      suggestedProps: undefined,
      actionSummary: 'Opening acting pose',
      reactionSummary: 'Attentive listening',
      cameraPresetId: 'wide',
      estimatedDurationSec: estimateSpokenDuration(script.rawSource, wps),
      confidence: 0.6,
      partIndex: 1,
    });
  }

  // If real audio duration is known, proportionally scale provisional scene durations to match it exactly
  const rawTotalDur = blueprints.reduce((sum, b) => sum + Math.max(1.8, b.estimatedDurationSec), 0);
  const scaleToAudio =
    options.audioDurationSec && options.audioDurationSec > 0 && rawTotalDur > 0 && !hasExplicitLineTiming
      ? options.audioDurationSec / rawTotalDur
      : 1;

  const scenes: Scene[] = [];
  const charTrackClips = new Map<string, MotionClip[]>();
  for (const c of activeCast) charTrackClips.set(c.id, []);

  const interactionEvents: InteractionEvent[] = [];
  const cameraTrack: CameraKeyframe[] = [];
  const captions: CaptionCue[] = [];

  let cursor = 0;
  let propInstanceCount = 0;
  let lipSyncClipsDisabledForVO = 0;
  const lineMap = new Map<string, ScriptLine>(script.lines.map((l) => [l.id, l]));

  let voiceOverLineCount = 0;
  let dialogueLineCount = 0;
  for (const l of script.lines) {
    if (l.spokenText) {
      if (l.kind === 'dialogue' && !l.voiceOver) dialogueLineCount++;
      else voiceOverLineCount++;
    }
  }

  blueprints.forEach((bp, sIdx) => {
    const sceneId = `scene_${String(sIdx + 1).padStart(3, '0')}`;
    const beatLines = bp.lineIds.map((id) => lineMap.get(id)).filter((l): l is ScriptLine => Boolean(l));
    const spokenLines = beatLines.filter((l) => l.spokenText.trim().length > 0);
    const spokenText = spokenLines.map((l) => l.spokenText).join(' ');
    const directionText = beatLines
      .filter((l) => l.kind === 'direction')
      .map((l) => l.rawText)
      .join(' ');
    const tagText = beatLines
      .flatMap((l) => l.inlineTags || (l.emotionTag ? [l.emotionTag] : []))
      .join(' ');
    const analysisText = `${spokenText} ${directionText} ${tagText}`.trim();

    const expression = normalizeEmotionToExpression(`${bp.emotion} ${tagText}`);
    const dur = Math.max(
      1.8,
      Number((bp.estimatedDurationSec * scaleToAudio).toFixed(2))
    );
    const startTime = Number(cursor.toFixed(2));
    const endTime = Number((startTime + dur).toFixed(2));

    // Determine cast present in scene
    const mentionedSpeakers = new Set(
      [
        ...(bp.characters || []),
        ...beatLines.map((l) => l.speaker || ''),
      ]
        .map((n) => n.trim().toUpperCase())
        .filter((n) => n && n !== 'NARRATOR' && n !== 'VO' && n !== 'VOICE OVER')
    );

    const presentCast = activeCast.filter((c) => {
      if (mentionedSpeakers.size === 0) return true;
      return mentionedSpeakers.has(c.name.toUpperCase());
    });
    const usedCast = presentCast.length > 0 ? presentCast : activeCast.slice(0, 2);

    // Environment & Props
    const environmentAssetId = chooseEnvironment(analysisText, assetSet, bp.environmentAssetId);
    const { props, grabbablePropId, unsupported } = extractSceneProps(
      analysisText,
      sceneId,
      assetMap,
      bp.suggestedProps
    );
    propInstanceCount += props.length;

    const camPresetId = chooseCameraForScene(
      expression,
      usedCast.length,
      sIdx,
      Boolean(grabbablePropId),
      bp.cameraPresetId
    );

    // Add camera keyframe at scene start + gentle mid-scene beat cut/push if scene > 3.5s
    cameraTrack.push(
      createCameraKeyframeFromPreset(camPresetId, startTime, `${bp.title} (${camPresetId})`)
    );
    if (dur >= 3.8) {
      const midCam: CameraPresetId = camPresetId === 'close_up' ? 'medium' : 'push_in';
      const midKf = createCameraKeyframeFromPreset(midCam, startTime + dur * 0.58, `${bp.title} focus`);
      midKf.easing = 'easeInOutCubic';
      cameraTrack.push(midKf);
    }

    // Scene record
    const sceneActionNotes: string[] = [];
    if (bp.actionSummary) sceneActionNotes.push(bp.actionSummary);

    scenes.push({
      id: sceneId,
      order: sIdx,
      title: bp.title || `Scene ${sIdx + 1}`,
      purpose: bp.purpose,
      emotionalBeat: bp.emotion || expression,
      lineIds: bp.lineIds,
      narrationExcerpt: spokenText,
      environmentAssetId,
      characters: usedCast.map((c, ci) => ({
        characterId: c.id,
        x: usedCast.length === 1 ? 480 : ci === 0 ? 340 : 620,
        y: 412,
        facing: (usedCast.length === 1 ? 1 : ci === 0 ? 1 : -1) as 1 | -1,
        scale: 1,
        zIndex: 10 + ci,
      })),
      props,
      actionSummary: '', // filled below after motion clip compilation
      reactionSummary: bp.reactionSummary || `Expression: ${expression}`,
      cameraPresetId: camPresetId,
      startTime,
      durationSec: dur,
      transitionIn: sIdx === 0 ? 'fade' : sIdx % 3 === 0 ? 'fade' : 'cut',
      transitionDurationSec: sIdx === 0 ? 0.45 : 0.25,
      confidence: bp.confidence,
      missingAssets: [],
      unsupportedActions: unsupported,
      partIndex: bp.partIndex,
    });

    // Compile synchronized captions preserving exact spokenText (never rewriting wording)
    if (spokenLines.length > 0) {
      let lineCursor = startTime;
      const totalWords = spokenLines.reduce(
        (acc, l) => acc + Math.max(1, l.spokenText.split(/\s+/).filter(Boolean).length),
        0
      );
      spokenLines.forEach((l) => {
        const useExplicit = l.startTime !== undefined && l.endTime !== undefined && hasExplicitLineTiming;
        const wc = Math.max(1, l.spokenText.split(/\s+/).filter(Boolean).length);
        const lineDur = Math.max(0.8, (dur * wc) / totalWords);
        const cStart = useExplicit ? l.startTime! : lineCursor;
        const cEnd = useExplicit ? Math.max(cStart + 0.4, l.endTime!) : Math.min(endTime, lineCursor + lineDur);
        captions.push({
          id: `cap_${sceneId}_${l.id}`,
          startTimeSec: Number(cStart.toFixed(2)),
          endTimeSec: Number(cEnd.toFixed(2)),
          speaker: l.speaker,
          text: l.spokenText,
          lineId: l.id,
        });
        lineCursor = cEnd;
      });
    }

    // Compile real executable MotionClips for every character in the scene
    const leadChar = usedCast[0];
    let compiledGrabInScene = false;

    usedCast.forEach((char, ci) => {
      const clips = charTrackClips.get(char.id) || [];
      const isLead = ci === 0;
      const lineByChar = spokenLines.find(
        (l) => l.speaker && l.speaker.toUpperCase() === char.name.toUpperCase()
      );
      const isVoiceOverScene = spokenLines.every((l) => l.voiceOver !== false && l.kind !== 'dialogue');
      const shouldLipSync = Boolean(lineByChar && !lineByChar.voiceOver) || (lipSyncVO && isLead);
      if (isVoiceOverScene && isLead && !lipSyncVO) {
        lipSyncClipsDisabledForVO++;
      }

      const isListener = !isLead && (!lineByChar || spokenLines.length > 0 && !lineByChar);

      // 1. Primary scene acting clip (anticipation / action / reaction)
      const primaryId = choosePrimaryPresetId(
        analysisText,
        expression,
        Boolean(grabbablePropId) && isLead,
        shouldLipSync,
        isListener,
        sIdx,
        presetSet,
        fallbackPreset.id
      );
      const primaryPreset = presetMap.get(primaryId) ?? fallbackPreset;

      // Special synchronized prop choreography: reach -> contact -> attach -> carry -> release -> settle
      if (
        isLead &&
        grabbablePropId &&
        primaryPreset.id === 'obj_reach_grab' &&
        dur >= 3.2 &&
        presetSet.has('obj_carry_hold') &&
        presetSet.has('obj_place_release')
      ) {
        const grabPreset = presetMap.get('obj_reach_grab')!;
        const carryPreset = presetMap.get('obj_carry_hold')!;
        const releasePreset = presetMap.get('obj_place_release')!;

        const tGrab = Math.min(1.5, dur * 0.34);
        const tRelease = Math.min(1.3, dur * 0.28);
        const tCarry = Math.max(0.8, dur - tGrab - tRelease);

        clips.push(
          makeClip({
            id: `clip_${sceneId}_${char.id}_grab`,
            preset: grabPreset,
            startTime,
            durationSec: tGrab,
            expressionOverride: expression,
            label: `Reach & grab (${grabPreset.name})`,
          })
        );
        clips.push(
          makeClip({
            id: `clip_${sceneId}_${char.id}_carry`,
            preset: carryPreset,
            startTime: startTime + tGrab,
            durationSec: tCarry,
            expressionOverride: expression === 'sad' ? 'thoughtful' : 'reassuring',
            label: `Hold steady (${carryPreset.name})`,
          })
        );
        clips.push(
          makeClip({
            id: `clip_${sceneId}_${char.id}_release`,
            preset: releasePreset,
            startTime: startTime + tGrab + tCarry,
            durationSec: tRelease,
            expressionOverride: 'relieved',
            label: `Release & settle (${releasePreset.name})`,
          })
        );

        const targetProp = props.find((p) => p.instanceId === grabbablePropId);
        const surfY = targetProp?.y ?? 342;
        interactionEvents.push(
          {
            id: `ev_${sceneId}_approach`,
            timeSec: Number((startTime + tGrab * 0.2).toFixed(2)),
            type: 'approach',
            characterId: char.id,
            propInstanceId: grabbablePropId,
            anchor: 'rightHand',
            targetSurfaceY: surfY,
            note: 'Approach prop',
          },
          {
            id: `ev_${sceneId}_contact`,
            timeSec: Number((startTime + tGrab * 0.56).toFixed(2)),
            type: 'contact',
            characterId: char.id,
            propInstanceId: grabbablePropId,
            anchor: 'rightHand',
            targetSurfaceY: surfY,
            note: 'Hand contacts prop',
          },
          {
            id: `ev_${sceneId}_attach`,
            timeSec: Number((startTime + tGrab * 0.62).toFixed(2)),
            type: 'attach',
            characterId: char.id,
            propInstanceId: grabbablePropId,
            anchor: 'rightHand',
            offset: { x: 8, y: -2 },
            targetSurfaceY: surfY,
            note: 'Attached to right hand',
          },
          {
            id: `ev_${sceneId}_carry`,
            timeSec: Number((startTime + tGrab + 0.1).toFixed(2)),
            type: 'carry',
            characterId: char.id,
            propInstanceId: grabbablePropId,
            anchor: 'rightHand',
            offset: { x: 8, y: -2 },
            targetSurfaceY: surfY,
            note: 'Carrying prop',
          },
          {
            id: `ev_${sceneId}_release`,
            timeSec: Number((startTime + tGrab + tCarry + tRelease * 0.45).toFixed(2)),
            type: 'release',
            characterId: char.id,
            propInstanceId: grabbablePropId,
            anchor: 'rightHand',
            targetSurfaceY: surfY,
            physicsEnabled: true,
            note: 'Released onto surface',
          },
          {
            id: `ev_${sceneId}_settle`,
            timeSec: Number((endTime - 0.15).toFixed(2)),
            type: 'settle',
            characterId: char.id,
            propInstanceId: grabbablePropId,
            anchor: 'ground',
            targetSurfaceY: surfY,
            note: 'Settled cleanly',
          }
        );

        compiledGrabInScene = true;
        sceneActionNotes.push(`${char.name}: reach → hold → release ${targetProp?.label || 'prop'}`);
      } else {
        // Split longer beats into two distinct acting phrases (action + follow-through/reaction)
        if (dur >= 3.6) {
          const firstDur = Number((dur * 0.56).toFixed(2));
          const secondDur = Number((dur - firstDur).toFixed(2));
          clips.push(
            makeClip({
              id: `clip_${sceneId}_${char.id}_a`,
              preset: primaryPreset,
              startTime,
              durationSec: firstDur,
              expressionOverride: expression,
              mirror: !isLead,
              intensity: isLead ? 1.0 : 0.85,
            })
          );

          const followUpId = isLead
            ? presetSet.has('gesture_open_hand_offer') && primaryPreset.id !== 'gesture_open_hand_offer'
              ? 'gesture_open_hand_offer'
              : presetSet.has('trans_gesture_to_idle')
              ? 'trans_gesture_to_idle'
              : 'idle_breathe_soft'
            : presetSet.has('head_nod_yes')
            ? 'head_nod_yes'
            : 'idle_listening_warm';

          const followPreset = presetMap.get(followUpId) ?? fallbackPreset;
          clips.push(
            makeClip({
              id: `clip_${sceneId}_${char.id}_b`,
              preset: followPreset,
              startTime: startTime + firstDur,
              durationSec: secondDur,
              expressionOverride: expression,
              mirror: !isLead,
              intensity: isLead ? 0.92 : 0.8,
            })
          );
          sceneActionNotes.push(`${char.name}: ${primaryPreset.name} → ${followPreset.name}`);
        } else {
          clips.push(
            makeClip({
              id: `clip_${sceneId}_${char.id}_a`,
              preset: primaryPreset,
              startTime,
              durationSec: dur,
              expressionOverride: expression,
              mirror: !isLead,
              intensity: isLead ? 1.0 : 0.85,
            })
          );
          sceneActionNotes.push(`${char.name}: ${primaryPreset.name}`);
        }
      }

      // 2. Additive natural blink overlay so faces feel alive throughout every beat
      const blinkPreset = presetMap.get('idle_blink_natural');
      if (blinkPreset && dur >= 1.6) {
        clips.push(
          makeClip({
            id: `clip_${sceneId}_${char.id}_blink`,
            preset: blinkPreset,
            startTime: startTime + 0.3,
            durationSec: Math.max(1.2, dur - 0.5),
            label: 'Natural blink',
          })
        );
      }

      charTrackClips.set(char.id, clips);
    });

    scenes[sIdx].actionSummary =
      sceneActionNotes.join(' · ') ||
      (leadChar ? `${leadChar.name}: ${fallbackPreset.name}` : 'Scene acting');
    if (compiledGrabInScene) {
      scenes[sIdx].reactionSummary = 'Synchronized hand-to-prop contact & settle';
    }

    cursor = endTime;
  });

  // Ensure every track has clips ordered by startTime
  const tracks: TimelineTrack[] = activeCast.map((char, idx) => ({
    id: `trk_${char.id}`,
    kind: 'character',
    name: char.name,
    targetId: char.id,
    muted: false,
    hidden: false,
    locked: false,
    order: idx,
    clips: (charTrackClips.get(char.id) || []).sort((a, b) => a.startTime - b.startTime),
  }));

  const finalDuration = Math.max(
    options.audioDurationSec || 0,
    cursor,
    2
  );
  const motionClipCount = tracks.reduce((sum, tr) => sum + tr.clips.length, 0);

  if (motionClipCount === 0 && activeCast.length > 0) {
    issues.push({
      id: 'compile_zero_clips',
      severity: 'error',
      module: 'timeline',
      message: 'Compilation produced zero executable motion clips.',
    });
  }
  if (timingIsProvisional) {
    issues.push({
      id: 'compile_provisional_timing',
      severity: 'info',
      module: 'script',
      message: `Scene timings are provisional estimates at ${wps.toFixed(1)} words/sec (no narration audio or SRT/VTT timestamps attached).`,
    });
  }

  return {
    scenes,
    tracks,
    interactionEvents,
    cameraTrack: cameraTrack.sort((a, b) => a.timeSec - b.timeSec),
    captions,
    durationSec: Number(finalDuration.toFixed(2)),
    timingIsProvisional,
    stats: {
      sceneCount: scenes.length,
      motionClipCount,
      propInstanceCount,
      interactionEventCount: interactionEvents.length,
      cameraKeyframeCount: cameraTrack.length,
      captionCount: captions.length,
      voiceOverLineCount,
      dialogueLineCount,
      lipSyncClipsDisabledForVO,
    },
    issues,
  };
}

export function applyCompilationToProject(
  project: Project,
  compiled: CompilationResult
): Project {
  return {
    ...project,
    durationSec: compiled.durationSec,
    scenes: compiled.scenes,
    tracks: compiled.tracks,
    interactionEvents: compiled.interactionEvents,
    cameraTrack: compiled.cameraTrack,
    captions: compiled.captions,
    script: {
      ...project.script,
      timingIsProvisional: compiled.timingIsProvisional,
      updatedAt: new Date().toISOString(),
    },
    updatedAt: new Date().toISOString(),
  };
}
