import { Capacitor, registerPlugin } from '@capacitor/core';
import type { MoodEntry, MoodColor } from './types';
import { MOOD_COLORS } from './types';
import { parseDate, formatDate, formatDisplayDate, getMonthName, isValidCalendarDate } from './utils';
import { normalizeDiary, serializeColorTags, fold, searchTerms, diaryPlainText } from './rich-text';
import { hasContent } from './store';

export type Notify = (message: string, type?: 'success' | 'error') => void;

// --- Entry helpers ---

// Dates are zero-padded YYYY-MM-DD, so plain string order is chronological.
export const sortEntriesByDate = (entries: MoodEntry[], asc = true): MoodEntry[] =>
  [...entries].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0) * (asc ? 1 : -1));

export const indexEntriesByDate = (entries: MoodEntry[]): Map<string, MoodEntry> =>
  new Map(entries.map(e => [e.date, e]));

// The folded diary and date text each entry is matched against. Built once per
// entry (entries are immutable, so edits produce a fresh object and a fresh
// index); every later keystroke is plain string search.
const searchIndex = new WeakMap<MoodEntry, { diary: string; flatDiary: string; date: string }>();
const indexOf = (e: MoodEntry) => {
  let hit = searchIndex.get(e);
  if (!hit) {
    const diary = fold(diaryPlainText(e.diary));
    // Line breaks count as the space a typed phrase has between its words.
    hit = { diary, flatDiary: diary.replace(/\s+/g, ' '), date: fold(formatDisplayDate(parseDate(e.date))) };
    searchIndex.set(e, hit);
  }
  return hit;
};

// Entries matching every search word, with those that contain the whole query
// as typed (words together, in order) ahead of those that only have the words
// somewhere. Each group keeps the order the entries came in.
export const filterEntriesBySearch = (entries: MoodEntry[], query: string, labels: Record<MoodColor, string>): MoodEntry[] => {
  if (!query.trim()) return entries;
  const terms = searchTerms(query);
  const phrase = terms.join(' ');
  const foldedLabels = Object.fromEntries(Object.entries(labels).map(([mood, label]) => [mood, fold(label)]));
  const phraseMatches: MoodEntry[] = [];
  const wordMatches: MoodEntry[] = [];
  for (const e of entries) {
    const { diary, flatDiary, date } = indexOf(e);
    const label = foldedLabels[e.mood];
    if (!terms.every(t => diary.includes(t) || date.includes(t) || label.includes(t))) continue;
    const whole = terms.length > 1 && (flatDiary.includes(phrase) || date.includes(phrase) || label.includes(phrase));
    (whole ? phraseMatches : wordMatches).push(e);
  }
  return phraseMatches.length ? [...phraseMatches, ...wordMatches] : wordMatches;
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
const TOO_LARGE = 'The image is too large to save';

const checkSize = (dataUrl: string): string => {
  if (dataUrl.length > MAX_IMAGE_BYTES) throw new Error(TOO_LARGE);
  return dataUrl;
};

const readAsDataUrl = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(new Error('Could not read the image'));
    reader.readAsDataURL(file);
  });

export const compressImage = async (file: File, maxW = 1920, maxH = 1080, quality = 0.85): Promise<string> => {
  if (file.type === 'image/gif') {
    // The data URL is a third larger than the file: refuse before reading a huge one.
    if (file.size * 4 / 3 > MAX_IMAGE_BYTES) throw new Error(TOO_LARGE);
    return checkSize(await readAsDataUrl(file));
  }
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, maxW / bitmap.width, maxH / bitmap.height);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas not available');
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    // PNG keeps transparency; opaque images go to JPEG which is far smaller.
    return checkSize(file.type === 'image/png' ? canvas.toDataURL('image/png') : canvas.toDataURL('image/jpeg', quality));
  } finally {
    bitmap.close();
  }
};

// --- Backup format ---

const EMOJI_TO_MOOD: Record<string, MoodColor> = {
  '⚪': 'grey', '🔴': 'red', '🟠': 'orange', '🟡': 'yellow', '🟢': 'green', '🔵': 'blue', '🟣': 'purple',
};
const MOOD_TO_EMOJI = Object.fromEntries(Object.entries(EMOJI_TO_MOOD).map(([emoji, mood]) => [mood, emoji])) as Record<MoodColor, string>;

// What an import found. `skipped` counts rows that were not valid entries; a
// grey mood with no text is a deliberately empty day and is dropped without
// being counted.
export interface ImportResult { entries: MoodEntry[]; skipped: number }

const requireEntries = (entries: MoodEntry[], skipped: number): ImportResult => {
  const valid = entries.filter(hasContent);
  if (!valid.length) throw new Error('No valid entries found in the file. Please check the format.');
  return { entries: valid, skipped };
};

// Serializing parses every diary, so a long journal is worked through in
// slices that hand control back to the browser: the UI keeps painting and the
// app never looks hung.
const SLICE_MS = 30;
const exportEntriesJson = async (entries: MoodEntry[]): Promise<string> => {
  const rows: { date: string; mood: string; entry: string }[] = [];
  let sliceStart = performance.now();
  for (const e of sortEntriesByDate(entries, false)) {
    rows.push({ date: e.date, mood: MOOD_TO_EMOJI[e.mood], entry: serializeColorTags(normalizeDiary(e.diary)) });
    if (performance.now() - sliceStart > SLICE_MS) {
      await new Promise(resolve => setTimeout(resolve));
      sliceStart = performance.now();
    }
  }
  return JSON.stringify(rows, null, 2);
};

const parseJsonRow = (item: unknown): MoodEntry | null => {
  if (!item || typeof item !== 'object') return null;
  const { date, mood, entry } = item as Record<string, unknown>;
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const [y, m, d] = date.split('-').map(Number);
  const moodColor = typeof mood === 'string' ? EMOJI_TO_MOOD[mood] ?? MOOD_COLORS.find(c => c === mood) : undefined;
  if (!moodColor || !isValidCalendarDate(y, m - 1, d)) return null;
  return { date, mood: moodColor, diary: normalizeDiary(typeof entry === 'string' ? entry : '') };
};

const importEntriesJson = (content: string): ImportResult => {
  let parsed: unknown;
  try { parsed = JSON.parse(content); } catch { throw new Error('Not a valid backup file: the content is not valid JSON.'); }
  const raw = Array.isArray(parsed) ? parsed : (parsed as { entries?: unknown } | null)?.entries;
  if (!Array.isArray(raw)) throw new Error('No entries found in the file: expected a JSON array or an object with an "entries" array.');

  const rows = raw.map(parseJsonRow);
  const entries = rows.filter((e): e is MoodEntry => e !== null);
  return requireEntries(entries, rows.length - entries.length);
};

// Legacy plain-text backups: a header line "🔴 JANUARY 5 2024, MONDAY"
// followed by the diary text up to the next header.
const TXT_HEADER = /^([⚪🔴🟠🟡🟢🔵🟣])\s+(\p{L}+)\s+(\d+)\s+(\d{4}),\s+\p{L}+$/u;
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

// Old backups name the month in English or in the language the app was in.
const monthIndex = (name: string): number => {
  const up = name.toUpperCase();
  return MONTH_NAMES.findIndex((english, i) =>
    english.toUpperCase() === up || getMonthName(new Date(2000, i, 1)).toUpperCase() === up);
};

const importEntries = (content: string): ImportResult => {
  const entries: MoodEntry[] = [];
  let skipped = 0;
  let current: { header: RegExpMatchArray; lines: string[] } | null = null;

  const finish = () => {
    if (!current) return;
    const [, emoji, monthName, day, year] = current.header;
    const month = monthIndex(monthName);
    if (month === -1 || !isValidCalendarDate(+year, month, +day)) {
      skipped++;
      return;
    }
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
  return requireEntries(entries, skipped);
};

export const readBackupFile = async (file: File): Promise<ImportResult> => {
  const name = file.name.toLowerCase();
  if (!name.endsWith('.json') && !name.endsWith('.txt')) throw new Error('Please select a .json or .txt backup file.');
  const text = await file.text();
  if (!text.trim()) throw new Error('File is empty or contains no valid data.');
  return name.endsWith('.json') ? importEntriesJson(text) : importEntries(text);
};

// --- Export / share ---

// stage() carries the backup text; export()/share() carry only a name. Android
// saves a pending call's data into the Activity state, so the big payload must
// never travel with the call that opens the file picker or share sheet.
interface FileExportPlugin {
  stage(options: { content: string; filename: string }): Promise<void>;
  export(options: { filename: string }): Promise<void>;
  share(options: { filename: string; title: string }): Promise<void>;
}

// Native only (see FileExportPlugin.java); the web build uses download/Web Share.
const FileExport = registerPlugin<FileExportPlugin>('FileExport');

const isCancellation = (error: unknown): boolean =>
  error instanceof Error && /cancel|dismiss|abort/i.test(`${error.name} ${error.message}`);

// Stored entries always have content (the store drops empty ones).
const prepareBackup = async (entries: MoodEntry[], notify: Notify, verb: string) => {
  if (!entries.length) {
    notify(`No entries to ${verb}.`, 'error');
    return null;
  }
  return { count: entries.length, content: await exportEntriesJson(entries), filename: `digimood-${formatDate(new Date())}.json` };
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
  try {
    const backup = await prepareBackup(entries, notify, 'export');
    if (!backup) return;
    const { count, content, filename } = backup;

    if (!Capacitor.isNativePlatform()) {
      downloadBlob(content, filename);
    } else {
      await FileExport.stage({ content, filename });
      await FileExport.export({ filename });
    }
    notify(`Exported ${count} entries.`);
  } catch (error) {
    if (!isCancellation(error)) notify('Export failed. Please try again.', 'error');
  }
};

export const shareData = async (entries: MoodEntry[], notify: Notify): Promise<void> => {
  try {
    const backup = await prepareBackup(entries, notify, 'share');
    if (!backup) return;
    const { count, content, filename } = backup;

    if (Capacitor.isNativePlatform()) {
      await FileExport.stage({ content, filename });
      await FileExport.share({ filename, title: 'Share export...' });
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
