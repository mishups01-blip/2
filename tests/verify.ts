import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  buildScriptDocument,
  detectLanguage,
  parseSrtOrVtt,
} from '../src/engine/scriptParser.ts';
import {
  exportProjectToESN,
  exportProjectToJSON,
  exportProjectToLegacyEsnJson,
  parseAndValidateESN,
} from '../src/engine/esnFormat.ts';
import {
  isNativeESNBlockSyntax,
  parseNativeESN,
  tokenizeNativeESN,
  VALID_PROP_ATTACHMENTS,
} from '../src/engine/esnNativeParser.ts';
import {
  applyCompilationToProject,
  compileScriptToAnimation,
} from '../src/engine/motionCompiler.ts';
import {
  CORE_MOTION_PRESETS,
  createMotionVariant,
  generateVerifiedVariantPack,
} from '../src/engine/motionLibrary.ts';
import { ALL_CORE_ASSETS, deduplicateAssets } from '../src/engine/assetLibrary.ts';
import { createStarterProject, EKALAL_STARTER_CAST } from '../src/engine/seedProject.ts';
import { evaluateFrame, sortInteractionEvents } from '../src/engine/evaluator.ts';
import {
  exportProjectZipBlob,
  importProjectZipBlob,
} from '../src/engine/storage.ts';

function runCycle(name: string, fn: () => void | Promise<void>) {
  return Promise.resolve()
    .then(fn)
    .then(() => {
      console.log(`PASS | ${name}`);
      return true;
    })
    .catch((err) => {
      console.error(`FAIL | ${name}: ${err instanceof Error ? err.message : String(err)}`);
      return false;
    });
}

async function main() {
  const project = createStarterProject();
  const presetsMap = new Map(CORE_MOTION_PRESETS.map((p) => [p.id, p]));
  const assetsMap = new Map(ALL_CORE_ASSETS.map((a) => [a.id, a]));
  const presetIds = new Set(presetsMap.keys());
  const assetIds = new Set(assetsMap.keys());
  const results: boolean[] = [];

  // CYCLE 1: Script preservation (Tagalog/English/Taglish, emoji, apostrophes, [tags], SRT/VTT, VO vs dialogue)
  results.push(
    await runCycle('Cycle 1 — Verbatim script preservation, [tags] metadata, emoji, VO/dialogue, SRT/VTT', () => {
      const tlSample = 'IKAW (mahina): Hindi ko alam kung bakit ang bigat ng araw na ito.';
      const enSample = "NARRATOR: Sometimes it's okay to breathe. [soft pause] Hold the coffee warm 😊";
      const mixSample = 'KAIBIGAN MO (warm): Kaya mo yan, friend—take a slow breath lang.';

      assert.equal(detectLanguage(tlSample), 'tl');
      assert.equal(detectLanguage(enSample), 'en');
      assert.equal(detectLanguage(mixSample), 'taglish');

      const doc = buildScriptDocument({
        title: 'Mixed Test',
        rawSource: `${tlSample}\n${enSample}\n${mixSample}`,
        sourceFormat: 'txt',
        speakingRateWps: 2.2,
      });
      assert.equal(doc.document.lines[0].spokenText, 'Hindi ko alam kung bakit ang bigat ng araw na ito.');
      assert.equal(doc.document.lines[0].speaker, 'IKAW');
      assert.equal(doc.document.lines[0].emotionTag, 'mahina');
      assert.equal(doc.document.lines[0].voiceOver, false);

      // Narration line preserves emoji & apostrophe while stripping [soft pause] to metadata
      assert.equal(doc.document.lines[1].voiceOver, true);
      assert.equal(doc.document.lines[1].spokenText.includes("it's"), true);
      assert.equal(doc.document.lines[1].spokenText.includes('😊'), true);
      assert.equal(doc.document.lines[1].spokenText.includes('[soft pause]'), false);
      assert.deepEqual(doc.document.lines[1].inlineTags, ['soft pause']);
      assert.equal(doc.document.timingIsProvisional, true);

      const srt = parseSrtOrVtt(
        '1\n00:00:01,500 --> 00:00:04,250\nKumusta ka?\n\n2\nINVALID_LINE\nOops\n',
        'srt'
      );
      assert.equal(srt.lines.length, 1);
      assert.equal(srt.lines[0].startTime, 1.5);
      assert.equal(srt.lines[0].endTime, 4.25);
      assert.equal(srt.errors.length, 1);

      const vtt = parseSrtOrVtt('WEBVTT\n\n00:00.500 --> 00:02.000\nHello world\n', 'vtt');
      assert.equal(vtt.lines.length, 1);
      assert.equal(vtt.lines[0].startTime, 0.5);
    })
  );

  // CYCLE 2: Ordinary Narration Script -> Executable Motion Clips, Props, Events, Camera, Captions
  results.push(
    await runCycle('Cycle 2 — Script-to-executable-motion pipeline produces real animated clips & props', () => {
      const narration = [
        '[thoughtful] Minsan ang bigat ng araw 😊 kailangan mo lang ng mainit na kape at tahimik na kuwarto.',
        'Tapos biglang umulan sa labas, pero alam mong nandiyan ang kaibigan mo para makinig.',
        '[reassuring] Huminga ka nang malalim. One small step lang, kaya mo \'yan! 💛',
      ].join('\n');

      const doc = buildScriptDocument({
        title: 'Ordinary Narration',
        rawSource: narration,
        sourceFormat: 'paste',
      }).document;

      const compiled = compileScriptToAnimation(doc, EKALAL_STARTER_CAST, {
        availablePresets: CORE_MOTION_PRESETS,
        availableAssets: ALL_CORE_ASSETS,
        speakingRateWps: 2.3,
      });

      assert.ok(compiled.stats.sceneCount >= 2, 'Should generate multiple scenes from narration');
      assert.ok(compiled.stats.motionClipCount >= 4, 'Should emit real executable MotionClips');
      assert.ok(compiled.stats.propInstanceCount >= 2, 'Should extract mentioned props (coffee/mug, table, rain, heart)');
      assert.ok(compiled.stats.cameraKeyframeCount >= compiled.stats.sceneCount, 'Should generate camera keyframes');
      assert.ok(compiled.stats.captionCount >= 2, 'Should emit synchronized captions');
      assert.ok(compiled.stats.lipSyncClipsDisabledForVO >= 1, 'Should not lip-sync pure VO by default');

      // Every generated clip must reference a real registered preset ID
      for (const tr of compiled.tracks) {
        for (const clip of tr.clips) {
          assert.ok(presetIds.has(clip.presetId), `Unregistered preset ID: ${clip.presetId}`);
        }
      }
      // Every generated prop must reference a real registered asset ID
      for (const sc of compiled.scenes) {
        for (const prop of sc.props) {
          assert.ok(assetIds.has(prop.assetId), `Unregistered asset ID: ${prop.assetId}`);
        }
      }

      // Apply to a clean project and prove character actually MOVES between timestamps
      const animatedProject = applyCompilationToProject(
        { ...project, scenes: [], tracks: [], interactionEvents: [], cameraTrack: [], captions: [] },
        compiled
      );
      const tA = 0.2;
      const tB = Math.min(compiled.durationSec - 0.3, 1.8);
      const fA = evaluateFrame(animatedProject, tA, presetsMap, assetsMap).characters[0];
      const fB = evaluateFrame(animatedProject, tB, presetsMap, assetsMap).characters[0];
      assert.ok(fA && fB, 'Lead character must evaluate in both frames');
      const moved =
        fA.pose.rightArmAngle !== fB.pose.rightArmAngle ||
        fA.pose.headAngle !== fB.pose.headAngle ||
        fA.pose.bodyTilt !== fB.pose.bodyTilt ||
        fA.pose.squash !== fB.pose.squash;
      assert.equal(moved, true, 'Compiled narration must visibly animate character rig across timestamps');

      // Real audio duration scaling test
      const audioScaled = compileScriptToAnimation(doc, EKALAL_STARTER_CAST, {
        availablePresets: CORE_MOTION_PRESETS,
        availableAssets: ALL_CORE_ASSETS,
        audioDurationSec: 18.0,
      });
      assert.ok(Math.abs(audioScaled.durationSec - 18.0) < 0.2, 'Audio duration must govern total duration');
      assert.equal(audioScaled.timingIsProvisional, false);
    })
  );

  // CYCLE 3: Native .esn block grammar, malformed line/col errors, legacy JSON-in-ESN, plain canonical .json
  results.push(
    await runCycle('Cycle 3 — Native .esn lexer/parser (zero eval), round-trip, legacy ESN, and canonical .json', () => {
      // Hand-authored native ESN block file with comments, Unicode, emoji, hex color, timestamps, durations, nested blocks, unknown field
      const nativeSample = `
# Native ESN sample with Unicode & emoji
// Double-slash comment supported
/* Block comment supported */
ESN_FORMAT: "EKALAL_SCENE_NOTATION";
SCHEMA_VERSION: "1.0.0";
CUSTOM_DIRECTOR_NOTE: "keep-me";

PROJECT "Umaga sa Kuwarto 🌅" {
  id: "proj_native_01";
  description: "Filipino test with \\"quotes\\" and apostrophe's";
}
METADATA {
  language: "taglish";
  visualProfile: "pixel";
  durationSec: 12.5s;
}
CAST {
  CHARACTER "IKAW" {
    id: "char_ikaw";
    role: "Protagonist";
    color: #F4F4F5;
    locked: true;
  }
}
SCENE "Opening" {
  id: "scene_001";
  duration: 5.5s;
  startTime: 00:00.00;
  emotion: "thoughtful";
  narration: "Minsan tahimik lang pero ang daming tumatakbo sa isip 😊";
  PROP "Warm Mug" {
    assetId: "prop_ceramic_mug";
    x: 472; y: 342;
  }
}
FUTURE_BLOCK {
  experimental: true;
  weights: [1, 2, 3];
}
`;
      assert.equal(isNativeESNBlockSyntax(nativeSample), true);
      const nativeParsed = parseAndValidateESN(nativeSample, presetIds, assetIds);
      assert.equal(nativeParsed.ok, true, nativeParsed.issues.map((i) => i.message).join('; '));
      assert.equal(nativeParsed.sourceKind, 'native_esn');
      assert.equal(nativeParsed.project?.name, 'Umaga sa Kuwarto 🌅');
      assert.equal(nativeParsed.project?.durationSec, 12.5);
      assert.equal(nativeParsed.project?.scenes[0]?.props[0]?.assetId, 'prop_ceramic_mug');
      assert.equal(nativeParsed.project?.cast[0]?.palette.primary, '#F4F4F5');
      assert.equal(nativeParsed.project?.unknownFields?.CUSTOM_DIRECTOR_NOTE, 'keep-me');
      assert.ok(nativeParsed.project?.unknownFields?.FUTURE_BLOCK, 'Unknown block preserved');

      // Malformed native ESN reports line AND column without corrupting anything
      const badNative = `PROJECT "Broken" {\n  id: "x";\n  missingColon 123;\n}`;
      const badRes = parseNativeESN(badNative);
      assert.equal(badRes.ok, false);
      assert.ok(badRes.issues[0].line && badRes.issues[0].column, 'Must report both line and column');

      // Full native ESN export -> re-import round-trip equivalence
      const exportedNative = exportProjectToESN(project);
      assert.equal(isNativeESNBlockSyntax(exportedNative), true, 'exportProjectToESN must emit native block syntax');
      const roundTripped = parseAndValidateESN(exportedNative, presetIds, assetIds);
      assert.equal(roundTripped.ok, true);
      assert.equal(roundTripped.sourceKind, 'native_esn');
      assert.equal(roundTripped.project?.id, project.id);
      assert.equal(roundTripped.project?.script.rawSource, project.script.rawSource);
      assert.equal(roundTripped.project?.tracks.length, project.tracks.length);
      assert.equal(roundTripped.project?.interactionEvents.length, project.interactionEvents.length);

      // Legacy v1.0 JSON-in-ESN backwards compatibility
      const legacy = exportProjectToLegacyEsnJson(project);
      const legacyParsed = parseAndValidateESN(legacy, presetIds, assetIds);
      assert.equal(legacyParsed.ok, true);
      assert.equal(legacyParsed.project?.id, project.id);

      // Plain canonical .json export/import compatibility
      const plainJson = exportProjectToJSON(project);
      const jsonParsed = parseAndValidateESN(plainJson, presetIds, assetIds);
      assert.equal(jsonParsed.ok, true);
      assert.equal(jsonParsed.sourceKind, 'canonical_json');
      assert.equal(jsonParsed.project?.script.rawSource, project.script.rawSource);

      // Ensure zero code execution on malicious strings
      const evil = `PROJECT "Safe" { id: "safe"; description: "process.exit(99); (() => { throw new Error('EVAL') })()"; }`;
      const evilParsed = parseAndValidateESN(evil);
      assert.equal(evilParsed.ok, true);
    })
  );

  // CYCLE 4: Preset libraries, dedup, anchor sync, determinism & pixel-grid snapping
  results.push(
    await runCycle('Cycle 4 — Presets, dedup, hand-anchor prop sync, determinism & pixel-grid snap', () => {
      const categories = new Set(CORE_MOTION_PRESETS.map((p) => p.category));
      assert.equal(categories.size, 10, 'All 10 categories A–J must be represented');

      const grabBase = presetsMap.get('obj_reach_grab')!;
      const mirrored = createMotionVariant(grabBase, { mirror: true, speedScale: 1.5, intensity: 1.2 });
      assert.notEqual(mirrored.id, grabBase.id);
      assert.equal(mirrored.contactEvents?.[0].anchor, 'leftHand');
      assert.ok(mirrored.defaultDurationSec < grabBase.defaultDurationSec);

      const pack = generateVerifiedVariantPack(CORE_MOTION_PRESETS);
      assert.ok(pack.length > CORE_MOTION_PRESETS.length);

      const dupCheck = deduplicateAssets(ALL_CORE_ASSETS, [
        ALL_CORE_ASSETS[0],
        { ...ALL_CORE_ASSETS[0], id: 'asset_new_unique_999', contentHash: 'hash_abc' },
      ]);
      assert.equal(dupCheck.duplicates.length, 1);
      assert.equal(dupCheck.added.length, 1);

      const ordered = sortInteractionEvents(project.interactionEvents);
      assert.equal(ordered[0].type, 'approach');
      assert.equal(ordered[1].type, 'contact');
      assert.equal(ordered[2].type, 'attach');

      const fFree = evaluateFrame(project, 1.0, presetsMap, assetsMap);
      assert.equal(fFree.props.find((p) => p.instance.instanceId === 'inst_mug_1')!.attachment.phase, 'free');

      const fGrab = evaluateFrame(project, 4.6, presetsMap, assetsMap);
      const ikawGrab = fGrab.characters.find((c) => c.character.id === 'char_ikaw')!;
      const mugGrab = fGrab.props.find((p) => p.instance.instanceId === 'inst_mug_1')!;
      assert.ok(Math.abs(mugGrab.x - (ikawGrab.worldAnchors.rightHand.x + 8)) < 0.01);
      assert.ok(Math.abs(mugGrab.y - (ikawGrab.worldAnchors.rightHand.y - 2)) < 0.01);

      const fSettled = evaluateFrame(project, 9.5, presetsMap, assetsMap);
      assert.equal(fSettled.props.find((p) => p.instance.instanceId === 'inst_mug_1')!.attachment.phase, 'settled');

      const a = evaluateFrame(project, 3.6, presetsMap, assetsMap);
      const b = evaluateFrame(project, 3.6, presetsMap, assetsMap);
      assert.deepEqual(a.camera, b.camera);
      assert.equal(a.camera.x % project.renderProfile.pixelScale, 0);
      assert.equal(a.camera.y % project.renderProfile.pixelScale, 0);
    })
  );

  // CYCLE 5: Portable ZIP round-trip + Real end-to-end FFmpeg H.264/AAC MP4 encode & ffprobe verification
  results.push(
    await runCycle('Cycle 5 — ZIP round-trip & real FFmpeg H.264/AAC MP4 encode + ffprobe audio sync probe', async () => {
      const zipRes = await exportProjectZipBlob(project, [], [], []);
      assert.ok(zipRes.includedFiles.includes('project.esn'));
      assert.ok(zipRes.includedFiles.includes('manifest.json'));
      const restored = await importProjectZipBlob(await zipRes.blob.arrayBuffer());
      assert.equal(restored.ok, true);
      assert.equal(restored.project?.script.rawSource, project.script.rawSource);

      // End-to-end real H.264/AAC MP4 encode with 2s test video + 3s narration WAV (verifying tpad preserves full audio!)
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'esn-verify-mp4-'));
      try {
        const outMp4 = path.join(tmpDir, 'verify_test.mp4');
        const audioWav = path.join(tmpDir, 'narration.wav');
        execFileSync('ffmpeg', [
          '-y', '-hide_banner', '-loglevel', 'error',
          '-f', 'lavfi', '-i', 'sine=frequency=440:duration=3.0',
          '-ar', '48000', '-ac', '2',
          audioWav,
        ]);
        execFileSync('ffmpeg', [
          '-y', '-hide_banner', '-loglevel', 'error',
          '-f', 'lavfi', '-i', 'color=c=#0E1116:s=640x360:d=2.0:r=24',
          '-i', audioWav,
          '-vf', 'scale=640:360:flags=neighbor,tpad=stop_mode=clone:stop_duration=1.0',
          '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-movflags', '+faststart',
          '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2',
          outMp4,
        ]);

        const probeRaw = execFileSync('ffprobe', [
          '-v', 'error', '-print_format', 'json',
          '-show_format', '-show_streams', outMp4,
        ], { encoding: 'utf8' });
        const probe = JSON.parse(probeRaw) as {
          format: { format_name: string; duration: string };
          streams: Array<{ codec_type: string; codec_name: string; width?: number; height?: number; sample_rate?: string; channels?: number }>;
        };
        const vs = probe.streams.find((s) => s.codec_type === 'video');
        const as = probe.streams.find((s) => s.codec_type === 'audio');
        assert.ok(probe.format.format_name.includes('mp4'), 'Genuine MP4 container');
        assert.equal(vs?.codec_name, 'h264', 'H.264 video codec');
        assert.equal(vs?.width, 640);
        assert.equal(vs?.height, 360);
        assert.equal(as?.codec_name, 'aac', 'AAC audio codec');
        assert.equal(as?.sample_rate, '48000', '48kHz audio sample rate');
        assert.equal(as?.channels, 2, 'Stereo AAC audio');
        assert.ok(Number(probe.format.duration) >= 2.95, `Full 3.0s audio preserved (got ${probe.format.duration}s)`);
        console.log(
          `   ffprobe: container=${probe.format.format_name} video=${vs?.codec_name} ${vs?.width}x${vs?.height} audio=${as?.codec_name} ${as?.sample_rate}Hz/${as?.channels}ch dur=${Number(probe.format.duration).toFixed(2)}s`
        );
      } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    })
  );

  // CYCLE 6: Official props: [Rocket@ground, Star@center] tokenizer + AST + normalization
  results.push(
    await runCycle('Cycle 6 — Official props: [Rocket@ground, Star@center] tokenizer, AST & exact line/col', () => {
      const snippet = 'props: [Rocket@ground, Star@center]';
      const tokens = tokenizeNativeESN(snippet);
      const atTokens = tokens.filter((t) => t.type === 'AT');
      assert.equal(atTokens.length, 2, 'Tokenizer must emit two AT tokens');
      assert.equal(atTokens[0].line, 1);
      assert.equal(atTokens[0].column, 15);
      assert.equal(atTokens[1].line, 1);
      assert.equal(atTokens[1].column, 28);

      const esn = [
        'PROJECT "Prop Attach Demo" {',
        '  id: "proj_rocket_01";',
        '}',
        'SCENE "Launchpad" {',
        '  id: "scene_launch";',
        '  duration: 6s;',
        '  props: [Rocket@ground, Star@center]',
        '}',
      ].join('\n');

      const parsed = parseNativeESN(esn);
      assert.equal(parsed.ok, true, parsed.issues.map((i) => i.message).join('; '));

      const sceneBlock = parsed.blocks?.find((b) => b.blockType === 'SCENE');
      assert.ok(sceneBlock, 'SCENE AST block must be returned');
      assert.deepEqual(sceneBlock.fields.props, [
        { name: 'Rocket', attach: 'ground' },
        { name: 'Star', attach: 'center' },
      ]);

      const sceneProps = parsed.project!.scenes[0].props;
      assert.equal(sceneProps.length, 2);
      assert.equal(sceneProps[0].label, 'Rocket');
      assert.equal(sceneProps[0].attach, 'ground');
      assert.equal(sceneProps[0].y, 408);
      assert.equal(sceneProps[1].label, 'Star');
      assert.equal(sceneProps[1].attach, 'center');
      assert.equal(sceneProps[1].y, 270);

      // parseAndValidateESN accepts custom uncatalogued props with warnings only (never blocking error)
      const validated = parseAndValidateESN(esn, presetIds, assetIds);
      assert.equal(validated.ok, true);
      assert.equal(validated.sourceKind, 'native_esn');
      assert.ok(validated.issues.some((i) => i.severity === 'warning'));
      assert.equal(validated.issues.some((i) => i.severity === 'error'), false);
    })
  );

  // CYCLE 7: All 6 valid attachment points, multiple props, full ESN blocks & quoted strings with '@'
  results.push(
    await runCycle('Cycle 7 — All 6 attachments, multi-prop scene, full ESN sections & quoted "@"', () => {
      const esn = `
PROJECT "All Attachments" {
  id: "proj_all_attach";
  description: "Contact director@example.com";
}
METADATA {
  language: "en";
  visualProfile: "pixel";
  durationSec: 12s;
}
SCRIPT {
  title: "Six Attachments";
  rawSource: "IKAW: Testing every attachment point.";
}
CAST {
  CHARACTER "IKAW" {
    id: "char_ikaw";
    role: "Lead";
    color: #F4F4F5;
    locked: true;
  }
}
SCENE "Stage A" {
  id: "scene_a";
  startTime: 00:00.00;
  duration: 6s;
  emotion: "happy";
  camera: "two_shot";
  action: "wave and hold prop";
  reaction: "smile";
  narration: "IKAW tests all six attachment points.";
  props: [
    Rocket@ground,
    Poster@wall,
    Star@center,
    Lantern@leftHand,
    "Warm Ceramic Mug"@rightHand,
    Halo@aboveHead,
  ];
}
SCENE "Stage B" {
  id: "scene_b";
  startTime: 00:06.00;
  duration: 6s;
  emotion: "thoughtful";
  props: [Crate@ground, Barrel@ground, Cone@ground];
  PROP "Floating Orb" {
    assetId: "sym_heart";
    attach: aboveHead;
  }
}
`;
      const parsed = parseNativeESN(esn);
      assert.equal(parsed.ok, true, parsed.issues.map((i) => i.message).join('; '));
      assert.equal(parsed.project?.description, 'Contact director@example.com');

      const sceneA = parsed.project!.scenes[0];
      assert.equal(sceneA.props.length, 6);
      const attachments = sceneA.props.map((p) => p.attach);
      assert.deepEqual(attachments, [...VALID_PROP_ATTACHMENTS]);
      assert.equal(sceneA.props[4].label, 'Warm Ceramic Mug');
      assert.equal(sceneA.props[4].assetId, 'prop_ceramic_mug');
      assert.equal(sceneA.emotionalBeat, 'happy');
      assert.equal(sceneA.cameraPresetId, 'two_shot');
      assert.equal(sceneA.actionSummary, 'wave and hold prop');
      assert.equal(sceneA.reactionSummary, 'smile');
      assert.equal(sceneA.startTime, 0);

      const sceneB = parsed.project!.scenes[1];
      assert.equal(sceneB.props.length, 4);
      // Multiple props on same attachment must have distinct staggered x coordinates
      const xs = sceneB.props.slice(0, 3).map((p) => p.x);
      assert.equal(new Set(xs).size, 3, 'Same-attachment props should stagger horizontally');
      assert.equal(sceneB.props[3].label, 'Floating Orb');
      assert.equal(sceneB.props[3].attach, 'aboveHead');
    })
  );

  // CYCLE 8: Import -> Parse -> Edit -> Save/Export -> Re-import round-trip (with & without PAYLOAD)
  results.push(
    await runCycle('Cycle 8 — ESN import, edit, export & re-import round-trip (with & without PAYLOAD)', () => {
      const initialEsn = [
        'PROJECT "Roundtrip Props" {',
        '  id: "proj_rt_props";',
        '}',
        'SCENE "Opening" {',
        '  id: "scene_rt_1";',
        '  duration: 5s;',
        '  props: [Rocket@ground, Star@center];',
        '}',
      ].join('\n');

      const imported = parseAndValidateESN(initialEsn, presetIds, assetIds);
      assert.equal(imported.ok, true);
      const edited = structuredClone(imported.project!);
      // Edit prop label, attachment, and add a new attached prop
      edited.scenes[0].props[1].label = 'NorthStar';
      edited.scenes[0].props[1].attach = 'aboveHead';
      edited.scenes[0].props.push({
        instanceId: 'inst_flag_1',
        assetId: 'prop_flag',
        label: 'Flag',
        x: 200,
        y: 195,
        rotation: 0,
        scale: 1,
        zIndex: 10,
        visible: true,
        attach: 'wall',
      });

      const exported = exportProjectToESN(edited);
      assert.ok(
        exported.includes('props: [Rocket@ground, NorthStar@aboveHead, Flag@wall];'),
        'Exported native ESN must emit official props: [Name@attach] syntax'
      );
      assert.ok(exported.includes('attach: aboveHead;'), 'PROP sub-block must include attach');

      // Re-import full exported ESN
      const reimportedFull = parseAndValidateESN(exported, presetIds, assetIds);
      assert.equal(reimportedFull.ok, true);
      assert.equal(reimportedFull.sourceKind, 'native_esn');
      assert.deepEqual(
        reimportedFull.project!.scenes[0].props.map((p) => ({ name: p.label, attach: p.attach })),
        [
          { name: 'Rocket', attach: 'ground' },
          { name: 'NorthStar', attach: 'aboveHead' },
          { name: 'Flag', attach: 'wall' },
        ]
      );

      // Re-import with PAYLOAD block stripped (verifies native syntax alone round-trips with zero duplicates)
      const stripped = exported.replace(/PAYLOAD\s*\{[\s\S]*?\n\}\s*$/, '');
      const reimportedStripped = parseAndValidateESN(stripped, presetIds, assetIds);
      assert.equal(reimportedStripped.ok, true, reimportedStripped.issues.map((i) => i.message).join('; '));
      assert.equal(reimportedStripped.project!.scenes[0].props.length, 3, 'Must not duplicate props when PAYLOAD is stripped');
      assert.deepEqual(
        reimportedStripped.project!.scenes[0].props.map((p) => ({ name: p.label, attach: p.attach })),
        [
          { name: 'Rocket', attach: 'ground' },
          { name: 'NorthStar', attach: 'aboveHead' },
          { name: 'Flag', attach: 'wall' },
        ]
      );
    })
  );

  // CYCLE 9: Backward compatibility (JSON, legacy JSON-in-ESN, bare props, inline ScenePropInstance, single prop:)
  results.push(
    await runCycle('Cycle 9 — Backward compatibility (JSON, legacy ESN, bare props, inline prop objects)', () => {
      const jsonProject = structuredClone(project);
      jsonProject.scenes[0].props.push({
        instanceId: 'inst_star_json',
        assetId: 'prop_star',
        label: 'Star',
        x: 480,
        y: 270,
        rotation: 0,
        scale: 1,
        zIndex: 25,
        visible: true,
        attach: 'center',
      });
      const jsonStr = exportProjectToJSON(jsonProject);
      const fromJson = parseAndValidateESN(jsonStr, presetIds, assetIds);
      assert.equal(fromJson.ok, true);
      assert.equal(fromJson.sourceKind, 'canonical_json');
      assert.equal(fromJson.project!.scenes[0].props.find((p) => p.label === 'Star')?.attach, 'center');

      const fromLegacy = parseAndValidateESN(exportProjectToLegacyEsnJson(jsonProject), presetIds, assetIds);
      assert.equal(fromLegacy.ok, true);

      const compatEsn = `
PROJECT "Compat" { id: "proj_compat"; }
SCENE "Bare" {
  id: "s1";
  props: [Mug, Notebook];
}
SCENE "Single" {
  id: "s2";
  props: Rocket@ground;
}
SCENE "InlineObject" {
  id: "s3";
  props: [{ instanceId: "i1", assetId: "prop_ceramic_mug", label: "Mug", x: 320, y: 360, attach: "rightHand" }];
}
`;
      const compatRes = parseNativeESN(compatEsn);
      assert.equal(compatRes.ok, true, compatRes.issues.map((i) => i.message).join('; '));
      assert.equal(compatRes.project!.scenes[0].props.length, 2);
      assert.equal(compatRes.project!.scenes[0].props[0].assetId, 'prop_ceramic_mug');
      assert.equal(compatRes.project!.scenes[1].props[0].label, 'Rocket');
      assert.equal(compatRes.project!.scenes[1].props[0].attach, 'ground');
      assert.equal(compatRes.project!.scenes[2].props[0].attach, 'rightHand');
      assert.equal(compatRes.project!.scenes[2].props[0].x, 320);
    })
  );

  // CYCLE 10: Malformed declarations, exact line 40 col 20 reporting & current project preservation
  results.push(
    await runCycle('Cycle 10 — Malformed prop declarations emit exact line/col & keep project unchanged', () => {
      // Build a file where "unknown" starts at exact line 40, column 20:
      // 39 header lines, then line 40 has 19 chars before "unknown": '  props: [Rocket@  ' -> let's use exact:
      // '    props: [Rocket@' = 19 chars (cols 1..19), so 'unknown' starts at col 20!
      const paddingLines = Array.from({ length: 36 }, (_, i) => `# line ${i + 1}`);
      const line40Case = [
        ...paddingLines,
        'PROJECT "ExactLoc" { id: "x"; }',
        'SCENE "BadAttach" {',
        '  id: "s1";',
        '    props: [Rocket@unknown, Star@center]',
        '}',
      ].join('\n');

      const exactRes = parseAndValidateESN(line40Case, presetIds, assetIds);
      assert.equal(exactRes.ok, false);
      const err0 = exactRes.issues[0];
      assert.equal(err0.line, 40, `Expected line 40, got ${err0.line}`);
      assert.equal(err0.column, 20, `Expected col 20, got ${err0.column}`);
      assert.equal(
        err0.message,
        'Invalid prop attachment "unknown" at line 40, column 20. Allowed: ground, wall, center, leftHand, rightHand, aboveHead.'
      );

      // Simulate App.tsx import preservation: failed import keeps current project reference untouched
      let activeProject = project;
      if (exactRes.ok && exactRes.project) {
        activeProject = exactRes.project;
      }
      assert.equal(activeProject, project, 'Failed import must leave current project unchanged');

      const badCases: Array<{ name: string; input: string; expectSubstr: string }> = [
        {
          name: 'wrong casing lefthand',
          input: 'PROJECT "T" { id: "1"; }\nSCENE "S" { props: [Rocket@lefthand]; }',
          expectSubstr: 'Invalid prop attachment "lefthand" at line 2, column 28.',
        },
        {
          name: 'missing attachment after @',
          input: 'PROJECT "T" { id: "1"; }\nSCENE "S" { props: [Rocket@]; }',
          expectSubstr: 'Missing prop attachment after "@"',
        },
        {
          name: 'missing prop name before @',
          input: 'PROJECT "T" { id: "1"; }\nSCENE "S" { props: [@ground]; }',
          expectSubstr: 'Missing prop name before "@"',
        },
        {
          name: 'duplicate @',
          input: 'PROJECT "T" { id: "1"; }\nSCENE "S" { props: [Rocket@ground@wall]; }',
          expectSubstr: 'Unexpected extra "@"',
        },
        {
          name: '@ in non-prop field',
          input: 'PROJECT "T" { id: "1"; title: Foo@ground; }',
          expectSubstr: 'only allowed in prop declarations',
        },
        {
          name: 'numeric prop name before @',
          input: 'PROJECT "T" { id: "1"; }\nSCENE "S" { props: [123@ground]; }',
          expectSubstr: 'Invalid prop name "123"',
        },
        {
          name: 'bare number inside props array',
          input: 'PROJECT "T" { id: "1"; }\nSCENE "S" { props: [123]; }',
          expectSubstr: 'Invalid prop entry "123"',
        },
        {
          name: 'invalid attach inside PROP block',
          input: 'PROJECT "T" { id: "1"; }\nSCENE "S" { PROP "Rocket" { attach: sky; } }',
          expectSubstr: 'Invalid prop attachment "sky"',
        },
        {
          name: 'unclosed bracket',
          input: 'PROJECT "T" { id: "1"; }\nSCENE "S" { props: [Rocket@ground, Star@center }',
          expectSubstr: 'Expected value',
        },
      ];

      for (const tc of badCases) {
        const res = parseNativeESN(tc.input);
        assert.equal(res.ok, false, `Expected failure for case: ${tc.name}`);
        assert.ok(res.issues[0].line && res.issues[0].column, `Expected line & column for: ${tc.name}`);
        assert.ok(
          res.issues[0].message.includes(tc.expectSubstr),
          `Case "${tc.name}" expected "${tc.expectSubstr}", got "${res.issues[0].message}"`
        );
      }
    })
  );

  // CYCLE 11: Resolution literals (1080x1920, 960×540), aspect ratios (9:16, 16:9), fps & px suffixes
  results.push(
    await runCycle('Cycle 11 — Resolutions (1080x1920), aspect ratios (9:16, 16:9), fps/px suffixes', () => {
      const portraitEsn = [
        'PROJECT "Vertical Short" {',
        '  id: "proj_short_01";',
        '  resolution: 1080x1920',
        '  aspect: 9:16',
        '  fps: 30fps',
        '}',
        'SCENE "Hook" {',
        '  id: "scene_hook";',
        '  startTime: 09:16;',
        '  duration: 4s;',
        '  props: [Rocket@ground, Star@center];',
        '}',
      ].join('\n');

      const parsed = parseAndValidateESN(portraitEsn, presetIds, assetIds);
      assert.equal(parsed.ok, true, parsed.issues.map((i) => i.message).join('; '));
      assert.equal(parsed.project!.renderProfile.width, 1080);
      assert.equal(parsed.project!.renderProfile.height, 1920);
      assert.equal(parsed.project!.renderProfile.fps, 30);
      assert.equal(parsed.project!.scenes[0].startTime, 556, 'startTime 09:16 must still parse as timestamp seconds');
      assert.equal(parsed.project!.scenes[0].props.length, 2);

      const projBlock = parseNativeESN(portraitEsn).blocks?.find((b) => b.blockType === 'PROJECT');
      assert.equal(projBlock?.fields.resolution, '1080x1920');
      assert.equal(projBlock?.fields.aspect, '9:16', 'aspect 9:16 must stay string ratio, not seconds');
      assert.equal(projBlock?.fields.fps, 30);

      // Unicode multiplication sign, uppercase X, 16:9, px suffix
      const landscapeEsn = `
PROJECT "Wide" {
  id: "proj_wide";
  resolution: 960×540;
  aspect: 16:9;
  width: 1920px;
}
SCENE "S1" {
  duration: 3s;
}
`;
      const wideRes = parseNativeESN(landscapeEsn);
      assert.equal(wideRes.ok, true, wideRes.issues.map((i) => i.message).join('; '));
      assert.equal(wideRes.project!.renderProfile.width, 960);
      assert.equal(wideRes.project!.renderProfile.height, 540);
      const wideProj = wideRes.blocks?.find((b) => b.blockType === 'PROJECT');
      assert.equal(wideProj?.fields.aspect, '16:9');
      assert.equal(wideProj?.fields.width, 1920);

      // Malformed resolution suffix must still fail cleanly with line/column
      const badRes = parseNativeESN('PROJECT "Bad" {\n  id: "x";\n  resolution: 1080x1920abc;\n}');
      assert.equal(badRes.ok, false);
      assert.equal(badRes.issues[0].line, 3);
      assert.ok(badRes.issues[0].message.includes('Invalid resolution literal'));
    })
  );

  const passedCount = results.filter(Boolean).length;
  console.log(`\nSummary: ${passedCount}/${results.length} cycles passed.`);
  if (passedCount !== results.length) process.exit(1);
}

main();
