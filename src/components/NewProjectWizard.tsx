import { useState } from 'react';
import { X, ArrowLeft, ArrowRight } from 'lucide-react';
import type { LanguageCode, Project, VisualProfile } from '../types/esn';
import { buildScriptDocument } from '../engine/scriptParser';
import { applyCompilationToProject, compileScriptToAnimation } from '../engine/motionCompiler';
import { CORE_MOTION_PRESETS } from '../engine/motionLibrary';
import { ALL_CORE_ASSETS } from '../engine/assetLibrary';
import { EKALAL_STARTER_CAST } from '../engine/seedProject';

interface NewProjectWizardProps {
  onClose: () => void;
  onCreate: (project: Project) => void;
}

export function NewProjectWizard({ onClose, onCreate }: NewProjectWizardProps) {
  const [step, setStep] = useState(0);
  const [name, setName] = useState('Untitled Story');
  const [rawScript, setRawScript] = useState(
    '# Scene 1: Opening\nIKAW: Minsan tahimik lang pero ang daming tumatakbo sa isip.\nKAIBIGAN MO: Dito lang ako. One small step at a time.'
  );
  const [language, setLanguage] = useState<LanguageCode>('auto');
  const [visualProfile, setVisualProfile] = useState<VisualProfile>('pixel');
  const [useStarterCast, setUseStarterCast] = useState(true);

  const parsedPreview = buildScriptDocument({
    title: name,
    rawSource: rawScript,
    sourceFormat: 'paste',
    languageOverride: language,
  }).document;

  const steps = [
    '1. Script / Paste',
    '2. Language & Style',
    '3. Cast Selection',
    '4. Review Beats',
  ];

  const handleFinish = () => {
    const cast = useStarterCast
      ? structuredClone(EKALAL_STARTER_CAST)
      : [
          {
            ...structuredClone(EKALAL_STARTER_CAST[0]),
            id: `char_${Date.now()}`,
            name: 'PROTAGONIST',
            locked: false,
          },
        ];
    const now = new Date().toISOString();

    const baseProject: Project = {
      id: `proj_${Date.now()}`,
      schemaVersion: '1.0.0',
      name: name.trim() || 'Untitled Story',
      description: 'Created with ESN Studio New Project Wizard.',
      archived: false,
      createdAt: now,
      updatedAt: now,
      language: language === 'auto' ? parsedPreview.detectedLanguage : language,
      visualProfile,
      logicalWidth: 960,
      logicalHeight: 540,
      durationSec: 4,
      script: parsedPreview,
      cast,
      scenes: [],
      tracks: [],
      interactionEvents: [],
      cameraTrack: [],
      audioTracks: [],
      captions: [],
      renderProfile: {
        width: 1280,
        height: 720,
        fps: 24,
        pixelArtMode: visualProfile === 'pixel',
        pixelScale: 3,
        snapCameraToGrid: visualProfile === 'pixel',
        showSafeAreas: true,
        preferredFormat: 'mp4',
        videoBitrateBps: 4_000_000,
        includeAudio: true,
        includeCaptions: true,
        previewQuality: 'full',
      },
    };

    const compiled = compileScriptToAnimation(parsedPreview, cast, {
      availablePresets: CORE_MOTION_PRESETS,
      availableAssets: ALL_CORE_ASSETS,
      speakingRateWps: parsedPreview.speakingRateWps,
      lipSyncVoiceOver: parsedPreview.lipSyncVoiceOver,
    });
    onCreate(applyCompilationToProject(baseProject, compiled));
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
      <div className="w-full max-w-2xl bg-[#151921] border border-white/[0.12] rounded-lg overflow-hidden shadow-2xl">
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/[0.08]">
          <div>
            <h2 className="text-base font-semibold text-slate-100">New Project Wizard</h2>
            <div className="text-xs text-slate-400 mt-0.5">{steps[step]}</div>
          </div>
          <button onClick={onClose} className="p-1 text-slate-400 hover:text-slate-100 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 min-h-[260px]">
          {step === 0 && (
            <>
              <label className="block text-xs">
                <span className="text-slate-400 block mb-1">Project Title</span>
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full p-2 bg-[#0E1116] border border-white/[0.1] rounded text-slate-100 outline-none focus:border-[#E5A93C]"
                />
              </label>
              <label className="block text-xs">
                <span className="text-slate-400 block mb-1">Script / Narration (preserved verbatim)</span>
                <textarea
                  value={rawScript}
                  onChange={(e) => setRawScript(e.target.value)}
                  rows={7}
                  className="w-full p-2.5 bg-[#0E1116] border border-white/[0.1] rounded font-mono text-xs text-slate-200 outline-none focus:border-[#E5A93C]"
                />
              </label>
            </>
          )}

          {step === 1 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <label>
                <span className="text-slate-400 block mb-1">Script Language</span>
                <select
                  value={language}
                  onChange={(e) => setLanguage(e.target.value as LanguageCode)}
                  className="w-full p-2 bg-[#0E1116] border border-white/[0.1] rounded text-slate-200"
                >
                  <option value="auto">Auto-Detect ({parsedPreview.detectedLanguage.toUpperCase()})</option>
                  <option value="tl">Filipino / Tagalog</option>
                  <option value="taglish">Taglish</option>
                  <option value="en">English</option>
                  <option value="other">Other</option>
                </select>
              </label>
              <label>
                <span className="text-slate-400 block mb-1">Visual Profile</span>
                <select
                  value={visualProfile}
                  onChange={(e) => setVisualProfile(e.target.value as VisualProfile)}
                  className="w-full p-2 bg-[#0E1116] border border-white/[0.1] rounded text-slate-200"
                >
                  <option value="pixel">Pixel Art (Integer Crisp)</option>
                  <option value="rigged2d">Rigged 2D (Smooth)</option>
                  <option value="hybrid">Hybrid</option>
                </select>
              </label>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-3 text-xs">
              <button
                onClick={() => setUseStarterCast(true)}
                className={`w-full text-left p-3.5 rounded-lg border cursor-pointer ${
                  useStarterCast
                    ? 'bg-[#1C2330] border-[#E5A93C]'
                    : 'bg-[#0E1116] border-white/[0.1]'
                }`}
              >
                <div className="font-semibold text-slate-100">Ekalal Explained Starter Cast</div>
                <div className="text-slate-400 mt-0.5">
                  Includes IKAW (white rounded) and KAIBIGAN MO (golden-yellow rounded) with editable rigs.
                </div>
              </button>
              <button
                onClick={() => setUseStarterCast(false)}
                className={`w-full text-left p-3.5 rounded-lg border cursor-pointer ${
                  !useStarterCast
                    ? 'bg-[#1C2330] border-[#E5A93C]'
                    : 'bg-[#0E1116] border-white/[0.1]'
                }`}
              >
                <div className="font-semibold text-slate-100">Custom Blank Cast</div>
                <div className="text-slate-400 mt-0.5">
                  Starts with one unlocked customizable avatar so you can build any cast.
                </div>
              </button>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-3 text-xs">
              <div className="text-slate-300">
                Detected <strong>{parsedPreview.lines.length}</strong> lines across{' '}
                <strong>{parsedPreview.beats.length}</strong> editable story beats ({parsedPreview.detectedLanguage.toUpperCase()}).
              </div>
              <div className="max-h-48 overflow-y-auto divide-y divide-white/[0.06] border border-white/[0.08] rounded bg-[#0E1116]">
                {parsedPreview.beats.map((b) => (
                  <div key={b.id} className="p-2.5 flex justify-between gap-4">
                    <div>
                      <div className="font-medium text-slate-200">{b.title}</div>
                      <div className="text-slate-500">{b.purpose} · {b.emotion}</div>
                    </div>
                    <span className="font-mono tabular-nums text-slate-400">
                      ~{b.estimatedDurationSec}s
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between px-5 py-3.5 border-t border-white/[0.08] bg-[#12161E]">
          <button
            disabled={step === 0}
            onClick={() => setStep((s) => Math.max(0, s - 1))}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs text-slate-300 disabled:opacity-30 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Back
          </button>
          <div className="flex items-center gap-2">
            {step < steps.length - 1 ? (
              <button
                onClick={() => setStep((s) => Math.min(steps.length - 1, s + 1))}
                className="flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-[#0E1116] bg-[#E5A93C] rounded hover:bg-[#F0B84D] cursor-pointer"
              >
                Next <ArrowRight className="w-3.5 h-3.5" />
              </button>
            ) : (
              <button
                onClick={handleFinish}
                className="px-4 py-1.5 text-xs font-semibold text-[#0E1116] bg-[#E5A93C] rounded hover:bg-[#F0B84D] cursor-pointer"
              >
                Create Project
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
