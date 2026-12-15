export interface MoodEntry {
  date: string; // YYYY-MM-DD
  mood: MoodColor;
  diary: string; // sanitized HTML, see rich-text.ts
}

export const MOOD_COLORS = ['grey', 'red', 'orange', 'yellow', 'green', 'blue', 'purple'] as const;
export type MoodColor = (typeof MOOD_COLORS)[number];

export const MOOD_SHAPES = ['orb', 'petal', 'strawberry'] as const;
export type MoodShapeName = (typeof MOOD_SHAPES)[number];

export type CalendarView = 'month' | 'year' | 'day';
export const VIEW_ORDER: readonly CalendarView[] = ['day', 'month', 'year'];

// The font-size setting is stored as a scale relative to the 14px base.
export const FONT_PX = { base: 14, min: 12, max: 20 } as const;

export interface Settings {
  customColors: {
    base: string;
    accent: string;
    text: string;
    moods: Record<MoodColor, string>;
  };
  customLabels: Record<MoodColor, string>;
  backgroundImage?: string;
  backgroundColor?: string;
  isLightMode: boolean;
  moonPhaseBrightness: number;
  savedMoonPhaseBrightness: number;
  moodShape: MoodShapeName;
  fontFamily: string;
  fontScale: number;
  baseOpacity: number;
  dayViewPreviewLines: number;
}

export const DEFAULT_SETTINGS: Settings = {
  customColors: {
    base: '#1e1e1e',
    accent: '#d66a8c',
    text: '#bababa',
    moods: {
      grey: '#3d3d3d',
      red: '#a63939',
      orange: '#c25e28',
      yellow: '#a98d00',
      green: '#5b7d2a',
      blue: '#2b748d',
      purple: '#764398',
    },
  },
  customLabels: {
    grey: 'No Mood', red: 'Terrible', orange: 'Bad', yellow: 'Okay', green: 'Good', blue: 'Great', purple: 'Amazing',
  },
  isLightMode: false,
  moonPhaseBrightness: 0,
  savedMoonPhaseBrightness: 0.15,
  moodShape: 'orb',
  fontFamily: 'System',
  fontScale: 15 / FONT_PX.base,
  baseOpacity: 1,
  dayViewPreviewLines: 6,
};

// What the settings color editor can be opened on.
type PaletteKey = 'base' | 'accent' | 'text' | 'background';
export type ColorKey = PaletteKey | MoodColor;

export const isMoodKey = (key: ColorKey): key is MoodColor =>
  (MOOD_COLORS as readonly string[]).includes(key);
