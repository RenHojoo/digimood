import React from 'react';
import { Image, RotateCcw, Sun, Moon } from './ui';
import { MOOD_COLORS, MOOD_SHAPES, DEFAULT_SETTINGS, type ColorKey } from './types';
import { MoodShape } from './MoodComponents';
import { useSettings, useUpdateSettings } from './hooks';

export const ThemeSettingsSection: React.FC<{
  onAskReset: () => void;
  onOpenColorPicker: (key: ColorKey) => void;
}> = ({ onAskReset, onOpenColorPicker }) => {
  const settings = useSettings();
  const updateSettings = useUpdateSettings();
  const { base, accent, text, moods } = settings.customColors;
  const moonOn = settings.moonPhaseBrightness !== 0;
  const today = new Date();

  return (
    <section aria-labelledby="appearance-heading">
      <div className="settings-section">
        <div className="flex items-center justify-between">
          <h3 className="section-title" id="appearance-heading">Theme Palette</h3>
          <button onClick={onAskReset} className="settings-reset-button">
            <RotateCcw size={12} />
            Reset
          </button>
        </div>

        <div className="flex items-center justify-center gap-4 palette-controls-row">
          <button
            onClick={() => updateSettings({ isLightMode: !settings.isLightMode })}
            className="theme-toggle flex-shrink-0"
            aria-label={settings.isLightMode ? 'Switch to dark mode' : 'Switch to light mode'}
          >
            <div
              className={`theme-toggle-slider ${settings.isLightMode ? 'theme-toggle-active' : ''}`}
              style={{ backgroundColor: 'var(--c-accent)' }}
            >
              {settings.isLightMode ? <Moon size={12} /> : <Sun size={12} />}
            </div>
          </button>
          <div className="flex items-center gap-2">
            <button onClick={() => onOpenColorPicker('base')} className="color-button" style={{ backgroundColor: base }} title="Base Color" />
            <button onClick={() => onOpenColorPicker('accent')} className="color-button" style={{ backgroundColor: accent }} title="Accent Color" />
            <button
              onClick={() => onOpenColorPicker('background')}
              className="color-button cursor-pointer flex-center"
              style={{ backgroundColor: settings.backgroundColor || base }}
              title="Background Color"
            >
              <Image size={12} style={{ color: 'rgba(255,255,255,0.5)' }} />
            </button>
            <button
              onClick={() => onOpenColorPicker('text')}
              className="color-button flex-center text-lg font-bold"
              style={{ fontSize: 'calc(14px * var(--app-font-scale, 1))', fontFamily: 'Georgia', color: text }}
              title="Text Color"
            >
              A
            </button>
          </div>
        </div>

        <div className="color-grid-moods palette-mood-row">
          {MOOD_COLORS.map(mood => (
            <button
              key={mood}
              onClick={() => onOpenColorPicker(mood)}
              className="color-button-mood"
              title={settings.customLabels[mood]}
              style={{ padding: 0, overflow: 'visible', border: 'none' }}
            >
              <MoodShape date={today} mood={mood} outline previewMoonPhase={0.85} />
            </button>
          ))}
        </div>
      </div>

      <div className="settings-section">
        <label className="settings-slider-label">Mood Shape</label>
        <div className="settings-shape-options mt-2">
          {MOOD_SHAPES.map(shape => {
            const selected = settings.moodShape === shape;
            return (
              <button key={shape} type="button" onClick={() => updateSettings({ moodShape: shape })} className="settings-shape-button" title={shape.charAt(0).toUpperCase() + shape.slice(1)}>
                <div className="settings-shape-preview">
                  <MoodShape date={today} mood={MOOD_COLORS[0]} shape={shape} color={selected ? accent : moods[MOOD_COLORS[0]]} size="sm" previewMoonPhase={0.85} />
                </div>
              </button>
            );
          })}
        </div>
      </div>

      <div className="settings-section">
        <label className="settings-slider-label">Moon Phase / Opacity</label>
        <div className="flex items-center gap-3 mt-2">
          <button
            onClick={() => updateSettings(
              moonOn
                ? { moonPhaseBrightness: 0, savedMoonPhaseBrightness: settings.moonPhaseBrightness }
                : { moonPhaseBrightness: settings.savedMoonPhaseBrightness || DEFAULT_SETTINGS.savedMoonPhaseBrightness }
            )}
            className="theme-toggle flex-shrink-0"
            type="button"
            aria-label="Toggle moon phase"
          >
            <div
              className={`theme-toggle-slider ${moonOn ? 'theme-toggle-active' : ''}`}
              style={{ backgroundColor: moonOn ? 'var(--c-accent)' : base }}
            >
              <svg width="12" height="12" viewBox="0 0 100 100" fill="currentColor">
                <path d="M 50 5 A 45 45 0 1 0 50 95 A 30 30 0 1 1 50 5 Z" />
              </svg>
            </div>
          </button>
          <input
            type="range"
            min="-2"
            max="2"
            step="0.1"
            value={settings.moonPhaseBrightness}
            onChange={e => {
              const val = parseFloat(e.target.value);
              updateSettings({ moonPhaseBrightness: val, ...(val !== 0 ? { savedMoonPhaseBrightness: val } : {}) });
            }}
            className="settings-moon-slider"
            style={{ opacity: moonOn ? 1 : 0.4 }}
            aria-label="Moon phase brightness"
          />
        </div>
      </div>

      <div className="settings-section">
        <label className="settings-slider-label">Day View Preview Lines</label>
        <div className="flex items-center gap-2 mt-2">
          <span className="text-sm" style={{ minWidth: '1rem', textAlign: 'left' }}>
            {settings.dayViewPreviewLines}
          </span>
          <input
            type="range"
            min="1"
            max="20"
            step="1"
            value={settings.dayViewPreviewLines}
            onChange={e => updateSettings({ dayViewPreviewLines: parseInt(e.target.value, 10) })}
            className="settings-moon-slider"
            style={{ flex: 1 }}
            aria-label="Day view preview lines"
          />
        </div>
      </div>
    </section>
  );
};
