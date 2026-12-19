import React, { useState, useEffect, useRef, useCallback } from 'react';
import { ChevronLeft, Undo, Redo, Bold, Italic, Underline, Strikethrough, Save, Check, Palette } from './ui';
import type { MoodEntry, MoodColor } from './types';
import { formatDate, formatDisplayDate, rgbStringToHex } from './utils';
import { normalizeDiary, extractHTML, sanitizeHTML, stripForeignFormatting } from './rich-text';
import { MoodSelector, MoodPalette } from './MoodComponents';
import { useStore, getState } from './store';

const HISTORY_DEBOUNCE_MS = 500;
const MAX_HISTORY = 500;

interface EditorState { diary: string; mood: MoodColor }

// Undo/redo over snapshots of the whole editor state.
function useUndoRedo(initial: EditorState) {
  const historyRef = useRef<EditorState[]>([initial]);
  const indexRef = useRef(0);
  const [position, setPosition] = useState({ canUndo: false, canRedo: false });

  const syncPosition = () => setPosition({
    canUndo: indexRef.current > 0,
    canRedo: indexRef.current < historyRef.current.length - 1,
  });

  const record = useCallback((state: EditorState) => {
    const current = historyRef.current[indexRef.current];
    if (current.diary === state.diary && current.mood === state.mood) return;
    const next = [...historyRef.current.slice(0, indexRef.current + 1), state].slice(-MAX_HISTORY);
    historyRef.current = next;
    indexRef.current = next.length - 1;
    syncPosition();
  }, []);

  const step = useCallback((delta: -1 | 1): EditorState | null => {
    const target = indexRef.current + delta;
    if (target < 0 || target >= historyRef.current.length) return null;
    indexRef.current = target;
    syncPosition();
    return historyRef.current[target];
  }, []);

  return { record, step, ...position };
}

const preventFocusLoss = (e: React.MouseEvent) => e.preventDefault();

export const EntryEditor: React.FC<{
  onClose: () => void;
  date: Date;
  entry?: MoodEntry;
  // Returns false when the entry could not be written to storage.
  onSave: (entry: MoodEntry) => boolean;
  // Lets the parent (Android back button) close the editor through the same
  // save-then-close path as the on-screen button.
  closeRef: React.MutableRefObject<(() => void) | null>;
}> = ({ onClose, date, entry, onSave, closeRef }) => {
  const customLabels = useStore(s => s.settings.customLabels);
  const [mood, setMood] = useState<MoodColor>(entry?.mood ?? 'grey');
  const moodRef = useRef(mood);
  // The contentEditable is uncontrolled and is the only copy of the text: it is
  // seeded once with this HTML and afterwards changed only by the user and
  // undo/redo. Nothing is copied into React state while typing.
  const [initialHtml] = useState(() => normalizeDiary(entry?.diary ?? ''));
  const contentEditableRef = useRef<HTMLDivElement>(null);

  const [showColorPicker, setShowColorPicker] = useState(false);
  const showColorPickerRef = useRef(false);
  showColorPickerRef.current = showColorPicker;
  const toolbarRef = useRef<HTMLDivElement>(null);
  const colorPickerContainerRef = useRef<HTMLDivElement>(null);
  const colorPickerRef = useRef<HTMLDivElement>(null);
  const fakeHighlightRef = useRef<HTMLElement | null>(null);
  const historyTimerRef = useRef<ReturnType<typeof setTimeout>>();

  const { record, step, canUndo, canRedo } = useUndoRedo({ diary: initialHtml, mood: entry?.mood ?? 'grey' });
  const formattedDate = formatDisplayDate(date);

  const readState = useCallback((): EditorState => ({
    diary: contentEditableRef.current ? extractHTML(contentEditableRef.current) : initialHtml,
    mood: moodRef.current,
  }), [initialHtml]);

  // Undo history takes a snapshot once typing pauses.
  const scheduleSnapshot = useCallback(() => {
    clearTimeout(historyTimerRef.current);
    historyTimerRef.current = setTimeout(() => record(readState()), HISTORY_DEBOUNCE_MS);
  }, [record, readState]);
  useEffect(() => () => clearTimeout(historyTimerRef.current), []);

  const changeMood = (next: MoodColor) => {
    moodRef.current = next;
    setMood(next);
    scheduleSnapshot();
  };

  const { savedSelectionRef, activeFormats, tint, clearActive, syncActive, saveSelection, applyFormatting, applyColor } =
    useRichTextEditor(contentEditableRef, scheduleSnapshot);

  // While the palette is open the selection is shown as a highlight mark,
  // because the real selection is lost when focus moves to the palette.
  const insertFakeHighlight = () => {
    const saved = savedSelectionRef.current;
    if (!saved || saved.collapsed) return;
    try {
      const range = saved.cloneRange();
      const mark = document.createElement('mark');
      mark.style.cssText = 'background:color-mix(in srgb,var(--c-accent) 40%,transparent);color:inherit;border-radius:2px;';
      range.surroundContents(mark);
      fakeHighlightRef.current = mark;
      const marked = document.createRange();
      marked.selectNodeContents(mark);
      savedSelectionRef.current = marked;
    } catch {
      // surroundContents throws for ranges that partially select an element
    }
  };

  const removeFakeHighlight = useCallback(() => {
    const mark = fakeHighlightRef.current;
    fakeHighlightRef.current = null;
    if (!mark) return;
    const parent = mark.parentNode;
    // React/undo may have rewritten the editor while the palette was open; the
    // saved selection then points at detached nodes and must be dropped.
    if (!parent) { savedSelectionRef.current = null; return; }
    const first = mark.firstChild;
    const last = mark.lastChild;
    while (mark.firstChild) parent.insertBefore(mark.firstChild, mark);
    parent.removeChild(mark);
    if (first && last) {
      const restored = document.createRange();
      restored.setStartBefore(first);
      restored.setEndAfter(last);
      savedSelectionRef.current = restored;
    }
    scheduleSnapshot();
  }, [savedSelectionRef, scheduleSnapshot]);

  // Keep the toolbar (and palette) above the on-screen keyboard.
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    let raf: number | undefined;
    let toolbarFixed = false;
    let pickerFixed = false;

    const setFixed = (el: HTMLElement, fixed: boolean, bottom = 0, zIndex = 0) => {
      const s = el.style;
      s.position = fixed ? 'fixed' : '';
      s.left = fixed ? '0' : '';
      s.right = fixed ? '0' : '';
      s.bottom = fixed ? `${bottom}px` : '';
      s.zIndex = fixed ? String(zIndex) : '';
      s.transition = fixed ? 'bottom .15s ease-out' : '';
    };

    const update = () => {
      if (raf) cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const keyboardHeight = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
        const isKeyboard = keyboardHeight > 50;

        const toolbar = toolbarRef.current;
        if (toolbar && isKeyboard !== toolbarFixed) {
          toolbarFixed = isKeyboard;
          Object.assign(toolbar.style, isKeyboard
            ? { backgroundColor: 'var(--c-base)', borderTop: '1px solid rgba(128,128,128,0.2)', padding: '8px 16px' }
            : { backgroundColor: '', borderTop: '', padding: '' });
        }
        if (toolbar && isKeyboard) setFixed(toolbar, true, keyboardHeight, 100);
        else if (toolbar) setFixed(toolbar, false);

        const picker = colorPickerContainerRef.current;
        if (picker) {
          const wantFixed = isKeyboard && showColorPickerRef.current;
          if (wantFixed) setFixed(picker, true, keyboardHeight + 56, 101);
          else if (pickerFixed) setFixed(picker, false);
          pickerFixed = wantFixed;
        }
      });
    };

    vv.addEventListener('resize', update);
    vv.addEventListener('scroll', update);
    update();
    return () => {
      if (raf) cancelAnimationFrame(raf);
      vv.removeEventListener('resize', update);
      vv.removeEventListener('scroll', update);
      if (toolbarRef.current) setFixed(toolbarRef.current, false);
      if (colorPickerContainerRef.current) setFixed(colorPickerContainerRef.current, false);
    };
  }, []);

  // Tapping outside the palette closes it.
  useEffect(() => {
    if (!showColorPicker) return;
    const handler = (e: MouseEvent) => {
      const target = e.target as Node;
      if (colorPickerRef.current?.contains(target) || colorPickerContainerRef.current?.contains(target)) return;
      removeFakeHighlight();
      setShowColorPicker(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [showColorPicker, removeFakeHighlight]);

  const travelHistory = (direction: 'undo' | 'redo') => {
    clearTimeout(historyTimerRef.current);
    record(readState()); // commit edits still waiting on the debounce so undo never skips them
    const target = step(direction === 'undo' ? -1 : 1);
    if (!target) return;
    moodRef.current = target.mood;
    setMood(target.mood);
    if (contentEditableRef.current) contentEditableRef.current.innerHTML = target.diary;
  };

  const handleContentKeyDown = (e: React.KeyboardEvent) => {
    // Skip while an IME composition is active: some input methods synthesize
    // these keys mid-composition and must be left to confirm their text.
    if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
    if (e.ctrlKey || e.metaKey) {
      const key = e.key.toLowerCase();
      if (key === 'b' || key === 'i' || key === 'u' || key === 's') {
        e.preventDefault();
        applyFormatting(
          key === 'b' ? 'bold' : key === 'i' ? 'italic' : key === 'u' ? 'underline' : 'strikeThrough',
        );
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      // insertLineBreak is not supported in Firefox; fall back to insertHTML.
      if (!document.execCommand('insertLineBreak')) document.execCommand('insertHTML', false, '<br>');
    }
  };

  // Pasted and dropped content is sanitized to what the editor itself produces.
  // Copies made inside DigiMood carry data-mood and keep their colors; anything
  // else comes from outside, so colors are stripped while bold/italic/underline
  // are kept.
  const insertSanitized = (data: DataTransfer) => {
    contentEditableRef.current?.focus();
    const html = data.getData('text/html');
    if (!html) {
      document.execCommand('insertText', false, data.getData('text/plain'));
      return;
    }
    const isInternal = /data-mood=/.test(html);
    document.execCommand('insertHTML', false, isInternal ? sanitizeHTML(html) : stripForeignFormatting(html));
  };

  const handlePaste = (e: React.ClipboardEvent) => {
    e.preventDefault();
    insertSanitized(e.clipboardData);
  };

  // A drop would otherwise put the source's raw markup into the diary. Text
  // dragged within the editor is already clean and keeps the native move.
  const draggingInside = useRef(false);
  const handleDrop = (e: React.DragEvent) => {
    const inside = draggingInside.current;
    draggingInside.current = false; // dragend may not fire once a move removed its source
    if (inside) return;
    e.preventDefault();
    const point = document.caretRangeFromPoint?.(e.clientX, e.clientY);
    if (point) {
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(point);
    }
    insertSanitized(e.dataTransfer);
  };

  // relatedTarget is where focus is going, known synchronously, so there is no
  // need to wait a tick for document.activeElement to settle.
  const handleBlur = (e: React.FocusEvent) => {
    if (colorPickerRef.current?.contains(e.relatedTarget as Node | null)) return;
    clearActive();
  };

  const chooseColor = (color: string | null, moodName?: string) => {
    removeFakeHighlight();
    applyColor(color, moodName);
  };

  const buildEntry = (): MoodEntry => ({ date: formatDate(date), mood, diary: normalizeDiary(readState().diary) });

  // Saving is instant, so confirm it by briefly swapping the icon for a check.
  const [justSaved, setJustSaved] = useState(false);
  const savedTimerRef = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(savedTimerRef.current), []);
  const handleSave = () => {
    if (!onSave(buildEntry())) return; // the failure has already been announced
    clearTimeout(savedTimerRef.current);
    setJustSaved(true);
    savedTimerRef.current = setTimeout(() => setJustSaved(false), 900);
  };

  const handleClose = () => { onSave(buildEntry()); onClose(); };

  useEffect(() => {
    closeRef.current = handleClose;
    return () => { closeRef.current = null; };
  });

  const toggleColorPicker = () => {
    if (showColorPicker) {
      removeFakeHighlight();
      setShowColorPicker(false);
    } else {
      saveSelection();
      insertFakeHighlight();
      setShowColorPicker(true);
    }
  };

  const formatButton = (command: 'bold' | 'italic' | 'underline' | 'strikeThrough', title: string, icon: React.ReactNode) => (
    <button
      onMouseDown={preventFocusLoss}
      onClick={() => applyFormatting(command)}
      className={`diary-action-button ${activeFormats[command === 'strikeThrough' ? 'strike' : command] ? 'diary-action-active' : ''}`}
      title={title}
      type="button"
    >
      {icon}
    </button>
  );

  return (
    <div className="fixed inset-0 modal-backdrop flex items-center justify-center p-0 z-50">
      <div className="diary-modal-container" style={{ paddingTop: 'var(--sat)', paddingBottom: 'var(--sab)' }}>
        <div className="header-container diary-header">
          <button onMouseDown={preventFocusLoss} onClick={handleClose} className="btn-icon" title="Close">
            <ChevronLeft size={24} />
          </button>
          <h2 className="header-title">{formattedDate}</h2>
          <button onMouseDown={preventFocusLoss} onClick={handleSave} className="btn-icon" title="Save">
            {justSaved
              ? <Check size={24} className="save-check-pop" style={{ color: 'var(--c-accent)' }} />
              : <Save size={24} />}
          </button>
        </div>

        <div className="diary-content-compact">
          <div className="diary-mood-section" style={{ backgroundColor: 'var(--c-base)' }}>
            <h3 className="diary-mood-title">How are you feeling?</h3>
            <div className="diary-mood-selector">
              <div className="w-full flex flex-col items-center gap-0.5">
                <MoodSelector selectedMood={mood} onMoodChange={changeMood} date={date} />
                <div className="diary-mood-label mt-1">{customLabels[mood]}</div>
              </div>
            </div>
          </div>

          <div className="diary-textarea-container-compact">
            <div className="flex-1 min-h-0 relative">
              <div
                ref={contentEditableRef}
                contentEditable
                onInput={scheduleSnapshot}
                onKeyDown={handleContentKeyDown}
                onPaste={handlePaste}
                onDragStart={() => { draggingInside.current = true; }}
                onDragEnd={() => { draggingInside.current = false; }}
                onDrop={handleDrop}
                onBlur={e => { handleBlur(e); handleSave(); }}
                onFocus={syncActive}
                className={`diary-textarea${showColorPicker ? ' keep-selection' : ''}`}
                aria-label="Diary entry"
                suppressContentEditableWarning
                data-placeholder="Today, I..."
                dangerouslySetInnerHTML={{ __html: initialHtml }}
              />
            </div>

            {showColorPicker && (
              <div ref={colorPickerContainerRef} className="flex justify-center">
                <MoodPalette
                  activeColor={tint?.color ?? null}
                  activeMood={tint?.mood ?? null}
                  onColorSelect={chooseColor}
                  onColorClear={() => chooseColor(null)}
                />
              </div>
            )}
            <div ref={toolbarRef} className="diary-actions-compact">
              <div className="flex gap-1">
                {formatButton('bold', 'Bold (Ctrl+B)', <Bold size={18} />)}
                {formatButton('italic', 'Italic (Ctrl+I)', <Italic size={18} />)}
                {formatButton('underline', 'Underline (Ctrl+U)', <Underline size={18} />)}
                {formatButton('strikeThrough', 'Strikethrough (Ctrl+S)', <Strikethrough size={18} />)}
                <div className="flex items-center" ref={colorPickerRef}>
                  <button
                    onMouseDown={preventFocusLoss}
                    onClick={toggleColorPicker}
                    className={`diary-action-button ${tint ? 'diary-action-active' : ''}`}
                    title="Text Color"
                    type="button"
                  >
                    <Palette size={18} style={{ color: tint?.color }} />
                  </button>
                </div>
              </div>

              <div className="flex gap-1">
                <button onMouseDown={preventFocusLoss} onClick={() => travelHistory('undo')} disabled={!canUndo} className={`diary-action-button ${!canUndo ? 'diary-action-disabled' : ''}`} title="Undo"><Undo size={18} /></button>
                <button onMouseDown={preventFocusLoss} onClick={() => travelHistory('redo')} disabled={!canRedo} className={`diary-action-button ${!canRedo ? 'diary-action-disabled' : ''}`} title="Redo"><Redo size={18} /></button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

const isColoredWrapper = (node: Node | null): node is HTMLElement =>
  node instanceof HTMLSpanElement && !!(node.style.color || node.dataset.mood);

const indexIn = (node: Node) => Array.from(node.parentNode!.childNodes).indexOf(node as ChildNode);

// Removes colored wrappers that the range left empty and re-anchors the range
// when its own container goes away. Otherwise an outer color keeps showing
// through once the inner one is cleared, and a new color nests inside the old.
function pruneEmptyColoredAncestors(range: Range): void {
  let node: Node | null = range.startContainer;
  while (node?.parentNode) {
    const parent: Node = node.parentNode;
    if (isColoredWrapper(node)) {
      if (node.firstChild) return; // unselected content remains, so its color stays
      if (node.contains(range.startContainer)) {
        range.setStart(parent, indexIn(node));
        range.collapse(true);
      }
      parent.removeChild(node);
    }
    node = parent;
  }
}

// With nothing selected, "clear" un-colors the whole colored run at the caret.
function clearCaretColor(range: Range): void {
  let run: Node | null = range.startContainer;
  while (run && !isColoredWrapper(run)) run = run.parentNode;
  if (!run) {
    // Browsers often park the caret just after a colored run, so also look one position back.
    const { startContainer, startOffset } = range;
    const prev = startContainer.nodeType === Node.TEXT_NODE
      ? (startOffset === 0 ? startContainer.previousSibling : null)
      : (startOffset > 0 ? startContainer.childNodes[startOffset - 1] : null);
    if (isColoredWrapper(prev)) run = prev;
  }
  if (!run) return;
  const whole = document.createRange();
  whole.selectNodeContents(run);
  clearColorInRange(whole);
}

// Strips color from every span at any depth, unwrapping spans left bare.
// Bold/italic/underline elements are untouched.
function stripColorWraps(root: ParentNode): void {
  root.querySelectorAll('span').forEach(span => {
    span.style.color = '';
    delete span.dataset.mood;
    if (!span.getAttribute('style')) span.replaceWith(...Array.from(span.childNodes));
  });
}

// After extraction the insertion point can still sit inside a colored wrapper
// whose unselected remainder must keep its color (a selection inside one span
// never splits it). Split each colored ancestor at the point, re-wrapping the
// trailing remainder in a copy, so reinserted content lands outside any wrapper.
function splitColoredAncestorsAtPoint(range: Range): void {
  for (;;) {
    let wrapper: Node | null = range.startContainer;
    while (wrapper && !isColoredWrapper(wrapper)) wrapper = wrapper.parentNode;
    const parent = wrapper?.parentNode;
    if (!wrapper || !parent) return;

    const index = indexIn(wrapper);
    const tail = document.createRange();
    tail.setStart(range.startContainer, range.startOffset);
    tail.setEnd(wrapper, wrapper.childNodes.length);
    const tailFragment = tail.collapsed ? null : tail.extractContents();

    let insertIndex = index + 1;
    if (!wrapper.firstChild) {
      parent.removeChild(wrapper);
      insertIndex = index;
    } else if (tailFragment) {
      const remainder = wrapper.cloneNode(false);
      remainder.appendChild(tailFragment);
      parent.insertBefore(remainder, wrapper.nextSibling);
    }
    range.setStart(parent, insertIndex);
    range.collapse(true);
  }
}

// extractContents splits partially selected spans at the boundaries, so the
// fragment holds exactly the content that loses its color while unselected
// text in the same span keeps it.
function clearColorInRange(range: Range): void {
  const fragment = range.extractContents();
  stripColorWraps(fragment);
  splitColoredAncestorsAtPoint(range);

  const first = fragment.firstChild;
  const last = fragment.lastChild;
  range.insertNode(fragment);

  // Keep the content selected so a different color can be applied right away.
  if (first && last) {
    const restored = document.createRange();
    restored.setStartBefore(first);
    restored.setEndAfter(last);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(restored);
  }
}

const NO_FORMATS = { bold: false, italic: false, underline: false, strike: false };

function useRichTextEditor(contentRef: React.RefObject<HTMLDivElement>, onContentChange: () => void) {
  const savedSelectionRef = useRef<Range | null>(null);
  const [activeFormats, setActiveFormats] = useState(NO_FORMATS);
  const [tint, setTint] = useState<{ color: string; mood: string | null } | null>(null);
  // The caret position at which a bare-caret format toggle was just applied.
  // Until the caret moves, the browser's own format state lags the toggle, so
  // selectionchange must not overwrite the toggled state with it.
  const toggledCaretRef = useRef<{ node: Node; offset: number } | null>(null);

  const saveSelection = () => {
    const sel = window.getSelection();
    if (sel?.rangeCount) savedSelectionRef.current = sel.getRangeAt(0).cloneRange();
  };

  const restoreSelection = () => {
    const el = contentRef.current;
    if (!el) return;
    el.focus();
    const saved = savedSelectionRef.current;
    if (!saved) return;
    // A selection captured before a re-render can point at detached nodes;
    // restoring it would make edits vanish, so drop it and use the caret.
    if (!el.contains(saved.startContainer) || !el.contains(saved.endContainer)) {
      savedSelectionRef.current = null;
      return;
    }
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(saved);
  };

  // The nearest colored span around a node, if any.
  const tintAt = (node: Node | null) => {
    for (let cur = node; cur && cur !== contentRef.current; cur = cur.parentNode) {
      if (isColoredWrapper(cur) && cur.style.color) {
        // Mood text shows the live palette color, not the one stored when it was applied.
        const mood = cur.dataset.mood ?? null;
        const palette: Record<string, string> = getState().settings.customColors.moods;
        return { color: mood && palette[mood] ? palette[mood] : rgbStringToHex(cur.style.color), mood };
      }
    }
    return null;
  };

  const clearActive = () => {
    setActiveFormats(NO_FORMATS);
    setTint(null);
  };

  const syncActive = () => {
    if (!contentRef.current?.contains(document.activeElement)) return;
    // selectionchange fires on every caret move; only re-render on a real change.
    const next = {
      bold: document.queryCommandState('bold'),
      italic: document.queryCommandState('italic'),
      underline: document.queryCommandState('underline'),
      strike: document.queryCommandState('strikeThrough'),
    };
    setActiveFormats(prev => (prev.bold === next.bold && prev.italic === next.italic && prev.underline === next.underline && prev.strike === next.strike ? prev : next));
    const sel = window.getSelection();
    if (sel?.rangeCount) {
      const nextTint = tintAt(sel.anchorNode);
      setTint(prev => (prev?.color === nextTint?.color && prev?.mood === nextTint?.mood ? prev : nextTint));
    }
  };

  const applyFormatting = (command: 'bold' | 'italic' | 'underline' | 'strikeThrough') => {
    const el = contentRef.current;
    if (!el) return;
    restoreSelection();
    const sel = window.getSelection();
    const collapsedBefore = !sel?.rangeCount || sel.getRangeAt(0).collapsed;
    document.execCommand(command);
    onContentChange();
    saveSelection();
    // At a bare caret the browser's own state lags behind the toggle.
    if (collapsedBefore) {
      const fmt = command === 'strikeThrough' ? 'strike' : command;
      setActiveFormats(prev => ({ ...prev, [fmt]: !prev[fmt] }));
      const caret = window.getSelection();
      toggledCaretRef.current = caret?.anchorNode ? { node: caret.anchorNode, offset: caret.anchorOffset } : null;
    } else syncActive();
  };

  // Colors are applied as plain spans: execCommand foreColor emits <font>
  // nesting that clobbers adjacent bold/italic structure, and removeFormat
  // would wipe bold/italic too, so removal is a surgical DOM walk.
  const applyColor = (color: string | null, moodName?: string) => {
    const el = contentRef.current;
    if (!el) return;
    restoreSelection();
    const sel = window.getSelection();
    if (!sel?.rangeCount) return;
    const range = sel.getRangeAt(0);

    if (color === null) {
      if (range.collapsed) clearCaretColor(range);
      else clearColorInRange(range);
    } else if (!range.collapsed) {
      const span = document.createElement('span');
      span.style.color = color;
      if (moodName) span.dataset.mood = moodName;
      const fragment = range.extractContents();
      stripColorWraps(fragment); // the new color wins, and spans never nest
      span.append(fragment);
      pruneEmptyColoredAncestors(range);
      range.insertNode(span);
      sel.removeAllRanges();
      const selected = document.createRange();
      selected.selectNodeContents(span);
      sel.addRange(selected);
    }
    // At a bare caret nothing is written yet; the choice is only remembered.
    setTint(color === null ? null : { color, mood: moodName || null });
    saveSelection();
    onContentChange();
  };

  useEffect(() => {
    const onSelectionChange = () => {
      if (!contentRef.current?.contains(document.activeElement)) return;
      saveSelection();
      const toggled = toggledCaretRef.current;
      const sel = window.getSelection();
      if (toggled && sel?.anchorNode === toggled.node && sel.anchorOffset === toggled.offset) return;
      toggledCaretRef.current = null;
      syncActive();
    };
    document.addEventListener('selectionchange', onSelectionChange);
    return () => document.removeEventListener('selectionchange', onSelectionChange);
    // Both handlers only touch refs, state setters and the DOM, so the first render's copies stay valid.
  }, []);

  return { savedSelectionRef, activeFormats, tint, clearActive, syncActive, saveSelection, applyFormatting, applyColor };
}
