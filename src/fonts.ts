export interface FontOption { name: string; css: string }

const SYSTEM: FontOption = { name: 'System', css: 'system-ui, -apple-system, sans-serif' };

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

const measure = (ctx: CanvasRenderingContext2D, font: string): number => {
  ctx.font = `72px ${font}`;
  return ctx.measureText('MmWwLlIi0Oo@').width;
};

export const detectFonts = (): FontOption[] => {
  if (cache) return cache;
  const ctx = document.createElement('canvas').getContext('2d');
  if (!ctx) return [SYSTEM];
  const sans = measure(ctx, 'sans-serif');
  const serif = measure(ctx, 'serif');
  const available = CANDIDATES.filter(name => {
    const q = `"${name}"`;
    return measure(ctx, `${q}, sans-serif`) !== sans || measure(ctx, `${q}, serif`) !== serif;
  });
  cache = [SYSTEM, ...available.map(name => ({ name, css: `"${name}", system-ui, sans-serif` }))];
  return cache;
};
