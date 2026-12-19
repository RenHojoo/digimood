import { useSyncExternalStore } from 'react';
import { DEFAULT_SETTINGS, FONT_PX, MOOD_COLORS, MOOD_SHAPES, type MoodEntry, type Settings } from './types';
import { computeGradientStops, computeShade, hexToRgba, isHexColor } from './utils';
import { fontCss } from './fonts';

// The single source of truth for entries and settings. Components subscribe to
// exactly the slice they render (useStore(selector)), so moving a slider
// re-renders the slider, not every mood shape and diary card in the app.
// Theme colors reach the page as CSS variables, applied here, outside React.

interface State { entries: MoodEntry[]; settings: Settings }

const ENTRIES_KEY = 'mood-entries';
const SETTINGS_KEY = 'mood-settings';
// The background image is a large data URL; it lives under its own key so
// ordinary settings changes never rewrite it.
const BACKGROUND_KEY = 'mood-background-image';
// Untouched copy of an entries blob that was not valid JSON (see below).
const RECOVERY_KEY = 'mood-entries-unreadable';
const SETTINGS_WRITE_DELAY_MS = 250;

// --- Parsing (storage is untrusted: every field is validated) ---

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const hex = (v: unknown, fallback: string): string => (typeof v === 'string' && isHexColor(v) ? v : fallback);
const num = (v: unknown, fallback: number, min: number, max: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;
const isImageUrl = (v: unknown): v is string => typeof v === 'string' && v.startsWith('data:image/');

const parseSettings = (raw: unknown): Settings => {
  const d = DEFAULT_SETTINGS;
  const s = isObject(raw) ? raw : {};
  const colors = isObject(s.customColors) ? s.customColors : {};
  const moods = isObject(colors.moods) ? colors.moods : {};
  const labels = isObject(s.customLabels) ? s.customLabels : {};
  const entriesOf = <T,>(pick: (mood: (typeof MOOD_COLORS)[number]) => T) =>
    Object.fromEntries(MOOD_COLORS.map(m => [m, pick(m)])) as Record<(typeof MOOD_COLORS)[number], T>;

  return {
    customColors: {
      base: hex(colors.base, d.customColors.base),
      accent: hex(colors.accent, d.customColors.accent),
      text: hex(colors.text, d.customColors.text),
      moods: entriesOf(m => hex(moods[m], d.customColors.moods[m])),
    },
    customLabels: entriesOf(m => (typeof labels[m] === 'string' && labels[m].trim() ? labels[m] : d.customLabels[m])),
    backgroundColor: typeof s.backgroundColor === 'string' && isHexColor(s.backgroundColor) ? s.backgroundColor : undefined,
    isLightMode: s.isLightMode === true,
    moonPhaseBrightness: num(s.moonPhaseBrightness, d.moonPhaseBrightness, -2, 2),
    savedMoonPhaseBrightness: num(s.savedMoonPhaseBrightness, d.savedMoonPhaseBrightness, -2, 2),
    moodShape: MOOD_SHAPES.find(shape => shape === s.moodShape) ?? d.moodShape,
    fontFamily: typeof s.fontFamily === 'string' ? s.fontFamily : d.fontFamily,
    fontScale: num(s.fontScale, d.fontScale, FONT_PX.min / FONT_PX.base, FONT_PX.max / FONT_PX.base),
    baseOpacity: num(s.baseOpacity, d.baseOpacity, 0, 1),
    dayViewPreviewLines: Math.round(num(s.dayViewPreviewLines, d.dayViewPreviewLines, 1, 20)),
  };
};

// Rows that are not a valid entry are counted as damaged. A grey mood with no
// text is a deliberately empty day ("delete me") and is dropped silently.
const parseEntries = (stored: unknown): { entries: MoodEntry[]; skipped: number; unreadable: unknown[] } => {
  const entries: MoodEntry[] = [];
  const unreadable: unknown[] = [];
  let skipped = 0;
  if (!Array.isArray(stored)) return { entries, skipped, unreadable };
  for (const row of stored) {
    const { date, mood, diary } = (isObject(row) ? row : {}) as Record<string, unknown>;
    const moodColor = MOOD_COLORS.find(c => c === mood);
    if (typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) && typeof diary === 'string' && moodColor) {
      const entry = { date, mood: moodColor, diary };
      if (hasContent(entry)) entries.push(entry);
    } else { skipped++; unreadable.push(row); }
  }
  return { entries, skipped, unreadable };
};

// An entry is worth keeping only if something was filled in: a chosen mood or
// any diary text.
export const hasContent = (e: MoodEntry): boolean => e.mood !== 'grey' || e.diary.trim().length > 0;

const readRaw = (key: string): string | null => {
  try { return localStorage.getItem(key); } catch { return null; }
};

const parseJson = (raw: string | null): { value: unknown; ok: boolean } => {
  if (raw === null) return { value: undefined, ok: true };
  try { return { value: JSON.parse(raw), ok: true }; } catch { return { value: undefined, ok: false }; }
};

// --- State ---

const rawEntries = readRaw(ENTRIES_KEY);
const parsedEntries = parseJson(rawEntries);
const loadedEntries = parseEntries(parsedEntries.value);
const rawSettings = parseJson(readRaw(SETTINGS_KEY)).value;

// Rows the app cannot read stay in storage exactly as they were: every save
// writes them back after the entries (see updateEntries). Only a blob that is
// not even valid JSON cannot be merged that way, so its untouched original is
// kept aside before any save can replace it (the first such copy is kept).
const unreadableRows = loadedEntries.unreadable;
if (rawEntries !== null && !parsedEntries.ok && readRaw(RECOVERY_KEY) === null) {
  try { localStorage.setItem(RECOVERY_KEY, rawEntries); } catch { /* storage is full: nothing more can be done */ }
}
const storedBackground = (() => {
  try {
    const item = localStorage.getItem(BACKGROUND_KEY);
    return isImageUrl(item) ? item : undefined;
  } catch {
    return undefined;
  }
})();
// Older versions kept the image inside the settings JSON.
const legacyBackground = isObject(rawSettings) && isImageUrl(rawSettings.backgroundImage) ? rawSettings.backgroundImage : undefined;

let state: State = {
  entries: loadedEntries.entries,
  settings: { ...parseSettings(rawSettings), backgroundImage: storedBackground ?? legacyBackground },
};

/** How many damaged rows were skipped at startup (reported once by the UI). */
export const loadReport = { skipped: loadedEntries.skipped };

const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const emit = () => listeners.forEach(l => l());

export const getState = (): State => state;
export const useStore = <T,>(select: (s: State) => T): T => useSyncExternalStore(subscribe, () => select(state));

// --- Persistence ---

let onStorageError: (() => void) | null = null;
export const setStorageErrorHandler = (handler: (() => void) | null) => { onStorageError = handler; };

// Returns whether the value reached storage; failures are announced here, so
// callers only need the result to avoid reporting success on top of them.
const write = (key: string, value: string | undefined): boolean => {
  try {
    if (value === undefined) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
    return true;
  } catch {
    onStorageError?.();
    return false;
  }
};

let settingsTimer: ReturnType<typeof setTimeout> | undefined;
// What the background key holds right now. A background found only in the old
// settings JSON (legacyBackground) differs from it, so the next flush moves it
// to its own key instead of dropping it with the rewritten settings.
let writtenBackground = storedBackground;

const flushSettings = () => {
  if (settingsTimer === undefined) return;
  clearTimeout(settingsTimer);
  settingsTimer = undefined;
  const { backgroundImage, ...rest } = state.settings;
  write(SETTINGS_KEY, JSON.stringify(rest));
  if (backgroundImage !== writtenBackground && write(BACKGROUND_KEY, backgroundImage)) writtenBackground = backgroundImage;
};

// Settings change at slider speed, so their writes are batched; they are
// flushed whenever the page is hidden or closed so nothing is lost.
addEventListener('pagehide', flushSettings);
addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushSettings(); });

// --- Actions ---

export const updateSettings = (patch: Partial<Settings>) => {
  state = { ...state, settings: { ...state.settings, ...patch } };
  applyTheme(state.settings);
  settingsTimer ??= setTimeout(flushSettings, SETTINGS_WRITE_DELAY_MS);
  emit();
};

// Returns false only when the change could not be written to storage (it is
// still applied in memory, so nothing the user typed disappears from the screen).
export const updateEntries = (update: (prev: MoodEntry[]) => MoodEntry[]): boolean => {
  const next = update(state.entries);
  if (next === state.entries) return true;
  state = { ...state, entries: next };
  const saved = write(ENTRIES_KEY, JSON.stringify([...next, ...unreadableRows]));
  emit();
  return saved;
};

// Saving an entry with no content deletes it.
export const saveEntry = (entry: MoodEntry): boolean => updateEntries(prev => {
  const existing = prev.find(e => e.date === entry.date);
  if (!hasContent(entry)) return existing ? prev.filter(e => e !== existing) : prev;
  if (existing?.mood === entry.mood && existing.diary === entry.diary) return prev;
  return [...prev.filter(e => e !== existing), entry];
});

// --- Theme: settings -> CSS variables, applied outside React ---

let appliedBackground: string | undefined;

function applyTheme(settings: Settings) {
  const root = document.documentElement;
  const { customColors, baseOpacity, fontFamily, fontScale, backgroundColor, backgroundImage } = settings;
  const { base, accent, text, moods } = customColors;
  const set = (name: string, value: string) => root.style.setProperty(name, value);

  set('--c-base', base);
  set('--c-base-dark', computeShade(base, -0.35));
  set('--c-base-light', computeShade(base, 0.25));
  set('--c-base-adj', hexToRgba(base, baseOpacity));
  set('--c-accent', accent);
  set('--c-text', text);
  for (const mood of MOOD_COLORS) set(`--mood-${mood}`, moods[mood]);
  set('--app-font', fontCss(fontFamily));
  set('--app-font-scale', String(fontScale));
  document.getElementById('theme-color-meta')?.setAttribute('content', base);

  const gradient = computeGradientStops(backgroundColor && !backgroundImage ? backgroundColor : base);
  set('--g-from', gradient.from);
  set('--g-via', gradient.via);
  set('--g-to', gradient.to);

  // The background image can be megabytes of data URL: only touch the body
  // when it (or its fallback color) actually changed.
  const backgroundKey = backgroundImage ? `${backgroundColor || base}|${backgroundImage}` : undefined;
  if (backgroundKey !== appliedBackground) {
    appliedBackground = backgroundKey;
    const style = document.body.style;
    if (backgroundImage) {
      style.setProperty('background-image', `url("${backgroundImage}")`, 'important');
      style.setProperty('background-size', 'cover', 'important');
      style.setProperty('background-position', 'center', 'important');
      style.setProperty('background-attachment', 'fixed', 'important');
      style.setProperty('background-color', backgroundColor || base, 'important');
    } else {
      for (const prop of ['background-image', 'background-size', 'background-position', 'background-attachment', 'background-color']) {
        style.removeProperty(prop);
      }
    }
  }
}

applyTheme(state.settings);
