import { Capacitor, registerPlugin } from '@capacitor/core';
import type { MoodEntry, MoodColor } from './types';
import { MOOD_COLORS } from './types';
import { parseDate, formatDate, formatDisplayDate, isValidCalendarDate } from './utils';
import { normalizeDiary, serializeColorTags, fold, searchTerms, diarySearchText } from './rich-text';

export type Notify = (message: string, type?: 'success' | 'error') => void;

// --- Entry helpers ---

// An entry is worth keeping only if something was filled in: a chosen mood or
// any diary text. Grey + empty means "delete me".
export const hasContent = (e: MoodEntry): boolean => e.mood !== 'grey' || e.diary.trim().length > 0;

// Dates are zero-padded YYYY-MM-DD, so plain string order is chronological.
export const sortEntriesByDate = (entries: MoodEntry[], asc = true): MoodEntry[] =>
  [...entries].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0) * (asc ? 1 : -1));

export const indexEntriesByDate = (entries: MoodEntry[]): Map<string, MoodEntry> =>
  new Map(entries.map(e => [e.date, e]));

export const filterEntriesBySearch = (entries: MoodEntry[], query: string, labels: Record<MoodColor, string>): MoodEntry[] => {
  if (!query.trim()) return entries;
  const terms = searchTerms(query);
  return entries.filter(e => {
    const haystacks = [fold(diarySearchText(e.diary)), fold(formatDisplayDate(parseDate(e.date))), fold(labels[e.mood])];
    const matches = (t: string) => haystacks.some(h => h.includes(t));
    return terms.every(matches);
  });
};

// Imported entries replace existing ones with the same date; later duplicates
// within the import win.
export const mergeImportedEntries = (existing: MoodEntry[], imported: MoodEntry[]): MoodEntry[] => {
  const byDate = indexEntriesByDate(existing);
  for (const e of imported) byDate.set(e.date, e);
  return [...byDate.values()];
};

// --- Background image ---

// Photos are downscaled to fit within maxW x maxH and re-encoded as JPEG,
// keeping the data URL small enough for localStorage. Transparent PNGs are
// re-encoded as PNG (the canvas keeps the alpha channel) at the smaller size;
// animated GIFs cannot be re-encoded without freezing them, so they are stored
// as-is and the size cap is the only guardrail.
// localStorage holds roughly 5 MB total; a bigger image fits the settings
// preview but then fails to persist and silently reverts on the next launch.
const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const checkSize = (dataUrl: string): string => {
  if (dataUrl.length > MAX_IMAGE_BYTES) throw new Error('The image is too large to save');
  return dataUrl;
};

export const compressImage = async (file: File, maxW = 1920, maxH = 1080, quality = 0.85): Promise<string> => {
  if (file.type === 'image/gif') {
    if (file.size > 2 * 1024 * 1024) throw new Error('GIF images must be under 2 MB');
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(checkSize(reader.result as string));
      reader.onerror = () => reject(new Error('Could not read the image'));
      reader.readAsDataURL(file);
    });
  }
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxW / bitmap.width, maxH / bitmap.height);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas not available');
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  // PNG keeps transparency; opaque images go to JPEG which is far smaller.
  if (file.type === 'image/png') return checkSize(canvas.toDataURL('image/png'));
  return checkSize(canvas.toDataURL('image/jpeg', quality));
};

// --- Backup format ---

const EMOJI_TO_MOOD: Record<string, MoodColor> = {
  '⚪': 'grey', '🔴': 'red', '🟠': 'orange', '🟡': 'yellow', '🟢': 'green', '🔵': 'blue', '🟣': 'purple',
};
const MOOD_TO_EMOJI = Object.fromEntries(Object.entries(EMOJI_TO_MOOD).map(([emoji, mood]) => [mood, emoji])) as Record<MoodColor, string>;

const requireEntries = (entries: MoodEntry[]): MoodEntry[] => {
  const valid = entries.filter(hasContent);
  if (!valid.length) throw new Error('No valid entries found in the file. Please check the format.');
  return valid;
};

const exportEntriesJson = (entries: MoodEntry[]): string =>
  JSON.stringify(
    sortEntriesByDate(entries, false).map(e => ({
      date: e.date,
      mood: MOOD_TO_EMOJI[e.mood],
      entry: serializeColorTags(normalizeDiary(e.diary)),
    })),
    null,
    2,
  );

const importEntriesJson = (content: string): MoodEntry[] => {
  let parsed: unknown;
  try { parsed = JSON.parse(content); } catch { throw new Error('Not a valid backup file: the content is not valid JSON.'); }
  const raw = Array.isArray(parsed) ? parsed : (parsed as { entries?: unknown } | null)?.entries;
  if (!Array.isArray(raw)) throw new Error('No entries found in the file: expected a JSON array or an object with an "entries" array.');

  const entries: MoodEntry[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const { date, mood, entry } = item as Record<string, unknown>;
    if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const [y, m, d] = date.split('-').map(Number);
    if (!isValidCalendarDate(y, m - 1, d)) continue;
    const moodColor = typeof mood === 'string' ? EMOJI_TO_MOOD[mood] ?? MOOD_COLORS.find(c => c === mood) : undefined;
    if (!moodColor) continue;
    entries.push({ date, mood: moodColor, diary: normalizeDiary(typeof entry === 'string' ? entry : '') });
  }
  return requireEntries(entries);
};

// Legacy plain-text backups: a header line "🔴 JANUARY 5 2024, MONDAY"
// followed by the diary text up to the next header.
const TXT_HEADER = /^([⚪🔴🟠🟡🟢🔵🟣])\s+(\p{L}+)\s+(\d+)\s+(\d{4}),\s+\p{L}+$/u;
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const monthIndex = (name: string): number => {
  const up = name.toUpperCase();
  return MONTH_NAMES.findIndex((english, i) =>
    english.toUpperCase() === up || new Date(2024, i, 1).toLocaleDateString(undefined, { month: 'long' }).toUpperCase() === up);
};

const importEntries = (content: string): MoodEntry[] => {
  const entries: MoodEntry[] = [];
  let current: { header: RegExpMatchArray; lines: string[] } | null = null;

  const finish = () => {
    if (!current) return;
    const [, emoji, monthName, day, year] = current.header;
    const month = monthIndex(monthName);
    if (month === -1 || !isValidCalendarDate(+year, month, +day)) return;
    entries.push({
      date: formatDate(new Date(+year, month, +day)),
      mood: EMOJI_TO_MOOD[emoji],
      diary: normalizeDiary(current.lines.join('\n').trim()),
    });
  };

  for (const line of content.split('\n').map(l => l.trim())) {
    const header = line.match(TXT_HEADER);
    if (header) {
      finish();
      current = { header, lines: [] };
    } else {
      current?.lines.push(line);
    }
  }
  finish();
  return requireEntries(entries);
};

export const readBackupFile = async (file: File): Promise<MoodEntry[]> => {
  const name = file.name.toLowerCase();
  if (!name.endsWith('.json') && !name.endsWith('.txt')) throw new Error('Please select a .json or .txt backup file.');
  const text = await file.text();
  if (!text.trim()) throw new Error('File is empty or contains no valid data.');
  return name.endsWith('.json') ? importEntriesJson(text) : importEntries(text);
};

// --- Export / share ---

interface FileExportPlugin {
  export(options: { content: string; filename: string }): Promise<void>;
  share(options: { content: string; filename: string; title: string }): Promise<void>;
}

// Native only (see FileExportPlugin.java); the web build uses download/Web Share.
const FileExport = registerPlugin<FileExportPlugin>('FileExport');

const isCancellation = (error: unknown): boolean =>
  error instanceof Error && /cancel|dismiss|abort/i.test(`${error.name} ${error.message}`);

const prepareBackup = (entries: MoodEntry[], notify: Notify, verb: string) => {
  const valid = entries.filter(hasContent);
  if (!valid.length) {
    notify(`No entries to ${verb}.`, 'error');
    return null;
  }
  const t = new Date();
  return { count: valid.length, content: exportEntriesJson(valid), filename: `digimood-${formatDate(t)}.json` };
};

const downloadBlob = (content: string, filename: string): void => {
  const url = URL.createObjectURL(new Blob([content], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

export const exportData = async (entries: MoodEntry[], notify: Notify): Promise<void> => {
  const backup = prepareBackup(entries, notify, 'export');
  if (!backup) return;
  const { count, content, filename } = backup;

  if (!Capacitor.isNativePlatform()) {
    downloadBlob(content, filename);
    notify(`Exported ${count} entries.`);
    return;
  }
  try {
    await FileExport.export({ content, filename });
    notify(`Exported ${count} entries.`);
  } catch (error) {
    if (!isCancellation(error)) notify('Export failed. Please try again.', 'error');
  }
};

export const shareData = async (entries: MoodEntry[], notify: Notify): Promise<void> => {
  const backup = prepareBackup(entries, notify, 'share');
  if (!backup) return;
  const { count, content, filename } = backup;

  try {
    if (Capacitor.isNativePlatform()) {
      await FileExport.share({ content, filename, title: 'Share export...' });
      notify(`Shared ${count} entries.`);
      return;
    }
    const file = new File([content], filename, { type: 'application/json' });
    if (!navigator.share || (navigator.canShare && !navigator.canShare({ files: [file] }))) {
      notify('Sharing is not supported in this browser. Use Export instead.', 'error');
      return;
    }
    await navigator.share({ files: [file], title: 'DigiMood export' });
  } catch (error) {
    if (!isCancellation(error)) notify('Share failed. Please try again.', 'error');
  }
};
