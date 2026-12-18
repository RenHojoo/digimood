import type { CSSProperties, ReactNode } from 'react';
import { DEFAULT_SETTINGS, MOOD_COLORS, type MoodColor } from './types';
import { rgbStringToHex } from './utils';

// --- Search text folding ---

// Lower-cases and strips accents without ever changing a character's length,
// so indexes into the folded text stay valid in the original (NFD would
// otherwise expand e.g. Hangul syllables into several jamo).
const foldChar = (ch: string): string => {
  const folded = ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  return folded.length === ch.length ? folded : ch;
};

export const fold = (s: string): string => s.replace(/[A-Z]|[^\x00-\x7F]/gu, foldChar);

const parseSearchQuery = (query: string): { exact: string; tokens: string[] } => {
  const trimmed = query.trim();
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    return { exact: fold(trimmed.slice(1, -1)), tokens: [] };
  }
  return { exact: '', tokens: fold(trimmed).split(/\s+/).filter(Boolean) };
};

// The folded terms a query expands to: the quoted phrase, or each token.
export const searchTerms = (query: string): string[] => {
  const { exact, tokens } = parseSearchQuery(query);
  return exact ? [exact] : tokens;
};

// Non-overlapping, left-to-right term occurrences in already-folded text.
const findMatches = (folded: string, terms: string[]): [number, number][] =>
  terms.flatMap(term => {
    const hits: [number, number][] = [];
    for (let i = folded.indexOf(term); i !== -1; i = folded.indexOf(term, i + term.length)) {
      hits.push([i, i + term.length]);
    }
    return hits;
  }).sort((a, b) => a[0] - b[0]);

// --- Sanitizing ---
//
// Diary HTML comes from the editor, the clipboard and backup files, so it is
// never trusted: it is parsed in an inert document (nothing loads or runs) and
// copied into a fresh tree that can only contain the tags and attributes the
// editor itself produces.

const KEPT_TAGS = new Set(['b', 'strong', 'i', 'em', 'u', 's', 'strike', 'del', 'br', 'div']);
// Pasted block elements keep their line structure: each becomes a <div>, which
// normalizeHTML later turns into a line break.
const BLOCK_TAGS = new Set(['p', 'li', 'blockquote', 'pre', 'tr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6']);
const DROPPED_TAGS = new Set(['script', 'style', 'template', 'noscript', 'title', 'head']);
const MOODS = new Set<string>(MOOD_COLORS);

function copyAllowed(from: Node, to: Node, keepColors: boolean): void {
  for (const node of Array.from(from.childNodes)) {
    if (node.nodeType === Node.TEXT_NODE) {
      to.appendChild(document.createTextNode(node.nodeValue ?? ''));
      continue;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) continue;
    const el = node as HTMLElement;
    const tag = el.localName;
    if (DROPPED_TAGS.has(tag)) continue;

    if (tag === 'span' || tag === 'font') {
      if (!keepColors) { copyAllowed(el, to, false); continue; }
      const span = document.createElement('span');
      span.style.color = el.style.color || el.getAttribute('color') || '';
      const mood = el.getAttribute('data-mood');
      if (mood && MOODS.has(mood)) span.dataset.mood = mood;
      to.appendChild(span);
      copyAllowed(el, span, true);
    } else if (KEPT_TAGS.has(tag) || BLOCK_TAGS.has(tag)) {
      const copy = document.createElement(BLOCK_TAGS.has(tag) ? 'div' : tag);
      to.appendChild(copy);
      copyAllowed(el, copy, keepColors);
    } else {
      copyAllowed(el, to, keepColors); // unknown wrapper: keep its content only
    }
  }
}

function parseHTML(html: string, keepColors = true): HTMLElement {
  const source = new DOMParser().parseFromString(html, 'text/html').body;
  const clean = document.createElement('div');
  copyAllowed(source, clean, keepColors);
  return clean;
}

export const sanitizeHTML = (html: string): string => parseHTML(html).innerHTML;

// Pasted content from other apps: keep bold/italic/underline, drop colors.
export const stripForeignFormatting = (html: string): string => parseHTML(html, false).innerHTML;

export const extractHTML = (element: HTMLElement): string => parseHTML(element.innerHTML).innerHTML;

// --- Legacy `<color="...">` text format (old .txt backups and JSON export) ---

const COLOR_TAG_RE = /<color="(#[0-9a-fA-F]{3,8}|[a-z]+)">/g;

function convertColorTags(html: string): string {
  return html
    .replace(COLOR_TAG_RE, (_m, c: string) => {
      if (c === 'null') return '<span>';
      if (c.startsWith('#')) return `<span style="color:${c}">`;
      const moodColor = DEFAULT_SETTINGS.customColors.moods[c as MoodColor];
      return moodColor
        ? `<span style="color:${moodColor}" data-mood="${c}">`
        : `<span style="color:${c}">`;
    })
    .replace(/<\/color>/g, '</span>')
    .replace(/\n/g, '<br>');
}

const escapeHtmlText = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

interface SerializeCtx { bold: boolean; italic: boolean; underline: boolean; strike: boolean; color: string | null; mood: string | null }

const spanColor = (el: HTMLElement) => ({
  mood: el.dataset.mood ?? null,
  color: el.style.color ? rgbStringToHex(el.style.color) : null,
});

// Serializes sanitized diary HTML to the compact `<color="...">` grammar that
// convertColorTags reads back: mood key or color, bold/italic/underline kept,
// redundant nested wrappers of the same style collapsed.
function serializeNode(node: Node, ctx: SerializeCtx): string {
  if (node.nodeType === Node.TEXT_NODE) return escapeHtmlText(node.textContent ?? '');
  if (node.nodeType !== Node.ELEMENT_NODE) return '';
  const el = node as HTMLElement;
  const tag = el.localName;
  const children = (childCtx: SerializeCtx, parent: Node = el): string =>
    Array.from(parent.childNodes).map(c => serializeNode(c, childCtx)).join('');

  if (tag === 'br') return '<br>';
  if (tag === 'b' || tag === 'strong') return ctx.bold ? children(ctx) : `<b>${children({ ...ctx, bold: true })}</b>`;
  if (tag === 'i' || tag === 'em') return ctx.italic ? children(ctx) : `<i>${children({ ...ctx, italic: true })}</i>`;
  if (tag === 'u') return ctx.underline ? children(ctx) : `<u>${children({ ...ctx, underline: true })}</u>`;
  if (tag === 's' || tag === 'strike' || tag === 'del')
    return ctx.strike ? children(ctx) : `<s>${children({ ...ctx, strike: true })}</s>`;
  if (tag !== 'span') return children(ctx);

  let { mood, color } = spanColor(el);
  if (!mood && !color) return children(ctx);

  // Recoloring can leave colored spans nested inside each other; the innermost
  // is the one that renders, so descend the wrapper chain to it.
  let inner = el;
  for (;;) {
    const kids = Array.from(inner.childNodes).filter(n => n.nodeType !== Node.TEXT_NODE || (n.textContent ?? '').trim() !== '');
    const only = kids.length === 1 ? kids[0] as HTMLElement : null;
    if (!only || only.localName !== 'span') break;
    const next = spanColor(only);
    if (!next.mood && !next.color) break;
    ({ mood, color } = next);
    inner = only;
  }
  const content = children({ ...ctx, mood, color }, inner);
  return mood === ctx.mood && color === ctx.color ? content : `<color="${mood ?? color}">${content}</color>`;
}

export const serializeColorTags = (html: string): string =>
  serializeNode(parseHTML(html), { bold: false, italic: false, underline: false, strike: false, color: null, mood: null });

// --- Normalizing ---

// Canonical stored form: no empty format wrappers, block <div>s flattened to
// <br> line breaks, and '' when nothing but whitespace/breaks is left.
function normalizeHTML(html: string): string {
  const root = parseHTML(html);

  // Deepest first, so a wrapper emptied by removing its child goes too.
  for (const el of Array.from(root.querySelectorAll('b, i, u, s, del, strike, span')).reverse()) {
    if (!el.textContent && !el.querySelector('br')) el.remove();
  }

  // A <div> starts a new line; a trailing <br> inside it is only a placeholder.
  for (const div of Array.from(root.querySelectorAll('div'))) {
    if (div.previousSibling) div.before(document.createElement('br'));
    if (div.lastChild?.nodeName === 'BR') div.lastChild.remove();
    div.replaceWith(...Array.from(div.childNodes));
  }

  return root.textContent?.trim() ? root.innerHTML : '';
}

// Everything that turns raw/legacy diary text into stored HTML.
export const normalizeDiary = (diary: string): string => normalizeHTML(convertColorTags(diary));

// --- Rendering ---

interface Segment {
  text: string;
  style: CSSProperties;
  start: number;
  isBreak: boolean;
}

// Flattens diary HTML into text runs and line breaks, each with its resolved
// style and character offset.
function collectSegments(root: Node): Segment[] {
  const segments: Segment[] = [];
  let pos = 0;
  const walk = (node: Node, style: CSSProperties) => {
    for (const child of Array.from(node.childNodes)) {
      if (child.nodeType === Node.TEXT_NODE) {
        const text = child.textContent ?? '';
        if (text) { segments.push({ text, style, start: pos, isBreak: false }); pos += text.length; }
        continue;
      }
      if (child.nodeType !== Node.ELEMENT_NODE) continue;
      const el = child as HTMLElement;
      const tag = el.localName;
      if (tag === 'br') {
        segments.push({ text: '\n', style, start: pos, isBreak: true });
        pos += 1;
        continue;
      }
      const next = { ...style };
      if (tag === 'b' || tag === 'strong') next.fontWeight = 800;
      else if (tag === 'i' || tag === 'em') next.fontStyle = 'italic';
      else if (tag === 'u') next.textDecoration = [style.textDecoration, 'underline'].filter(Boolean).join(' ');
      else if (tag === 's' || tag === 'strike' || tag === 'del')
        next.textDecoration = [style.textDecoration, 'line-through'].filter(Boolean).join(' ');
      else if (tag === 'span') {
        // Mood-linked text follows the live palette through its CSS variable.
        const color = el.dataset.mood && MOODS.has(el.dataset.mood) ? `var(--mood-${el.dataset.mood})` : el.style.color;
        if (color) next.color = color;
      }
      walk(el, next);
    }
  };
  walk(root, {});
  return segments;
}

const run = (key: string, seg: Segment, text = seg.text) => <span key={key} style={seg.style}>{text}</span>;

// The diary's visible text (line breaks included) — the haystack search matches
// against, so every match has something on screen to highlight. Stored diaries
// are normalized HTML, so tags can be stripped as text: no DOM parsing, which
// keeps matching thousands of entries cheap. Tag attributes (data-mood) never
// match a query because they are removed with the tags.
const ENTITIES: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&nbsp;': '\u00a0', '&quot;': '"', '&#39;': "'" };
export const diaryPlainText = (diary: string): string =>
  diary.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, '').replace(/&(?:amp|lt|gt|nbsp|quot|#39);/g, m => ENTITIES[m]);

// Stored diary HTML for display. It is re-sanitized (storage is untrusted) and
// the result cached, so scrolling back to a card never parses it again.
const cleanCache = new Map<string, string>();
export const cleanDiaryHtml = (diary: string): string => {
  let clean = cleanCache.get(diary);
  if (clean === undefined) {
    clean = parseHTML(diary).innerHTML;
    if (cleanCache.size >= 200) cleanCache.clear();
    cleanCache.set(diary, clean);
  }
  return clean;
};

const HIGHLIGHT_STYLE: CSSProperties = { backgroundColor: 'var(--c-accent)', color: '#000' };
const CONTEXT_BEFORE = 100;
const CONTEXT_AFTER = 120;

// Shows the part of the diary around the first search hit, with every hit
// inside the excerpt highlighted.
export const renderSearchExcerpt = (diary: string, query: string): ReactNode => {
  const terms = searchTerms(query);
  const segments = collectSegments(parseHTML(diary));
  const plain = segments.map(s => s.text).join('');
  const folded = fold(plain);

  const hits = terms.map(t => folded.indexOf(t)).filter(i => i !== -1);
  if (!hits.length) return null;

  const matchStart = Math.min(...hits);
  const exact = parseSearchQuery(query).exact;
  const matchEnd = exact
    ? matchStart + exact.length
    : Math.max(...terms.map(t => folded.lastIndexOf(t) + t.length));
  const from = Math.max(0, matchStart - CONTEXT_BEFORE);
  const to = Math.min(plain.length, matchEnd + CONTEXT_AFTER);

  const nodes: ReactNode[] = [];
  if (from > 0) nodes.push('…');
  let key = 0;

  for (const seg of segments) {
    const segEnd = seg.start + seg.text.length;
    if (seg.isBreak) {
      if (seg.start >= from && seg.start < to) nodes.push(<br key={key++} />);
      continue;
    }
    if (segEnd <= from || seg.start >= to) continue;

    const slice = seg.text.slice(Math.max(seg.start, from) - seg.start, Math.min(segEnd, to) - seg.start);
    const matches = findMatches(fold(slice), terms);

    let last = 0;
    for (const [start, end] of matches) {
      if (start < last) { last = Math.max(last, end); continue; }
      if (start > last) nodes.push(run(`s${key++}`, seg, slice.slice(last, start)));
      nodes.push(<mark key={`m${key++}`} style={{ ...seg.style, ...HIGHLIGHT_STYLE }}>{slice.slice(start, end)}</mark>);
      last = end;
    }
    if (last < slice.length) nodes.push(run(`s${key++}`, seg, slice.slice(last)));
  }

  if (to < plain.length) nodes.push('…');
  return nodes;
};

// Highlights search terms in plain text (dates, mood labels), matching the
// way entries are found: a search for "thursday" highlights the weekday in
// the card's date the same way it surfaced the entry.
export const renderHighlightedText = (text: string, query: string): ReactNode => {
  const terms = searchTerms(query);
  if (!terms.length) return text;

  const nodes: ReactNode[] = [];
  let last = 0;
  let key = 0;
  for (const [start, end] of findMatches(fold(text), terms)) {
    if (start < last) { last = Math.max(last, end); continue; }
    if (start > last) nodes.push(text.slice(last, start));
    nodes.push(<mark key={key++} style={HIGHLIGHT_STYLE}>{text.slice(start, end)}</mark>);
    last = end;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
};
