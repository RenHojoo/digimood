import { createContext, useContext, useState, useEffect, useLayoutEffect, useRef, useCallback } from 'react';
import { DEFAULT_SETTINGS, MOOD_COLORS } from './types';
import { detectFonts } from './fonts';
import type { MoodColor, MoodEntry, Settings } from './types';
import { computeGradientStops, hexToRgba, computeShade, isHexColor } from './utils';

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

// Overlays stored data on the defaults: keys missing from storage get their
// default, and keys the app no longer knows about are dropped.
const mergeDefaults = <T extends object>(defaults: T, stored: unknown): T => {
  if (!isPlainObject(stored)) return defaults;
  const out = { ...defaults } as Record<string, unknown>;
  for (const [key, value] of Object.entries(stored)) {
    if (value === undefined || !(key in out)) continue;
    const base = out[key];
    out[key] = isPlainObject(base) && isPlainObject(value) ? mergeDefaults(base, value) : value;
  }
  return out as T;
};

export const parseSettings = (stored: unknown): Settings => {
  const settings = mergeDefaults(DEFAULT_SETTINGS, stored);
  // A corrupt stored color must fall back to its default, never render black
  // (invalid hex parses to #000000 downstream).
  const clean = (c: string, fallback: string) => (isHexColor(c) ? c : fallback);
  settings.customColors = {
    ...settings.customColors,
    base: clean(settings.customColors.base, DEFAULT_SETTINGS.customColors.base),
    accent: clean(settings.customColors.accent, DEFAULT_SETTINGS.customColors.accent),
    text: clean(settings.customColors.text, DEFAULT_SETTINGS.customColors.text),
    moods: Object.fromEntries(
      Object.entries(settings.customColors.moods).map(([k, v]) => [k, clean(v, DEFAULT_SETTINGS.customColors.moods[k as MoodColor])]),
    ) as Settings['customColors']['moods'],
  };
  if (settings.backgroundColor !== undefined && !isHexColor(settings.backgroundColor)) settings.backgroundColor = undefined;
  return settings;
};

export const parseEntries = (stored: unknown, onSkipped?: (count: number) => void): MoodEntry[] => {
  if (!Array.isArray(stored)) return [];
  const entries: MoodEntry[] = [];
  let skipped = 0;
  for (const e of stored) {
    if (typeof e !== 'object' || e === null) { skipped++; continue; }
    const { date, mood, diary } = e as Record<string, unknown>;
    const moodColor = MOOD_COLORS.find(c => c === mood);
    if (typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) && typeof diary === 'string' && moodColor) {
      entries.push({ date, mood: moodColor, diary });
    } else skipped++;
  }
  if (skipped) onSkipped?.(skipped);
  return entries;
};

// useState mirrored into localStorage, written synchronously on every change so
// nothing is lost if the app is closed right after. `load` turns the parsed
// JSON (or undefined when nothing is stored) into a valid value.
export function usePersistentStorage<T>(
  key: string,
  load: (stored: unknown) => T,
  onWriteError?: () => void,
): [T, (value: T | ((prev: T) => T)) => void] {
  const [value, setValueState] = useState<T>(() => {
    try {
      const item = localStorage.getItem(key);
      return load(item === null ? undefined : JSON.parse(item));
    } catch {
      return load(undefined);
    }
  });

  const valueRef = useRef(value);
  const onWriteErrorRef = useRef(onWriteError);
  onWriteErrorRef.current = onWriteError;

  const setValue = useCallback((next: T | ((prev: T) => T)) => {
    const resolved = typeof next === 'function' ? (next as (p: T) => T)(valueRef.current) : next;
    valueRef.current = resolved;
    setValueState(resolved);
    try {
      localStorage.setItem(key, JSON.stringify(resolved));
    } catch {
      onWriteErrorRef.current?.();
    }
  }, [key]);

  return [value, setValue];
}

// Pushes theme colors, fonts and the background onto CSS custom properties.
// Runs before paint so a change never shows one frame of the old theme.
export function useApplyTheme(settings: Settings) {
  const { customColors, baseOpacity, fontFamily, fontScale, backgroundColor, backgroundImage } = settings;
  useLayoutEffect(() => {
    const root = document.documentElement;
    const { base, accent, text } = customColors;
    const font = detectFonts().find(f => f.name === fontFamily) ?? detectFonts()[0];

    root.style.setProperty('--c-base', base);
    root.style.setProperty('--c-base-dark', computeShade(base, -0.35));
    root.style.setProperty('--c-base-light', computeShade(base, 0.25));
    root.style.setProperty('--c-base-adj', hexToRgba(base, baseOpacity));
    root.style.setProperty('--c-accent', accent);
    root.style.setProperty('--c-text', text);
    root.style.setProperty('--app-font', font.css);
    root.style.setProperty('--app-font-scale', String(fontScale));
    // Keeps the browser / status-bar color in sync; index.html only sets it at boot.
    document.getElementById('theme-color-meta')?.setAttribute('content', base);

    const gradient = computeGradientStops(backgroundColor && !backgroundImage ? backgroundColor : base);
    root.style.setProperty('--g-from', gradient.from);
    root.style.setProperty('--g-via', gradient.via);
    root.style.setProperty('--g-to', gradient.to);

    const bodyStyle = document.body.style;
    const bg = backgroundImage
      ? { 'background-image': `url(${backgroundImage})`, 'background-size': 'cover', 'background-position': 'center', 'background-attachment': 'fixed', 'background-color': backgroundColor || base }
      : { 'background-image': null, 'background-size': null, 'background-position': null, 'background-attachment': null, 'background-color': null };
    for (const [prop, val] of Object.entries(bg)) {
      if (val) bodyStyle.setProperty(prop, val, 'important');
      else bodyStyle.removeProperty(prop);
    }
  }, [customColors, baseOpacity, fontFamily, fontScale, backgroundColor, backgroundImage]);
}

// Toast message that hides itself after 3 seconds.
export function useStatusMessage() {
  const [statusMessage, setStatusMessage] = useState<{ text: string; type: 'success' | 'error' } | null>(null);
  const timeoutRef = useRef<ReturnType<typeof setTimeout>>();

  const showMessage = useCallback((message: string, type: 'success' | 'error' = 'success') => {
    clearTimeout(timeoutRef.current);
    setStatusMessage({ text: message, type });
    timeoutRef.current = setTimeout(() => setStatusMessage(null), 3000);
  }, []);

  useEffect(() => () => clearTimeout(timeoutRef.current), []);
  return { statusMessage, showMessage };
}

// --- Settings context ---

interface SettingsContextValue {
  settings: Settings;
  updateSettings: (updates: Partial<Settings>) => void;
}

export const SettingsContext = createContext<SettingsContextValue>({ settings: DEFAULT_SETTINGS, updateSettings: () => {} });

export const useSettings = () => useContext(SettingsContext).settings;
export const useUpdateSettings = () => useContext(SettingsContext).updateSettings;
