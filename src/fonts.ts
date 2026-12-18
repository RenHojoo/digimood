export interface FontOption { name: string; css: string }

const SYSTEM: FontOption = { name: 'System', css: 'system-ui, -apple-system, sans-serif' };

// The CSS font stack for a saved font name. Needs no probing, so startup never
// pays for font detection; detectFonts() runs only when the picker opens.
export const fontCss = (name: string): string => (name === SYSTEM.name ? SYSTEM.css : `"${name}", system-ui, sans-serif`);

// Well-known typefaces across Windows, macOS/iOS and Android. The web platform
// cannot enumerate installed fonts, so each candidate is probed by measuring
// text: a missing name falls back to the generic font and measures identically.
const CANDIDATES = [
  'Segoe UI', 'Arial', 'Helvetica', 'Helvetica Neue', 'Verdana', 'Tahoma', 'Trebuchet MS',
  'Times New Roman', 'Georgia', 'Garamond', 'Palatino', 'Palatino Linotype', 'Book Antiqua',
  'Baskerville', 'Didot', 'American Typewriter', 'Courier New', 'Menlo', 'Monaco', 'Consolas',
  'Futura', 'Avenir', 'Avenir Next', 'Optima', 'Gill Sans', 'Geneva', 'Lucida Grande',
  'Calibri', 'Cambria', 'Candara', 'Corbel', 'Constantia', 'Franklin Gothic', 'Rockwell',
  'Impact', 'Comic Sans MS', 'Segoe Print', 'Segoe Script', 'Bradley Hand', 'Chalkboard SE',
  'Marker Felt', 'Copperplate', 'Papyrus', 'Roboto', 'Noto Sans',
];

let cache: FontOption[] | null = null;

const PROBE_TEXTS = ['MmWwLlIi0Oo@', 'Sphinx of black quartz, judge my vow 0123456789', 'iiiiii1lLL11', 'MMMMMmwWWM@0Oo'];

const measureAll = (ctx: CanvasRenderingContext2D, font: string): number[] =>
  PROBE_TEXTS.map(text => {
    ctx.font = `72px ${font}`;
    return ctx.measureText(text).width;
  });

const sameWidths = (a: number[], b: number[]) => a.every((w, i) => w === b[i]);

export const detectFonts = (): FontOption[] => {
  if (cache) return cache;
  const ctx = document.createElement('canvas').getContext('2d');
  if (!ctx) return [SYSTEM];
  // A missing family name is silently substituted by the OS, so a candidate is
  // only kept when drawing it ahead of every already-kept font actually changes
  // the measurements — otherwise it renders identically and would just be a
  // duplicate entry.
  const kept: { option: FontOption; widths: number[] }[] = [{ option: SYSTEM, widths: measureAll(ctx, SYSTEM.css) }];
  for (const name of CANDIDATES) {
    const option: FontOption = { name, css: fontCss(name) };
    const duplicate = kept.some(k => sameWidths(measureAll(ctx, `"${name}", ${k.option.css}`), k.widths));
    if (!duplicate) kept.push({ option, widths: measureAll(ctx, option.css) });
  }
  cache = kept.map(k => k.option);
  return cache;
};
