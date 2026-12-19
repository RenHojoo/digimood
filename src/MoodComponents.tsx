import { useId, memo, type KeyboardEvent } from 'react';
import { MOOD_COLORS } from './types';
import type { MoodColor, MoodShapeName } from './types';
import { getMoonPhase, isFutureDate } from './utils';
import { useStore } from './store';

const MOOD_SHAPE_PATHS: Record<MoodShapeName, string> = {
  orb: 'M 100 50 A 50 50 0 0 1 50 100 A 50 50 0 0 1 0 50 A 50 50 0 0 1 50 0 A 50 50 0 0 1 100 50',
  petal: 'M 50 0 L 85 0 L 85 14 L 100 14 L 100 50 A 50 50 0 0 1 50 100 L 0 100 L 0 50 A 50 50 0 0 1 50 0',
  strawberry: 'M 100 50 L 100 80 A 20 20 0 0 1 80 100 L 50 100 A 50 50 0 0 1 0 50 C -3 55 -15 46 2 35 C -20 30 0 15 13 16 L 0 5 A 2 2 0 0 1 5 0 L 16 13 C 15 0 30 -20 35 2 C 46 -15 55 -3 50 0 A 50 50 0 0 1 100 50',
};

const MOON_SEGMENTS = 32;
const moonPathCache = new Map<number, string>();

// Polygon of the lit part of the moon in a 100x100 box: the limb (outer edge)
// on the lit side, closed by the terminator ellipse. Waxing phases light the
// right side, waning the left; crescents bulge the terminator toward the lit
// edge, gibbous phases away from it.
function buildLitPath(phase: number): string {
  const cached = moonPathCache.get(phase);
  if (cached) return cached;

  const cos = Math.cos(phase * 2 * Math.PI);
  const rx = (1 - Math.sqrt(1 - Math.abs(cos))) * 50;
  const side = phase < 0.5 ? 1 : -1;
  const bulge = side * (cos > 0 ? 1 : -1) * rx;
  const point = (halfWidth: number, theta: number) =>
    `${(50 + halfWidth * Math.cos(theta)).toFixed(2)},${(50 + 50 * Math.sin(theta)).toFixed(2)}`;
  const theta = (i: number) => -Math.PI / 2 + (Math.PI * i) / MOON_SEGMENTS;

  const points: string[] = [];
  for (let i = 0; i <= MOON_SEGMENTS; i++) points.push(point(side * 50, theta(i)));
  for (let i = MOON_SEGMENTS; i >= 0; i--) points.push(point(bulge, theta(i)));

  const path = `M${points[0]} L${points.slice(1).join(' ')} Z`;
  moonPathCache.set(phase, path);
  return path;
}

const OVERLAY = { mixBlendMode: 'overlay' } as const;

const MoonPhaseSVG = memo<{ phase: number; brightness: number; uid: string }>(({ phase, brightness, uid }) => {
  const opacity = Math.min(Math.abs(brightness), 2) * 0.4;
  const litOpacity = brightness > 0 ? opacity : 0;
  const darkOpacity = brightness < 0 ? opacity : 0;

  if (phase === 0.5) return <circle cx="50" cy="50" r="50" fill={`rgba(255,255,255,${litOpacity})`} style={OVERLAY} />;

  const litPath = buildLitPath(phase);
  const litMask = `moon-lit-${uid}`;
  const darkMask = `moon-dark-${uid}`;

  return (
    <>
      <defs>
        <mask id={litMask}><rect width="100" height="100" fill="black" /><path d={litPath} fill="white" /></mask>
        <mask id={darkMask}><rect width="100" height="100" fill="white" /><path d={litPath} fill="black" /></mask>
      </defs>
      <circle cx="50" cy="50" r="50" fill={`rgba(0,0,0,${darkOpacity})`} mask={`url(#${darkMask})`} style={OVERLAY} />
      <circle cx="50" cy="50" r="50" fill={`rgba(255,255,255,${litOpacity})`} mask={`url(#${litMask})`} style={OVERLAY} />
    </>
  );
});

const SCALE_ORIGIN = { transformOrigin: '50px 50px' };
const OVERLAY_SVG = { position: 'absolute', top: 0, left: 0, overflow: 'visible' } as const;
const RING_STROKE = 4;

// A mood-colored shape for one date: hollow for future days, overlaid with the
// day's moon phase when enabled. `shape` and `color` override the settings
// (used by the theme previews). A day that has an entry but no mood is drawn a
// little brighter than an empty one, so the two can be told apart.
export const MoodShape = memo<{
  date: Date;
  mood: MoodColor;
  shape?: MoodShapeName;
  color?: string;
  className?: string;
  selected?: boolean;
  outline?: boolean;
  size?: 'sm' | 'lg';
  previewMoonPhase?: number;
  hasEntry?: boolean;
}>(({ date, mood, shape, color, className = '', selected, outline, size = 'lg', previewMoonPhase, hasEntry }) => {
  // Only these two settings re-render a shape; colors arrive as CSS variables.
  const moodShape = useStore(s => s.settings.moodShape);
  const moonPhaseBrightness = useStore(s => s.settings.moonPhaseBrightness);
  const uid = useId();

  const shapePath = MOOD_SHAPE_PATHS[shape ?? moodShape];
  const moodColor = color ?? `var(--mood-${mood})`;
  const moonPhase = moonPhaseBrightness !== 0 ? previewMoonPhase ?? getMoonPhase(date) : 0;
  const showMoon = moonPhase !== 0;

  const isHollow = isFutureDate(date);
  const hollowStroke = size === 'sm' ? 14 : 5;
  const scale = isHollow ? (50 - hollowStroke / 2) / 50 : 1;
  const scaleTransform = `scale(${scale.toFixed(4)})`;
  const shapeRing = selected ? 'var(--c-text)' : 'var(--tint-border-strong)';

  const clipId = `shape-clip-${uid}`;

  return (
    <div className={`mood-shape${hasEntry && mood === 'grey' ? ' mood-shape-unrated-entry' : ''} ${className}`}>
      <svg viewBox="0 0 100 100" width="100%" height="100%" style={{ display: 'block', ...OVERLAY_SVG }}>
        {showMoon && (
          <defs>
            <clipPath id={clipId}>
              <path d={shapePath} style={SCALE_ORIGIN} transform={scale !== 1 ? scaleTransform : undefined} />
            </clipPath>
          </defs>
        )}
        <path d={shapePath} style={{ fill: isHollow ? 'transparent' : moodColor }} />
        {showMoon && (
          <g clipPath={`url(#${clipId})`}>
            <MoonPhaseSVG phase={moonPhase} brightness={moonPhaseBrightness} uid={`${uid}-moon`} />
          </g>
        )}
        {isHollow && (
          <path d={shapePath} fill="none" strokeWidth={hollowStroke} style={{ ...SCALE_ORIGIN, stroke: moodColor }} transform={scaleTransform} />
        )}
      </svg>
      {(selected || outline) && (
        <svg viewBox="0 0 100 100" width="100%" height="100%" style={{ ...OVERLAY_SVG, pointerEvents: 'none' }}>
          <path d={shapePath} fill="none" stroke={shapeRing} strokeWidth={RING_STROKE} style={SCALE_ORIGIN} transform={scaleTransform} />
        </svg>
      )}
    </div>
  );
});

export const MoodPalette = memo<{
  activeColor: string | null;
  activeMood: string | null;
  onColorSelect: (color: string, moodName?: string) => void;
  onColorClear: () => void;
}>(({ activeColor, activeMood, onColorSelect, onColorClear }) => {
  const moods = useStore(s => s.settings.customColors.moods);
  const customLabels = useStore(s => s.settings.customLabels);
  // Keep the editor's selection: pressing a swatch must not move focus.
  const keepFocus = { onPointerDown: (e: React.PointerEvent) => e.preventDefault() };

  return (
    <div className="mood-palette p-2 rounded-lg shadow-lg flex items-center gap-1.5">
      <button {...keepFocus} onClick={onColorClear} className="mood-palette-clear" title="No Color" type="button">
        <span style={{ fontSize: 14, lineHeight: 1, opacity: 0.7 }}>&#x2715;</span>
      </button>
      {MOOD_COLORS.map(m => (
        <button
          key={m}
          {...keepFocus}
          onClick={() => onColorSelect(moods[m], m)}
          className="mood-palette-btn"
          style={{
            backgroundColor: moods[m],
            boxShadow: activeMood === m ? '0 0 0 2px var(--c-text)' : undefined,
          }}
          title={customLabels[m]}
          type="button"
        />
      ))}
      <label className="mood-palette-custom cursor-pointer" style={{ backgroundColor: activeColor || 'var(--c-base)' }} title="Custom Color" {...keepFocus}>
        <input type="color" value={activeColor || '#000000'} onChange={e => onColorSelect(e.target.value)} className="color-input-overlay" />
      </label>
    </div>
  );
});

export const MoodSelector = memo<{
  selectedMood: MoodColor;
  onMoodChange: (mood: MoodColor) => void;
  date: Date;
}>(({ selectedMood, onMoodChange, date }) => {
  const customLabels = useStore(s => s.settings.customLabels);
  const selectedIndex = MOOD_COLORS.indexOf(selectedMood);

  // Arrow keys move the selection and focus with it (roving tabindex: only the
  // selected shape is tabbable).
  const handleKeyNav = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const next = Math.max(0, Math.min(MOOD_COLORS.length - 1, selectedIndex + (e.key === 'ArrowLeft' ? -1 : 1)));
    onMoodChange(MOOD_COLORS[next]);
    (e.currentTarget.parentElement?.children[next] as HTMLElement | undefined)?.focus();
  };

  return (
    <div className="grid-mood-selector">
      {MOOD_COLORS.map((color, index) => {
        const selected = index === selectedIndex;
        return (
          <button
            key={color}
            onMouseDown={e => e.preventDefault()}
            onClick={() => onMoodChange(color)}
            onKeyDown={handleKeyNav}
            className={`mood-selector-shape ${selected ? 'mood-selector-shape-selected' : 'mood-selector-shape-unselected'}`}
            style={{ zIndex: selected ? 10 : 1 }}
            aria-label={`Select ${customLabels[color]} mood`}
            aria-pressed={selected}
            tabIndex={selected ? 0 : -1}
            type="button"
          >
            <MoodShape date={date} mood={color} />
          </button>
        );
      })}
    </div>
  );
});
