import type {
  Character,
  EvaluatedCharacter,
  EvaluatedFrame,
  ExpressionId,
  Project,
  PropAsset,
} from '../types/esn';
import { clamp } from './easing';

export interface RenderOptions {
  showAnchors?: boolean;
  showSafeAreas?: boolean;
  pixelArtOverride?: boolean;
  qualityScale?: number; // 0.35..1.0 for proxy preview
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

export function drawEnvironment(
  ctx: CanvasRenderingContext2D,
  recipe: string | undefined,
  w: number,
  h: number,
  timeSec: number
) {
  if (recipe === 'env_cafe') {
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, '#2B221B');
    grad.addColorStop(0.75, '#3E2E23');
    grad.addColorStop(1, '#261C15');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    // Wainscoting
    ctx.fillStyle = '#4B3629';
    ctx.fillRect(0, 290, w, 126);
    ctx.fillStyle = '#1E1610';
    ctx.fillRect(0, 416, w, h - 416);
    // Subtle menu board
    ctx.fillStyle = '#1A1E24';
    ctx.fillRect(110, 86, 150, 96);
    ctx.strokeStyle = '#6D523F';
    ctx.lineWidth = 4;
    ctx.strokeRect(110, 86, 150, 96);
    return;
  }

  if (recipe === 'env_park') {
    const sky = ctx.createLinearGradient(0, 0, 0, 340);
    sky.addColorStop(0, '#1B2538');
    sky.addColorStop(1, '#3A4A64');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);
    // Soft distant hills
    ctx.fillStyle = '#253734';
    ctx.beginPath();
    ctx.ellipse(240, 380, 320, 90, 0, 0, Math.PI * 2);
    ctx.ellipse(720, 385, 360, 100, 0, 0, Math.PI * 2);
    ctx.fill();
    // Walkway
    ctx.fillStyle = '#333A46';
    ctx.fillRect(0, 390, w, h - 390);
    ctx.fillStyle = '#272D36';
    ctx.fillRect(0, 416, w, h - 416);
    // Subtle moon
    ctx.fillStyle = '#EAE4C8';
    ctx.beginPath();
    ctx.arc(810, 88, 28, 0, Math.PI * 2);
    ctx.fill();
    return;
  }

  if (recipe === 'env_stage') {
    ctx.fillStyle = '#161B24';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#1E2531';
    ctx.fillRect(0, 416, w, h - 416);
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, 416);
    ctx.lineTo(w, 416);
    ctx.stroke();
    return;
  }

  // Default: Cozy quiet study room
  const wallGrad = ctx.createLinearGradient(0, 0, 0, 416);
  wallGrad.addColorStop(0, '#1B2230');
  wallGrad.addColorStop(1, '#273041');
  ctx.fillStyle = wallGrad;
  ctx.fillRect(0, 0, w, 416);

  // Subtle vertical wallpaper stripes
  ctx.fillStyle = 'rgba(255,255,255,0.02)';
  for (let x = 0; x < w; x += 64) {
    ctx.fillRect(x, 0, 18, 416);
  }

  // Baseboard
  ctx.fillStyle = '#151A24';
  ctx.fillRect(0, 398, w, 18);

  // Wooden floor
  ctx.fillStyle = '#332924';
  ctx.fillRect(0, 416, w, h - 416);
  ctx.fillStyle = '#29201C';
  for (let y = 438; y < h; y += 26) {
    ctx.fillRect(0, y, w, 2);
  }

  // Soft daylight pool
  const pulse = 0.08 + Math.sin(timeSec * 0.6) * 0.015;
  ctx.fillStyle = `rgba(229, 169, 60, ${pulse})`;
  ctx.beginPath();
  ctx.moveTo(400, 195);
  ctx.lineTo(560, 195);
  ctx.lineTo(660, 430);
  ctx.lineTo(310, 430);
  ctx.closePath();
  ctx.fill();
}

export function drawProceduralProp(
  ctx: CanvasRenderingContext2D,
  asset: PropAsset,
  timeSec: number
) {
  const { width: w, height: h } = asset.dimensions;
  const r = asset.proceduralRecipe || '';

  ctx.save();
  switch (r) {
    case 'mug_ceramic': {
      // Handle
      ctx.strokeStyle = '#E6DCD1';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(w * 0.3, -h * 0.45, 7, -Math.PI * 0.55, Math.PI * 0.55);
      ctx.stroke();
      // Body
      drawRoundedRect(ctx, -w * 0.42, -h * 0.92, w * 0.72, h * 0.92, 6);
      ctx.fillStyle = '#F3EBE1';
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#1E232B';
      ctx.stroke();
      // Amber band
      ctx.fillStyle = '#D99E2B';
      ctx.fillRect(-w * 0.4, -h * 0.56, w * 0.68, 7);
      // Coffee top rim
      ctx.fillStyle = '#5C3A21';
      ctx.fillRect(-w * 0.34, -h * 0.9, w * 0.56, 5);
      // Animated steam wisps
      ctx.strokeStyle = 'rgba(241,245,249,0.5)';
      ctx.lineWidth = 2;
      for (let i = 0; i < 2; i++) {
        const phase = (timeSec * 1.4 + i * 0.5) % 1;
        const sx = -8 + i * 10 + Math.sin(timeSec * 3 + i) * 3;
        const sy = -h - phase * 18;
        ctx.globalAlpha = 1 - phase;
        ctx.beginPath();
        ctx.moveTo(sx, sy + 8);
        ctx.quadraticCurveTo(sx + 4, sy + 4, sx - 2, sy);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      break;
    }
    case 'table_wood': {
      // Tabletop
      drawRoundedRect(ctx, -w / 2, -h, w, 14, 3);
      ctx.fillStyle = '#8B5E3C';
      ctx.fill();
      ctx.strokeStyle = '#1C1511';
      ctx.lineWidth = 3;
      ctx.stroke();
      // Highlight edge
      ctx.fillStyle = '#A8744B';
      ctx.fillRect(-w / 2 + 4, -h + 2, w - 8, 4);
      // Legs
      ctx.fillStyle = '#6B442A';
      ctx.fillRect(-w / 2 + 12, -h + 14, 10, h - 14);
      ctx.strokeRect(-w / 2 + 12, -h + 14, 10, h - 14);
      ctx.fillRect(w / 2 - 22, -h + 14, 10, h - 14);
      ctx.strokeRect(w / 2 - 22, -h + 14, 10, h - 14);
      break;
    }
    case 'chair_wood': {
      ctx.fillStyle = '#734B30';
      ctx.strokeStyle = '#1B1410';
      ctx.lineWidth = 3;
      // Backrest
      ctx.fillRect(-w * 0.35, -h, w * 0.7, 16);
      ctx.strokeRect(-w * 0.35, -h, w * 0.7, 16);
      ctx.fillRect(-w * 0.32, -h + 16, 8, 34);
      ctx.fillRect(w * 0.32 - 8, -h + 16, 8, 34);
      // Seat
      ctx.fillRect(-w * 0.45, -h * 0.42, w * 0.9, 10);
      ctx.strokeRect(-w * 0.45, -h * 0.42, w * 0.9, 10);
      // Legs
      ctx.fillRect(-w * 0.4, -h * 0.42 + 10, 8, h * 0.42 - 10);
      ctx.fillRect(w * 0.4 - 8, -h * 0.42 + 10, 8, h * 0.42 - 10);
      break;
    }
    case 'lamp_desk': {
      // Soft halo
      const halo = ctx.createRadialGradient(0, -h * 0.78, 4, 0, -h * 0.78, 60);
      halo.addColorStop(0, 'rgba(229,169,60,0.32)');
      halo.addColorStop(1, 'rgba(229,169,60,0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(0, -h * 0.78, 60, 0, Math.PI * 2);
      ctx.fill();
      // Base
      ctx.fillStyle = '#3B4252';
      ctx.strokeStyle = '#161A22';
      ctx.lineWidth = 3;
      drawRoundedRect(ctx, -18, -8, 36, 8, 3);
      ctx.fill();
      ctx.stroke();
      // Stem
      ctx.beginPath();
      ctx.moveTo(0, -8);
      ctx.lineTo(0, -h * 0.65);
      ctx.strokeStyle = '#64748B';
      ctx.lineWidth = 5;
      ctx.stroke();
      // Shade
      ctx.beginPath();
      ctx.moveTo(-22, -h * 0.62);
      ctx.lineTo(-12, -h * 0.92);
      ctx.lineTo(12, -h * 0.92);
      ctx.lineTo(22, -h * 0.62);
      ctx.closePath();
      ctx.fillStyle = '#E5A93C';
      ctx.fill();
      ctx.strokeStyle = '#1C1914';
      ctx.lineWidth = 3;
      ctx.stroke();
      break;
    }
    case 'window_day': {
      ctx.fillStyle = '#2F4668';
      ctx.fillRect(-w / 2, -h / 2, w, h);
      // Warm morning sky band
      const sky = ctx.createLinearGradient(0, -h / 2, 0, h / 2);
      sky.addColorStop(0, '#3C5A82');
      sky.addColorStop(0.7, '#7591AD');
      sky.addColorStop(1, '#E2BE8D');
      ctx.fillStyle = sky;
      ctx.fillRect(-w / 2 + 6, -h / 2 + 6, w - 12, h - 12);
      // Mullions
      ctx.strokeStyle = '#1E2531';
      ctx.lineWidth = 8;
      ctx.strokeRect(-w / 2, -h / 2, w, h);
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(0, -h / 2);
      ctx.lineTo(0, h / 2);
      ctx.moveTo(-w / 2, 0);
      ctx.lineTo(w / 2, 0);
      ctx.stroke();
      break;
    }
    case 'plant_pot': {
      // Leaves
      ctx.fillStyle = '#3E7B5A';
      ctx.strokeStyle = '#182A20';
      ctx.lineWidth = 3;
      const sway = Math.sin(timeSec * 1.1) * 3;
      const leafPaths = [
        { cx: -14 + sway, cy: -h * 0.72, rx: 12, ry: 22, rot: -0.45 },
        { cx: 14 + sway, cy: -h * 0.7, rx: 12, ry: 22, rot: 0.45 },
        { cx: sway * 0.8, cy: -h * 0.85, rx: 11, ry: 24, rot: 0 },
      ];
      for (const lp of leafPaths) {
        ctx.save();
        ctx.translate(lp.cx, lp.cy);
        ctx.rotate(lp.rot);
        ctx.beginPath();
        ctx.ellipse(0, 0, lp.rx, lp.ry, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
      // Pot
      ctx.beginPath();
      ctx.moveTo(-20, -34);
      ctx.lineTo(20, -34);
      ctx.lineTo(14, 0);
      ctx.lineTo(-14, 0);
      ctx.closePath();
      ctx.fillStyle = '#B86B43';
      ctx.fill();
      ctx.strokeStyle = '#1C1510';
      ctx.stroke();
      ctx.fillStyle = '#9C5532';
      ctx.fillRect(-22, -40, 44, 8);
      ctx.strokeRect(-22, -40, 44, 8);
      break;
    }
    case 'notebook': {
      ctx.fillStyle = '#EDE6D6';
      ctx.strokeStyle = '#1E232B';
      ctx.lineWidth = 3;
      ctx.fillRect(-w / 2, -h * 0.7, w / 2, h * 0.7);
      ctx.strokeRect(-w / 2, -h * 0.7, w / 2, h * 0.7);
      ctx.fillRect(0, -h * 0.7, w / 2, h * 0.7);
      ctx.strokeRect(0, -h * 0.7, w / 2, h * 0.7);
      ctx.fillStyle = '#94A3B8';
      for (let y = -h * 0.56; y < -6; y += 7) {
        ctx.fillRect(-w / 2 + 6, y, w / 2 - 12, 2);
        ctx.fillRect(6, y, w / 2 - 12, 2);
      }
      break;
    }
    case 'phone': {
      drawRoundedRect(ctx, -w / 2, -h, w, h, 4);
      ctx.fillStyle = '#1E293B';
      ctx.fill();
      ctx.strokeStyle = '#0F172A';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = '#60A5FA';
      ctx.fillRect(-w / 2 + 3, -h + 5, w - 6, h - 11);
      break;
    }
    case 'laptop': {
      ctx.fillStyle = '#334155';
      ctx.strokeStyle = '#0F172A';
      ctx.lineWidth = 3;
      ctx.fillRect(-w * 0.42, -h, w * 0.84, h * 0.72);
      ctx.strokeRect(-w * 0.42, -h, w * 0.84, h * 0.72);
      ctx.fillStyle = '#1E293B';
      ctx.fillRect(-w * 0.36, -h + 5, w * 0.72, h * 0.56);
      // Base
      ctx.fillStyle = '#475569';
      ctx.fillRect(-w * 0.5, -h * 0.28, w, h * 0.16);
      ctx.strokeRect(-w * 0.5, -h * 0.28, w, h * 0.16);
      break;
    }
    case 'bag': {
      drawRoundedRect(ctx, -w / 2, -h, w, h, 10);
      ctx.fillStyle = '#475569';
      ctx.fill();
      ctx.strokeStyle = '#1B2028';
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.fillStyle = '#E5A93C';
      drawRoundedRect(ctx, -w * 0.34, -h * 0.45, w * 0.68, h * 0.32, 4);
      ctx.fill();
      ctx.stroke();
      break;
    }
    case 'bottle': {
      drawRoundedRect(ctx, -w * 0.42, -h * 0.8, w * 0.84, h * 0.8, 5);
      ctx.fillStyle = '#93C5FD';
      ctx.fill();
      ctx.strokeStyle = '#1E293B';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = '#3B82F6';
      ctx.fillRect(-w * 0.32, -h * 0.96, w * 0.64, h * 0.16);
      break;
    }
    case 'headphones': {
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(0, -h * 0.42, w * 0.38, Math.PI, 0);
      ctx.stroke();
      ctx.fillStyle = '#E5A93C';
      drawRoundedRect(ctx, -w * 0.48, -h * 0.52, 12, 22, 4);
      ctx.fill();
      drawRoundedRect(ctx, w * 0.48 - 12, -h * 0.52, 12, 22, 4);
      ctx.fill();
      break;
    }
    case 'symbol_heart': {
      const bob = Math.sin(timeSec * 3) * 4;
      ctx.translate(0, bob);
      ctx.fillStyle = '#E06C75';
      ctx.strokeStyle = '#1E1A22';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(0, 6);
      ctx.bezierCurveTo(-18, -8, -22, -26, -8, -28);
      ctx.bezierCurveTo(-2, -29, 0, -22, 0, -22);
      ctx.bezierCurveTo(0, -22, 2, -29, 8, -28);
      ctx.bezierCurveTo(22, -26, 18, -8, 0, 6);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      break;
    }
    case 'symbol_question': {
      ctx.fillStyle = '#F2C14E';
      ctx.strokeStyle = '#1E1B16';
      ctx.lineWidth = 3;
      ctx.font = '700 34px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.strokeText('?', 0, -4);
      ctx.fillText('?', 0, -4);
      break;
    }
    case 'symbol_thought': {
      ctx.fillStyle = '#F1F5F9';
      ctx.strokeStyle = '#1B2028';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(-18, -24, 16, 0, Math.PI * 2);
      ctx.arc(0, -32, 20, 0, Math.PI * 2);
      ctx.arc(20, -24, 15, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      break;
    }
    case 'symbol_weight': {
      ctx.fillStyle = '#334155';
      ctx.strokeStyle = '#0F172A';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-22, 0);
      ctx.lineTo(22, 0);
      ctx.lineTo(15, -36);
      ctx.lineTo(-15, -36);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#E2E8F0';
      ctx.font = '700 13px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText('KG', 0, -14);
      break;
    }
    case 'cloud': {
      ctx.fillStyle = 'rgba(226,232,240,0.85)';
      ctx.beginPath();
      ctx.arc(-26, -12, 18, 0, Math.PI * 2);
      ctx.arc(0, -22, 24, 0, Math.PI * 2);
      ctx.arc(26, -12, 18, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'street_lamp': {
      ctx.fillStyle = '#334155';
      ctx.fillRect(-4, -h, 8, h);
      ctx.fillStyle = '#FDE68A';
      ctx.beginPath();
      ctx.arc(0, -h, 14, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'fx_rain': {
      ctx.strokeStyle = 'rgba(148,163,184,0.35)';
      ctx.lineWidth = 2;
      for (let i = 0; i < 40; i++) {
        const rx = ((i * 73 + timeSec * 120) % w) - w / 2;
        const ry = ((i * 97 + timeSec * 520) % h) - h / 2;
        ctx.beginPath();
        ctx.moveTo(rx, ry);
        ctx.lineTo(rx - 6, ry + 20);
        ctx.stroke();
      }
      break;
    }
    case 'fx_rays': {
      ctx.fillStyle = 'rgba(229,169,60,0.12)';
      ctx.beginPath();
      ctx.moveTo(-w * 0.25, -h * 0.5);
      ctx.lineTo(w * 0.1, -h * 0.5);
      ctx.lineTo(w * 0.4, h * 0.5);
      ctx.lineTo(-w * 0.05, h * 0.5);
      ctx.closePath();
      ctx.fill();
      break;
    }
    case 'fx_steam': {
      ctx.strokeStyle = 'rgba(241,245,249,0.5)';
      ctx.lineWidth = 2;
      for (let i = 0; i < 3; i++) {
        const ph = (timeSec * 1.1 + i * 0.33) % 1;
        ctx.globalAlpha = 1 - ph;
        ctx.beginPath();
        ctx.moveTo(-6 + i * 6, -ph * h);
        ctx.lineTo(-4 + i * 6, -ph * h - 10);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      break;
    }
    case 'mat_wood':
    case 'mat_metal':
    case 'mat_glass':
    case 'mat_fabric':
    case 'mat_paper':
    case 'mat_stone':
    case 'mat_emissive': {
      const swatches: Record<string, [string, string]> = {
        mat_wood: ['#7C5338', '#5B3A24'],
        mat_metal: ['#6B7280', '#4B5563'],
        mat_glass: ['#93C5FD', '#1E293B'],
        mat_fabric: ['#475569', '#334155'],
        mat_paper: ['#E8E0CF', '#CBC0AB'],
        mat_stone: ['#2B3340', '#1F2630'],
        mat_emissive: ['#E5A93C', '#FDE68A'],
      };
      const [c1, c2] = swatches[r] || ['#475569', '#334155'];
      drawRoundedRect(ctx, -28, -56, 56, 56, 6);
      ctx.fillStyle = c1;
      ctx.fill();
      ctx.fillStyle = c2;
      for (let y = -50; y < -4; y += 12) {
        ctx.fillRect(-24, y, 48, 4);
      }
      break;
    }
    default: {
      if (asset.dataUrl) {
        // Fallback placeholder indicator for unloaded image asset
        ctx.strokeStyle = '#64748B';
        ctx.lineWidth = 2;
        ctx.strokeRect(-w / 2, -h, w, h);
      } else {
        ctx.fillStyle = '#475569';
        ctx.strokeStyle = '#0F172A';
        ctx.lineWidth = 2;
        drawRoundedRect(ctx, -w / 2, -h, w, h, 4);
        ctx.fill();
        ctx.stroke();
        if (asset.tags.includes('placeholder')) {
          ctx.fillStyle = '#F8FAFC';
          ctx.font = '10px sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(asset.name, 0, -h - 4);
        }
      }
    }
  }
  ctx.restore();
}

function drawExpression(
  ctx: CanvasRenderingContext2D,
  expression: ExpressionId,
  blink: number,
  mouthOpen: number,
  eyeShiftX: number,
  eyeShiftY: number,
  eyeColor: string,
  blushColor: string
) {
  const ex = eyeShiftX;
  const ey = -4 + eyeShiftY;
  const eyeGap = 11;

  // Subtle blush for warm/embarrassed expressions
  if (['happy', 'reassuring', 'embarrassed', 'relieved'].includes(expression)) {
    ctx.fillStyle = blushColor;
    ctx.globalAlpha = expression === 'embarrassed' ? 0.5 : 0.25;
    ctx.beginPath();
    ctx.ellipse(-18, 4, 6, 3, 0, 0, Math.PI * 2);
    ctx.ellipse(18, 4, 6, 3, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  ctx.strokeStyle = eyeColor;
  ctx.fillStyle = eyeColor;
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';

  const drawClosedEye = (cx: number, cy: number, curve: number) => {
    ctx.beginPath();
    ctx.moveTo(cx - 4.5, cy);
    ctx.quadraticCurveTo(cx, cy + curve, cx + 4.5, cy);
    ctx.stroke();
  };

  if (blink > 0.65 || expression === 'relieved') {
    drawClosedEye(-eyeGap + ex, ey, expression === 'relieved' ? -3 : 1);
    drawClosedEye(eyeGap + ex, ey, expression === 'relieved' ? -3 : 1);
  } else if (expression === 'happy') {
    drawClosedEye(-eyeGap + ex, ey + 1, -4);
    drawClosedEye(eyeGap + ex, ey + 1, -4);
  } else {
    const r = expression === 'surprised' ? 4.8 : 3.6;
    ctx.beginPath();
    ctx.arc(-eyeGap + ex, ey, r, 0, Math.PI * 2);
    ctx.arc(eyeGap + ex, ey, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Eyebrows for emotional clarity
  if (['anxious', 'sad', 'thoughtful', 'confused', 'angry'].includes(expression)) {
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    if (expression === 'angry') {
      ctx.moveTo(-eyeGap - 5, ey - 10);
      ctx.lineTo(-eyeGap + 4, ey - 6);
      ctx.moveTo(eyeGap + 5, ey - 10);
      ctx.lineTo(eyeGap - 4, ey - 6);
    } else if (expression === 'anxious' || expression === 'sad') {
      ctx.moveTo(-eyeGap - 5, ey - 7);
      ctx.lineTo(-eyeGap + 4, ey - 11);
      ctx.moveTo(eyeGap + 5, ey - 7);
      ctx.lineTo(eyeGap - 4, ey - 11);
    } else if (expression === 'confused') {
      ctx.moveTo(-eyeGap - 5, ey - 9);
      ctx.lineTo(-eyeGap + 4, ey - 9);
      ctx.moveTo(eyeGap - 4, ey - 12);
      ctx.lineTo(eyeGap + 5, ey - 8);
    } else {
      ctx.moveTo(-eyeGap - 4, ey - 10);
      ctx.lineTo(-eyeGap + 4, ey - 10);
      ctx.moveTo(eyeGap - 4, ey - 10);
      ctx.lineTo(eyeGap + 4, ey - 10);
    }
    ctx.stroke();
  }

  // Mouth
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  if (mouthOpen > 0.35 || expression === 'surprised') {
    ctx.ellipse(ex * 0.5, 10, 4.5, 3 + mouthOpen * 4, 0, 0, Math.PI * 2);
    ctx.fill();
  } else if (expression === 'happy' || expression === 'reassuring' || expression === 'relieved') {
    ctx.moveTo(-6 + ex * 0.4, 8);
    ctx.quadraticCurveTo(ex * 0.4, 15, 6 + ex * 0.4, 8);
    ctx.stroke();
  } else if (expression === 'sad' || expression === 'anxious') {
    ctx.moveTo(-5 + ex * 0.4, 12);
    ctx.quadraticCurveTo(ex * 0.4, 7, 5 + ex * 0.4, 12);
    ctx.stroke();
  } else if (expression === 'embarrassed') {
    ctx.moveTo(-5, 10);
    ctx.lineTo(0, 12);
    ctx.lineTo(5, 10);
    ctx.stroke();
  } else {
    ctx.moveTo(-4 + ex * 0.3, 10);
    ctx.lineTo(4 + ex * 0.3, 10);
    ctx.stroke();
  }
}

export function drawCharacter(
  ctx: CanvasRenderingContext2D,
  ev: EvaluatedCharacter,
  showAnchors = false
) {
  const { character, instance, pose, worldAnchors } = ev;
  const { bodyWidth, bodyHeight, headRadius, limbLength, strokeWidth, roundness } =
    character.rig.proportions;
  const s = instance.scale || 1;
  const f = instance.facing;
  const squashY = clamp(pose.squash, 0.65, 1.35);
  const stretchX = 1 / Math.sqrt(squashY);

  // Soft contact shadow on ground plane
  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,0.32)';
  ctx.beginPath();
  ctx.ellipse(worldAnchors.ground.x, worldAnchors.ground.y + 3, bodyWidth * 0.56 * s, 9 * s, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Back-to-front rig draw in local coordinates
  ctx.save();
  ctx.translate(instance.x + pose.rootX * f * s, instance.y + pose.rootY * s);
  ctx.scale(f * s * stretchX, s * squashY);

  const hipY = -20;
  const shoulderY = hipY - bodyHeight + 18;
  const shoulderHalfX = bodyWidth * 0.44;
  const limbW = Math.max(8, strokeWidth * 2.5);

  const drawLimb = (ox: number, oy: number, angleDeg: number, len: number, color: string) => {
    ctx.save();
    ctx.translate(ox, oy);
    ctx.rotate((angleDeg * Math.PI) / 180);
    ctx.lineCap = 'round';
    // Outline stroke
    ctx.strokeStyle = character.palette.outline;
    ctx.lineWidth = limbW + strokeWidth * 1.4;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, len);
    ctx.stroke();
    // Fill stroke
    ctx.strokeStyle = color;
    ctx.lineWidth = limbW;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, len);
    ctx.stroke();
    ctx.restore();
  };

  // Legs
  drawLimb(-13, hipY, pose.leftLegAngle, 22, character.palette.secondary);
  drawLimb(13, hipY, pose.rightLegAngle, 22, character.palette.primary);

  // Torso group rotated by bodyTilt
  ctx.save();
  ctx.rotate((pose.bodyTilt * Math.PI) / 180);

  // Left arm (behind torso)
  const leftLen = limbLength * (1 + clamp(pose.leftArmReach, 0, 1.2) * 0.85);
  drawLimb(-shoulderHalfX, shoulderY, pose.leftArmAngle, leftLen, character.palette.secondary);

  // Rounded Torso
  drawRoundedRect(ctx, -bodyWidth / 2, hipY - bodyHeight, bodyWidth, bodyHeight, bodyWidth * 0.48 * roundness);
  ctx.fillStyle = character.palette.primary;
  ctx.fill();
  ctx.lineWidth = strokeWidth;
  ctx.strokeStyle = character.palette.outline;
  ctx.stroke();

  // Soft bottom shading crescent
  ctx.save();
  drawRoundedRect(ctx, -bodyWidth / 2 + 2, hipY - bodyHeight + 2, bodyWidth - 4, bodyHeight - 4, bodyWidth * 0.46 * roundness);
  ctx.clip();
  ctx.fillStyle = character.palette.secondary;
  ctx.globalAlpha = 0.45;
  ctx.fillRect(-bodyWidth / 2, hipY - 18, bodyWidth, 24);
  ctx.restore();

  // Head
  ctx.save();
  ctx.translate(0, hipY - bodyHeight - headRadius * 0.8 + pose.headOffsetY);
  ctx.rotate((pose.headAngle * Math.PI) / 180);
  ctx.beginPath();
  ctx.arc(0, 0, headRadius, 0, Math.PI * 2);
  ctx.fillStyle = character.palette.primary;
  ctx.fill();
  ctx.lineWidth = strokeWidth;
  ctx.strokeStyle = character.palette.outline;
  ctx.stroke();

  // Subtle top highlight
  ctx.fillStyle = 'rgba(255,255,255,0.28)';
  ctx.beginPath();
  ctx.ellipse(-headRadius * 0.25, -headRadius * 0.42, headRadius * 0.34, headRadius * 0.16, -0.35, 0, Math.PI * 2);
  ctx.fill();

  drawExpression(
    ctx,
    pose.expression,
    pose.blink,
    pose.mouthOpen,
    pose.eyeShiftX,
    pose.eyeShiftY,
    character.palette.eye,
    character.palette.blush
  );
  ctx.restore();

  // Right arm (frontmost for crisp prop grip readability)
  const rightLen = limbLength * (1 + clamp(pose.rightArmReach, 0, 1.2) * 0.85);
  drawLimb(shoulderHalfX, shoulderY, pose.rightArmAngle, rightLen, character.palette.primary);

  ctx.restore();
  ctx.restore();

  if (showAnchors) {
    ctx.save();
    const keys: Array<keyof typeof worldAnchors> = ['root', 'body', 'head', 'leftHand', 'rightHand'];
    for (const k of keys) {
      const pt = worldAnchors[k];
      ctx.fillStyle = k === 'rightHand' ? '#E5A93C' : '#38BDF8';
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.font = '600 10px "JetBrains Mono", monospace';
      ctx.fillText(String(k), pt.x + 6, pt.y + 3);
    }
    ctx.restore();
  }
}

export function drawCharacterThumbnail(
  canvas: HTMLCanvasElement,
  character: Character,
  pose: Partial<EvaluatedCharacter['pose']> = {}
) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = '#151921';
  ctx.fillRect(0, 0, w, h);

  const scale = Math.min(w / 150, h / 190);
  const mockEval: EvaluatedCharacter = {
    character,
    instance: { characterId: character.id, x: w / 2, y: h * 0.86, facing: 1, scale, zIndex: 1 },
    pose: {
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
      expression: character.defaultExpression,
      facing: 1,
      ...pose,
    },
    worldAnchors: {
      root: { x: w / 2, y: h * 0.86 },
      body: { x: w / 2, y: h * 0.55 },
      head: { x: w / 2, y: h * 0.3 },
      leftHand: { x: w / 2 - 20, y: h * 0.55 },
      rightHand: { x: w / 2 + 20, y: h * 0.55 },
      leftFoot: { x: w / 2 - 10, y: h * 0.86 },
      rightFoot: { x: w / 2 + 10, y: h * 0.86 },
      ground: { x: w / 2, y: h * 0.86 },
    },
    activePresetIds: [],
  };
  drawCharacter(ctx, mockEval, false);
}

let offscreenBuffer: HTMLCanvasElement | null = null;

function renderLogicalScene(
  ctx: CanvasRenderingContext2D,
  project: Project,
  frame: EvaluatedFrame,
  assetsMap: Map<string, PropAsset>,
  opts: RenderOptions
) {
  const lw = project.logicalWidth;
  const lh = project.logicalHeight;

  ctx.save();
  ctx.clearRect(0, 0, lw, lh);

  // Camera transform around logical canvas center
  ctx.translate(lw / 2, lh / 2);
  ctx.rotate((frame.camera.rotation * Math.PI) / 180);
  ctx.scale(frame.camera.zoom, frame.camera.zoom);
  ctx.translate(-frame.camera.x, -frame.camera.y);

  // Environment backdrop
  const envAsset = frame.scene?.environmentAssetId
    ? assetsMap.get(frame.scene.environmentAssetId)
    : undefined;
  drawEnvironment(ctx, envAsset?.proceduralRecipe, lw, lh, frame.timeSec);

  // Collect drawables sorted by zIndex / layerDepth
  type DrawItem = { z: number; draw: () => void };
  const drawables: DrawItem[] = [];

  for (const evProp of frame.props) {
    const z =
      evProp.attachment.phase === 'attached' || evProp.attachment.phase === 'carrying'
        ? 30
        : evProp.instance.zIndex;
    drawables.push({
      z,
      draw: () => {
        ctx.save();
        ctx.globalAlpha = evProp.opacity;
        ctx.translate(evProp.x, evProp.y);
        ctx.rotate((evProp.rotation * Math.PI) / 180);
        ctx.scale(evProp.scale, evProp.scale);
        drawProceduralProp(ctx, evProp.asset, frame.timeSec);
        if (opts.showAnchors) {
          ctx.fillStyle = evProp.attachment.attachedToCharacterId ? '#22C55E' : '#F43F5E';
          ctx.beginPath();
          ctx.arc(0, 0, 3.5, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      },
    });
  }

  for (const evChar of frame.characters) {
    drawables.push({
      z: evChar.instance.zIndex,
      draw: () => drawCharacter(ctx, evChar, Boolean(opts.showAnchors)),
    });
  }

  drawables.sort((a, b) => a.z - b.z);
  for (const d of drawables) d.draw();

  ctx.restore();

  // Transition fade overlay
  if (frame.scene?.transitionIn === 'fade' && frame.sceneTransitionProgress < 1) {
    ctx.fillStyle = `rgba(14, 17, 22, ${1 - frame.sceneTransitionProgress})`;
    ctx.fillRect(0, 0, lw, lh);
  }

  // Captions rendered cleanly in screen space above safe bottom margin
  if (frame.activeCaptions.length > 0) {
    const cue = frame.activeCaptions[0];
    const text = cue.speaker ? `${cue.speaker}: ${cue.text}` : cue.text;
    ctx.save();
    ctx.font = '600 18px "DM Sans", sans-serif';
    ctx.textAlign = 'center';
    const maxW = lw * 0.82;
    const words = text.split(' ');
    const lines: string[] = [];
    let current = '';
    for (const w of words) {
      const test = current ? `${current} ${w}` : w;
      if (ctx.measureText(test).width > maxW && current) {
        lines.push(current);
        current = w;
      } else {
        current = test;
      }
    }
    if (current) lines.push(current);

    const lineH = 24;
    const boxH = lines.length * lineH + 16;
    const boxY = lh - boxH - 28;
    const widest = Math.max(...lines.map((l) => ctx.measureText(l).width));
    const boxW = Math.min(lw - 60, widest + 36);

    ctx.fillStyle = 'rgba(14, 17, 22, 0.78)';
    drawRoundedRect(ctx, (lw - boxW) / 2, boxY, boxW, boxH, 6);
    ctx.fill();

    ctx.fillStyle = '#F8FAFC';
    lines.forEach((line, idx) => {
      ctx.fillText(line, lw / 2, boxY + 26 + idx * lineH);
    });
    ctx.restore();
  }

  // Safe area guide overlay (preview only)
  if (opts.showSafeAreas) {
    ctx.save();
    ctx.strokeStyle = 'rgba(229, 169, 60, 0.25)';
    ctx.setLineDash([6, 6]);
    ctx.lineWidth = 1.5;
    ctx.strokeRect(lw * 0.05, lh * 0.05, lw * 0.9, lh * 0.9);
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.18)';
    ctx.strokeRect(lw * 0.1, lh * 0.1, lw * 0.8, lh * 0.75);
    ctx.restore();
  }
}

export function renderFrameToCanvas(
  targetCanvas: HTMLCanvasElement,
  project: Project,
  frame: EvaluatedFrame,
  assetsMap: Map<string, PropAsset>,
  opts: RenderOptions = {}
) {
  const ctx = targetCanvas.getContext('2d');
  if (!ctx) return;

  const isPixel = opts.pixelArtOverride ?? project.renderProfile.pixelArtMode;
  const dw = targetCanvas.width;
  const dh = targetCanvas.height;

  if (isPixel) {
    const pScale = Math.max(2, Math.round(project.renderProfile.pixelScale || 3));
    const pw = Math.max(160, Math.round(project.logicalWidth / pScale));
    const ph = Math.max(90, Math.round(project.logicalHeight / pScale));

    if (!offscreenBuffer) {
      offscreenBuffer = document.createElement('canvas');
    }
    if (offscreenBuffer.width !== pw || offscreenBuffer.height !== ph) {
      offscreenBuffer.width = pw;
      offscreenBuffer.height = ph;
    }

    const octx = offscreenBuffer.getContext('2d');
    if (octx) {
      octx.save();
      octx.clearRect(0, 0, pw, ph);
      octx.scale(pw / project.logicalWidth, ph / project.logicalHeight);
      octx.imageSmoothingEnabled = false;
      renderLogicalScene(octx, project, frame, assetsMap, { ...opts, showSafeAreas: false });
      octx.restore();
    }

    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, dw, dh);
    ctx.drawImage(offscreenBuffer, 0, 0, pw, ph, 0, 0, dw, dh);
    ctx.restore();

    // Draw crisp safe-area overlay at full resolution so guides stay legible
    if (opts.showSafeAreas) {
      ctx.save();
      ctx.strokeStyle = 'rgba(229, 169, 60, 0.35)';
      ctx.setLineDash([6, 6]);
      ctx.lineWidth = 1.5;
      ctx.strokeRect(dw * 0.05, dh * 0.05, dw * 0.9, dh * 0.9);
      ctx.restore();
    }
    return;
  }

  // Smooth rigged 2D rendering mode
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.clearRect(0, 0, dw, dh);
  ctx.scale(dw / project.logicalWidth, dh / project.logicalHeight);
  renderLogicalScene(ctx, project, frame, assetsMap, opts);
  ctx.restore();
}
