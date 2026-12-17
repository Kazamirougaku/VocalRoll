import type { PitchStep } from './song';

export type ThemeId =
  | 'midnight'
  | 'spring'
  | 'summer'
  | 'autumn'
  | 'winter'
  | 'rainbow';

export interface ThemePalette {
  id: ThemeId;
  label: string;
  outerBackground: string;
  panelBackground: string;
  cardBackground: string;
  borderColor: string;
  accentColor: string;
  textPrimary: string;
  textMuted: string;
  activeRowBackground: string;
  inactiveRowBackground: string;
  spaceTrackBackground: string;
  lineTrackBackground: string;
  tonicHighlightBackground: string;
  staffLineColor: string;
  barlineColor: string;
  beatLineColor: string;
  keySigColumnBackground: string;
  keySigSymbolColor: string;
  noteFill: string;
  noteBorder: string;
  rapNoteFill: string;
  rapNoteBorder: string;
  accidentalColor: string;
  tieColor: string;
  lyricTextColor: string;
  rubyTextColor: string;
  lyricPillBackground: string;
  scanlineColor: string;
  pitchAccurateColor: string;
  pitchHighColor: string;
  pitchLowColor: string;
  isRainbowNotes?: boolean;
}

export const RAINBOW_STEP_COLORS: Record<PitchStep, string> = {
  C: '#FB7185',
  D: '#FBBF24',
  E: '#A3E635',
  F: '#34D399',
  G: '#38BDF8',
  A: '#A78BFA',
  B: '#F472B6',
};

export const THEME_PALETTES: Record<ThemeId, ThemePalette> = {
  midnight: {
    id: 'midnight',
    label: '深夜 (預設)',
    outerBackground: '#0B1320',
    panelBackground: '#0F1A2C',
    cardBackground: '#15233A',
    borderColor: '#243656',
    accentColor: '#38BDF8',
    textPrimary: '#F1F5F9',
    textMuted: '#94A3B8',
    activeRowBackground: '#0E1C31',
    inactiveRowBackground: '#091220',
    spaceTrackBackground: '#11223A',
    lineTrackBackground: '#0A1628',
    tonicHighlightBackground: '#7C2D12',
    staffLineColor: '#6482A8',
    barlineColor: '#6082AF',
    beatLineColor: '#1D3252',
    keySigColumnBackground: '#0C1728',
    keySigSymbolColor: '#CBD5E1',
    noteFill: '#38BDF8',
    noteBorder: '#BAE6FD',
    rapNoteFill: 'rgba(148,163,184,0.25)',
    rapNoteBorder: '#94A3B8',
    accidentalColor: '#FDE047',
    tieColor: '#7DD3FC',
    lyricTextColor: '#F1F5F9',
    rubyTextColor: '#BAE6FD',
    lyricPillBackground: 'rgba(11,19,32,0.80)',
    scanlineColor: '#FBBF24',
    pitchAccurateColor: '#22C55E',
    pitchHighColor: '#FB7185',
    pitchLowColor: '#60A5FA',
  },
  spring: {
    id: 'spring',
    label: '春櫻',
    outerBackground: '#1A1622',
    panelBackground: '#211B2B',
    cardBackground: '#2A2237',
    borderColor: '#3D3250',
    accentColor: '#F9A8D4',
    textPrimary: '#FDF2F8',
    textMuted: '#C4B5CE',
    activeRowBackground: '#221C2D',
    inactiveRowBackground: '#15111C',
    spaceTrackBackground: '#241E2F',
    lineTrackBackground: '#16121D',
    tonicHighlightBackground: '#2D4F43',
    staffLineColor: '#7D6D99',
    barlineColor: '#7B689B',
    beatLineColor: '#322A42',
    keySigColumnBackground: '#1B1624',
    keySigSymbolColor: '#F5D0FE',
    noteFill: '#F9A8D4',
    noteBorder: '#FCE7F3',
    rapNoteFill: 'rgba(167,243,208,0.18)',
    rapNoteBorder: '#A7F3D0',
    accidentalColor: '#FDE68A',
    tieColor: '#FBCFE8',
    lyricTextColor: '#FDF2F8',
    rubyTextColor: '#FBCFE8',
    lyricPillBackground: 'rgba(26,22,34,0.82)',
    scanlineColor: '#86EFAC',
    pitchAccurateColor: '#4ADE80',
    pitchHighColor: '#FB7185',
    pitchLowColor: '#7DD3FC',
  },
  summer: {
    id: 'summer',
    label: '夏海',
    outerBackground: '#092328',
    panelBackground: '#0D2D33',
    cardBackground: '#123940',
    borderColor: '#1F525C',
    accentColor: '#38BDF8',
    textPrimary: '#ECFEFF',
    textMuted: '#8EC5CE',
    activeRowBackground: '#0D2E35',
    inactiveRowBackground: '#071B1F',
    spaceTrackBackground: '#0F343C',
    lineTrackBackground: '#071D22',
    tonicHighlightBackground: '#1D5E4A',
    staffLineColor: '#4E929E',
    barlineColor: '#4E9AA8',
    beatLineColor: '#17464F',
    keySigColumnBackground: '#0A252B',
    keySigSymbolColor: '#CFFAFE',
    noteFill: '#38BDF8',
    noteBorder: '#E0F2FE',
    rapNoteFill: 'rgba(153,246,228,0.18)',
    rapNoteBorder: '#99F6E4',
    accidentalColor: '#FDE047',
    tieColor: '#7DD3FC',
    lyricTextColor: '#ECFEFF',
    rubyTextColor: '#A5F3FC',
    lyricPillBackground: 'rgba(9,35,40,0.82)',
    scanlineColor: '#FCD34D',
    pitchAccurateColor: '#34D399',
    pitchHighColor: '#FB923C',
    pitchLowColor: '#60A5FA',
  },
  autumn: {
    id: 'autumn',
    label: '秋楓',
    outerBackground: '#1C1410',
    panelBackground: '#241A15',
    cardBackground: '#2E211A',
    borderColor: '#493429',
    accentColor: '#F59E0B',
    textPrimary: '#FEF3C7',
    textMuted: '#C9AD8C',
    activeRowBackground: '#251B15',
    inactiveRowBackground: '#16100C',
    spaceTrackBackground: '#291E17',
    lineTrackBackground: '#17100C',
    tonicHighlightBackground: '#7C2D12',
    staffLineColor: '#8C6753',
    barlineColor: '#936A52',
    beatLineColor: '#3B2B21',
    keySigColumnBackground: '#1D1511',
    keySigSymbolColor: '#FDE68A',
    noteFill: '#F59E0B',
    noteBorder: '#FEF3C7',
    rapNoteFill: 'rgba(214,211,209,0.20)',
    rapNoteBorder: '#D6D3D1',
    accidentalColor: '#FCA5A5',
    tieColor: '#FCD34D',
    lyricTextColor: '#FEF3C7',
    rubyTextColor: '#FDE68A',
    lyricPillBackground: 'rgba(28,20,16,0.84)',
    scanlineColor: '#FBBF24',
    pitchAccurateColor: '#4ADE80',
    pitchHighColor: '#F87171',
    pitchLowColor: '#38BDF8',
  },
  winter: {
    id: 'winter',
    label: '冬雪',
    outerBackground: '#0D111A',
    panelBackground: '#121825',
    cardBackground: '#182132',
    borderColor: '#293752',
    accentColor: '#BAE6FD',
    textPrimary: '#F8FAFC',
    textMuted: '#94A3B8',
    activeRowBackground: '#131B2B',
    inactiveRowBackground: '#090D14',
    spaceTrackBackground: '#151D2E',
    lineTrackBackground: '#0A0E16',
    tonicHighlightBackground: '#1E3A5F',
    staffLineColor: '#647EA8',
    barlineColor: '#6882B0',
    beatLineColor: '#1F2B42',
    keySigColumnBackground: '#0E131E',
    keySigSymbolColor: '#E2E8F0',
    noteFill: '#BAE6FD',
    noteBorder: '#F8FAFC',
    rapNoteFill: 'rgba(203,213,225,0.20)',
    rapNoteBorder: '#CBD5E1',
    accidentalColor: '#FDE047',
    tieColor: '#E0F2FE',
    lyricTextColor: '#F8FAFC',
    rubyTextColor: '#BAE6FD',
    lyricPillBackground: 'rgba(13,17,26,0.84)',
    scanlineColor: '#38BDF8',
    pitchAccurateColor: '#34D399',
    pitchHighColor: '#FB7185',
    pitchLowColor: '#60A5FA',
  },
  rainbow: {
    id: 'rainbow',
    label: '彩虹',
    outerBackground: '#14151C',
    panelBackground: '#1A1B24',
    cardBackground: '#222430',
    borderColor: '#36394D',
    accentColor: '#A78BFA',
    textPrimary: '#F8FAFC',
    textMuted: '#A1A7BD',
    activeRowBackground: '#191B25',
    inactiveRowBackground: '#101118',
    spaceTrackBackground: '#1C1E28',
    lineTrackBackground: '#101118',
    tonicHighlightBackground: '#312E4A',
    staffLineColor: '#6E7499',
    barlineColor: '#71779C',
    beatLineColor: '#292C3B',
    keySigColumnBackground: '#151720',
    keySigSymbolColor: '#E2E8F0',
    noteFill: '#A78BFA',
    noteBorder: '#F8FAFC',
    rapNoteFill: 'rgba(148,163,184,0.24)',
    rapNoteBorder: '#CBD5E1',
    accidentalColor: '#FEF08A',
    tieColor: '#E2E8F0',
    lyricTextColor: '#F8FAFC',
    rubyTextColor: '#DDD6FE',
    lyricPillBackground: 'rgba(20,21,28,0.84)',
    scanlineColor: '#FBBF24',
    pitchAccurateColor: '#4ADE80',
    pitchHighColor: '#FB7185',
    pitchLowColor: '#60A5FA',
    isRainbowNotes: true,
  },
};

export const THEME_LIST: ThemePalette[] = [
  THEME_PALETTES.midnight,
  THEME_PALETTES.spring,
  THEME_PALETTES.summer,
  THEME_PALETTES.autumn,
  THEME_PALETTES.winter,
  THEME_PALETTES.rainbow,
];
