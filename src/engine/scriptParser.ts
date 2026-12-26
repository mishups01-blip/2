import type {
  LanguageCode,
  ScriptDocument,
  ScriptLine,
  ScriptLineKind,
  StoryBeat,
  Scene,
  Character,
  CameraPresetId,
} from '../types/esn';

const TAGALOG_MARKERS = [
  'ang', 'ng', 'sa', 'mga', 'hindi', 'kasi', 'pero', 'kaya', 'naman', 'lang',
  'ako', 'ikaw', 'siya', 'tayo', 'kami', 'sila', 'mo', 'ko', 'niya', 'natin',
  'yung', 'parang', 'talaga', 'din', 'rin', 'ba', 'na', 'pa', 'kapag', 'kung',
  'huwag', 'wag', 'kaibigan', 'isang', 'araw', 'pwede', 'puwede', 'gusto',
  'alam', 'bakit', 'paano', 'sobra', 'maging', 'tahimik', 'kumusta', 'salamat',
];

const ENGLISH_MARKERS = [
  'the', 'and', 'you', 'that', 'with', 'from', 'have', 'this', 'what', 'when',
  'your', 'about', 'there', 'their', 'would', 'could', 'because', 'always',
  'sometimes', 'just', 'like', 'know', 'feel', 'friend', 'story', 'scene',
  'moment', 'quiet', 'morning', 'room', 'hold', 'coffee', 'breath', 'never',
];

export function detectLanguage(text: string): LanguageCode {
  const words = text.toLowerCase().match(/[a-z\u00C0-\u024F']+/g) ?? [];
  if (words.length === 0) return 'en';

  let tlHits = 0;
  let enHits = 0;
  for (const w of words) {
    if (TAGALOG_MARKERS.includes(w)) tlHits++;
    if (ENGLISH_MARKERS.includes(w)) enHits++;
  }

  const total = tlHits + enHits;
  if (total === 0) {
    if (/[\u3040-\u30ff\u4e00-\u9faf]/.test(text)) return 'ja';
    if (/[áéíóúñ¿¡]/i.test(text)) return 'es';
    return 'other';
  }
  const tlRatio = tlHits / total;
  if (tlRatio >= 0.72) return 'tl';
  if (tlRatio <= 0.25) return 'en';
  return 'taglish';
}

function parseSrtTimestamp(raw: string): number | undefined {
  const m = raw.trim().match(/^(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})$/);
  if (!m) {
    const short = raw.trim().match(/^(\d{2}):(\d{2})[,.](\d{1,3})$/);
    if (!short) return undefined;
    return (
      Number(short[1]) * 60 +
      Number(short[2]) +
      Number(short[3].padEnd(3, '0')) / 1000
    );
  }
  return (
    Number(m[1]) * 3600 +
    Number(m[2]) * 60 +
    Number(m[3]) +
    Number(m[4].padEnd(3, '0')) / 1000
  );
}

function makeLineId(idx: number): string {
  return `line_${String(idx + 1).padStart(4, '0')}`;
}

function extractInlineBracketTags(text: string): { cleanText: string; tags: string[] } {
  const tags: string[] = [];
  // Match [emotion] or [soft pause] tags that are metadata, preserving emoji/punctuation/apostrophes
  const cleanText = text
    .replace(/\[([^\]]{1,48})\]/g, (_match, inner: string) => {
      const t = inner.trim();
      if (t) tags.push(t);
      return ' ';
    })
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
  return { cleanText, tags };
}

export function classifyLine(rawText: string, lineNumber: number, index: number): ScriptLine {
  const trimmed = rawText.trim();
  const base: ScriptLine = {
    id: makeLineId(index),
    lineNumber,
    rawText, // Exact verbatim preservation
    spokenText: trimmed,
    kind: 'narration',
    voiceOver: true,
  };

  if (trimmed.startsWith('#') || /^(SCENE|PART|CHAPTER|ACT)\s+\d+/i.test(trimmed)) {
    return { ...base, kind: 'heading', spokenText: '', voiceOver: false };
  }
  if (/^(SFX|SOUND|AUDIO|MUSIC)\s*:/i.test(trimmed)) {
    return { ...base, kind: 'sound_cue', spokenText: '', voiceOver: false };
  }
  if (/^NOTE\s*:/i.test(trimmed) || trimmed.startsWith('//')) {
    return { ...base, kind: 'note', spokenText: '', voiceOver: false };
  }
  if (
    (trimmed.startsWith('[') && trimmed.endsWith(']') && !trimmed.slice(1, -1).includes(']')) ||
    (trimmed.startsWith('(') && trimmed.endsWith(')') && !trimmed.slice(1, -1).includes(')'))
  ) {
    const tag = trimmed.slice(1, -1).trim();
    return {
      ...base,
      kind: 'direction',
      spokenText: '',
      emotionTag: tag || undefined,
      inlineTags: tag ? [tag] : undefined,
      voiceOver: false,
    };
  }

  // Speaker label with optional emotion tag: "IKAW (softly): Kamusta?" or "NARRATOR: ..."
  const speakerMatch = trimmed.match(
    /^([A-Z][A-Z0-9 _'’-]{1,28})(?:\s*[\[(]([^\]\)]+)[\])])?\s*:\s*(.+)$/
  );
  if (speakerMatch) {
    const speaker = speakerMatch[1].trim();
    const isNarrator = /^(NARRATOR|VOICE\s*OVER|VO|HOST)$/i.test(speaker);
    const { cleanText, tags } = extractInlineBracketTags(speakerMatch[3]);
    const allTags = [
      ...(speakerMatch[2]?.trim() ? [speakerMatch[2].trim()] : []),
      ...tags,
    ];
    return {
      ...base,
      kind: isNarrator ? 'narration' : 'dialogue',
      speaker,
      emotionTag: allTags[0],
      inlineTags: allTags.length > 0 ? allTags : undefined,
      spokenText: cleanText || speakerMatch[3], // Keep exact words if tag-only
      voiceOver: isNarrator,
    };
  }

  // Ordinary narration with optional leading or inline [emotion/direction] tags
  const { cleanText, tags } = extractInlineBracketTags(trimmed);
  const ambiguous = cleanText.length === 0 && tags.length > 0;
  const hasColonMaybeSpeaker =
    /^[A-Za-z][^:]{0,24}:\s+.+/.test(cleanText) && !/^https?:/i.test(cleanText);

  return {
    ...base,
    kind: ambiguous ? 'direction' : 'narration',
    emotionTag: tags[0],
    inlineTags: tags.length > 0 ? tags : undefined,
    spokenText: ambiguous ? '' : cleanText,
    voiceOver: true,
    ambiguous: hasColonMaybeSpeaker || undefined,
    ambiguousReason: hasColonMaybeSpeaker
      ? 'Possible speaker label or narration colon — review line kind.'
      : undefined,
  };
}

export function parseSrtOrVtt(
  content: string,
  format: 'srt' | 'vtt'
): { lines: ScriptLine[]; errors: string[] } {
  const errors: string[] = [];
  const normalized = content.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const blocks = normalized
    .replace(/^WEBVTT[^\n]*\n+/, '')
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean);

  const lines: ScriptLine[] = [];
  let lineCounter = 1;

  for (let i = 0; i < blocks.length; i++) {
    const rows = blocks[i].split('\n').map((r) => r.trimEnd());
    const timingIdx = rows.findIndex((r) => r.includes('-->'));
    if (timingIdx === -1) {
      errors.push(`${format.toUpperCase()} block ${i + 1}: missing timestamp separator "-->".`);
      continue;
    }
    const [startRaw, endRaw] = rows[timingIdx].split('-->');
    const startTime = parseSrtTimestamp(startRaw);
    const endTime = parseSrtTimestamp(endRaw?.trim().split(/\s+/)[0] || '');
    if (startTime === undefined || endTime === undefined || endTime < startTime) {
      errors.push(`${format.toUpperCase()} block ${i + 1}: invalid timestamp range "${rows[timingIdx]}".`);
      continue;
    }

    const textRows = rows.slice(timingIdx + 1).filter(Boolean);
    const joined = textRows.join(' ');
    const classified = classifyLine(joined, lineCounter, lines.length);
    classified.startTime = startTime;
    classified.endTime = endTime;
    if (classified.kind === 'heading' || classified.kind === 'direction') {
      classified.spokenText = '';
    }
    lines.push(classified);
    lineCounter += textRows.length + 1;
  }

  return { lines, errors };
}

export function parsePlainScript(content: string): ScriptLine[] {
  const rawRows = content.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const lines: ScriptLine[] = [];
  for (let i = 0; i < rawRows.length; i++) {
    const row = rawRows[i];
    if (row.trim() === '') continue;
    lines.push(classifyLine(row, i + 1, lines.length));
  }
  return lines;
}

export function estimateSpokenDuration(text: string, wordsPerSec = 2.4): number {
  const safeWps = Math.max(1.0, Math.min(5.0, wordsPerSec || 2.4));
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  if (words === 0) return 1.5;
  // Add gentle pause buffer proportional to punctuation marks
  const pauses = (text.match(/[.!?…—]/g) || []).length * 0.22;
  return Math.max(1.8, Math.round((words / safeWps + pauses) * 10) / 10);
}

export function detectStoryBeats(lines: ScriptLine[], wordsPerSec = 2.4): StoryBeat[] {
  const beats: StoryBeat[] = [];
  let currentLines: ScriptLine[] = [];
  let currentTitle = 'Opening Beat';
  let partIndex = 1;
  let beatIdx = 1;

  const flushBeat = () => {
    if (currentLines.length === 0) return;
    const spokenCombined = currentLines
      .map((l) => l.spokenText)
      .filter(Boolean)
      .join(' ');
    const firstWithTime = currentLines.find((l) => l.startTime !== undefined);
    const lastWithTime = [...currentLines].reverse().find((l) => l.endTime !== undefined);
    const timedDuration =
      firstWithTime?.startTime !== undefined && lastWithTime?.endTime !== undefined
        ? Math.max(1.2, Number((lastWithTime.endTime - firstWithTime.startTime).toFixed(2)))
        : null;
    const emotionHint =
      currentLines.find((l) => l.emotionTag)?.emotionTag ||
      inferEmotionFromText(spokenCombined);

    const id = `beat_${String(beatIdx).padStart(3, '0')}`;
    for (const l of currentLines) {
      l.beatId = id;
      l.partIndex = partIndex;
    }

    const purpose = classifyBeatPurpose(spokenCombined, beatIdx, currentLines);

    beats.push({
      id,
      title: currentTitle,
      purpose,
      emotion: emotionHint,
      lineIds: currentLines.map((l) => l.id),
      estimatedDurationSec: timedDuration ?? estimateSpokenDuration(spokenCombined || 'pause', wordsPerSec),
      confidence: timedDuration !== null ? 0.94 : 0.74,
      partIndex,
    });
    beatIdx++;
    currentLines = [];
  };

  for (const line of lines) {
    if (line.kind === 'heading') {
      flushBeat();
      currentTitle = line.rawText.replace(/^#+\s*/, '').trim() || `Beat ${beatIdx}`;
      if (/^(PART|CHAPTER|ACT)\s+(\d+)/i.test(currentTitle)) {
        const num = currentTitle.match(/(\d+)/);
        if (num) partIndex = Number(num[1]);
      }
      continue;
    }
    currentLines.push(line);
    // Split every 2–3 spoken lines for active animation pacing
    const spokenCount = currentLines.filter((l) => l.kind === 'dialogue' || l.kind === 'narration').length;
    if (spokenCount >= 2 && (line.kind === 'direction' || /[.!?…]$/.test(line.spokenText) || spokenCount >= 3)) {
      flushBeat();
      currentTitle = `Beat ${beatIdx}`;
    }
  }
  flushBeat();
  return beats;
}

function classifyBeatPurpose(text: string, beatIndex: number, lines: ScriptLine[]): string {
  const t = text.toLowerCase();
  if (lines.some((l) => l.kind === 'dialogue')) return 'Character exchange';
  if (beatIndex === 1) return 'Hook / Opening setup';
  if (/because|kasi|ibig sabihin|means|actually|totoo|reason|dahilan/.test(t)) return 'Explanation';
  if (/suddenly|bigla|realize|napagtanto|akala|wait|teka|oh\b/.test(t)) return 'Realization';
  if (/but|pero|however|ngunit|bigat|heavy|sad|lungkot|anxious|kaba/.test(t)) return 'Emotional shift';
  if (/take a|hinga|step|hakbang|kaya mo|it'?s okay|okay lang|salamat|warm|smile|ngiti/.test(t)) return 'Resolution';
  if (/walk|lakad|reach|abot|hold|hawak|coffee|kape|mug|phone|laptop|open|bukas/.test(t)) return 'Action';
  return 'Narration progression';
}

export function inferEmotionFromText(text: string): string {
  const t = text.toLowerCase();
  if (/happy|smile|ngiti|saya|light|warm|salamat|relief|relieved|hinga|😊|😄|💛|✨/.test(t)) return 'reassuring';
  if (/sad|lungkot|cry|iyak|heavy|bigat|tired|pagod|alone|mag-isa|😔|😢|💔/.test(t)) return 'sad';
  if (/anxious|nervous|kaba|worry|alala|takot|scared|panic|stress|😰|😟/.test(t)) return 'anxious';
  if (/confus|lito|bakit|paano|why|how|\?|🤔/.test(t)) return 'confused';
  if (/surprise|gulat|whoa|wait|teka|bigla|😲|😮/.test(t)) return 'surprised';
  if (/angry|galit|frustrat|inis|😠/.test(t)) return 'angry';
  if (/think|isip|wonder|reflect|thought|quiet|tahimik|minsan|sometimes|maybe|siguro/.test(t)) return 'thoughtful';
  return 'neutral';
}

export function buildScriptDocument(params: {
  title: string;
  rawSource: string;
  sourceFormat: ScriptDocument['sourceFormat'];
  sourceFileName?: string;
  languageOverride?: LanguageCode;
  speakingRateWps?: number;
  lipSyncVoiceOver?: boolean;
}): { document: ScriptDocument; errors: string[] } {
  let lines: ScriptLine[] = [];
  const errors: string[] = [];
  const speakingRateWps = Math.max(1.0, Math.min(5.0, params.speakingRateWps ?? 2.4));

  if (params.sourceFormat === 'srt' || params.sourceFormat === 'vtt') {
    const parsed = parseSrtOrVtt(params.rawSource, params.sourceFormat);
    lines = parsed.lines;
    errors.push(...parsed.errors);
  } else if (params.sourceFormat === 'json') {
    try {
      const obj = JSON.parse(params.rawSource);
      if (Array.isArray(obj.lines)) {
        lines = obj.lines.map((item: Record<string, unknown>, idx: number) => ({
          id: typeof item.id === 'string' ? item.id : makeLineId(idx),
          lineNumber: typeof item.lineNumber === 'number' ? item.lineNumber : idx + 1,
          rawText: String(item.rawText ?? item.text ?? ''),
          spokenText: String(item.spokenText ?? item.text ?? ''),
          kind: (['dialogue', 'narration', 'direction', 'heading', 'sound_cue', 'note'].includes(
            String(item.kind)
          )
            ? item.kind
            : 'narration') as ScriptLineKind,
          speaker: item.speaker ? String(item.speaker) : undefined,
          emotionTag: item.emotionTag ? String(item.emotionTag) : undefined,
          startTime: typeof item.startTime === 'number' ? item.startTime : undefined,
          endTime: typeof item.endTime === 'number' ? item.endTime : undefined,
          voiceOver: typeof item.voiceOver === 'boolean' ? item.voiceOver : item.kind !== 'dialogue',
        }));
      } else {
        errors.push('JSON script file must contain a "lines" array.');
      }
    } catch (err) {
      errors.push(`Invalid JSON syntax: ${err instanceof Error ? err.message : String(err)}`);
    }
  } else {
    lines = parsePlainScript(params.rawSource);
  }

  const detectedLanguage = detectLanguage(
    lines.map((l) => l.spokenText || l.rawText).join(' ')
  );
  const beats = detectStoryBeats(lines, speakingRateWps);
  const hasExplicitTimestamps = lines.some((l) => l.startTime !== undefined && l.endTime !== undefined);

  return {
    document: {
      id: `script_${Date.now()}`,
      title: params.title || 'Untitled Script',
      sourceFileName: params.sourceFileName,
      sourceFormat: params.sourceFormat,
      detectedLanguage,
      languageOverride: params.languageOverride,
      rawSource: params.rawSource,
      lines,
      beats,
      speakingRateWps,
      timingIsProvisional: !hasExplicitTimestamps,
      lipSyncVoiceOver: params.lipSyncVoiceOver ?? false,
      transcriptConfirmed: false,
      updatedAt: new Date().toISOString(),
    },
    errors,
  };
}

export function generateScenesFromScript(
  script: ScriptDocument,
  cast: Character[]
): Scene[] {
  const scenes: Scene[] = [];
  let cursor = 0;

  const beats = script.beats.length > 0 ? script.beats : detectStoryBeats(script.lines, script.speakingRateWps);
  beats.forEach((beat, idx) => {
    const beatLines = script.lines.filter((l) => beat.lineIds.includes(l.id));
    const spoken = beatLines
      .map((l) => l.spokenText)
      .filter(Boolean)
      .join(' ');
    const mentionedSpeakers = new Set(
      beatLines.map((l) => l.speaker?.toUpperCase()).filter(Boolean)
    );
    const presentCast = cast.filter((c) => {
      if (mentionedSpeakers.size === 0) return true;
      return mentionedSpeakers.has(c.name.toUpperCase());
    });
    const usedCast = presentCast.length > 0 ? presentCast : cast.slice(0, 2);

    const cameraCycle: CameraPresetId[] = ['wide', 'two_shot', 'medium', 'close_up', 'push_in'];
    const cam = usedCast.length >= 2 ? cameraCycle[idx % cameraCycle.length] : 'medium';

    const dur = Math.max(2, Number(beat.estimatedDurationSec.toFixed(2)));
    scenes.push({
      id: `scene_${String(idx + 1).padStart(3, '0')}`,
      order: idx,
      title: beat.title || `Scene ${idx + 1}`,
      purpose: beat.purpose,
      emotionalBeat: beat.emotion,
      lineIds: beat.lineIds,
      narrationExcerpt: spoken,
      environmentAssetId: 'env_cozy_room',
      characters: usedCast.map((c, ci) => ({
        characterId: c.id,
        x: usedCast.length === 1 ? 480 : ci === 0 ? 340 : 620,
        y: 412,
        facing: ci === 0 ? 1 : -1,
        scale: 1,
        zIndex: 10 + ci,
      })),
      props: [],
      actionSummary: beatLines.find((l) => l.kind === 'direction')?.rawText || 'Continuous acting and gestures',
      reactionSummary: beat.emotion === 'reassuring' ? 'Warm smile and relaxed nod' : 'Attentive listening',
      cameraPresetId: cam,
      startTime: Number(cursor.toFixed(2)),
      durationSec: dur,
      transitionIn: idx === 0 ? 'fade' : 'cut',
      transitionDurationSec: idx === 0 ? 0.5 : 0.25,
      confidence: beat.confidence,
      missingAssets: [],
      unsupportedActions: [],
      partIndex: beat.partIndex,
    });
    cursor += dur;
  });

  return scenes;
}
