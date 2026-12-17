import type { KeySignature } from '../../types/song';
import type { TemperamentType } from '../../types/state';
import { getKeyTonicPitchClass, mod } from './lineOfFifths';

/** 5-limit Just Intonation ratios for semitones 0..11 above tonic */
const JUST_RATIOS: readonly number[] = [
  1,
  16 / 15,
  9 / 8,
  6 / 5,
  5 / 4,
  4 / 3,
  45 / 32,
  3 / 2,
  8 / 5,
  5 / 3,
  9 / 5,
  15 / 8,
];

/** Quarter-comma Meantone fifths steps k for semitones 0..11 above tonic */
const MEANTONE_FIFTH_STEPS: readonly number[] = [0, -5, 2, -3, 4, -1, 6, 1, -4, 3, -2, 5];

const MEANTONE_FIFTH = Math.pow(5, 0.25);

const MEANTONE_RATIOS: readonly number[] = MEANTONE_FIFTH_STEPS.map((k) => {
  let r = Math.pow(MEANTONE_FIFTH, k);
  while (r >= 2) r /= 2;
  while (r < 1) r *= 2;
  return r;
});

/** Standard 12-TET frequency for any MIDI note (A4 = 69 => 440Hz) */
export function midiTo12TetHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/**
 * Reference tonic MIDI in octave 4 (C4 = 60 .. B4 = 71) and its 12-TET anchor frequency
 * (SPEC Section 5.3).
 */
export function getTonicAnchor(effectiveKey: KeySignature): { tonicMidi4: number; tonicHz: number } {
  const tonicPc = getKeyTonicPitchClass(effectiveKey);
  const tonicMidi4 = 60 + tonicPc;
  const tonicHz = midiTo12TetHz(tonicMidi4);
  return { tonicMidi4, tonicHz };
}

/**
 * Compute target frequency in Hz under Equal Temperament, 5-Limit Just Intonation,
 * or 1/4-Comma Meantone Temperament (SPEC Section 5.3).
 */
export function computeTemperamentHz(
  effectiveMidi: number,
  effectiveKey: KeySignature,
  temperament: TemperamentType
): number {
  if (temperament === 'equal') {
    return midiTo12TetHz(effectiveMidi);
  }

  const { tonicMidi4, tonicHz } = getTonicAnchor(effectiveKey);
  const diff = effectiveMidi - tonicMidi4;
  const semi = mod(diff, 12);
  const octDiff = Math.floor(diff / 12);
  const octMult = Math.pow(2, octDiff);

  if (temperament === 'just') {
    return tonicHz * octMult * JUST_RATIOS[semi];
  }

  return tonicHz * octMult * MEANTONE_RATIOS[semi];
}
