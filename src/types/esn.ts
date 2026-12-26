export type StudioModuleId =
  | 'dashboard'
  | 'script'
  | 'scenes'
  | 'characters'
  | 'motions'
  | 'assets'
  | 'references'
  | 'camera'
  | 'timeline'
  | 'render'
  | 'storage'
  | 'settings';

export type VisualProfile = 'pixel' | 'rigged2d' | 'hybrid';

export type LanguageCode = 'tl' | 'en' | 'taglish' | 'es' | 'ja' | 'other' | 'auto';

export type EasingType =
  | 'linear'
  | 'easeIn'
  | 'easeOut'
  | 'easeInOut'
  | 'easeOutCubic'
  | 'easeInOutCubic'
  | 'backOut'
  | 'bounceOut'
  | 'step';

export type ScriptLineKind =
  | 'dialogue'
  | 'narration'
  | 'direction'
  | 'heading'
  | 'sound_cue'
  | 'note';

export interface ScriptLine {
  id: string;
  lineNumber: number;
  rawText: string;
  spokenText: string;
  kind: ScriptLineKind;
  speaker?: string;
  emotionTag?: string;
  beatId?: string;
  startTime?: number; // Defined ONLY when sourced from SRT/VTT/ESN/user/audio alignment
  endTime?: number;
  pauseAfterSec?: number;
  partIndex?: number;
  voiceOver?: boolean; // True for narration lines (no lip-sync unless user enables)
  inlineTags?: string[]; // Preserved [bracketed] emotion/direction metadata tags
  ambiguous?: boolean; // Flagged for review without removing source text
  ambiguousReason?: string;
}

export interface StoryBeat {
  id: string;
  title: string;
  purpose: string;
  emotion: string;
  lineIds: string[];
  estimatedDurationSec: number;
  confidence: number; // 0..1
  partIndex: number;
}

export interface ScriptDocument {
  id: string;
  title: string;
  sourceFileName?: string;
  sourceFormat: 'txt' | 'md' | 'srt' | 'vtt' | 'json' | 'esn' | 'paste';
  detectedLanguage: LanguageCode;
  languageOverride?: LanguageCode;
  rawSource: string; // Preserved verbatim
  lines: ScriptLine[];
  beats: StoryBeat[];
  audioAssetId?: string;
  audioDurationSec?: number;
  speakingRateWps?: number; // Configurable words/sec for provisional timing
  timingIsProvisional?: boolean; // True when timestamps are estimated, not audio/SRT aligned
  lipSyncVoiceOver?: boolean; // Default false: voice-over does not lip-sync
  transcriptConfirmed: boolean;
  updatedAt: string;
}

export type PipelineStageId =
  | 'imported'
  | 'analyzed'
  | 'scenes_planned'
  | 'motion_compiled'
  | 'timeline_compiled'
  | 'preview_ready'
  | 'exported';

export type PipelineStageState = 'idle' | 'running' | 'done' | 'failed';

export interface PipelineStageInfo {
  id: PipelineStageId;
  label: string;
  state: PipelineStageState;
  detail?: string;
  error?: string;
}

export interface Vec2 {
  x: number;
  y: number;
}

export interface AnchorMap {
  root: Vec2;
  body: Vec2;
  head: Vec2;
  leftHand: Vec2;
  rightHand: Vec2;
  leftFoot: Vec2;
  rightFoot: Vec2;
  ground: Vec2;
  [customKey: string]: Vec2;
}

export type RigType = 'rounded2d' | 'sprite2d' | 'rigged2d' | 'ext_25d';

export interface CharacterProportions {
  bodyWidth: number;
  bodyHeight: number;
  headRadius: number;
  limbLength: number;
  strokeWidth: number;
  roundness: number; // 0..1
}

export interface CharacterPalette {
  primary: string;
  secondary: string;
  outline: string;
  blush: string;
  eye: string;
  accent: string;
}

export type ExpressionId =
  | 'neutral'
  | 'happy'
  | 'sad'
  | 'anxious'
  | 'embarrassed'
  | 'confused'
  | 'surprised'
  | 'angry'
  | 'relieved'
  | 'thoughtful'
  | 'reassuring'
  | 'blink';

export interface CharacterRig {
  rigType: RigType;
  proportions: CharacterProportions;
  pivots: Record<string, Vec2>;
  anchors: AnchorMap;
  compatibleMotionCategories: MotionCategory[];
}

export interface Character {
  id: string;
  name: string;
  role: string;
  artStyle: VisualProfile;
  palette: CharacterPalette;
  rig: CharacterRig;
  expressions: ExpressionId[];
  defaultExpression: ExpressionId;
  locked: boolean; // Project-level identity lock
  isVariantOf?: string;
  variantLabel?: string;
  notes?: string;
  version: string;
}

export type MotionCategory =
  | 'A_idle'
  | 'B_locomotion'
  | 'C_body'
  | 'D_gesture'
  | 'E_head_eye'
  | 'F_emotion'
  | 'G_reaction'
  | 'H_social'
  | 'I_object'
  | 'J_transition';

export interface RigPose {
  rootX?: number;
  rootY?: number;
  bodyTilt?: number; // degrees
  squash?: number; // vertical scale multiplier
  headAngle?: number;
  headOffsetY?: number;
  leftArmAngle?: number; // degrees from rest
  rightArmAngle?: number;
  leftArmReach?: number; // 0..1 extension
  rightArmReach?: number;
  leftLegAngle?: number;
  rightLegAngle?: number;
  eyeShiftX?: number;
  eyeShiftY?: number;
  blink?: number; // 0..1
  mouthOpen?: number; // 0..1
  expression?: ExpressionId;
  facing?: 1 | -1;
}

export interface MotionKeyframe {
  t: number; // normalized 0..1
  pose: RigPose;
  easing?: EasingType;
}

export interface MotionMarker {
  id: string;
  label: 'anticipation' | 'action' | 'contact' | 'followThrough' | 'settle' | 'custom';
  t: number; // normalized 0..1
  note?: string;
}

export interface PresetContactEvent {
  t: number; // normalized 0..1
  type: 'contact' | 'grab' | 'release';
  anchor: keyof AnchorMap;
}

export interface MotionPreset {
  id: string;
  name: string;
  category: MotionCategory;
  tags: string[];
  compatibleRigTypes: RigType[];
  description: string;
  startState: string;
  endState: string;
  minDurationSec: number;
  maxDurationSec: number;
  defaultDurationSec: number;
  channels: Array<keyof RigPose>;
  keyframes: MotionKeyframe[];
  defaultEasing: EasingType;
  markers: MotionMarker[];
  blendInSec: number;
  blendOutSec: number;
  loopable: boolean;
  behavior: 'override' | 'additive';
  hasRootMotion: boolean;
  contactEvents?: PresetContactEvent[];
  basePresetId?: string;
  variantParams?: {
    mirror?: boolean;
    speedScale?: number;
    intensity?: number;
    direction?: 'left' | 'right' | 'center';
  };
  favorite?: boolean;
  version: string;
  validationStatus: 'verified' | 'draft' | 'imported' | 'warning';
}

export type AssetCategory =
  | 'everyday_props'
  | 'furniture_interiors'
  | 'technology'
  | 'nature'
  | 'weather_atmosphere'
  | 'food_drink'
  | 'transport_city'
  | 'story_symbols'
  | 'environment_kits'
  | 'surface_materials'
  | 'fx';

export type AssetType =
  | 'sprite'
  | 'vector'
  | 'image'
  | 'procedural'
  | 'material'
  | 'effect'
  | 'environment';

export interface AssetPhysicsDefaults {
  weight: number; // 0.1..10
  gravity: number; // px/s^2
  bounce: number; // 0..0.9
  drag: number; // 0..1
  settleTolerance: number;
}

export interface PropAsset {
  id: string;
  name: string;
  category: AssetCategory;
  tags: string[];
  assetType: AssetType;
  proceduralRecipe?: string; // Key for deterministic Canvas 2D renderer
  dataUrl?: string; // Small thumbnail or vector SVG
  opfsKey?: string; // Large binary asset key in OPFS
  contentHash?: string; // SHA-256 for deduplication
  dimensions: { width: number; height: number };
  nativeScale: number;
  pivot: Vec2; // Normalized 0..1
  anchors: Record<string, Vec2>;
  contactPoint: Vec2; // Normalized bottom/grip point
  layerDepth: number; // Lower = behind, higher = in front
  allowedTransforms: {
    translate: boolean;
    rotate: boolean;
    scale: boolean;
    flip: boolean;
  };
  physics: AssetPhysicsDefaults;
  compatibleProfiles: VisualProfile[];
  license: string;
  source: string;
  byteSize: number;
  storageLocation: 'procedural' | 'indexeddb' | 'opfs' | 'fs_handle';
  isPlaceholder: boolean;
  favorite?: boolean;
  version: string;
  validationStatus: 'verified' | 'imported' | 'placeholder';
}

export interface MaterialAsset extends PropAsset {
  materialKind:
    | 'wood'
    | 'metal'
    | 'glass'
    | 'fabric'
    | 'paper'
    | 'stone'
    | 'plastic'
    | 'rubber'
    | 'liquid'
    | 'emissive'
    | 'pixel_texture';
  baseColor: string;
  secondaryColor: string;
  roughness: number; // 0..1
  patternScale: number;
}

export interface SceneCharacterInstance {
  visible?: boolean;
  characterId: string;
  x: number; // Stage normalized or world px (base 960x540 logical space)
  y: number;
  facing: 1 | -1;
  scale: number;
  zIndex: number;
}

export type EsnPropAttachment =
  | 'ground'
  | 'wall'
  | 'center'
  | 'leftHand'
  | 'rightHand'
  | 'aboveHead';

export interface ScenePropInstance {
  instanceId: string;
  assetId: string;
  label: string;
  x: number;
  y: number;
  rotation: number;
  scale: number;
  zIndex: number;
  visible: boolean;
  attach?: EsnPropAttachment;
}

export interface Scene {
  id: string;
  order: number;
  title: string;
  purpose: string;
  emotionalBeat: string;
  lineIds: string[];
  narrationExcerpt: string;
  environmentAssetId?: string;
  characters: SceneCharacterInstance[];
  props: ScenePropInstance[];
  actionSummary: string;
  reactionSummary: string;
  cameraPresetId: CameraPresetId;
  startTime: number;
  durationSec: number;
  transitionIn: 'cut' | 'fade' | 'slide' | 'wipe';
  transitionDurationSec: number;
  confidence: number;
  missingAssets: string[];
  unsupportedActions: string[];
  partIndex: number;
}

export interface MotionClip {
  id: string;
  presetId: string;
  label: string;
  startTime: number;
  durationSec: number;
  speed: number;
  intensity: number;
  mirror: boolean;
  loop: boolean;
  blendInSec: number;
  blendOutSec: number;
  easingOverride?: EasingType;
  behavior: 'override' | 'additive';
  offsetX?: number;
  offsetY?: number;
  targetFacing?: 1 | -1;
  expressionOverride?: ExpressionId;
}

export interface PropKeyframe {
  t: number; // Timeline seconds
  x: number;
  y: number;
  rotation: number;
  scale: number;
  easing: EasingType;
  opacity?: number;
}

export type TrackKind = 'audio' | 'character' | 'prop' | 'material' | 'camera' | 'caption' | 'fx';

export interface TimelineTrack {
  id: string;
  kind: TrackKind;
  name: string;
  targetId?: string; // characterId, propInstanceId, assetId, etc.
  sceneId?: string;
  muted: boolean;
  hidden: boolean;
  locked: boolean;
  order: number;
  clips: MotionClip[];
  propKeyframes?: PropKeyframe[];
}

export type InteractionEventType =
  | 'approach'
  | 'contact'
  | 'grab'
  | 'attach'
  | 'carry'
  | 'release'
  | 'settle'
  | 'custom';

export interface InteractionEvent {
  id: string;
  timeSec: number;
  type: InteractionEventType;
  characterId: string;
  propInstanceId: string;
  anchor: keyof AnchorMap;
  targetSurfaceY?: number;
  offset?: Vec2;
  physicsEnabled?: boolean;
  note?: string;
}

export interface AttachmentState {
  propInstanceId: string;
  attachedToCharacterId: string | null;
  anchor: keyof AnchorMap;
  offset: Vec2;
  phase: 'free' | 'approaching' | 'contact' | 'attached' | 'carrying' | 'released' | 'settled';
  releaseTimeSec?: number;
  releasePos?: Vec2;
  releaseVel?: Vec2;
  surfaceY?: number;
}

export type CameraPresetId =
  | 'wide'
  | 'two_shot'
  | 'medium'
  | 'close_up'
  | 'push_in'
  | 'pull_out'
  | 'pan_left'
  | 'pan_right'
  | 'tilt_up'
  | 'track'
  | 'profile'
  | 'low_angle'
  | 'high_angle'
  | 'over_shoulder'
  | 'pov';

export interface CameraKeyframe {
  id: string;
  timeSec: number;
  presetId: CameraPresetId;
  x: number; // Center X in logical canvas coordinates
  y: number; // Center Y
  zoom: number;
  rotation: number;
  easing: EasingType;
  note?: string;
}

export interface AudioTrackData {
  id: string;
  name: string;
  fileName: string;
  mimeType: string;
  durationSec: number;
  sampleRate?: number;
  waveformPeaks: number[]; // Normalized 0..1
  startTimeSec: number;
  volume: number;
  muted: boolean;
  opfsKey?: string;
  objectUrl?: string;
  storageLocation: 'opfs' | 'indexeddb' | 'memory';
  byteSize: number;
  contentHash?: string;
}

export interface CaptionCue {
  id: string;
  startTimeSec: number;
  endTimeSec: number;
  speaker?: string;
  text: string;
  lineId?: string;
}

export interface ReferenceMarker {
  id: string;
  timeSec: number;
  kind: 'pose' | 'action_start' | 'contact' | 'follow_through' | 'settle' | 'camera_cut';
  label: string;
  note: string;
  source: 'manual' | 'gemini';
}

export interface ReferenceMotionProfile {
  id: string;
  name: string;
  sourceClipName?: string;
  clipDurationSec?: number;
  fpsEstimate?: number;
  markers: ReferenceMarker[];
  notes: string;
  shotBreakdown: string;
  timingStyle: 'snappy' | 'balanced' | 'deliberate' | 'bouncy';
  defaultEasing: EasingType;
  spacingRatio: number; // 0..1
  cameraRhythmSec: number;
  transitionStyle: 'cut' | 'fade' | 'slide' | 'wipe';
  actingIntensity: number; // 0.3..1.8
  aiObservations?: string;
  disclaimer: 'calibration_profile_only';
  createdAt: string;
  updatedAt: string;
}

export interface RenderProfile {
  width: number;
  height: number;
  fps: number;
  pixelArtMode: boolean;
  pixelScale: number; // Integer scale factor (e.g., 3 or 4)
  snapCameraToGrid: boolean;
  showSafeAreas: boolean;
  preferredFormat: 'mp4' | 'webm' | 'png_zip';
  videoBitrateBps: number;
  includeAudio: boolean;
  includeCaptions: boolean;
  previewQuality: 'full' | 'half' | 'proxy';
}

export interface ValidationIssue {
  id: string;
  severity: 'error' | 'warning' | 'info';
  module: StudioModuleId;
  message: string;
  line?: number;
  column?: number;
  field?: string;
  suggestion?: string;
}

export interface Project {
  id: string;
  schemaVersion: string;
  name: string;
  description: string;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
  language: LanguageCode;
  visualProfile: VisualProfile;
  logicalWidth: number; // Base coordinate space: 960
  logicalHeight: number; // Base coordinate space: 540
  durationSec: number;
  script: ScriptDocument;
  cast: Character[];
  scenes: Scene[];
  tracks: TimelineTrack[];
  interactionEvents: InteractionEvent[];
  cameraTrack: CameraKeyframe[];
  audioTracks: AudioTrackData[];
  captions: CaptionCue[];
  renderProfile: RenderProfile;
  activeReferenceProfileId?: string;
  unknownFields?: Record<string, unknown>;
}

export interface StorageRecord {
  id: string;
  kind: 'project' | 'asset' | 'audio' | 'reference_clip' | 'pack';
  name: string;
  byteSize: number;
  contentHash?: string;
  location: 'indexeddb' | 'opfs' | 'fs_handle' | 'procedural';
  createdAt: string;
}

export interface ServerCapabilities {
  ffmpegAvailable: boolean;
  ffprobeAvailable: boolean;
  h264Encoder: string | null;
  aacEncoder: boolean;
  geminiConfigured: boolean;
  nodeVersion: string;
}

export interface ExportValidationReport {
  ok: boolean;
  format: 'mp4' | 'webm' | 'png_zip';
  codec: string;
  container: string;
  width: number;
  height: number;
  fps: number;
  durationSec: number;
  hasAudio: boolean;
  audioCodec?: string;
  sampleRate?: number;
  channels?: number;
  audioSyncNote?: string;
  byteSize: number;
  fileName: string;
  encoderPath: 'server_ffmpeg' | 'webcodecs_mp4_muxer' | 'media_recorder_webm' | 'jszip_frames';
  playableInBrowser: boolean;
  notes: string[];
  blobUrl?: string;
}

export interface EvaluatedCharacter {
  character: Character;
  instance: SceneCharacterInstance;
  pose: Required<RigPose>;
  worldAnchors: AnchorMap;
  activePresetIds: string[];
}

export interface EvaluatedProp {
  instance: ScenePropInstance;
  asset: PropAsset;
  x: number;
  y: number;
  rotation: number;
  scale: number;
  opacity: number;
  attachment: AttachmentState;
}

export interface EvaluatedCamera {
  x: number;
  y: number;
  zoom: number;
  rotation: number;
  presetId: CameraPresetId;
}

export interface EvaluatedFrame {
  timeSec: number;
  scene: Scene | null;
  sceneTransitionProgress: number; // 0..1
  characters: EvaluatedCharacter[];
  props: EvaluatedProp[];
  camera: EvaluatedCamera;
  activeCaptions: CaptionCue[];
  activeEvents: InteractionEvent[];
}
