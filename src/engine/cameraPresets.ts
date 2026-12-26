import type { CameraPresetId, CameraKeyframe } from '../types/esn';

export interface CameraPresetDef {
  id: CameraPresetId;
  label: string;
  description: string;
  x: number;
  y: number;
  zoom: number;
  rotation: number;
}

export const CAMERA_PRESETS: CameraPresetDef[] = [
  { id: 'wide', label: 'Wide Shot', description: 'Full stage establishing frame showing environment and cast.', x: 480, y: 270, zoom: 1.0, rotation: 0 },
  { id: 'two_shot', label: 'Two-Shot', description: 'Balanced framing centered on two conversing characters.', x: 480, y: 282, zoom: 1.15, rotation: 0 },
  { id: 'medium', label: 'Medium', description: 'Waist-up emotional acting and hand gesture emphasis.', x: 435, y: 292, zoom: 1.35, rotation: 0 },
  { id: 'close_up', label: 'Close-Up', description: 'Tight framing on face, eyes, and delicate reactions.', x: 355, y: 292, zoom: 1.95, rotation: 0 },
  { id: 'push_in', label: 'Push-In', description: 'Gentle forward focus keyframe toward the story beat.', x: 465, y: 288, zoom: 1.28, rotation: 0 },
  { id: 'pull_out', label: 'Pull-Out', description: 'Gradual reveal pulling back to the full room.', x: 480, y: 270, zoom: 0.96, rotation: 0 },
  { id: 'pan_left', label: 'Pan Left', description: 'Frames left side of the stage.', x: 330, y: 275, zoom: 1.18, rotation: 0 },
  { id: 'pan_right', label: 'Pan Right', description: 'Frames right side of the stage.', x: 630, y: 275, zoom: 1.18, rotation: 0 },
  { id: 'tilt_up', label: 'Tilt Up', description: 'Shifts sightline upward toward window or symbols.', x: 480, y: 215, zoom: 1.15, rotation: 0 },
  { id: 'track', label: 'Track Follow', description: 'Keeps moving subject smoothly near center third.', x: 420, y: 288, zoom: 1.25, rotation: 0 },
  { id: 'profile', label: 'Profile Angle', description: 'Flat side-on composition emphasizing silhouettes.', x: 480, y: 295, zoom: 1.22, rotation: 0 },
  { id: 'low_angle', label: 'Low Angle', description: 'Subtly tilted upward framing for presence.', x: 480, y: 315, zoom: 1.2, rotation: -1.5 },
  { id: 'high_angle', label: 'High Angle', description: 'Subtly elevated perspective for vulnerability.', x: 480, y: 245, zoom: 1.12, rotation: 1.5 },
  { id: 'over_shoulder', label: 'Over-Shoulder', description: 'Intimate conversational emphasis toward friend.', x: 560, y: 288, zoom: 1.38, rotation: 0 },
  { id: 'pov', label: 'POV Focus', description: 'Subjective framing centered straight ahead.', x: 480, y: 290, zoom: 1.5, rotation: 0 },
];

export function createCameraKeyframeFromPreset(
  presetId: CameraPresetId,
  timeSec: number,
  note?: string
): CameraKeyframe {
  const def = CAMERA_PRESETS.find((p) => p.id === presetId) ?? CAMERA_PRESETS[0];
  return {
    id: `cam_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
    timeSec: Number(timeSec.toFixed(2)),
    presetId: def.id,
    x: def.x,
    y: def.y,
    zoom: def.zoom,
    rotation: def.rotation,
    easing: 'easeInOut',
    note: note ?? def.label,
  };
}
