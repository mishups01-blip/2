import { useEffect, useRef, useState } from 'react';
import { Copy, Lock, Plus, Trash2, Unlock } from 'lucide-react';
import type { Character, ExpressionId, Project, RigType, VisualProfile } from '../../types/esn';
import { drawCharacterThumbnail } from '../../engine/renderer';

interface CharactersViewProps {
  project: Project;
  onUpdateProject: (updater: (p: Project) => Project) => void;
  onNotify: (msg: string, tone?: 'ok' | 'warn' | 'err') => void;
}

function CharacterPreviewCanvas({
  character,
  expression,
}: {
  character: Character;
  expression: ExpressionId;
}) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    if (!ref.current) return;
    drawCharacterThumbnail(ref.current, character, { expression });
  }, [character, expression]);

  return (
    <canvas
      ref={ref}
      width={180}
      height={210}
      className={`rounded-md border border-white/[0.08] bg-[#0E1116] ${
        character.artStyle === 'pixel' ? 'pixelated' : ''
      }`}
    />
  );
}

export function CharactersView({ project, onUpdateProject, onNotify }: CharactersViewProps) {
  const [selectedId, setSelectedId] = useState<string>(project.cast[0]?.id || '');
  const [previewExpr, setPreviewExpr] = useState<ExpressionId>('neutral');

  const selected = project.cast.find((c) => c.id === selectedId) ?? project.cast[0];

  const updateChar = (id: string, updater: (c: Character) => Character) => {
    onUpdateProject((p) => ({
      ...p,
      cast: p.cast.map((c) => (c.id === id ? updater(c) : c)),
    }));
  };

  const addCharacter = () => {
    const id = `char_${Date.now()}`;
    const next: Character = {
      id,
      name: `NEW CHARACTER ${project.cast.length + 1}`,
      role: 'Supporting Cast',
      artStyle: project.visualProfile,
      palette: {
        primary: '#93C5FD',
        secondary: '#60A5FA',
        outline: '#161C24',
        blush: '#F472B6',
        eye: '#0F172A',
        accent: '#E2E8F0',
      },
      rig: {
        rigType: 'rounded2d',
        proportions: {
          bodyWidth: 58,
          bodyHeight: 74,
          headRadius: 34,
          limbLength: 38,
          strokeWidth: 4,
          roundness: 0.9,
        },
        pivots: { root: { x: 0, y: 0 }, body: { x: 0, y: -42 }, head: { x: 0, y: -96 } },
        anchors: {
          root: { x: 0, y: 0 },
          body: { x: 0, y: -46 },
          head: { x: 0, y: -102 },
          leftHand: { x: -34, y: -44 },
          rightHand: { x: 34, y: -44 },
          leftFoot: { x: -16, y: 0 },
          rightFoot: { x: 16, y: 0 },
          ground: { x: 0, y: 0 },
        },
        compatibleMotionCategories: [
          'A_idle',
          'B_locomotion',
          'C_body',
          'D_gesture',
          'E_head_eye',
          'F_emotion',
          'G_reaction',
          'H_social',
          'I_object',
          'J_transition',
        ],
      },
      expressions: [
        'neutral',
        'happy',
        'sad',
        'anxious',
        'embarrassed',
        'confused',
        'surprised',
        'angry',
        'relieved',
        'thoughtful',
        'reassuring',
        'blink',
      ],
      defaultExpression: 'neutral',
      locked: false,
      version: '1.0.0',
    };
    onUpdateProject((p) => ({
      ...p,
      cast: [...p.cast, next],
    }));
    setSelectedId(id);
    onNotify('Added new editable character to cast.', 'ok');
  };

  const duplicateCharacter = (source: Character) => {
    const id = `char_${Date.now()}`;
    const copy: Character = {
      ...structuredClone(source),
      id,
      name: `${source.name} VARIANT`,
      locked: false,
      isVariantOf: source.id,
      variantLabel: 'Custom Variant',
    };
    onUpdateProject((p) => ({ ...p, cast: [...p.cast, copy] }));
    setSelectedId(id);
    onNotify(`Created unlocked variant of ${source.name}.`, 'ok');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/[0.08] pb-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-100">
            Character & Cast Library
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Edit proportions, palettes, rig anchors, expressions, and project-level identity locks.
          </p>
        </div>
        <button
          onClick={addCharacter}
          className="flex items-center gap-2 px-4 py-2 text-xs font-semibold text-[#0E1116] bg-[#E5A93C] rounded-md hover:bg-[#F0B84D] cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          New Character
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Cast roster */}
        <div className="lg:col-span-4 space-y-2">
          {project.cast.map((c) => (
            <button
              key={c.id}
              onClick={() => {
                setSelectedId(c.id);
                setPreviewExpr(c.defaultExpression);
              }}
              className={`w-full text-left p-3.5 rounded-lg border transition-colors cursor-pointer ${
                selected?.id === c.id
                  ? 'bg-[#1C2330] border-[#E5A93C]/70'
                  : 'bg-[#151921] border-white/[0.08] hover:border-white/[0.18]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span
                    className="w-4 h-4 rounded-full border border-black/40 shrink-0"
                    style={{ backgroundColor: c.palette.primary }}
                  />
                  <span className="font-semibold text-sm text-slate-100">{c.name}</span>
                </div>
                <span className="text-xs text-slate-400">
                  {c.locked ? 'Locked' : 'Unlocked'}
                </span>
              </div>
              <div className="mt-1 text-xs text-slate-400">
                {c.role} · {c.rig.rigType} · {c.artStyle}
              </div>
            </button>
          ))}
        </div>

        {/* Character editor */}
        {selected && (
          <div className="lg:col-span-8 bg-[#151921] border border-white/[0.08] rounded-lg p-5 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-white/[0.08] pb-4">
              <div className="flex gap-4">
                <CharacterPreviewCanvas character={selected} expression={previewExpr} />
                <div className="space-y-3">
                  <div>
                    <label className="text-xs text-slate-400 block mb-1">Character Name</label>
                    <input
                      value={selected.name}
                      disabled={selected.locked}
                      onChange={(e) =>
                        updateChar(selected.id, (c) => ({ ...c, name: e.target.value }))
                      }
                      className="px-2.5 py-1.5 text-sm font-semibold bg-[#0E1116] border border-white/[0.1] rounded text-slate-100 disabled:opacity-60"
                    />
                  </div>
                  <div>
                    <label className="text-xs text-slate-400 block mb-1">Role</label>
                    <input
                      value={selected.role}
                      disabled={selected.locked}
                      onChange={(e) =>
                        updateChar(selected.id, (c) => ({ ...c, role: e.target.value }))
                      }
                      className="px-2.5 py-1.5 text-xs bg-[#0E1116] border border-white/[0.1] rounded text-slate-200 disabled:opacity-60 w-56"
                    />
                  </div>
                  <div>
                    <label className="text-xs text-slate-400 block mb-1">Expression Preview</label>
                    <select
                      value={previewExpr}
                      onChange={(e) => setPreviewExpr(e.target.value as ExpressionId)}
                      className="px-2.5 py-1.5 text-xs bg-[#0E1116] border border-white/[0.1] rounded text-slate-200"
                    >
                      {selected.expressions.map((expr) => (
                        <option key={expr} value={expr}>
                          {expr}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={() =>
                    updateChar(selected.id, (c) => ({ ...c, locked: !c.locked }))
                  }
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#1B2230] border border-white/[0.1] rounded text-slate-200 hover:bg-[#232C3D] cursor-pointer"
                >
                  {selected.locked ? <Lock className="w-3.5 h-3.5 text-[#E5A93C]" /> : <Unlock className="w-3.5 h-3.5" />}
                  {selected.locked ? 'Unlock Identity' : 'Lock Identity'}
                </button>
                <button
                  onClick={() => duplicateCharacter(selected)}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#1B2230] border border-white/[0.1] rounded text-slate-200 hover:bg-[#232C3D] cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  Variant
                </button>
                <button
                  disabled={project.cast.length <= 1 || selected.locked}
                  onClick={() => {
                    onUpdateProject((p) => ({
                      ...p,
                      cast: p.cast.filter((c) => c.id !== selected.id),
                    }));
                    setSelectedId(project.cast[0]?.id || '');
                  }}
                  className="p-1.5 text-slate-400 hover:text-rose-400 disabled:opacity-30 rounded hover:bg-white/[0.06] cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Palette & Rig */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5 text-xs">
              <div className="space-y-3">
                <h3 className="text-sm font-semibold text-slate-100">Palette & Art Style</h3>
                <div className="grid grid-cols-3 gap-3">
                  {(['primary', 'secondary', 'outline', 'blush', 'eye', 'accent'] as const).map(
                    (key) => (
                      <label key={key} className="block">
                        <span className="text-slate-400 capitalize block mb-1">{key}</span>
                        <input
                          type="color"
                          disabled={selected.locked}
                          value={selected.palette[key]}
                          onChange={(e) =>
                            updateChar(selected.id, (c) => ({
                              ...c,
                              palette: { ...c.palette, [key]: e.target.value },
                            }))
                          }
                          className="w-full h-8 rounded border border-white/[0.1] bg-[#0E1116] disabled:opacity-50 cursor-pointer"
                        />
                      </label>
                    )
                  )}
                </div>
                <div className="flex gap-3 pt-1">
                  <label className="flex-1">
                    <span className="text-slate-400 block mb-1">Style Profile</span>
                    <select
                      disabled={selected.locked}
                      value={selected.artStyle}
                      onChange={(e) =>
                        updateChar(selected.id, (c) => ({
                          ...c,
                          artStyle: e.target.value as VisualProfile,
                        }))
                      }
                      className="w-full p-1.5 bg-[#0E1116] border border-white/[0.1] rounded text-slate-200 disabled:opacity-50"
                    >
                      <option value="pixel">Pixel Art</option>
                      <option value="rigged2d">Rigged 2D</option>
                      <option value="hybrid">Hybrid</option>
                    </select>
                  </label>
                  <label className="flex-1">
                    <span className="text-slate-400 block mb-1">Rig Architecture</span>
                    <select
                      disabled={selected.locked}
                      value={selected.rig.rigType}
                      onChange={(e) =>
                        updateChar(selected.id, (c) => ({
                          ...c,
                          rig: { ...c.rig, rigType: e.target.value as RigType },
                        }))
                      }
                      className="w-full p-1.5 bg-[#0E1116] border border-white/[0.1] rounded text-slate-200 disabled:opacity-50"
                    >
                      <option value="rounded2d">Rounded 2D Rig</option>
                      <option value="rigged2d">Articulated 2D</option>
                      <option value="sprite2d">Sprite 2D</option>
                      <option value="ext_25d">2.5D Extension Hook</option>
                    </select>
                  </label>
                </div>
              </div>

              <div className="space-y-3">
                <h3 className="text-sm font-semibold text-slate-100">Proportions & Named Anchors</h3>
                {(
                  [
                    ['bodyWidth', 36, 90],
                    ['bodyHeight', 48, 110],
                    ['headRadius', 20, 50],
                    ['limbLength', 22, 60],
                  ] as const
                ).map(([field, min, max]) => (
                  <div key={field} className="flex items-center gap-3">
                    <span className="w-24 text-slate-400">{field}</span>
                    <input
                      type="range"
                      min={min}
                      max={max}
                      disabled={selected.locked}
                      value={selected.rig.proportions[field]}
                      onChange={(e) =>
                        updateChar(selected.id, (c) => ({
                          ...c,
                          rig: {
                            ...c.rig,
                            proportions: {
                              ...c.rig.proportions,
                              [field]: Number(e.target.value),
                            },
                          },
                        }))
                      }
                      className="flex-1 accent-[#E5A93C] disabled:opacity-50"
                    />
                    <span className="w-10 text-right font-mono tabular-nums text-slate-300">
                      {selected.rig.proportions[field]}
                    </span>
                  </div>
                ))}
                <div className="pt-2 text-[11px] font-mono text-slate-400">
                  Named anchors: {Object.keys(selected.rig.anchors).join(' · ')}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
