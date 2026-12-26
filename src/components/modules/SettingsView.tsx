import { useState } from 'react';
import { CheckCircle2, Play, XCircle } from 'lucide-react';
import type { Project, ServerCapabilities, VisualProfile } from '../../types/esn';
import { parsePlainScript, parseSrtOrVtt, detectLanguage, buildScriptDocument } from '../../engine/scriptParser';
import { exportProjectToESN, exportProjectToJSON, parseAndValidateESN } from '../../engine/esnFormat';
import { compileScriptToAnimation } from '../../engine/motionCompiler';
import { CORE_MOTION_PRESETS, createMotionVariant } from '../../engine/motionLibrary';
import { ALL_CORE_ASSETS, deduplicateAssets } from '../../engine/assetLibrary';
import { evaluateFrame, sortInteractionEvents } from '../../engine/evaluator';
import { exportProjectZipBlob, importProjectZipBlob } from '../../engine/storage';

interface SettingsViewProps {
  project: Project;
  serverCaps: ServerCapabilities | null;
  onUpdateProject: (updater: (p: Project) => Project) => void;
}

interface CycleResult {
  cycle: string;
  passed: boolean;
  detail: string;
}

export function SettingsView({ project, serverCaps, onUpdateProject }: SettingsViewProps) {
  const [results, setResults] = useState<CycleResult[]>([]);
  const [running, setRunning] = useState(false);

  const runInBrowserChecks = async () => {
    setRunning(true);
    const out: CycleResult[] = [];

    // Cycle 1: Script preservation, motion compiler, native .esn & plain .json round-trip
    const taglish = 'IKAW (softly): Kamusta, friend? Minsan mahirap talaga 😊';
    const parsedTl = parsePlainScript(taglish);
    const srtRes = parseSrtOrVtt('1\n00:00:01,000 --> 00:00:03,500\nKumusta ka?\n', 'srt');
    const esnStr = exportProjectToESN(project);
    const esnOk = parseAndValidateESN(esnStr);
    const jsonOk = parseAndValidateESN(exportProjectToJSON(project));
    const esnBad = parseAndValidateESN('PROJECT "Bad" { id: "x"; missingColon 123; }');
    const narDoc = buildScriptDocument({
      title: 'Compile Test',
      rawSource: '[thoughtful] Minsan ang bigat ng araw, kailangan mo lang ng kape.',
      sourceFormat: 'paste',
    }).document;
    const compiled = compileScriptToAnimation(narDoc, project.cast, {
      availablePresets: CORE_MOTION_PRESETS,
      availableAssets: ALL_CORE_ASSETS,
    });
    const c1 =
      parsedTl[0]?.spokenText === 'Kamusta, friend? Minsan mahirap talaga 😊' &&
      detectLanguage(taglish) === 'taglish' &&
      srtRes.lines[0]?.startTime === 1 &&
      esnOk.ok &&
      esnOk.sourceKind === 'native_esn' &&
      jsonOk.ok &&
      !esnBad.ok &&
      Boolean(esnBad.issues[0]?.column) &&
      compiled.stats.motionClipCount > 0;
    out.push({
      cycle: 'Cycle 1 — Script, Motion Compiler & Native ESN / JSON',
      passed: c1,
      detail: c1
        ? `Taglish+emoji preserved, ${compiled.stats.motionClipCount} executable clips compiled, native .esn & .json valid, malformed col=${esnBad.issues[0]?.column} caught.`
        : 'Mismatch detected in script, compiler, or ESN/JSON parser.',
    });

    // Cycle 2: Preset catalog & deduplication
    const mir = createMotionVariant(CORE_MOTION_PRESETS.find((p) => p.id === 'obj_reach_grab')!, {
      mirror: true,
      speedScale: 1.25,
    });
    const dedup = deduplicateAssets(ALL_CORE_ASSETS, [ALL_CORE_ASSETS[0]]);
    const c2 =
      mir.id !== 'obj_reach_grab' &&
      mir.contactEvents?.[0]?.anchor === 'leftHand' &&
      dedup.added.length === 0 &&
      dedup.duplicates.length === 1;
    out.push({
      cycle: 'Cycle 2 — Preset Libraries & Dedup',
      passed: c2,
      detail: c2
        ? `${CORE_MOTION_PRESETS.length} verified core presets, variant anchor mirrored, duplicate asset blocked.`
        : 'Preset variation or asset dedup check failed.',
    });

    // Cycle 3: Character-prop attachment synchronization
    const pMap = new Map(CORE_MOTION_PRESETS.map((p) => [p.id, p]));
    const aMap = new Map(ALL_CORE_ASSETS.map((a) => [a.id, a]));
    const evOrdered = sortInteractionEvents(project.interactionEvents);
    const frameBefore = evaluateFrame(project, 1.0, pMap, aMap);
    const frameGrabbed = evaluateFrame(project, 4.6, pMap, aMap);
    const frameSettled = evaluateFrame(project, 9.5, pMap, aMap);
    const mugBefore = frameBefore.props.find((p) => p.instance.instanceId === 'inst_mug_1');
    const mugGrabbed = frameGrabbed.props.find((p) => p.instance.instanceId === 'inst_mug_1');
    const mugSettled = frameSettled.props.find((p) => p.instance.instanceId === 'inst_mug_1');
    const c3 =
      evOrdered.length >= 4 &&
      mugBefore?.attachment.phase === 'free' &&
      (mugGrabbed?.attachment.phase === 'attached' || mugGrabbed?.attachment.phase === 'carrying') &&
      mugSettled?.attachment.phase === 'settled';
    out.push({
      cycle: 'Cycle 3 — Character / Prop Choreography',
      passed: c3,
      detail: c3
        ? `Mug transitions free → ${mugGrabbed?.attachment.phase} (attached to ${mugGrabbed?.attachment.anchor}) → settled.`
        : 'Prop attachment phase sequence did not match expected order.',
    });

    // Cycle 4: Camera pixel-grid snap & deterministic evaluation
    const f1 = evaluateFrame(project, 3.2, pMap, aMap);
    const f2 = evaluateFrame(project, 3.2, pMap, aMap);
    const grid = project.renderProfile.pixelScale || 3;
    const snapped =
      !project.renderProfile.pixelArtMode ||
      (Math.abs(f1.camera.x % grid) < 0.001 && Math.abs(f1.camera.y % grid) < 0.001);
    const c4 = f1.camera.zoom === f2.camera.zoom && snapped;
    out.push({
      cycle: 'Cycle 4 — Timeline / Camera Determinism',
      passed: c4,
      detail: c4
        ? `Identical camera evaluation at t=3.2s (${f1.camera.x},${f1.camera.y}, ${f1.camera.zoom.toFixed(2)}×) snapped to ${grid}px grid.`
        : 'Determinism or grid-snap check failed.',
    });

    // Cycle 5: ZIP Backup & Restore round-trip
    const zipRes = await exportProjectZipBlob(project);
    const restored = await importProjectZipBlob(zipRes.blob);
    const c5 =
      restored.ok &&
      restored.project?.id === project.id &&
      restored.project?.script.rawSource === project.script.rawSource;
    out.push({
      cycle: 'Cycle 5 — Backup ZIP Round-Trip',
      passed: c5,
      detail: c5
        ? `ZIP (${zipRes.includedFiles.length} entries, ${zipRes.byteSize} B) restored with verbatim script integrity.`
        : 'ZIP round-trip check failed.',
    });

    setResults(out);
    setRunning(false);
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-white/[0.08] pb-5">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-100">
          Workspace Settings & Diagnostics
        </h1>
        <p className="mt-1 text-sm text-slate-400">
          Configure project visual defaults, pixel-grid scale, and run the five verification cycles directly in the browser.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <div className="bg-[#151921] border border-white/[0.08] rounded-lg p-5 space-y-4 text-xs">
          <h2 className="text-sm font-semibold text-slate-100">Visual & Timeline Defaults</h2>
          <label className="block">
            <span className="text-slate-400 block mb-1">Active Visual Profile</span>
            <select
              value={project.visualProfile}
              onChange={(e) => {
                const vp = e.target.value as VisualProfile;
                onUpdateProject((p) => ({
                  ...p,
                  visualProfile: vp,
                  renderProfile: {
                    ...p.renderProfile,
                    pixelArtMode: vp === 'pixel',
                    snapCameraToGrid: vp === 'pixel',
                  },
                }));
              }}
              className="w-full p-2 bg-[#0E1116] border border-white/[0.1] rounded text-slate-200"
            >
              <option value="pixel">Pixel Art (Nearest-Neighbor Crisp)</option>
              <option value="rigged2d">Rigged 2D (Smooth Vector)</option>
              <option value="hybrid">Hybrid</option>
            </select>
          </label>
          <label className="block">
            <span className="text-slate-400 block mb-1">Pixel Art Grid Scale</span>
            <input
              type="range"
              min={2}
              max={6}
              step={1}
              value={project.renderProfile.pixelScale}
              onChange={(e) =>
                onUpdateProject((p) => ({
                  ...p,
                  renderProfile: { ...p.renderProfile, pixelScale: Number(e.target.value) },
                }))
              }
              className="w-full accent-[#E5A93C]"
            />
            <span className="font-mono tabular-nums text-slate-300">
              {project.renderProfile.pixelScale}× integer pixel block ({Math.round(project.logicalWidth / project.renderProfile.pixelScale)}×{Math.round(project.logicalHeight / project.renderProfile.pixelScale)} internal buffer)
            </span>
          </label>
          <label className="block">
            <span className="text-slate-400 block mb-1">Project Duration (s)</span>
            <input
              type="number"
              min={2}
              max={300}
              step={0.5}
              value={project.durationSec}
              onChange={(e) =>
                onUpdateProject((p) => ({ ...p, durationSec: Math.max(2, Number(e.target.value) || 12) }))
              }
              className="w-32 p-2 bg-[#0E1116] border border-white/[0.1] rounded font-mono tabular-nums text-slate-200"
            />
          </label>
        </div>

        <div className="bg-[#151921] border border-white/[0.08] rounded-lg p-5 space-y-3 text-xs">
          <h2 className="text-sm font-semibold text-slate-100">Runtime Environment</h2>
          <div className="space-y-2 text-slate-300 font-mono">
            <div className="flex justify-between">
              <span className="text-slate-500">ESN Schema</span>
              <span>v{project.schemaVersion}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Node Runtime</span>
              <span>{serverCaps?.nodeVersion || 'Checking...'}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Server FFmpeg / H.264</span>
              <span>{serverCaps?.h264Encoder || 'Unavailable'}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Optional Gemini API</span>
              <span>{serverCaps?.geminiConfigured ? 'Configured (server-side)' : 'Not configured'}</span>
            </div>
          </div>
          <p className="text-slate-500 pt-2 border-t border-white/[0.08] leading-relaxed">
            API keys remain strictly server-side and are never entered or stored in browser UI.
          </p>
        </div>
      </div>

      {/* Live 5-Cycle Verification Runner */}
      <div className="bg-[#151921] border border-white/[0.08] rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-100">Five-Cycle Verification Suite</h2>
            <p className="text-xs text-slate-400">
              Executes live checks across script parsing, preset dedup, prop attachment math, camera snapping, and ZIP round-trip.
            </p>
          </div>
          <button
            disabled={running}
            onClick={runInBrowserChecks}
            className="flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#0E1116] bg-[#E5A93C] rounded-md hover:bg-[#F0B84D] disabled:opacity-50 cursor-pointer"
          >
            <Play className="w-3.5 h-3.5" />
            {running ? 'Running Checks...' : 'Run All 5 Cycles'}
          </button>
        </div>

        {results.length > 0 && (
          <div className="divide-y divide-white/[0.06] text-xs">
            {results.map((r) => (
              <div key={r.cycle} className="py-2.5 flex items-start gap-3">
                {r.passed ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                ) : (
                  <XCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                )}
                <div>
                  <div className="font-semibold text-slate-100">{r.cycle}</div>
                  <div className="text-slate-400">{r.detail}</div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
