import type { KeySignature, PitchSpelling, PitchStep } from '../../types/song';
import type { AccidentalKind } from '../../types/render';
import {
  DIATONIC_TO_STEP,
  STEP_TO_SEMITONE,
  fifthsToStepAlter,
  getKeyAlterMap,
  keySignatureToFifths,
  mod,
  pitchClassToFifths,
  pitchSpellingToStaffStep,
  transposeKeySignature,
} from './lineOfFifths';

const WHITE_KEY_PC_TO_STEP: Partial<Record<number, PitchStep>> = {
  0: 'C',
  2: 'D',
  4: 'E',
  5: 'F',
  7: 'G',
  9: 'A',
  11: 'B',
};

const BLACK_KEY_SHARP_SPELLING: Partial<Record<number, { step: PitchStep; alter: number }>> = {
  1: { step: 'C', alter: 1 },
  3: { step: 'D', alter: 1 },
  6: { step: 'F', alter: 1 },
  8: { step: 'G', alter: 1 },
  10: { step: 'A', alter: 1 },
};

const BLACK_KEY_FLAT_SPELLING: Partial<Record<number, { step: PitchStep; alter: number }>> = {
  1: { step: 'D', alter: -1 },
  3: { step: 'E', alter: -1 },
  6: { step: 'G', alter: -1 },
  8: { step: 'A', alter: -1 },
  10: { step: 'B', alter: -1 },
};

function resolveOctaveForMidi(midi: number, step: PitchStep, alter: number): number {
  // (octave + 1) * 12 + STEP_TO_SEMITONE[step] + alter === midi
  return Math.round((midi - STEP_TO_SEMITONE[step] - alter) / 12) - 1;
}

/**
 * Pure MIDI initial spelling in a given KeySignature (SPEC Section 5.2):
 * 1. If the pitch class belongs to the 7 diatonic degrees of the key, use the diatonic spelling.
 * 2. Out-of-key white keys prefer natural (♮) to avoid ##/bb.
 * 3. Out-of-key black keys follow the key signature sign (K > 0 => #, K < 0 => b;
 *    when K === 0, ascending => #, descending => b).
 */
export function spellMidiInKey(
  midi: number,
  key: KeySignature,
  prevMidi?: number
): PitchSpelling {
  const pc = mod(midi, 12);
  const alterMap = getKeyAlterMap(key);

  // 1. Check diatonic scale degrees
  for (const step of DIATONIC_TO_STEP) {
    const alt = alterMap[step];
    if (mod(STEP_TO_SEMITONE[step] + alt, 12) === pc) {
      return {
        step,
        alter: alt,
        octave: resolveOctaveForMidi(midi, step, alt),
      };
    }
  }

  // 2. Out-of-key white key -> natural
  const whiteStep = WHITE_KEY_PC_TO_STEP[pc];
  if (whiteStep) {
    return {
      step: whiteStep,
      alter: 0,
      octave: resolveOctaveForMidi(midi, whiteStep, 0),
    };
  }

  // 3. Out-of-key black key -> based on key fifths sign (K=0: ascending #, descending b)
  const k = keySignatureToFifths(key);
  let useFlat = false;
  if (k < 0) {
    useFlat = true;
  } else if (k > 0) {
    useFlat = false;
  } else if (prevMidi !== undefined && midi < prevMidi) {
    useFlat = true;
  }

  const chosen = useFlat ? BLACK_KEY_FLAT_SPELLING[pc] : BLACK_KEY_SHARP_SPELLING[pc];
  const step = chosen?.step ?? 'C';
  const alter = chosen?.alter ?? 0;
  return {
    step,
    alter,
    octave: resolveOctaveForMidi(midi, step, alter),
  };
}

/**
 * Compute effective transposed PitchSpelling + MIDI + StaffStep
 * preserving interval spelling along the Line of Fifths while avoiding triple/unnecessary double accidentals.
 */
export function transposePitch(
  origPitch: PitchSpelling,
  origMidi: number,
  origKey: KeySignature,
  semitoneShift: number,
  octaveShift: number
): { pitch: PitchSpelling; effectiveMidi: number; staffStep: number; effectiveKey: KeySignature } {
  const effectiveMidi = Math.max(0, Math.min(127, origMidi + semitoneShift + octaveShift * 12));
  const effectiveKey = transposeKeySignature(origKey, semitoneShift);

  if (mod(semitoneShift, 12) === 0) {
    const octDelta = Math.round(semitoneShift / 12) + octaveShift;
    const pitch: PitchSpelling = {
      step: origPitch.step,
      alter: origPitch.alter,
      octave: origPitch.octave + octDelta,
    };
    return {
      pitch,
      effectiveMidi,
      staffStep: pitchSpellingToStaffStep(pitch),
      effectiveKey,
    };
  }

  const origK = keySignatureToFifths(origKey);
  const newK = keySignatureToFifths(effectiveKey);
  const deltaF = newK - origK;

  const origF = pitchClassToFifths(origPitch.step, origPitch.alter);
  let newF = origF + deltaF;
  let { step, alter } = fifthsToStepAlter(newF);

  // If original pitch was not a double accidental, avoid producing double/triple accidentals
  if (Math.abs(origPitch.alter) <= 1 && Math.abs(alter) > 1) {
    while (alter > 1) {
      newF -= 12;
      ({ step, alter } = fifthsToStepAlter(newF));
    }
    while (alter < -1) {
      newF += 12;
      ({ step, alter } = fifthsToStepAlter(newF));
    }
  } else {
    while (alter > 2) {
      newF -= 12;
      ({ step, alter } = fifthsToStepAlter(newF));
    }
    while (alter < -2) {
      newF += 12;
      ({ step, alter } = fifthsToStepAlter(newF));
    }
  }

  const octave = resolveOctaveForMidi(effectiveMidi, step, alter);
  const pitch: PitchSpelling = { step, alter, octave };
  return {
    pitch,
    effectiveMidi,
    staffStep: pitchSpellingToStaffStep(pitch),
    effectiveKey,
  };
}

export function alterToAccidentalKind(alter: number): AccidentalKind {
  switch (alter) {
    case 1:
      return 'sharp';
    case -1:
      return 'flat';
    case 0:
      return 'natural';
    case 2:
      return 'doubleSharp';
    case -2:
      return 'doubleFlat';
    default:
      return 'none';
  }
}

export function accidentalKindToSymbol(kind: AccidentalKind): string {
  switch (kind) {
    case 'sharp':
      return '♯';
    case 'flat':
      return '♭';
    case 'natural':
      return '♮';
    case 'doubleSharp':
      return '𝄪';
    case 'doubleFlat':
      return '𝄫';
    default:
      return '';
  }
}

/**
 * Measure-level accidental state machine (SPEC Section 5.2):
 * - Resets to the measure's effective key signature at bar start.
 * - Ghost, Rap, and tiedFromPrev slices emit 'none' and NEVER mutate measure state.
 */
export class MeasureAccidentalState {
  private readonly keyAlterMap: Record<PitchStep, number>;
  private readonly activeByStaffStep = new Map<number, number>();

  constructor(effectiveKey: KeySignature) {
    this.keyAlterMap = getKeyAlterMap(effectiveKey);
  }

  resolve(
    pitch: PitchSpelling,
    staffStep: number,
    options: { isGhost: boolean; isRap: boolean; tiedFromPrev: boolean }
  ): AccidentalKind {
    if (options.isGhost || options.isRap || options.tiedFromPrev) {
      return 'none';
    }

    const expectedAlter = this.activeByStaffStep.has(staffStep)
      ? (this.activeByStaffStep.get(staffStep) as number)
      : this.keyAlterMap[pitch.step];

    if (pitch.alter === expectedAlter) {
      return 'none';
    }

    this.activeByStaffStep.set(staffStep, pitch.alter);
    return alterToAccidentalKind(pitch.alter);
  }
}
