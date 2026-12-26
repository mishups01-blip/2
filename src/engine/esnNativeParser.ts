import { buildActors, defaultActors, namedEntries, normalizeCamera } from './esnActors';
import { createStarterProject } from './seedProject';
import type { EsnPropAttachment, Project, ScenePropInstance, ValidationIssue } from '../types/esn';
import { CORE_PROP_ASSETS } from './assetLibrary';
import { buildScriptDocument } from './scriptParser';

export const VALID_PROP_ATTACHMENTS = [
  'ground',
  'wall',
  'center',
  'leftHand',
  'rightHand',
  'aboveHead',
] as const satisfies readonly EsnPropAttachment[];

const VALID_PROP_ATTACHMENT_SET = new Set<string>(VALID_PROP_ATTACHMENTS);

export interface EsnPropDeclaration {
  name: string;
  attach: EsnPropAttachment;
}

export interface EsnToken {
  type:
    | 'IDENT'
    | 'STRING'
    | 'NUMBER'
    | 'DURATION'
    | 'TIMESTAMP'
    | 'RESOLUTION'
    | 'RATIO'
    | 'HEX_COLOR'
    | 'BOOL'
    | 'NULL'
    | 'LBRACE'
    | 'RBRACE'
    | 'LBRACKET'
    | 'RBRACKET'
    | 'COLON'
    | 'EQUALS'
    | 'SEMI'
    | 'COMMA'
    | 'AT'
    | 'EOF';
  value: string;
  line: number;
  column: number;
}

class EsnSyntaxError extends Error {
  line: number;
  column: number;
  preformatted?: boolean;
  suggestion?: string;
  constructor(
    message: string,
    line: number,
    column: number,
    options?: { preformatted?: boolean; suggestion?: string }
  ) {
    super(message);
    this.name = 'EsnSyntaxError';
    this.line = line;
    this.column = column;
    this.preformatted = options?.preformatted;
    this.suggestion = options?.suggestion;
  }
}

/**
 * Safe, zero-eval tokenizer for native ESN block syntax.
 * Supports #, //, and block comments, single/double quotes with escapes,
 * Unicode/Tagalog/emoji, hex colors, timestamps, durations, booleans, numbers.
 */
export function tokenizeNativeESN(input: string): EsnToken[] {
  const tokens: EsnToken[] = [];
  let i = 0;
  let line = 1;
  let col = 1;
  const len = input.length;

  const peek = (offset = 0) => (i + offset < len ? input[i + offset] : '');
  const advance = () => {
    const ch = input[i++];
    if (ch === '\n') {
      line++;
      col = 1;
    } else {
      col++;
    }
    return ch;
  };

  while (i < len) {
    const ch = peek();

    // Whitespace
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') {
      advance();
      continue;
    }

    // Line comments: // ... or # comment (careful: # followed by hex digits is a HEX_COLOR token)
    if (ch === '/' && peek(1) === '/') {
      while (i < len && peek() !== '\n') advance();
      continue;
    }
    if (ch === '#') {
      const maybeHex = input.slice(i + 1, i + 9);
      const isHexColor = /^[0-9a-fA-F]{3,8}(?![0-9a-zA-Z_])/.test(maybeHex);
      // Only treat # as hex color if preceded by :, =, [, ,, or inside a value position (not start of line)
      const prev = tokens[tokens.length - 1];
      const inValuePos =
        prev && (prev.type === 'COLON' || prev.type === 'EQUALS' || prev.type === 'LBRACKET' || prev.type === 'COMMA');
      if (isHexColor && inValuePos) {
        const startLine = line;
        const startCol = col;
        let hex = advance(); // '#'
        while (i < len && /[0-9a-fA-F]/.test(peek())) hex += advance();
        tokens.push({ type: 'HEX_COLOR', value: hex, line: startLine, column: startCol });
        continue;
      }
      while (i < len && peek() !== '\n') advance();
      continue;
    }

    // Block comments: /* ... */
    if (ch === '/' && peek(1) === '*') {
      const startLine = line;
      const startCol = col;
      advance();
      advance();
      let closed = false;
      while (i < len) {
        if (peek() === '*' && peek(1) === '/') {
          advance();
          advance();
          closed = true;
          break;
        }
        advance();
      }
      if (!closed) {
        throw new EsnSyntaxError('Unterminated block comment "/* ... */".', startLine, startCol);
      }
      continue;
    }

    // Punctuation
    const startLine = line;
    const startCol = col;
    if (ch === '{') { advance(); tokens.push({ type: 'LBRACE', value: '{', line: startLine, column: startCol }); continue; }
    if (ch === '}') { advance(); tokens.push({ type: 'RBRACE', value: '}', line: startLine, column: startCol }); continue; }
    if (ch === '[') { advance(); tokens.push({ type: 'LBRACKET', value: '[', line: startLine, column: startCol }); continue; }
    if (ch === ']') { advance(); tokens.push({ type: 'RBRACKET', value: ']', line: startLine, column: startCol }); continue; }
    if (ch === ':') { advance(); tokens.push({ type: 'COLON', value: ':', line: startLine, column: startCol }); continue; }
    if (ch === '=') { advance(); tokens.push({ type: 'EQUALS', value: '=', line: startLine, column: startCol }); continue; }
    if (ch === ';') { advance(); tokens.push({ type: 'SEMI', value: ';', line: startLine, column: startCol }); continue; }
    if (ch === ',') { advance(); tokens.push({ type: 'COMMA', value: ',', line: startLine, column: startCol }); continue; }
    if (ch === '@') { advance(); tokens.push({ type: 'AT', value: '@', line: startLine, column: startCol }); continue; }

    // Quoted strings (single or double, with escape support & full Unicode/emoji)
    if (ch === '"' || ch === "'") {
      const quote = advance();
      let str = '';
      let closed = false;
      while (i < len) {
        const c = advance();
        if (c === '\\') {
          if (i >= len) break;
          const next = advance();
          if (next === 'n') str += '\n';
          else if (next === 'r') str += '\r';
          else if (next === 't') str += '\t';
          else if (next === '\\') str += '\\';
          else if (next === '"') str += '"';
          else if (next === "'") str += "'";
          else if (next === 'u' && /^[0-9a-fA-F]{4}$/.test(input.slice(i, i + 4))) {
            const code = parseInt(input.slice(i, i + 4), 16);
            i += 4;
            col += 4;
            str += String.fromCharCode(code);
          } else {
            str += next;
          }
          continue;
        }
        if (c === quote) {
          closed = true;
          break;
        }
        str += c;
      }
      if (!closed) {
        throw new EsnSyntaxError(`Unterminated string literal starting with ${quote}.`, startLine, startCol);
      }
      tokens.push({ type: 'STRING', value: str, line: startLine, column: startCol });
      continue;
    }

    // Numbers, resolutions (1080x1920, 960×540), aspect ratios (16:9, 9:16),
    // durations (2.5s, 500ms), timestamps (00:01.50, 01:02:03.25), and fps/px suffixes
    if (/[0-9]/.test(ch) || (ch === '-' && /[0-9]/.test(peek(1)))) {
      let raw = '';
      if (peek() === '-') raw += advance();
      while (i < len && /[0-9.:]/.test(peek())) raw += advance();
      // Check resolution pattern (e.g. 1080x1920, 1280X720, 960×540)
      if (
        /^\d+$/.test(raw) &&
        (peek() === 'x' || peek() === 'X' || peek() === '×') &&
        /[0-9]/.test(peek(1))
      ) {
        advance(); // consume 'x' / 'X' / '×'
        let h = '';
        while (i < len && /[0-9]/.test(peek())) h += advance();
        if (/[a-zA-Z0-9_]/.test(peek())) {
          throw new EsnSyntaxError(`Invalid resolution literal "${raw}x${h}${peek()}".`, startLine, startCol);
        }
        tokens.push({ type: 'RESOLUTION', value: `${raw}x${h}`, line: startLine, column: startCol });
        continue;
      }
      // Check timestamp pattern
      if (/^\d{1,2}:\d{2}(?::\d{2})?(?:[.,]\d+)?$/.test(raw)) {
        tokens.push({ type: 'TIMESTAMP', value: raw, line: startLine, column: startCol });
        continue;
      }
      // Check aspect ratio pattern (e.g. 16:9, 4:3, 1:1, 21:9)
      if (/^\d+:\d+$/.test(raw)) {
        tokens.push({ type: 'RATIO', value: raw, line: startLine, column: startCol });
        continue;
      }
      // Check duration suffix (ms or s)
      if (peek() === 'm' && peek(1) === 's' && !/[a-zA-Z0-9_]/.test(peek(2))) {
        raw += advance() + advance();
        tokens.push({ type: 'DURATION', value: raw, line: startLine, column: startCol });
        continue;
      }
      if (peek() === 's' && !/[a-zA-Z0-9_]/.test(peek(1))) {
        raw += advance();
        tokens.push({ type: 'DURATION', value: raw, line: startLine, column: startCol });
        continue;
      }
      // Check optional fps / px suffix on valid numeric literals (e.g. 24fps, 30fps, 1080px)
      if (/^-?\d+(?:\.\d+)?$/.test(raw)) {
        const next3 = input.slice(i, i + 3).toLowerCase();
        if (next3 === 'fps' && !/[a-zA-Z0-9_]/.test(peek(3))) {
          advance(); advance(); advance();
          tokens.push({ type: 'NUMBER', value: raw, line: startLine, column: startCol });
          continue;
        }
        const next2 = input.slice(i, i + 2).toLowerCase();
        if (next2 === 'px' && !/[a-zA-Z0-9_]/.test(peek(2))) {
          advance(); advance();
          tokens.push({ type: 'NUMBER', value: raw, line: startLine, column: startCol });
          continue;
        }
      }
      if (!/^-?\d+(?:\.\d+)?$/.test(raw)) {
        throw new EsnSyntaxError(`Invalid numeric literal "${raw}".`, startLine, startCol);
      }
      tokens.push({ type: 'NUMBER', value: raw, line: startLine, column: startCol });
      continue;
    }

    // Identifiers & keywords (bool / null)
    if (/[a-zA-Z_$]/.test(ch)) {
      let ident = '';
      while (i < len && /[a-zA-Z0-9_.-]/.test(peek())) ident += advance();
      if (ident === 'true' || ident === 'false') {
        tokens.push({ type: 'BOOL', value: ident, line: startLine, column: startCol });
      } else if (ident === 'null') {
        tokens.push({ type: 'NULL', value: ident, line: startLine, column: startCol });
      } else {
        tokens.push({ type: 'IDENT', value: ident, line: startLine, column: startCol });
      }
      continue;
    }

    throw new EsnSyntaxError(`Unexpected character "${ch}".`, startLine, startCol);
  }

  tokens.push({ type: 'EOF', value: '', line, column: col });
  return tokens;
}

function parseDurationSeconds(raw: string): number {
  if (raw.endsWith('ms')) return Number(raw.slice(0, -2)) / 1000;
  if (raw.endsWith('s')) return Number(raw.slice(0, -1));
  return Number(raw) || 0;
}

function parseTimestampSeconds(raw: string): number {
  const parts = raw.replace(',', '.').split(':').map(Number);
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return Number(raw) || 0;
}

/**
 * Checks whether raw text looks like native ESN block syntax (e.g., PROJECT { ... }, SCENE { ... }).
 */
export function isNativeESNBlockSyntax(rawText: string): boolean {
  const lines = rawText.split(/\r?\n/);
  for (const l of lines) {
    const t = l.trim();
    if (!t || t.startsWith('#') || t.startsWith('//') || t.startsWith('/*')) continue;
    // If first non-comment non-empty token starts with '{' or '[', it's JSON
    if (t.startsWith('{') || t.startsWith('[')) return false;
    // Block header like PROJECT { or SCENE "Intro" { or ESN v1.0
    if (/^[A-Z][A-Z0-9_]*\b/.test(t)) return true;
    return false;
  }
  return false;
}

export interface NativeBlockNode {
  blockType: string;
  label?: string;
  fields: Record<string, unknown>;
  children: NativeBlockNode[];
}

export interface NativeParseResult {
  ok: boolean;
  project?: Project;
  blocks?: NativeBlockNode[];
  issues: ValidationIssue[];
}

const ATTACHMENT_ANCHOR_COORDS: Record<EsnPropAttachment, { x: number; y: number; zIndex: number }> = {
  ground: { x: 480, y: 408, zIndex: 18 },
  wall: { x: 480, y: 195, zIndex: 6 },
  center: { x: 480, y: 270, zIndex: 22 },
  leftHand: { x: 306, y: 360, zIndex: 28 },
  rightHand: { x: 374, y: 360, zIndex: 28 },
  aboveHead: { x: 340, y: 235, zIndex: 32 },
};

function isValidPropAttachment(value: unknown): value is EsnPropAttachment {
  return typeof value === 'string' && VALID_PROP_ATTACHMENT_SET.has(value);
}

function formatInvalidAttachmentMessage(raw: string, line: number, column: number): string {
  return `Invalid prop attachment "${raw}" at line ${line}, column ${column}. Allowed: ${VALID_PROP_ATTACHMENTS.join(', ')}.`;
}

function resolvePropAssetId(name: string): string {
  const lower = name.trim().toLowerCase();
  const byExactId = CORE_PROP_ASSETS.find((a) => a.id.toLowerCase() === lower);
  if (byExactId) return byExactId.id;
  const byName = CORE_PROP_ASSETS.find((a) => a.name.toLowerCase() === lower);
  if (byName) return byName.id;
  const byTag = CORE_PROP_ASSETS.find((a) => a.tags.some((t) => t.toLowerCase() === lower));
  if (byTag) return byTag.id;
  const slug = lower.replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'custom';
  return `prop_${slug}`;
}

function getStaggerOffset(slotIndex: number): number {
  if (slotIndex <= 0) return 0;
  const step = Math.ceil(slotIndex / 2) * 84;
  return slotIndex % 2 === 1 ? step : -step;
}

function formatEsnPropName(name: string): string {
  return /^[a-zA-Z_$][a-zA-Z0-9_.-]*$/.test(name) ? name : esnQuote(name);
}

function normalizeSceneProps(
  rawProps: unknown,
  sceneIndex: number,
  leadChar?: { x: number; y: number }
): ScenePropInstance[] {
  const list = Array.isArray(rawProps) ? rawProps : rawProps !== undefined ? [rawProps] : [];
  const attachCounts = new Map<string, number>();

  return list.map((item, propIndex) => {
    const fallbackInstanceId = `inst_${sceneIndex + 1}_${propIndex + 1}`;

    if (typeof item === 'string') {
      const name = item.trim() || `Prop ${propIndex + 1}`;
      const count = attachCounts.get('__bare__') || 0;
      attachCounts.set('__bare__', count + 1);
      return {
        instanceId: fallbackInstanceId,
        assetId: resolvePropAssetId(name),
        label: name,
        x: 480 + getStaggerOffset(count),
        y: 342,
        rotation: 0,
        scale: 1,
        zIndex: 20 + propIndex,
        visible: true,
      };
    }

    if (item && typeof item === 'object') {
      const obj = item as Record<string, unknown>;
      // Full ScenePropInstance (backward compatibility with serialized objects)
      if (typeof obj.assetId === 'string' && ('instanceId' in obj || 'x' in obj || 'y' in obj)) {
        const attach = isValidPropAttachment(obj.attach) ? obj.attach : undefined;
        return {
          instanceId: String(obj.instanceId || fallbackInstanceId),
          assetId: obj.assetId,
          label: String(obj.label || obj.name || obj.assetId),
          x: Number(obj.x ?? (attach ? ATTACHMENT_ANCHOR_COORDS[attach].x : 480)),
          y: Number(obj.y ?? (attach ? ATTACHMENT_ANCHOR_COORDS[attach].y : 342)),
          rotation: Number(obj.rotation ?? 0),
          scale: Number(obj.scale ?? 1),
          zIndex: Number(obj.zIndex ?? (attach ? ATTACHMENT_ANCHOR_COORDS[attach].zIndex : 20)),
          visible: obj.visible !== false,
          ...(attach ? { attach } : {}),
        };
      }

      // Official { name, attach } prop declaration
      const propName = String(obj.name ?? obj.label ?? '').trim();
      const rawAttach = obj.attach;
      if (propName && isValidPropAttachment(rawAttach)) {
        const count = attachCounts.get(rawAttach) || 0;
        attachCounts.set(rawAttach, count + 1);
        const base = ATTACHMENT_ANCHOR_COORDS[rawAttach];
        let x = base.x + getStaggerOffset(count);
        let y = base.y;
        if (leadChar) {
          if (rawAttach === 'leftHand') {
            x = leadChar.x - 34 + getStaggerOffset(count);
            y = leadChar.y - 52;
          } else if (rawAttach === 'rightHand') {
            x = leadChar.x + 34 + getStaggerOffset(count);
            y = leadChar.y - 52;
          } else if (rawAttach === 'aboveHead') {
            x = leadChar.x + getStaggerOffset(count);
            y = leadChar.y - 177;
          }
        }
        return {
          instanceId: String(obj.instanceId || fallbackInstanceId),
          assetId: typeof obj.assetId === 'string' && obj.assetId ? obj.assetId : resolvePropAssetId(propName),
          label: propName,
          x: Number(obj.x ?? x),
          y: Number(obj.y ?? y),
          rotation: Number(obj.rotation ?? 0),
          scale: Number(obj.scale ?? 1),
          zIndex: Number(obj.zIndex ?? base.zIndex + propIndex),
          visible: obj.visible !== false,
          attach: rawAttach,
        };
      }
    }

    throw new EsnSyntaxError(
      `Invalid prop declaration at index ${propIndex} in scene ${sceneIndex + 1}. Expected PropName@attachment or a prop object.`,
      1,
      1,
      { suggestion: `Use one of the allowed attachments: ${VALID_PROP_ATTACHMENTS.join(', ')}.` }
    );
  });
}

/**
 * Parses native ESN block syntax safely without eval() or JSON.parse().
 * Reports exact line & column numbers on syntax errors.
 */
export function parseNativeESN(rawText: string): NativeParseResult {
  const issues: ValidationIssue[] = [];
  let tokens: EsnToken[];

  try {
    tokens = tokenizeNativeESN(rawText);
  } catch (err) {
    if (err instanceof EsnSyntaxError) {
      return {
        ok: false,
        issues: [
          {
            id: 'esn_native_lex_error',
            severity: 'error',
            module: 'script',
            line: err.line,
            column: err.column,
            field: 'syntax',
            message: `ESN syntax error at line ${err.line}, col ${err.column}: ${err.message}`,
            suggestion: 'Check quotes, comments, hex colors, or stray characters at the reported location.',
          },
        ],
      };
    }
    return {
      ok: false,
      issues: [
        {
          id: 'esn_native_lex_error',
          severity: 'error',
          module: 'script',
          message: `ESN parse failure: ${err instanceof Error ? err.message : String(err)}`,
        },
      ],
    };
  }

  let pos = 0;
  const cur = () => tokens[pos] || tokens[tokens.length - 1];
  const next = () => tokens[pos++];
  const skipSeparators = () => {
    while (cur().type === 'SEMI' || cur().type === 'COMMA') next();
  };

  interface ValueContext {
    fieldName?: string;
    blockType?: string;
    inPropList?: boolean;
  }

  function isPropFieldName(fieldName?: string): boolean {
    if (!fieldName) return false;
    const lower = fieldName.toLowerCase();
    return lower === 'props' || lower === 'prop';
  }

  function parsePropAttachmentTail(nameTok: EsnToken, ctx?: ValueContext): EsnPropDeclaration {
    const atTok = cur();
    const allowPropAttach = Boolean(ctx?.inPropList || isPropFieldName(ctx?.fieldName));
    if (!allowPropAttach) {
      throw new EsnSyntaxError(
        `Unexpected "@" attachment separator in field "${ctx?.fieldName || 'value'}". "@" is only allowed in prop declarations (e.g. props: [Rocket@ground, Star@center]).`,
        atTok.line,
        atTok.column,
        { suggestion: `Move attached props into a "props: [PropName@attachment]" declaration.` }
      );
    }

    next(); // consume '@'
    const attachTok = cur();

    if (attachTok.type !== 'IDENT' && attachTok.type !== 'STRING') {
      const found = attachTok.type === 'EOF' ? 'end of file' : `"${attachTok.value || attachTok.type}"`;
      throw new EsnSyntaxError(
        `Missing prop attachment after "@" at line ${atTok.line}, column ${atTok.column} (found ${found}). Allowed: ${VALID_PROP_ATTACHMENTS.join(', ')}.`,
        atTok.line,
        atTok.column,
        {
          preformatted: true,
          suggestion: `Use one of: ${VALID_PROP_ATTACHMENTS.join(', ')}.`,
        }
      );
    }

    if (!VALID_PROP_ATTACHMENT_SET.has(attachTok.value)) {
      throw new EsnSyntaxError(
        formatInvalidAttachmentMessage(attachTok.value, attachTok.line, attachTok.column),
        attachTok.line,
        attachTok.column,
        {
          preformatted: true,
          suggestion: `Use one of: ${VALID_PROP_ATTACHMENTS.join(', ')}.`,
        }
      );
    }

    next(); // consume attachment token

    if (cur().type === 'AT') {
      const extraAt = cur();
      throw new EsnSyntaxError(
        `Unexpected extra "@" in prop declaration "${nameTok.value}@${attachTok.value}" at line ${extraAt.line}, column ${extraAt.column}. Only one attachment point is allowed.`,
        extraAt.line,
        extraAt.column,
        {
          preformatted: true,
          suggestion: `Keep a single attachment point, e.g. ${nameTok.value}@${attachTok.value}.`,
        }
      );
    }

    if (!nameTok.value.trim()) {
      throw new EsnSyntaxError(
        `Missing prop name before "@" at line ${nameTok.line}, column ${nameTok.column}.`,
        nameTok.line,
        nameTok.column,
        {
          preformatted: true,
          suggestion: `Use syntax PropName@attachment, e.g. Rocket@ground.`,
        }
      );
    }

    return {
      name: nameTok.value,
      attach: attachTok.value as EsnPropAttachment,
    };
  }

  function validatePropAttachFieldValue(value: unknown, tok: EsnToken) {
    if (!isValidPropAttachment(value)) {
      throw new EsnSyntaxError(
        formatInvalidAttachmentMessage(String(value), tok.line, tok.column),
        tok.line,
        tok.column,
        {
          preformatted: true,
          suggestion: `Use one of: ${VALID_PROP_ATTACHMENTS.join(', ')}.`,
        }
      );
    }
  }

  function parseValue(ctx?: ValueContext): unknown {
    const tok = cur();
    const isPropAttachField =
      ctx?.blockType === 'PROP' && ctx?.fieldName?.toLowerCase() === 'attach';

    switch (tok.type) {
      case 'STRING': {
        next();
        if (cur().type === 'AT') {
          return parsePropAttachmentTail(tok, ctx);
        }
        if (isPropAttachField) {
          validatePropAttachFieldValue(tok.value, tok);
        }
        return tok.value;
      }
      case 'NUMBER': {
        next();
        if (cur().type === 'AT') {
          throw new EsnSyntaxError(
            `Invalid prop name "${tok.value}" before "@" at line ${tok.line}, column ${tok.column}. Prop names must be identifiers or quoted strings.`,
            tok.line,
            tok.column,
            {
              preformatted: true,
              suggestion: `Use a prop name like Rocket@ground or "${tok.value}"@ground.`,
            }
          );
        }
        if (isPropAttachField) {
          validatePropAttachFieldValue(tok.value, tok);
        }
        return Number(tok.value);
      }
      case 'DURATION':
        next();
        return parseDurationSeconds(tok.value);
      case 'TIMESTAMP': {
        next();
        const lowerField = ctx?.fieldName?.toLowerCase();
        if (lowerField === 'aspect' || lowerField === 'aspectratio' || lowerField === 'ratio') {
          return tok.value;
        }
        return parseTimestampSeconds(tok.value);
      }
      case 'RESOLUTION':
        next();
        if (isPropAttachField) {
          validatePropAttachFieldValue(tok.value, tok);
        }
        return tok.value;
      case 'RATIO':
        next();
        if (isPropAttachField) {
          validatePropAttachFieldValue(tok.value, tok);
        }
        return tok.value;
      case 'HEX_COLOR':
        next();
        return tok.value;
      case 'BOOL':
        next();
        if (isPropAttachField) {
          validatePropAttachFieldValue(tok.value, tok);
        }
        return tok.value === 'true';
      case 'NULL':
        next();
        return null;
      case 'IDENT': {
        next();
        if (cur().type === 'AT') {
          return parsePropAttachmentTail(tok, ctx);
        }
        if (isPropAttachField) {
          validatePropAttachFieldValue(tok.value, tok);
        }
        return tok.value;
      }
      case 'AT':
        throw new EsnSyntaxError(
          `Missing prop name before "@" at line ${tok.line}, column ${tok.column}. Expected syntax: PropName@attachment.`,
          tok.line,
          tok.column,
          {
            preformatted: true,
            suggestion: `Prefix "@" with a prop name, e.g. Rocket@ground.`,
          }
        );
      case 'LBRACKET': {
        next(); // '['
        const arr: unknown[] = [];
        const inPropList = Boolean(ctx?.inPropList || isPropFieldName(ctx?.fieldName));
        skipSeparators();
        while (cur().type !== 'RBRACKET') {
          if (cur().type === 'EOF') {
            throw new EsnSyntaxError('Unterminated array literal "[ ... ]".', tok.line, tok.column);
          }
          const itemTok = cur();
          if (
            inPropList &&
            tokens[pos + 1]?.type !== 'AT' &&
            (itemTok.type === 'NUMBER' ||
              itemTok.type === 'BOOL' ||
              itemTok.type === 'NULL' ||
              itemTok.type === 'DURATION' ||
              itemTok.type === 'TIMESTAMP' ||
              itemTok.type === 'RESOLUTION' ||
              itemTok.type === 'RATIO' ||
              itemTok.type === 'HEX_COLOR')
          ) {
            throw new EsnSyntaxError(
              `Invalid prop entry "${itemTok.value}" at line ${itemTok.line}, column ${itemTok.column}. Expected PropName@attachment (e.g. Rocket@ground).`,
              itemTok.line,
              itemTok.column,
              {
                preformatted: true,
                suggestion: `Use PropName@attachment with one of: ${VALID_PROP_ATTACHMENTS.join(', ')}.`,
              }
            );
          }
          arr.push(parseValue({ fieldName: ctx?.fieldName, blockType: ctx?.blockType, inPropList }));
          skipSeparators();
        }
        next(); // ']'
        return arr;
      }
      case 'LBRACE': {
        return parsePlainObject(ctx);
      }
      default:
        throw new EsnSyntaxError(
          `Expected value but found "${tok.value || tok.type}".`,
          tok.line,
          tok.column
        );
    }
  }

  function parsePlainObject(parentCtx?: ValueContext): Record<string, unknown> {
    const open = next(); // '{'
    const obj: Record<string, unknown> = {};
    skipSeparators();
    while (cur().type !== 'RBRACE') {
      if (cur().type === 'EOF') {
        throw new EsnSyntaxError('Unterminated object brace "{ ... }".', open.line, open.column);
      }
      const keyTok = cur();
      if (keyTok.type !== 'IDENT' && keyTok.type !== 'STRING') {
        throw new EsnSyntaxError(
          `Expected property name, found "${keyTok.value || keyTok.type}".`,
          keyTok.line,
          keyTok.column
        );
      }
      next();
      const sep = cur();
      const childBlockType = parentCtx?.inPropList ? 'PROP' : parentCtx?.blockType;
      if (sep.type === 'COLON' || sep.type === 'EQUALS') {
        next();
        obj[keyTok.value] = parseValue({ fieldName: keyTok.value, blockType: childBlockType });
      } else if (sep.type === 'LBRACE') {
        obj[keyTok.value] = parsePlainObject({ fieldName: keyTok.value, blockType: childBlockType });
      } else {
        throw new EsnSyntaxError(
          `Expected ":", "=", or "{" after key "${keyTok.value}".`,
          sep.line,
          sep.column
        );
      }
      skipSeparators();
    }
    next(); // '}'
    return obj;
  }

  function parseBlock(): NativeBlockNode {
    const nameTok = next(); // IDENT
    if (nameTok.type !== 'IDENT') {
      throw new EsnSyntaxError(
        `Expected block identifier, found "${nameTok.value || nameTok.type}".`,
        nameTok.line,
        nameTok.column
      );
    }

    let label: string | undefined;
    if (cur().type === 'STRING') {
      label = next().value;
    }

    if (cur().type !== 'LBRACE') {
      throw new EsnSyntaxError(
        `Expected "{" to open block "${nameTok.value}".`,
        cur().line,
        cur().column
      );
    }
    const openBrace = next();
    const fields: Record<string, unknown> = {};
    const children: NativeBlockNode[] = [];

    skipSeparators();
    while (cur().type !== 'RBRACE') {
      if (cur().type === 'EOF') {
        throw new EsnSyntaxError(
          `Unterminated block "${nameTok.value}" — missing closing "}".`,
          openBrace.line,
          openBrace.column
        );
      }

      const keyTok = cur();
      if (keyTok.type !== 'IDENT' && keyTok.type !== 'STRING') {
        throw new EsnSyntaxError(
          `Expected field or sub-block name inside "${nameTok.value}", found "${keyTok.value || keyTok.type}".`,
          keyTok.line,
          keyTok.column
        );
      }

      const lookAhead = tokens[pos + 1];
      if (
        keyTok.type === 'IDENT' &&
        (lookAhead?.type === 'LBRACE' || (lookAhead?.type === 'STRING' && tokens[pos + 2]?.type === 'LBRACE'))
      ) {
        children.push(parseBlock());
        skipSeparators();
        continue;
      }

      next();
      const sep = cur();
      if (sep.type !== 'COLON' && sep.type !== 'EQUALS') {
        throw new EsnSyntaxError(
          `Expected ":" or "=" after "${keyTok.value}" inside "${nameTok.value}".`,
          sep.line,
          sep.column
        );
      }
      next();
      fields[keyTok.value] = parseValue({
        fieldName: keyTok.value,
        blockType: nameTok.value.toUpperCase(),
      });
      skipSeparators();
    }
    next(); // '}'
    return { blockType: nameTok.value.toUpperCase(), label, fields, children };
  }

  const rootBlocks: NativeBlockNode[] = [];
  const rootFields: Record<string, unknown> = {};

  try {
    skipSeparators();
    while (cur().type !== 'EOF') {
      const look = tokens[pos + 1];
      if (cur().type === 'IDENT' && (look?.type === 'COLON' || look?.type === 'EQUALS')) {
        const k = next().value;
        next();
        rootFields[k] = parseValue({ fieldName: k });
      } else {
        rootBlocks.push(parseBlock());
      }
      skipSeparators();
    }
  } catch (err) {
    if (err instanceof EsnSyntaxError) {
      return {
        ok: false,
        issues: [
          {
            id: 'esn_native_parse_error',
            severity: 'error',
            module: 'script',
            line: err.line,
            column: err.column,
            field: 'syntax',
            message: err.preformatted
              ? err.message
              : `ESN syntax error at line ${err.line}, col ${err.column}: ${err.message}`,
            suggestion:
              err.suggestion ||
              'Check block braces, field separators (semicolon or newline), and quotes.',
          },
        ],
      };
    }
    return {
      ok: false,
      issues: [
        {
          id: 'esn_native_parse_error',
          severity: 'error',
          module: 'script',
          message: `ESN parse failure: ${err instanceof Error ? err.message : String(err)}`,
        },
      ],
    };
  }

  // Must contain at least a PROJECT or SCENE or SCRIPT block
  const projBlock = rootBlocks.find((b) => b.blockType === 'PROJECT');
  const metaBlock = rootBlocks.find((b) => b.blockType === 'METADATA');
  const scriptBlock = rootBlocks.find((b) => b.blockType === 'SCRIPT');
  const castBlock = rootBlocks.find((b) => b.blockType === 'CAST');
  const sceneBlocks = rootBlocks.filter((b) => b.blockType === 'SCENE');
  const renderBlock = rootBlocks.find((b) => b.blockType === 'RENDER_PROFILE');
  const payloadBlock = rootBlocks.find((b) => b.blockType === 'PAYLOAD');

  // If a full canonical ESN payload was embedded inside native PAYLOAD block, merge safely
  const knownBlockTypes = new Set([
    'PROJECT', 'METADATA', 'SCRIPT', 'CAST', 'SCENE', 'SCENES',
    'TRACK', 'TRACKS', 'EVENTS', 'CAMERA', 'RENDER_PROFILE', 'ASSET_REFERENCES', 'PAYLOAD',
  ]);
  const unknownFields: Record<string, unknown> = {
    ...((metaBlock?.fields.unknownFields as Record<string, unknown>) || {}),
  };

  for (const [k, v] of Object.entries(rootFields)) {
    if (k !== 'ESN_FORMAT' && k !== 'SCHEMA_VERSION') {
      unknownFields[k] = v;
      issues.push({
        id: `esn_unknown_root_${k}`,
        severity: 'info',
        module: 'settings',
        field: k,
        message: `Preserved unknown root field "${k}".`,
      });
    }
  }
  for (const b of rootBlocks) {
    if (!knownBlockTypes.has(b.blockType)) {
      unknownFields[b.blockType] = { label: b.label, ...b.fields, children: b.children };
      issues.push({
        id: `esn_unknown_block_${b.blockType}`,
        severity: 'info',
        module: 'settings',
        field: b.blockType,
        message: `Preserved unknown ESN block "${b.blockType}".`,
      });
    }
  }

  if (!projBlock && sceneBlocks.length === 0 && !scriptBlock) {
    return {
      ok: false,
      issues: [
        {
          id: 'esn_missing_blocks',
          severity: 'error',
          module: 'script',
          line: 1,
          column: 1,
          message: 'Native ESN file must include at least a PROJECT, SCRIPT, or SCENE block.',
        },
      ],
    };
  }

  const now = new Date().toISOString();
  const payloadData = (payloadBlock?.fields.data as Record<string, unknown>) || undefined;

  // Build Script
  let script: Project['script'];
  if (payloadData?.script && typeof payloadData.script === 'object') {
    script = payloadData.script as Project['script'];
  } else if (scriptBlock?.fields.rawSource || scriptBlock?.fields.text) {
    const built = buildScriptDocument({
      title: String(scriptBlock.fields.title || projBlock?.fields.name || 'Imported Script'),
      rawSource: String(scriptBlock.fields.rawSource ?? scriptBlock.fields.text ?? ''),
      sourceFormat: 'esn',
      languageOverride: scriptBlock.fields.language as Project['language'] | undefined,
    });
    script = {
      ...built.document,
      ...(Array.isArray(scriptBlock.fields.lines)
        ? { lines: scriptBlock.fields.lines as Project['script']['lines'] }
        : {}),
      ...(Array.isArray(scriptBlock.fields.beats)
        ? { beats: scriptBlock.fields.beats as Project['script']['beats'] }
        : {}),
      transcriptConfirmed: Boolean(scriptBlock.fields.transcriptConfirmed),
    };
  } else {
    // Reconstruct script text from SCENE narration excerpts
    const reconstructed = sceneBlocks
      .map((sb) => String(sb.fields.narration || sb.fields.narrationExcerpt || '').trim())
      .filter(Boolean)
      .join('\n');
    script = buildScriptDocument({
      title: String(projBlock?.fields.name || 'Imported Native ESN'),
      rawSource: reconstructed,
      sourceFormat: 'esn',
    }).document;
  }

  // Build Cast
  const castEntries = namedEntries(castBlock);
  const payloadCast = payloadData?.cast as Project['cast'] | undefined;
  // An empty PAYLOAD cast must not hide characters written in the CAST block.
  const cast: Project['cast'] = payloadCast?.length
    ? payloadCast
    : Array.isArray(castBlock?.fields.members)
    ? (castBlock!.fields.members as Project['cast'])
    : castEntries
        .map((ch, idx) => ({
          id: String(ch.fields.id || `char_${ch.name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '_') || idx + 1}`),
          name: ch.name,
          role: String(ch.fields.role || 'Character'),
          artStyle: (ch.fields.artStyle as Project['visualProfile']) || 'pixel',
          palette: {
            primary: String((ch.fields.palette as Record<string, unknown>)?.primary || (ch.fields.colors as string[] | undefined)?.[0] || ch.fields.color || '#F4F4F5'),
            secondary: String((ch.fields.palette as Record<string, unknown>)?.secondary || (ch.fields.colors as string[] | undefined)?.[1] || '#D4D4D8'),
            outline: String((ch.fields.palette as Record<string, unknown>)?.outline || (ch.fields.colors as string[] | undefined)?.[2] || '#18181B'),
            blush: String((ch.fields.palette as Record<string, unknown>)?.blush || '#FCA5A5'),
            eye: String((ch.fields.palette as Record<string, unknown>)?.eye || '#18181B'),
            accent: String((ch.fields.palette as Record<string, unknown>)?.accent || '#E5A93C'),
          },
          rig: (ch.fields.rig as Project['cast'][0]['rig']) || {
            rigType: 'rounded2d',
            proportions: { bodyWidth: 54, bodyHeight: 72, headRadius: 28, limbLength: 36, strokeWidth: 4, roundness: 0.9 },
            pivots: { root: { x: 0, y: 0 }, hip: { x: 0, y: -22 }, neck: { x: 0, y: -92 } },
            anchors: {
              root: { x: 0, y: 0 },
              body: { x: 0, y: -56 },
              head: { x: 0, y: -116 },
              leftHand: { x: -34, y: -52 },
              rightHand: { x: 34, y: -52 },
              leftFoot: { x: -14, y: 0 },
              rightFoot: { x: 14, y: 0 },
              ground: { x: 0, y: 0 },
            },
            compatibleMotionCategories: [
              'A_idle', 'B_locomotion', 'C_body', 'D_gesture', 'E_head_eye',
              'F_emotion', 'G_reaction', 'H_social', 'I_object', 'J_transition',
            ],
          },
          expressions: ['neutral', 'happy', 'sad', 'anxious', 'reassuring', 'thoughtful', 'surprised', 'confused', 'relieved', 'embarrassed', 'angry', 'blink'],
          defaultExpression: 'neutral',
          locked: Boolean(ch.fields.locked),
          version: String(ch.fields.version || '1.0.0'),
        }));

  // Build Scenes
  let sceneCursor = 0;
  let scenes: Project['scenes'];
  try {
    scenes = Array.isArray(payloadData?.scenes)
      ? (payloadData!.scenes as Project['scenes'])
      : sceneBlocks.map((sb, idx) => {
          const dur = Math.max(0.5, Number(sb.fields.duration ?? sb.fields.durationSec ?? 4));
          const start = sb.fields.startTime !== undefined ? Number(sb.fields.startTime) : sceneCursor;
          sceneCursor = start + dur;
          const sceneCharacters = Array.isArray(sb.fields.characters) && typeof sb.fields.characters[0] === 'object'
            ? (sb.fields.characters as Project['scenes'][0]['characters'])
            : defaultActors(cast);
          const leadChar = sceneCharacters[0];
          const propChildren: ScenePropInstance[] = sb.children
            .filter((c) => c.blockType === 'PROP')
            .map((p, pi) => {
              const attach = isValidPropAttachment(p.fields.attach) ? p.fields.attach : undefined;
              const anchor = attach ? ATTACHMENT_ANCHOR_COORDS[attach] : undefined;
              const label = String(p.label || p.fields.label || p.fields.name || 'Prop');
              return {
                instanceId: String(p.fields.instanceId || `inst_${idx + 1}_${pi + 1}`),
                assetId: String(p.fields.assetId || p.fields.asset || resolvePropAssetId(label)),
                label,
                x: Number(p.fields.x ?? anchor?.x ?? 480),
                y: Number(p.fields.y ?? anchor?.y ?? 342),
                rotation: Number(p.fields.rotation ?? 0),
                scale: Number(p.fields.scale ?? 1),
                zIndex: Number(p.fields.zIndex ?? anchor?.zIndex ?? 20),
                visible: p.fields.visible !== false,
                ...(attach ? { attach } : {}),
              };
            });
          const rawFieldProps =
            sb.fields.props !== undefined ? sb.fields.props : sb.fields.prop;
          const fieldProps =
            rawFieldProps !== undefined
              ? normalizeSceneProps(rawFieldProps, idx, leadChar)
              : [];
          // Merge PROP sub-blocks into matching fieldProps (label + attach) when both exist
          // (e.g. exported ESN with PAYLOAD stripped), while preserving all distinct props.
          const mergedProps: ScenePropInstance[] = [...fieldProps];
          const consumedFieldIndices = new Set<number>();
          for (const childProp of propChildren) {
            const matchIdx = mergedProps.findIndex(
              (fp, fi) =>
                !consumedFieldIndices.has(fi) &&
                fp.label === childProp.label &&
                fp.attach === childProp.attach
            );
            if (matchIdx >= 0) {
              consumedFieldIndices.add(matchIdx);
              mergedProps[matchIdx] = {
                ...mergedProps[matchIdx],
                ...childProp,
              };
            } else {
              mergedProps.push(childProp);
            }
          }
          return {
            id: String(sb.fields.id || `scene_${String(idx + 1).padStart(3, '0')}`),
            order: Number(sb.fields.order ?? idx),
            title: String(sb.label || sb.fields.title || `Scene ${idx + 1}`),
            purpose: String(sb.fields.purpose || 'Story beat'),
            emotionalBeat: String(sb.fields.emotion || sb.fields.emotionalBeat || 'neutral'),
            lineIds: Array.isArray(sb.fields.lineIds) ? (sb.fields.lineIds as string[]) : [],
            narrationExcerpt: String(sb.fields.narration || sb.fields.narrationExcerpt || ''),
            environmentAssetId: sb.fields.environment ? String(sb.fields.environment) : 'env_cozy_room',
            characters: sceneCharacters,
            props: mergedProps,
            actionSummary: String(sb.fields.action || sb.fields.actionSummary || ''),
            reactionSummary: String(sb.fields.reaction || sb.fields.reactionSummary || ''),
            cameraPresetId: normalizeCamera(sb.fields.camera || sb.fields.cameraPresetId),
            startTime: Number(start.toFixed(2)),
            durationSec: Number(dur.toFixed(2)),
            transitionIn: (sb.fields.transitionIn || 'cut') as 'cut' | 'fade' | 'slide' | 'wipe',
            transitionDurationSec: Number(sb.fields.transitionDurationSec ?? 0.25),
            confidence: Number(sb.fields.confidence ?? 0.8),
            missingAssets: Array.isArray(sb.fields.missingAssets) ? (sb.fields.missingAssets as string[]) : [],
            unsupportedActions: Array.isArray(sb.fields.unsupportedActions) ? (sb.fields.unsupportedActions as string[]) : [],
            partIndex: Number(sb.fields.partIndex ?? 1),
          };
        });
  } catch (err) {
    if (err instanceof EsnSyntaxError) {
      return {
        ok: false,
        issues: [
          {
            id: 'esn_native_prop_error',
            severity: 'error',
            module: 'assets',
            line: err.line,
            column: err.column,
            field: 'props',
            message: err.message,
            suggestion:
              err.suggestion ||
              `Use valid prop attachment syntax: props: [Rocket@ground, Star@center].`,
          },
        ],
      };
    }
    throw err;
  }

  scenes = scenes.map((sc) => ({
    ...sc,
    cameraPresetId: normalizeCamera(sc.cameraPresetId),
    characters: sc.characters?.length ? sc.characters : defaultActors(cast),
  }));
  const actorTracks = payloadData?.scenes
    ? []
    : buildActors(sceneBlocks, scenes, cast, castEntries.map((e) => e.key), issues);
  const savedTracks = (payloadData?.tracks as Project['tracks'] | undefined) ?? [];

  const project: Project = {
    id: String(projBlock?.fields.id || payloadData?.id || `proj_esn_${Date.now()}`),
    schemaVersion: String(rootFields.SCHEMA_VERSION || projBlock?.fields.schemaVersion || '1.0.0'),
    name: String(projBlock?.label || projBlock?.fields.name || payloadData?.name || 'Imported ESN Project'),
    description: String(projBlock?.fields.description || payloadData?.description || ''),
    archived: Boolean(projBlock?.fields.archived),
    createdAt: String(projBlock?.fields.createdAt || now),
    updatedAt: now,
    language: (metaBlock?.fields.language as Project['language']) || script.detectedLanguage || 'en',
    visualProfile: (metaBlock?.fields.visualProfile as Project['visualProfile']) || 'pixel',
    logicalWidth: Number(metaBlock?.fields.logicalWidth) || 960,
    logicalHeight: Number(metaBlock?.fields.logicalHeight) || 540,
    durationSec:
      Number(metaBlock?.fields.durationSec) ||
      Number(payloadData?.durationSec) ||
      Math.max(4, scenes.reduce((sum, s) => sum + s.durationSec, 0)),
    script,
    cast,
    scenes,
    tracks: savedTracks.length ? savedTracks : actorTracks,
    interactionEvents: Array.isArray(payloadData?.interactionEvents)
      ? (payloadData!.interactionEvents as Project['interactionEvents'])
      : [],
    cameraTrack: Array.isArray(payloadData?.cameraTrack)
      ? (payloadData!.cameraTrack as Project['cameraTrack'])
      : [],
    audioTracks: Array.isArray(payloadData?.audioTracks)
      ? (payloadData!.audioTracks as Project['audioTracks'])
      : [],
    captions: Array.isArray(payloadData?.captions)
      ? (payloadData!.captions as Project['captions'])
      : [],
    renderProfile: (() => {
      const baseProfile: Project['renderProfile'] = {
        width: 1280,
        height: 720,
        fps: 24,
        pixelArtMode: true,
        pixelScale: 3,
        snapCameraToGrid: true,
        showSafeAreas: true,
        preferredFormat: 'mp4',
        videoBitrateBps: 4_000_000,
        includeAudio: true,
        includeCaptions: true,
        previewQuality: 'full',
      };
      const rawRes =
        renderBlock?.fields.resolution ??
        metaBlock?.fields.resolution ??
        projBlock?.fields.resolution;
      if (typeof rawRes === 'string') {
        const resMatch = rawRes.trim().match(/^(\d+)[xX×](\d+)$/);
        if (resMatch) {
          baseProfile.width = Number(resMatch[1]);
          baseProfile.height = Number(resMatch[2]);
        }
      }
      const rawFps =
        renderBlock?.fields.fps ??
        metaBlock?.fields.fps ??
        projBlock?.fields.fps;
      if (typeof rawFps === 'number' && Number.isFinite(rawFps) && rawFps > 0) {
        baseProfile.fps = rawFps;
      }
      if (renderBlock?.fields) {
        return {
          ...baseProfile,
          ...(renderBlock.fields as unknown as Partial<Project['renderProfile']>),
        };
      }
      if (payloadData?.renderProfile) {
        return payloadData.renderProfile as Project['renderProfile'];
      }
      return baseProfile;
    })(),
    activeReferenceProfileId:
      typeof metaBlock?.fields.activeReferenceProfileId === 'string'
        ? metaBlock.fields.activeReferenceProfileId
        : undefined,
    unknownFields: (() => {
      const merged = {
        ...(payloadData?.unknownFields && typeof payloadData.unknownFields === 'object'
          ? (payloadData.unknownFields as Record<string, unknown>)
          : {}),
        ...unknownFields,
      };
      return Object.keys(merged).length > 0 ? merged : undefined;
    })(),
  };

  return { ok: true, project, blocks: rootBlocks, issues };
}

function esnQuote(value: string): string {
  return JSON.stringify(value);
}

/**
 * Serializes a canonical Project into genuine human-readable native ESN block syntax.
 * Includes a lossless structured PAYLOAD block so round-trip import preserves 100% of
 * tracks, keyframes, events, captions, rigs, and unknownFields cleanly.
 */
export function serializeProjectToNativeESN(input: Project): string {
  // Older or partially saved projects can lack these sections; fill them so export never crashes.
  const defaults = createStarterProject();
  const project: Project = {
    ...input,
    script:
      input.script ??
      buildScriptDocument({ title: input.name, rawSource: '', sourceFormat: 'paste' }).document,
    cast: (input.cast ?? []).map((c) => ({ ...c, palette: c.palette ?? defaults.cast[0].palette })),
    renderProfile: input.renderProfile ?? defaults.renderProfile,
    audioTracks: input.audioTracks ?? [],
  };
  const lines: string[] = [];
  lines.push(`# EKALAL SCENE NOTATION (Native Block Syntax v${project.schemaVersion || '1.0.0'})`);
  lines.push(`# Safe declarative format — zero eval, preserves verbatim script & Unicode.`);
  lines.push(`ESN_FORMAT: "EKALAL_SCENE_NOTATION";`);
  lines.push(`SCHEMA_VERSION: ${esnQuote(project.schemaVersion || '1.0.0')};`);
  lines.push('');
  lines.push(`PROJECT ${esnQuote(project.name)} {`);
  lines.push(`  id: ${esnQuote(project.id)};`);
  lines.push(`  name: ${esnQuote(project.name)};`);
  lines.push(`  description: ${esnQuote(project.description || '')};`);
  lines.push(`  archived: ${Boolean(project.archived)};`);
  lines.push(`  createdAt: ${esnQuote(project.createdAt)};`);
  lines.push(`  updatedAt: ${esnQuote(project.updatedAt)};`);
  lines.push(`}`);
  lines.push('');
  lines.push(`METADATA {`);
  lines.push(`  language: ${esnQuote(project.language)};`);
  lines.push(`  visualProfile: ${esnQuote(project.visualProfile)};`);
  lines.push(`  logicalWidth: ${project.logicalWidth};`);
  lines.push(`  logicalHeight: ${project.logicalHeight};`);
  lines.push(`  durationSec: ${project.durationSec}s;`);
  if (project.activeReferenceProfileId) {
    lines.push(`  activeReferenceProfileId: ${esnQuote(project.activeReferenceProfileId)};`);
  }
  lines.push(`}`);
  lines.push('');
  lines.push(`SCRIPT {`);
  lines.push(`  title: ${esnQuote(project.script.title)};`);
  lines.push(`  language: ${esnQuote(project.script.detectedLanguage)};`);
  lines.push(`  transcriptConfirmed: ${Boolean(project.script.transcriptConfirmed)};`);
  lines.push(`  rawSource: ${esnQuote(project.script.rawSource)};`);
  lines.push(`}`);
  lines.push('');
  lines.push(`CAST {`);
  for (const ch of project.cast) {
    lines.push(`  CHARACTER ${esnQuote(ch.name)} {`);
    lines.push(`    id: ${esnQuote(ch.id)};`);
    lines.push(`    role: ${esnQuote(ch.role)};`);
    lines.push(`    artStyle: ${esnQuote(ch.artStyle)};`);
    lines.push(`    color: ${ch.palette.primary};`);
    lines.push(`    locked: ${Boolean(ch.locked)};`);
    lines.push(`  }`);
  }
  lines.push(`}`);
  lines.push('');
  for (const s of project.scenes) {
    lines.push(`SCENE ${esnQuote(s.title)} {`);
    lines.push(`  id: ${esnQuote(s.id)};`);
    lines.push(`  order: ${s.order};`);
    lines.push(`  purpose: ${esnQuote(s.purpose)};`);
    lines.push(`  emotion: ${esnQuote(s.emotionalBeat)};`);
    lines.push(`  environment: ${esnQuote(s.environmentAssetId || 'env_cozy_room')};`);
    lines.push(`  camera: ${esnQuote(s.cameraPresetId)};`);
    lines.push(`  duration: ${s.durationSec}s;`);
    lines.push(`  narration: ${esnQuote(s.narrationExcerpt)};`);
    const attachedProps = s.props.filter((p) => p.attach);
    if (attachedProps.length > 0) {
      lines.push(
        `  props: [${attachedProps.map((p) => `${formatEsnPropName(p.label)}@${p.attach}`).join(', ')}];`
      );
    }
    for (const p of s.props) {
      lines.push(`  PROP ${esnQuote(p.label)} {`);
      lines.push(`    instanceId: ${esnQuote(p.instanceId)};`);
      lines.push(`    assetId: ${esnQuote(p.assetId)};`);
      if (p.attach) {
        lines.push(`    attach: ${p.attach};`);
      }
      lines.push(`    x: ${p.x}; y: ${p.y};`);
      lines.push(`  }`);
    }
    lines.push(`}`);
  }
  lines.push('');
  lines.push(`RENDER_PROFILE {`);
  lines.push(`  width: ${project.renderProfile.width};`);
  lines.push(`  height: ${project.renderProfile.height};`);
  lines.push(`  fps: ${project.renderProfile.fps};`);
  lines.push(`  pixelArtMode: ${Boolean(project.renderProfile.pixelArtMode)};`);
  lines.push(`  pixelScale: ${project.renderProfile.pixelScale};`);
  lines.push(`  snapCameraToGrid: ${Boolean(project.renderProfile.snapCameraToGrid)};`);
  lines.push(`  showSafeAreas: ${Boolean(project.renderProfile.showSafeAreas)};`);
  lines.push(`  preferredFormat: ${esnQuote(project.renderProfile.preferredFormat)};`);
  lines.push(`  videoBitrateBps: ${project.renderProfile.videoBitrateBps};`);
  lines.push(`  includeAudio: ${Boolean(project.renderProfile.includeAudio)};`);
  lines.push(`  includeCaptions: ${Boolean(project.renderProfile.includeCaptions)};`);
  lines.push(`  previewQuality: ${esnQuote(project.renderProfile.previewQuality)};`);
  lines.push(`}`);
  lines.push('');
  lines.push(`PAYLOAD {`);
  lines.push(`  data: ${JSON.stringify({
    id: project.id,
    name: project.name,
    description: project.description,
    durationSec: project.durationSec,
    script: project.script,
    cast: project.cast,
    scenes: project.scenes,
    tracks: project.tracks,
    interactionEvents: project.interactionEvents,
    cameraTrack: project.cameraTrack,
    audioTracks: project.audioTracks.map((a) => ({
      id: a.id,
      name: a.name,
      fileName: a.fileName,
      mimeType: a.mimeType,
      durationSec: a.durationSec,
      sampleRate: a.sampleRate,
      startTimeSec: a.startTimeSec,
      volume: a.volume,
      muted: a.muted,
      contentHash: a.contentHash,
      byteSize: a.byteSize,
      storageLocation: a.storageLocation,
      waveformPeaks: a.waveformPeaks,
    })),
    captions: project.captions,
    renderProfile: project.renderProfile,
    unknownFields: project.unknownFields,
  })};`);
  lines.push(`}`);
  lines.push('');
  return lines.join('\n');
}
