import React, { useState, useRef, useEffect } from 'react';
import { X, Type, ChevronDown, Plus, Minus, Upload, Heart, Check, Modal, Button, ConfirmModal } from './ui';
import { DEFAULT_SETTINGS, FONT_PX, isMoodKey, type ColorKey, type MoodColor } from './types';
import { detectFonts } from './fonts';
import { ColorPicker } from './ColorPicker';
import { ThemeSettingsSection } from './ThemeSettings';
import { DataManagementSection } from './DataManagement';
import { compressImage, type Notify } from './data';
import { isHexColor, parseHexToRgb, rgbToHex } from './utils';
import { useStore, updateSettings } from './store';

type PaletteTitleKey = Exclude<ColorKey, MoodColor>;

const PALETTE_TITLES: Record<PaletteTitleKey, string> = {
  background: 'Background',
  base: 'Base',
  accent: 'Accent',
  text: 'Text',
};

export const SettingsDialog: React.FC<{
  onClose: () => void;
  showMessage: Notify;
}> = ({ onClose, showMessage }) => {
  const settings = useStore(s => s.settings);
  const [activeColorPicker, setActiveColorPicker] = useState<ColorKey | null>(null);
  const [tempColor, setTempColor] = useState('#000000');
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [showRemoveBgColorConfirm, setShowRemoveBgColorConfirm] = useState(false);
  const [showRemoveBgImageConfirm, setShowRemoveBgImageConfirm] = useState(false);
  const [isEditingLabel, setIsEditingLabel] = useState(false);
  const [tempLabel, setTempLabel] = useState('');
  const [fontDropdownOpen, setFontDropdownOpen] = useState(false);
  const fontSelectorRef = useRef<HTMLDivElement>(null);
  const savedSettingsRef = useRef<typeof settings | null>(null);

  // Tapping outside the font dropdown closes it (touch devices get no click on outside taps).
  useEffect(() => {
    if (!fontDropdownOpen) return;
    const handler = (e: PointerEvent) => {
      if (!fontSelectorRef.current?.contains(e.target as Node)) setFontDropdownOpen(false);
    };
    document.addEventListener('pointerdown', handler);
    return () => document.removeEventListener('pointerdown', handler);
  }, [fontDropdownOpen]);

  const handleColorChange = (color: string) => {
    setTempColor(color);
    // Palette colors preview live (and are reverted on Cancel); mood colors wait for Apply.
    if (!activeColorPicker || isMoodKey(activeColorPicker) || !isHexColor(color)) return;
    if (activeColorPicker === 'background') {
      updateSettings({ backgroundColor: color });
    } else {
      updateSettings({ customColors: { ...settings.customColors, [activeColorPicker]: color } });
    }
  };

  const resetTheme = () => {
    updateSettings({
      isLightMode: false,
      customColors: DEFAULT_SETTINGS.customColors,
      customLabels: DEFAULT_SETTINGS.customLabels,
      backgroundImage: undefined,
      backgroundColor: undefined,
      moonPhaseBrightness: DEFAULT_SETTINGS.moonPhaseBrightness,
      savedMoonPhaseBrightness: DEFAULT_SETTINGS.savedMoonPhaseBrightness,
      moodShape: DEFAULT_SETTINGS.moodShape,
      fontFamily: DEFAULT_SETTINGS.fontFamily,
      fontScale: DEFAULT_SETTINGS.fontScale,
      baseOpacity: DEFAULT_SETTINGS.baseOpacity,
      dayViewPreviewLines: DEFAULT_SETTINGS.dayViewPreviewLines,
    });
    setActiveColorPicker(null);
  };

  const openColorPicker = (key: ColorKey) => {
    const { base, accent, text, moods } = settings.customColors;
    const current =
      key === 'background' ? settings.backgroundColor || base
      : key === 'base' ? base
      : key === 'accent' ? accent
      : key === 'text' ? text
      : moods[key];
    savedSettingsRef.current = settings;
    setTempColor(current);
    setActiveColorPicker(key);
    setIsEditingLabel(false);
    if (isMoodKey(key)) setTempLabel(settings.customLabels[key]);
  };

  const closeColorPicker = () => {
    savedSettingsRef.current = null;
    setFontDropdownOpen(false);
    setActiveColorPicker(null);
  };

  const applyColor = () => {
    if (activeColorPicker && isMoodKey(activeColorPicker) && isHexColor(tempColor)) {
      updateSettings({
        customColors: {
          ...settings.customColors,
          moods: { ...settings.customColors.moods, [activeColorPicker]: tempColor },
        },
      });
    }
    closeColorPicker();
  };

  const cancelColorPicker = () => {
    if (savedSettingsRef.current) updateSettings({ ...savedSettingsRef.current });
    closeColorPicker();
  };

  const handleBackgroundImageUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      updateSettings({ backgroundImage: await compressImage(file) });
    } catch (error) {
      showMessage(`${error instanceof Error ? error.message : 'Error processing image'}. Please try again.`, 'error');
    }
  };

  const activeMoodKey = activeColorPicker && isMoodKey(activeColorPicker) ? activeColorPicker : null;
  const colorPickerTitle = activeMoodKey
    ? settings.customLabels[activeMoodKey]
    : activeColorPicker ? PALETTE_TITLES[activeColorPicker as PaletteTitleKey] : '';

  const handleLabelSubmit = () => {
    if (activeMoodKey && tempLabel.trim()) {
      updateSettings({ customLabels: { ...settings.customLabels, [activeMoodKey]: tempLabel.trim() } });
    }
    setIsEditingLabel(false);
  };

  const handleLabelKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      handleLabelSubmit();
    } else if (e.key === 'Escape') {
      e.stopPropagation(); // cancels the label edit only, not the whole color dialog
      setIsEditingLabel(false);
      if (activeMoodKey) setTempLabel(settings.customLabels[activeMoodKey]);
    }
  };

  const px = Math.round(FONT_PX.base * settings.fontScale);
  const setPx = (n: number) => updateSettings({ fontScale: n / FONT_PX.base });
  const activeIsMood = activeMoodKey !== null;
  // Probing installed fonts is slow-ish: only do it while the picker is on screen.
  const fonts = activeColorPicker === 'text' ? detectFonts() : [];
  const activeFont = fonts.find(f => f.name === settings.fontFamily) ?? fonts[0];

  return (
    <>
      <Modal
        isOpen
        onClose={onClose}
        label="Settings"
        size="lg"
        title={
          <a
            href="https://ko-fi.com/renhojoo"
            target="_blank"
            rel="noopener noreferrer"
            className="settings-donate-link"
            style={{ color: 'var(--c-accent)' }}
          >
            <Heart size={14} />
            Donate
          </a>
        }
      >
        <div>
          <ThemeSettingsSection
            onAskReset={() => setShowResetConfirm(true)}
            onOpenColorPicker={openColorPicker}
          />

          <DataManagementSection showMessage={showMessage} />
        </div>
      </Modal>

      <Modal isOpen={!!activeColorPicker} onClose={cancelColorPicker} label={colorPickerTitle || 'Color'} size="sm" showCloseButton={false}>
        <div className="color-picker-modal-body">
          <div className="color-picker-container">
            <div className="color-picker-title">{activeIsMood ? 'Mood Label' : 'Palette Color'}</div>
            {isEditingLabel ? (
              <div className="color-picker-label-wrapper">
                <input
                  type="text"
                  value={tempLabel}
                  onChange={(e) => setTempLabel(e.target.value)}
                  onBlur={handleLabelSubmit}
                  onKeyDown={handleLabelKeyDown}
                  className="color-picker-label-input"
                  autoFocus
                  maxLength={20}
                />
              </div>
            ) : (
              <button
                type="button"
                className="color-picker-subtitle"
                onClick={() => setIsEditingLabel(true)}
                disabled={!activeIsMood}
                title={activeIsMood ? 'Rename mood' : undefined}
              >
                {colorPickerTitle}
              </button>
            )}
          </div>

          <div className="color-picker-display">
            <ColorPicker color={tempColor} onChange={handleColorChange} />
          </div>

          <div className="color-picker-input-row">
            <div className="color-picker-preview" style={{ backgroundColor: tempColor }} />
            <input type="text" value={tempColor} onChange={e => handleColorChange(e.target.value)} className="color-picker-text-input" aria-label="Hex color" />
            {[0, 1, 2].map(i => (
              <input
                key={i}
                type="number"
                min={0}
                max={255}
                value={parseHexToRgb(tempColor)[i]}
                onChange={e => {
                  const rgb = parseHexToRgb(tempColor);
                  rgb[i] = Math.max(0, Math.min(255, parseInt(e.target.value, 10) || 0));
                  handleColorChange(rgbToHex(...rgb));
                }}
                className="color-picker-rgb-input"
              />
            ))}
            {activeColorPicker === 'background' && settings.backgroundColor && (
              <button onClick={() => setShowRemoveBgColorConfirm(true)} className="btn-icon flex-shrink-0" title="Remove Color" style={{ opacity: 0.7 }}>
                <X size={16} />
              </button>
            )}
          </div>

          {activeColorPicker === 'text' && (
            <div className="font-row">
              <div className="font-selector-wrapper" ref={fontSelectorRef}>
                <button
                  type="button"
                  onClick={() => setFontDropdownOpen(o => !o)}
                  className={`font-selector-button${fontDropdownOpen ? ' font-selector-open' : ''}`}
                  style={{ fontFamily: activeFont.css }}
                >
                  <Type size={14} />
                  {activeFont.name}
                  <ChevronDown size={12} style={{ transform: fontDropdownOpen ? 'rotate(180deg)' : undefined, transition: 'transform .2s' }} />
                </button>
                {fontDropdownOpen && (
                  <div className="font-selector-dropdown">
                    {fonts.map(opt => (
                      <button
                        key={opt.name}
                        type="button"
                        onClick={() => { updateSettings({ fontFamily: opt.name }); setFontDropdownOpen(false); }}
                        className={`font-selector-option ${settings.fontFamily === opt.name ? 'font-selector-option-selected' : ''}`}
                        style={{ fontFamily: opt.css }}
                      >
                        {opt.name}
                        {settings.fontFamily === opt.name && <Check size={14} />}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <div className="font-size-stepper">
                <button
                  type="button"
                  onClick={() => setPx(px - 1)}
                  disabled={px <= FONT_PX.min}
                  aria-label="Decrease font size"
                  className="font-size-stepper-btn"
                >
                  <Minus size={14} />
                </button>
                <span className="font-size-stepper-value">{px}px</span>
                <button
                  type="button"
                  onClick={() => setPx(px + 1)}
                  disabled={px >= FONT_PX.max}
                  aria-label="Increase font size"
                  className="font-size-stepper-btn"
                >
                  <Plus size={14} />
                </button>
              </div>
            </div>
          )}

          {activeColorPicker === 'base' && (
            <div className="flex items-center gap-3">
              <label className="settings-slider-label flex-shrink-0">Base Opacity</label>
              <input
                type="range"
                min="0"
                max="1"
                step="0.05"
                value={settings.baseOpacity}
                onChange={e => updateSettings({ baseOpacity: parseFloat(e.target.value) })}
                className="base-opacity-slider"
                style={{ flex: 1 }}
              />
            </div>
          )}

          {activeColorPicker === 'background' && (
            <div className="color-picker-upload-row">
              <label className="color-picker-upload-button">
                <Upload size={16} />
                Upload Image
                <input type="file" accept="image/*" onChange={handleBackgroundImageUpload} className="hidden" />
              </label>
              {settings.backgroundImage && (
                <button onClick={() => setShowRemoveBgImageConfirm(true)} className="btn-icon flex-shrink-0" title="Remove Image" style={{ opacity: 0.7 }}>
                  <X size={16} />
                </button>
              )}
            </div>
          )}
        </div>

        <div className="modal-footer">
          <Button variant="secondary" onClick={cancelColorPicker} className="flex-1">Cancel</Button>
          <Button variant="primary" onClick={applyColor} className="flex-1">Apply</Button>
        </div>
      </Modal>

      <ConfirmModal
        isOpen={showResetConfirm}
        onClose={() => setShowResetConfirm(false)}
        icon="🔄"
        title="Reset Theme?"
        description="Colors, backgrounds, shapes, mood labels, moon opacity, and all other theme variations will reset to defaults."
        confirmLabel="Reset"
        onConfirm={() => { resetTheme(); setShowResetConfirm(false); }}
      />

      <ConfirmModal
        isOpen={showRemoveBgColorConfirm}
        onClose={() => setShowRemoveBgColorConfirm(false)}
        title="Remove Background Color?"
        description="Background color will fall back to using your base palette color."
        confirmLabel="Remove"
        onConfirm={() => {
          updateSettings({ backgroundColor: undefined });
          setTempColor(settings.customColors.base);
          setShowRemoveBgColorConfirm(false);
        }}
      />

      <ConfirmModal
        isOpen={showRemoveBgImageConfirm}
        onClose={() => setShowRemoveBgImageConfirm(false)}
        title="Remove Background Image?"
        description="Deleting your uploaded background image will reveal the color underneath it."
        confirmLabel="Remove"
        onConfirm={() => { updateSettings({ backgroundImage: undefined }); setShowRemoveBgImageConfirm(false); }}
      />
    </>
  );
};
