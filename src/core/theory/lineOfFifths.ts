import type { KeyMode, KeySignature, PitchSpelling, PitchStep } from '../../types/song';
import type { KeySigSymbol } from '../../types/render';

/** Diatonic step index within an octave: C=0, D=1, E=2, F=3, G=4, A=5, B=6 */
export const STEP_TO_DIATONIC: Record<PitchStep, number> = {
  C: 0,
  D: 1,
  E: 2,
  F: 3,
  G: 4,
  A: 5,
  B: 6,
};

export const DIATONIC_TO_STEP: readonly PitchStep[] = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];

/** Semitone offset from C for natural diatonic steps */
export const STEP_TO_SEMITONE: Record<PitchStep, number> = {
  C: 0,
  D: 2,
  E: 4,
  F: 5,
  G: 7,
  A: 9,
  B: 11,
};

/** Line of Fifths base coordinate for natural notes: F(-1), C(0), G(1), D(2), A(3), E(4), B(5) */
export const STEP_TO_FIFTHS: Record<PitchStep, number> = {
  F: -1,
  C: 0,
  G: 1,
  D: 2,
  A: 3,
  E: 4,
  B: 5,
};

const FIFTHS_BASE_STEPS: readonly PitchStep[] = ['F', 'C', 'G', 'D', 'A', 'E', 'B'];

/** Order of sharps in key signatures (F, C, G, D, A, E, B) */
const SHARP_ORDER: readonly PitchStep[] = ['F', 'C', 'G', 'D', 'A', 'E', 'B'];
/** Order of flats in key signatures (B, E, A, D, G, C, F) */
const FLAT_ORDER: readonly PitchStep[] = ['B', 'E', 'A', 'D', 'G', 'C', 'F'];

export function floorDiv(a: number, b: number): number {
  return Math.floor(a / b);
}

export function mod(a: number, n: number): number {
  return ((a % n) + n) % n;
}

export function pitchClassToFifths(step: PitchStep, alter: number): number {
  return STEP_TO_FIFTHS[step] + alter * 7;
}

export function fifthsToStepAlter(fifths: number): { step: PitchStep; alter: number } {
  const alter = floorDiv(fifths + 1, 7);
  const base = fifths - alter * 7; // -1 .. 5
  const step = FIFTHS_BASE_STEPS[base + 1];
  return { step, alter };
}

export function formatStepAlter(step: PitchStep, alter: number): string {
  if (alter === 0) return step;
  if (alter === 1) return `${step}#`;
  if (alter === -1) return `${step}b`;
  if (alter === 2) return `${step}##`;
  if (alter === -2) return `${step}bb`;
  return alter > 0 ? `${step}${'#'.repeat(alter)}` : `${step}${'b'.repeat(-alter)}`;
}

export function formatPitchSpelling(p: PitchSpelling): string {
  return `${formatStepAlter(p.step, p.alter)}${p.octave}`;
}

export function pitchSpellingToMidi(p: PitchSpelling): number {
  return (p.octave + 1) * 12 + STEP_TO_SEMITONE[p.step] + p.alter;
}

/** StaffStep where C4 = 0, D4 = 1, E4 = 2, ..., B3 = -1, A3 = -2 */
export function pitchSpellingToStaffStep(p: PitchSpelling): number {
  return (p.octave - 4) * 7 + STEP_TO_DIATONIC[p.step];
}

export function staffStepToLetterOctave(staffStep: number): { step: PitchStep; octave: number } {
  const octave = 4 + floorDiv(staffStep, 7);
  const diatonic = mod(staffStep, 7);
  return { step: DIATONIC_TO_STEP[diatonic], octave };
}

/** Parse a tonic string such as "C", "Eb", "F#", "C♯", "B♭", "Gb" */
export function parseTonic(tonicStr: string): { step: PitchStep; alter: number } {
  const trimmed = tonicStr.trim();
  if (!trimmed) return { step: 'C', alter: 0 };
  const letter = trimmed[0].toUpperCase();
  const step: PitchStep =
    letter === 'C' ||
    letter === 'D' ||
    letter === 'E' ||
    letter === 'F' ||
    letter === 'G' ||
    letter === 'A' ||
    letter === 'B'
      ? letter
      : 'C';

  const rest = trimmed.slice(1).trim();
  let alter = 0;
  for (const ch of rest) {
    if (ch === '#' || ch === '♯') alter += 1;
    else if (ch === 'b' || ch === '♭') alter -= 1;
  }
  return { step, alter };
}

/** Parse key strings such as "Eb Major", "C#m", "Am", "F minor", "G", "Bb Maj" */
export function parseKeySignatureString(raw: string): KeySignature | null {
  const s = raw.trim();
  if (!s) return null;
  const match = s.match(/^([A-Ga-g])\s*([#♯b♭]{0,2})\s*(major|maj|minor|min|m)?$/i);
  if (!match) return null;
  const step = match[1].toUpperCase() as PitchStep;
  const accRaw = match[2] || '';
  const modeRaw = (match[3] || '').toLowerCase();

  let alter = 0;
  for (const ch of accRaw) {
    if (ch === '#' || ch === '♯') alter += 1;
    else if (ch === 'b' || ch === '♭') alter -= 1;
  }
  const mode: KeyMode =
    modeRaw === 'm' || modeRaw === 'min' || modeRaw === 'minor' ? 'minor' : 'major';
  return {
    tonic: formatStepAlter(step, alter),
    mode,
  };
}

/** Convert KeySignature to number of sharps (+) or flats (-), -7..+7 */
export function keySignatureToFifths(key: KeySignature): number {
  const { step, alter } = parseTonic(key.tonic);
  const tonicF = pitchClassToFifths(step, alter);
  return key.mode === 'minor' ? tonicF - 3 : tonicF;
}

export function midiKeySigToKeySignature(sf: number, mi: number): KeySignature {
  const clampedSf = Math.max(-7, Math.min(7, sf));
  const mode: KeyMode = mi === 1 ? 'minor' : 'major';
  const tonicF = mode === 'minor' ? clampedSf + 3 : clampedSf;
  const { step, alter } = fifthsToStepAlter(tonicF);
  return { tonic: formatStepAlter(step, alter), mode };
}

export function keySignatureFromFifths(fifths: number, mode: KeyMode): KeySignature {
  const tonicF = mode === 'minor' ? fifths + 3 : fifths;
  const { step, alter } = fifthsToStepAlter(tonicF);
  return { tonic: formatStepAlter(step, alter), mode };
}

export function formatKeyDisplay(key: KeySignature | null | undefined): string {
  if (!key) return '--';
  const prettyTonic = key.tonic.replace(/#/g, '♯').replace(/b/g, '♭');
  const modeLabel = key.mode === 'minor' ? 'Minor' : 'Major';
  return `${prettyTonic} ${modeLabel}`;
}

export function getKeyTonicPitchClass(key: KeySignature): number {
  const { step, alter } = parseTonic(key.tonic);
  return mod(STEP_TO_SEMITONE[step] + alter, 12);
}

export function getKeyTonicStepMod7(key: KeySignature): number {
  const { step } = parseTonic(key.tonic);
  return STEP_TO_DIATONIC[step];
}

/**
 * Transpose a KeySignature by semitoneShift (-24..+24) per SPEC Section 5.2:
 * - semitoneShift % 12 === 0: preserve original key signature (including Gb/Cb/C#)
 * - Otherwise: converge K_new into [-5 .. +6] (±6 semitones strictly use sharp side +6)
 */
export function transposeKeySignature(
  origKey: KeySignature,
  semitoneShift: number
): KeySignature {
  const normSemi = mod(semitoneShift, 12);
  if (normSemi === 0) {
    return { ...origKey };
  }
  const origK = keySignatureToFifths(origKey);
  const rawK = origK + semitoneShift * 7;
  // Map rawK modulo 12 into [-5 .. +6]
  const newK = mod(rawK + 5, 12) - 5;
  return keySignatureFromFifths(newK, origKey.mode);
}

/** Default alteration map (C..B -> -1|0|+1) for a key signature */
export function getKeyAlterMap(key: KeySignature): Record<PitchStep, number> {
  const map: Record<PitchStep, number> = {
    C: 0,
    D: 0,
    E: 0,
    F: 0,
    G: 0,
    A: 0,
    B: 0,
  };
  const k = keySignatureToFifths(key);
  if (k > 0) {
    const count = Math.min(7, k);
    for (let i = 0; i < count; i++) {
      map[SHARP_ORDER[i]] = 1;
    }
  } else if (k < 0) {
    const count = Math.min(7, -k);
    for (let i = 0; i < count; i++) {
      map[FLAT_ORDER[i]] = -1;
    }
  }
  return map;
}

/** Build full-octave single-column key signature symbols within [minStep .. maxStep] */
export function buildFullOctaveKeySigSymbols(
  key: KeySignature,
  minStep: number,
  maxStep: number
): KeySigSymbol[] {
  const alterMap = getKeyAlterMap(key);
  const symbols: KeySigSymbol[] = [];
  for (let step = minStep; step <= maxStep; step++) {
    const { step: letter } = staffStepToLetterOctave(step);
    const alt = alterMap[letter];
    if (alt === 1) {
      symbols.push({ step, symbol: '♯' });
    } else if (alt === -1) {
      symbols.push({ step, symbol: '♭' });
    }
  }
  return symbols;
}

/**
 * Build inline modulation key signature symbols when transitioning prevKey -> newKey:
 * - Prints new key's ♯/♭
 * - Also prints ♮ cancellation on steps that were altered in prevKey and became natural in newKey
 */
export function buildModulationKeySigSymbols(
  prevKey: KeySignature,
  newKey: KeySignature,
  minStep: number,
  maxStep: number
): KeySigSymbol[] {
  const prevMap = getKeyAlterMap(prevKey);
  const newMap = getKeyAlterMap(newKey);
  const symbols: KeySigSymbol[] = [];
  for (let step = minStep; step <= maxStep; step++) {
    const { step: letter } = staffStepToLetterOctave(step);
    const oldAlt = prevMap[letter];
    const newAlt = newMap[letter];
    if (newAlt === 1) {
      symbols.push({ step, symbol: '♯' });
    } else if (newAlt === -1) {
      symbols.push({ step, symbol: '♭' });
    } else if (oldAlt !== 0 && newAlt === 0) {
      symbols.push({ step, symbol: '♮' });
    }
  }
  return symbols;
}
