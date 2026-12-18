// --- Dates ---

const startOfDay = (date: Date): Date => new Date(date.getFullYear(), date.getMonth(), date.getDate());

export const isFutureDate = (date: Date): boolean => startOfDay(date).getTime() > startOfDay(new Date()).getTime();

export const isCurrentMonth = (date: Date, ref: Date): boolean =>
  date.getMonth() === ref.getMonth() && date.getFullYear() === ref.getFullYear();

export const formatDate = (date: Date): string =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

export const parseDate = (str: string): Date => {
  const [y, m, d] = str.split('-').map(Number);
  return new Date(y, m - 1, d);
};

export const areSameDates = (a: Date, b: Date): boolean => formatDate(a) === formatDate(b);

export const isToday = (date: Date): boolean => areSameDates(date, new Date());

// Moves a date by one month or year, clamping the day so Jan 31 + 1 month is
// Feb 28/29 rather than rolling over into March.
export const navigateDate = (date: Date, dir: number, unit: 'month' | 'year'): Date => {
  const target = new Date(date.getFullYear(), date.getMonth() + (unit === 'year' ? 12 * dir : dir), 1);
  const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  target.setDate(Math.min(date.getDate(), lastDay));
  return target;
};

export const getMonthsInYear = (year: number): Date[] =>
  Array.from({ length: 12 }, (_, i) => new Date(year, i, 1));

export const isValidCalendarDate = (year: number, month: number, day: number): boolean => {
  const d = new Date(year, month, day);
  return d.getFullYear() === year && d.getMonth() === month && d.getDate() === day;
};

// Six Monday-first weeks covering the month, padded with neighbouring days.
export const getCalendarGrid = (date: Date): Date[] => {
  const y = date.getFullYear(), m = date.getMonth();
  const daysInMonth = new Date(y, m + 1, 0).getDate();
  const offset = (new Date(y, m, 1).getDay() + 6) % 7;
  const prevDays = new Date(y, m, 0).getDate();
  const result: Date[] = [];
  for (let i = offset - 1; i >= 0; i--) result.push(new Date(y, m - 1, prevDays - i));
  for (let d = 1; d <= daysInMonth; d++) result.push(new Date(y, m, d));
  for (let d = 1; result.length < 42; d++) result.push(new Date(y, m + 1, d));
  return result;
};

// Month and weekday names are formatted once: Intl is slow, and these run for
// every card, search match and calendar tile.
let names: { months: string[]; weekdays: string[] } | undefined;
const getNames = () => (names ??= {
  months: Array.from({ length: 12 }, (_, m) => new Date(2000, m, 1).toLocaleDateString(undefined, { month: 'long' })),
  // 2000-01-02 was a Sunday.
  weekdays: Array.from({ length: 7 }, (_, d) => new Date(2000, 0, 2 + d).toLocaleDateString(undefined, { weekday: 'long' })),
});

export const getMonthName = (date: Date): string => getNames().months[date.getMonth()];

export const formatDisplayDate = (date: Date): string =>
  `${getMonthName(date).toUpperCase()} ${date.getDate()} ${date.getFullYear()}, ${getNames().weekdays[date.getDay()].toUpperCase()}`;

// Moon phase as a 0..1 fraction of the synodic month (0 = new, 0.5 = full),
// snapped to the exact quarter values within ~half a day.
export const getMoonPhase = (date: Date): number => {
  const SYNODIC = 29.53058867;
  const EPOCH = Date.UTC(2000, 0, 6, 18, 14, 0);
  const utc = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate(), 12, 0, 0);
  const phase = ((utc - EPOCH) / 86400000 % SYNODIC + SYNODIC) % SYNODIC / SYNODIC;
  const SNAP = 0.016;
  if (phase < SNAP || phase > 1 - SNAP) return 0;
  for (const quarter of [0.25, 0.5, 0.75]) if (Math.abs(phase - quarter) < SNAP) return quarter;
  return phase;
};

// --- Colors ---

export const isHexColor = (s: string): boolean => /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(s);

export const rgbToHex = (r: number, g: number, b: number): string =>
  '#' + [r, g, b].map(v => v.toString(16).padStart(2, '0')).join('');

export const parseHexToRgb = (hex: string): [number, number, number] => {
  let h = hex.replace('#', '');
  if (h.length === 3) h = h.replace(/./g, '$&$&');
  if (!/^[0-9a-f]{6}$/i.test(h)) return [0, 0, 0];
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
};

// Converts the "rgb(r, g, b)" strings browsers report for computed colors;
// anything else (named colors, hex) is returned unchanged.
export const rgbStringToHex = (rgb: string): string => {
  const m = rgb.match(/rgb\((\d+),\s*(\d+),\s*(\d+)\)/);
  return m ? rgbToHex(+m[1], +m[2], +m[3]) : rgb;
};

export const hexToRgba = (hex: string, alpha: number): string => {
  const [r, g, b] = parseHexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
};

// Darkens (amount < 0) or lightens (amount > 0) a color in HSL space, adding a
// little saturation so shades stay vivid instead of washing out to grey.
export const computeShade = (hex: string, amount: number): string => {
  const [r0, g0, b0] = parseHexToRgb(hex);
  const r = r0 / 255, g = g0 / 255, b = b0 / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let h = 0, s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h /= 6;
  }
  const newL = amount < 0 ? l * (1 + amount) : l + amount * (1 - l);
  const newS = Math.min(1, s + Math.abs(amount) * (amount < 0 ? 1.3 : 1) * (1 - s));
  const hueToRgb = (p: number, q: number, t: number) => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  const q = newL < 0.5 ? newL * (1 + newS) : newL + newS - newL * newS;
  const p = 2 * newL - q;
  return rgbToHex(
    Math.round(hueToRgb(p, q, h + 1 / 3) * 255),
    Math.round(hueToRgb(p, q, h) * 255),
    Math.round(hueToRgb(p, q, h - 1 / 3) * 255),
  );
};

// Background gradient: slightly darker edges around a slightly lighter middle.
export const computeGradientStops = (base: string) => {
  const [r, g, b] = parseHexToRgb(base);
  const darken = (v: number) => Math.max(0, Math.floor(v * 0.94));
  const lighten = (v: number) => Math.min(255, Math.floor(v + (255 - v) * 0.02));
  const edge = rgbToHex(darken(r), darken(g), darken(b));
  return { from: edge, via: rgbToHex(lighten(r), lighten(g), lighten(b)), to: edge };
};
