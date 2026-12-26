import { useEffect, useRef } from 'react';
import type { EvaluatedFrame, MotionPreset, Project, PropAsset } from '../types/esn';
import { evaluateFrame } from '../engine/evaluator';
import { renderFrameToCanvas } from '../engine/renderer';

interface StudioCanvasProps {
  project: Project;
  presetsMap: Map<string, MotionPreset>;
  assetsMap: Map<string, PropAsset>;
  currentTime: number;
  showAnchors?: boolean;
  showSafeAreas?: boolean;
  pixelArtOverride?: boolean;
  className?: string;
  onFrameEvaluated?: (frame: EvaluatedFrame) => void;
}

export function StudioCanvas({
  project,
  presetsMap,
  assetsMap,
  currentTime,
  showAnchors = false,
  showSafeAreas,
  pixelArtOverride,
  className = '',
  onFrameEvaluated,
}: StudioCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const qualityMultiplier =
    project.renderProfile.previewQuality === 'proxy'
      ? 0.5
      : project.renderProfile.previewQuality === 'half'
      ? 0.7
      : 1;

  const canvasW = Math.round(project.logicalWidth * qualityMultiplier);
  const canvasH = Math.round(project.logicalHeight * qualityMultiplier);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (canvas.width !== canvasW || canvas.height !== canvasH) {
      canvas.width = canvasW;
      canvas.height = canvasH;
    }

    const frame = evaluateFrame(project, currentTime, presetsMap, assetsMap);
    renderFrameToCanvas(canvas, project, frame, assetsMap, {
      showAnchors,
      showSafeAreas: showSafeAreas ?? project.renderProfile.showSafeAreas,
      pixelArtOverride,
    });
    onFrameEvaluated?.(frame);
  }, [
    project,
    presetsMap,
    assetsMap,
    currentTime,
    showAnchors,
    showSafeAreas,
    pixelArtOverride,
    canvasW,
    canvasH,
    onFrameEvaluated,
  ]);

  return (
    <canvas
      ref={canvasRef}
      width={canvasW}
      height={canvasH}
      className={`block w-full h-auto rounded-md bg-[#0B0D12] ${
        (pixelArtOverride ?? project.renderProfile.pixelArtMode) ? 'pixelated' : ''
      } ${className}`}
    />
  );
}
