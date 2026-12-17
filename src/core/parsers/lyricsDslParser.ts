import type {
  LyricSegment,
  LyricsDslPhrase,
  LyricsDslToken,
  ParsedLyricsDsl,
} from '../../types/song';
import { parseKeySignatureString } from '../theory/lineOfFifths';

const PHRASE_LINE_RE =
  /^(\d+)(?:\.(\d+(?:\.\d+)?))?\s*-\s*(\d+)(?:\.(\d+(?:\.\d+)?))?\s*\|\s*(.*)$/;

/**
 * Split phrase token text on whitespace outside of `[...]` brackets,
 * keeping `[漢字|拼音]` (which may contain spaces) intact.
 */
function splitRawTokens(body: string, lineNumber: number, errors: string[]): string[] {
  const tokens: string[] = [];
  let current = '';
  let inBracket = false;

  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (ch === '[') {
      if (inBracket) {
        errors.push(`第 ${lineNumber} 行：括號不可巢狀（發現重複 '['）`);
      }
      inBracket = true;
      current += ch;
    } else if (ch === ']') {
      if (!inBracket) {
        errors.push(`第 ${lineNumber} 行：發現未配對的 ']'`);
      }
      inBracket = false;
      current += ch;
    } else if (!inBracket && /\s/.test(ch)) {
      if (current.length > 0) {
        tokens.push(current);
        current = '';
      }
    } else {
      current += ch;
    }
  }

  if (inBracket) {
    errors.push(`第 ${lineNumber} 行：括號 '[' 未閉合`);
  }
  if (current.length > 0) {
    tokens.push(current);
  }
  return tokens;
}

/**
 * Parse a single lyric chunk (after stripping [rap] / [/rap] tags) into LyricSegment[].
 * Supports plain text, `[base|ruby]`, and mixed forms like `夜[空|そら]` or `[夜|よ][空|そら]`.
 */
function parseLyricSegments(
  rawChunk: string,
  lineNumber: number,
  warnings: string[]
): LyricSegment[] {
  const segments: LyricSegment[] = [];
  let i = 0;
  let plainBuf = '';

  const flushPlain = () => {
    if (plainBuf.length > 0) {
      segments.push({ text: plainBuf, ruby: null });
      plainBuf = '';
    }
  };

  while (i < rawChunk.length) {
    if (rawChunk[i] === '[') {
      const closeIdx = rawChunk.indexOf(']', i + 1);
      if (closeIdx === -1) {
        plainBuf += rawChunk.slice(i);
        break;
      }
      const inside = rawChunk.slice(i + 1, closeIdx);
      const pipeIdx = inside.indexOf('|');
      if (pipeIdx === -1) {
        // Not a ruby syntax, keep literal or warn
        warnings.push(`第 ${lineNumber} 行：方括號 "[${inside}]" 缺少 '|' 分隔符，視為一般文字`);
        plainBuf += `[${inside}]`;
      } else {
        flushPlain();
        const baseText = inside.slice(0, pipeIdx);
        const rubyText = inside.slice(pipeIdx + 1);
        segments.push({
          text: baseText,
          ruby: rubyText.length > 0 ? rubyText : null,
        });
      }
      i = closeIdx + 1;
    } else {
      plainBuf += rawChunk[i];
      i++;
    }
  }
  flushPlain();
  return segments;
}

/**
 * Parse Lyrics DSL (.txt) per SPEC Section 4.3.
 */
export function parseLyricsDsl(text: string, fileName: string): ParsedLyricsDsl {
  const lines = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  let title: string | undefined;
  let key: ParsedLyricsDsl['key'];
  let offsetMs: number | undefined;
  const scales = new Map<number, number>();
  const phrases: LyricsDslPhrase[] = [];
  const warnings: string[] = [];
  const errors: string[] = [];

  // [rap] state persists across phrases until [/rap]
  let inRapMode = false;

  for (let idx = 0; idx < lines.length; idx++) {
    const lineNumber = idx + 1;
    const trimmed = lines[idx].trim();
    if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('//')) {
      continue;
    }

    // Header directives
    if (trimmed.startsWith('@')) {
      const colonIdx = trimmed.indexOf(':');
      if (colonIdx === -1) {
        warnings.push(`第 ${lineNumber} 行：無法辨識的標頭語法 "${trimmed}"`);
        continue;
      }
      const directive = trimmed.slice(0, colonIdx).trim().toLowerCase();
      const val = trimmed.slice(colonIdx + 1).trim();

      if (directive === '@title') {
        if (val) title = val;
      } else if (directive === '@key') {
        const parsedKey = parseKeySignatureString(val);
        if (parsedKey) {
          key = parsedKey;
        } else {
          errors.push(`第 ${lineNumber} 行：無法解析調性 "@key: ${val}"`);
        }
      } else if (directive === '@offset') {
        const parsed = Number.parseInt(val, 10);
        if (Number.isNaN(parsed)) {
          errors.push(`第 ${lineNumber} 行：@offset 必須為整數毫秒，實際為 "${val}"`);
        } else {
          offsetMs = parsed;
        }
      } else if (directive === '@scale') {
        const parts = val.split(/[,;]+/);
        for (const p of parts) {
          const item = p.trim();
          if (!item) continue;
          const eq = item.indexOf('=');
          if (eq === -1) {
            warnings.push(`第 ${lineNumber} 行：忽略無效的 @scale 項目 "${item}"`);
            continue;
          }
          const barNum = Number.parseInt(item.slice(0, eq).trim(), 10);
          const scaleVal = Number.parseFloat(item.slice(eq + 1).trim());
          if (!Number.isFinite(barNum) || barNum < 1 || !Number.isFinite(scaleVal) || scaleVal <= 0) {
            warnings.push(`第 ${lineNumber} 行：無效的小節縮放比例 "${item}"`);
            continue;
          }
          scales.set(barNum, Math.max(0.2, Math.min(5.0, scaleVal)));
        }
      } else {
        warnings.push(`第 ${lineNumber} 行：未知的標頭指令 "${directive}"`);
      }
      continue;
    }

    // Phrase line
    const match = trimmed.match(PHRASE_LINE_RE);
    if (!match) {
      errors.push(`第 ${lineNumber} 行：樂句格式錯誤（預期 "StartBar.StartBeat - EndBar.EndBeat | 歌詞"）：${trimmed}`);
      continue;
    }

    const startBar = Number.parseInt(match[1], 10);
    const startBeat = match[2] ? Number.parseFloat(match[2]) : 1;
    const endBar = Number.parseInt(match[3], 10);
    const endBeat = match[4] ? Number.parseFloat(match[4]) : 1;
    const body = match[5] ?? '';

    if (
      startBar < 1 ||
      endBar < 1 ||
      startBeat < 1 ||
      endBeat < 1 ||
      endBar < startBar ||
      (endBar === startBar && endBeat < startBeat)
    ) {
      errors.push(`第 ${lineNumber} 行：樂句起訖小節拍點不合法（${startBar}.${startBeat} - ${endBar}.${endBeat}）`);
      continue;
    }

    const rawTokens = splitRawTokens(body, lineNumber, errors);
    const tokens: LyricsDslToken[] = [];

    for (const rawTok of rawTokens) {
      let chunk = rawTok;
      let tokenRap = inRapMode;

      // Handle leading [rap] / [/rap] tags (may repeat or attach directly to text)
      let changed = true;
      while (changed) {
        changed = false;
        const lower = chunk.toLowerCase();
        if (lower.startsWith('[rap]')) {
          inRapMode = true;
          tokenRap = true;
          chunk = chunk.slice(5);
          changed = true;
        } else if (lower.startsWith('[/rap]')) {
          inRapMode = false;
          tokenRap = false;
          chunk = chunk.slice(6);
          changed = true;
        }
      }

      // Handle trailing [/rap] / [rap] tags
      let rapAfterToken: boolean = inRapMode;
      changed = true;
      while (changed) {
        changed = false;
        const lower = chunk.toLowerCase();
        if (lower.endsWith('[/rap]')) {
          rapAfterToken = false;
          chunk = chunk.slice(0, -6);
          changed = true;
        } else if (lower.endsWith('[rap]')) {
          rapAfterToken = true;
          chunk = chunk.slice(0, -5);
          changed = true;
        }
      }

      // Also handle inline [rap]/[/rap] inside a token if present
      if (/\[\/?rap\]/i.test(chunk)) {
        if (/\[rap\]/i.test(chunk)) tokenRap = true;
        const lastOpen = chunk.toLowerCase().lastIndexOf('[rap]');
        const lastClose = chunk.toLowerCase().lastIndexOf('[/rap]');
        if (lastClose > lastOpen) rapAfterToken = false;
        else if (lastOpen > lastClose) rapAfterToken = true;
        chunk = chunk.replace(/\[\/?rap\]/gi, '');
      }

      inRapMode = rapAfterToken;

      // Standalone tag like "[rap]" or "[/rap]" produces no note token
      if (chunk.length === 0) {
        continue;
      }

      if (chunk === '-') {
        tokens.push({
          isRap: tokenRap,
          isMelisma: true,
          lyrics: [],
          raw: rawTok,
        });
      } else {
        const segments = parseLyricSegments(chunk, lineNumber, warnings);
        tokens.push({
          isRap: tokenRap,
          isMelisma: false,
          lyrics: segments,
          raw: rawTok,
        });
      }
    }

    phrases.push({
      lineNumber,
      start: { bar: startBar, beat: startBeat },
      end: { bar: endBar, beat: endBeat },
      tokens,
    });
  }

  return {
    fileName,
    title,
    key,
    offsetMs,
    scales,
    phrases,
    warnings,
    errors,
  };
}
