import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useFlingGuardRef } from './swipe';

// Inline SVG icons (Lucide shapes).

type IconProps = React.SVGProps<SVGSVGElement> & { size?: number };

const makeIcon = (children: React.ReactNode) => {
  const Icon = ({ size = 24, ...props }: IconProps) => (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      {...props}
    >
      {children}
    </svg>
  );
  return Icon;
};

export const Bold = makeIcon(<path d="M6 12h9a4 4 0 0 1 0 8H7a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h7a4 4 0 0 1 0 8" />);
export const Calendar = makeIcon(
  <>
    <rect width="18" height="18" x="3" y="4" rx="2" />
    <path d="M16 2v4" />
    <path d="M8 2v4" />
    <path d="M3 10h18" />
  </>
);
export const Check = makeIcon(<path d="M20 6 9 17l-5-5" />);
export const ChevronDown = makeIcon(<path d="m6 9 6 6 6-6" />);
export const ChevronLeft = makeIcon(<path d="m15 18-6-6 6-6" />);
export const ChevronUp = makeIcon(<path d="m18 15-6-6-6 6" />);
export const Download = makeIcon(
  <>
    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
    <polyline points="7 10 12 15 17 10" />
    <line x1="12" x2="12" y1="15" y2="3" />
  </>
);
export const Grid3x3 = makeIcon(
  <>
    <rect width="18" height="18" x="3" y="3" rx="2" />
    <path d="M3 9h18" />
    <path d="M3 15h18" />
    <path d="M9 3v18" />
    <path d="M15 3v18" />
  </>
);
export const Heart = makeIcon(
  <path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z" />
);
export const Image = makeIcon(
  <>
    <rect width="18" height="18" x="3" y="3" rx="2" ry="2" />
    <circle cx="9" cy="9" r="2" />
    <path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21" />
  </>
);
export const Italic = makeIcon(
  <>
    <line x1="19" x2="10" y1="4" y2="4" />
    <line x1="14" x2="5" y1="20" y2="20" />
    <line x1="15" x2="9" y1="4" y2="20" />
  </>
);
export const List = makeIcon(
  <>
    <line x1="8" x2="21" y1="6" y2="6" />
    <line x1="8" x2="21" y1="12" y2="12" />
    <line x1="8" x2="21" y1="18" y2="18" />
    <line x1="3" x2="3.01" y1="6" y2="6" />
    <line x1="3" x2="3.01" y1="12" y2="12" />
    <line x1="3" x2="3.01" y1="18" y2="18" />
  </>
);
export const Minus = makeIcon(<path d="M5 12h14" />);
export const Moon = makeIcon(<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />);
export const Palette = makeIcon(
  <>
    <circle cx="13.5" cy="6.5" r=".5" fill="currentColor" />
    <circle cx="17.5" cy="10.5" r=".5" fill="currentColor" />
    <circle cx="8.5" cy="7.5" r=".5" fill="currentColor" />
    <circle cx="6.5" cy="12.5" r=".5" fill="currentColor" />
    <path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.675-1.688h1.5c3.045 0 5.552-2.508 5.552-5.552S19.045 2 12 2z" />
  </>
);
export const Pencil = makeIcon(<path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />);
export const Plus = makeIcon(
  <>
    <path d="M5 12h14" />
    <path d="M12 5v14" />
  </>
);
export const Redo = makeIcon(
  <>
    <path d="M21 7v6h-6" />
    <path d="M3 17a9 9 0 0 1 9-9 9 9 0 0 1 6 2.3l3 2.7" />
  </>
);
export const RotateCcw = makeIcon(
  <>
    <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
    <path d="M3 3v5h5" />
  </>
);
export const Save = makeIcon(
  <>
    <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z" />
    <polyline points="17 21 17 13 7 13 7 21" />
    <polyline points="7 3 7 8 15 8" />
  </>
);
export const Search = makeIcon(
  <>
    <circle cx="11" cy="11" r="8" />
    <path d="m21 21-4.3-4.3" />
  </>
);
export const Settings = makeIcon(
  <>
    <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
    <circle cx="12" cy="12" r="3" />
  </>
);
export const Share2 = makeIcon(
  <>
    <circle cx="18" cy="5" r="3" />
    <circle cx="6" cy="12" r="3" />
    <circle cx="18" cy="19" r="3" />
    <line x1="8.59" x2="15.42" y1="13.51" y2="17.49" />
    <line x1="15.41" x2="8.59" y1="6.51" y2="10.49" />
  </>
);
export const Strikethrough = makeIcon(
  <>
    <path d="M16 4H9a3 3 0 0 0-2.83 4" />
    <path d="M14 12a4 4 0 0 1 0 8H6" />
    <line x1="4" x2="20" y1="12" y2="12" />
  </>
);
export const Sun = makeIcon(
  <>
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2v2" />
    <path d="M12 20v2" />
    <path d="m4.93 4.93 1.41 1.41" />
    <path d="m17.66 17.66 1.41 1.41" />
    <path d="M2 12h2" />
    <path d="M20 12h2" />
    <path d="m6.34 17.66-1.41 1.41" />
    <path d="m19.07 4.93-1.41 1.41" />
  </>
);
export const Trash2 = makeIcon(
  <>
    <path d="M3 6h18" />
    <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
    <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
    <line x1="10" x2="10" y1="11" y2="17" />
    <line x1="14" x2="14" y1="11" y2="17" />
  </>
);
export const Type = makeIcon(
  <>
    <polyline points="4 7 4 4 20 4 20 7" />
    <line x1="9" x2="15" y1="20" y2="20" />
    <line x1="12" x2="12" y1="4" y2="20" />
  </>
);
export const Underline = makeIcon(
  <>
    <path d="M6 4v6a6 6 0 0 0 12 0V4" />
    <line x1="4" x2="20" y1="20" y2="20" />
  </>
);
export const Undo = makeIcon(
  <>
    <path d="M3 7v6h6" />
    <path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13" />
  </>
);
export const Upload = makeIcon(
  <>
    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
    <polyline points="17 8 12 3 7 8" />
    <line x1="12" x2="12" y1="3" y2="15" />
  </>
);
export const X = makeIcon(
  <>
    <path d="M18 6 6 18" />
    <path d="m6 6 12 12" />
  </>
);

// --- Shared UI primitives ---

export const Button: React.FC<
  React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary'; size?: 'sm' | 'md' }
> = ({ variant = 'secondary', size = 'md', className = '', ...props }) => (
  <button {...props} className={`btn-base button-${variant}${size === 'sm' ? ' button-sm' : ''} ${className}`} />
);

export const IconButton: React.FC<
  React.ButtonHTMLAttributes<HTMLButtonElement> & { icon: React.ReactNode; size?: 'md' | 'lg' }
> = ({ icon, size = 'md', className = '', ...props }) => (
  <button {...props} className={`icon-button icon-button-${size} ${className}`}>
    {icon}
  </button>
);

// Currently open modals, in the order they opened. Escape and the Android back
// button only ever act on the last one, so a single press never closes a whole
// stack of popups (settings behind the color picker behind a confirmation).
const modalStack: { close: () => void }[] = [];

/** Closes the topmost open modal; false when none is open. */
export const closeTopModal = (): boolean => {
  const top = modalStack[modalStack.length - 1];
  top?.close();
  return top !== undefined;
};

export const Modal: React.FC<{
  isOpen: boolean;
  onClose: () => void;
  title?: React.ReactNode;
  // Accessible name for dialogs whose title is not plain text (or that have none).
  label?: string;
  children: React.ReactNode;
  size?: 'sm' | 'md' | 'lg';
  showCloseButton?: boolean;
}> = ({ isOpen, onClose, title, label, children, size = 'md', showCloseButton = true }) => {
  // Callers pass inline arrows; the stack entry reads the latest one through a
  // ref so a re-render never re-registers the modal (which would move it to the top).
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!isOpen) return;
    const entry = { close: () => onCloseRef.current() };
    modalStack.push(entry);
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && modalStack[modalStack.length - 1] === entry) entry.close();
    };
    document.addEventListener('keydown', handler);
    return () => {
      modalStack.splice(modalStack.indexOf(entry), 1);
      document.removeEventListener('keydown', handler);
    };
  }, [isOpen]);

  if (!isOpen) return null;
  return (
    <div className="modal-overlay">
      <div role="dialog" aria-modal="true" aria-label={label} className={`modal-card-base shadow-2xl w-full modal-size-${size} modal-content-scrollable`}>
        {(title || showCloseButton) && (
          <div className="modal-header">
            {title && <h2 className="text-xl font-bold">{title}</h2>}
            {showCloseButton && <IconButton icon={<X size={20} />} onClick={onClose} className="ml-auto" aria-label="Close" />}
          </div>
        )}
        <div className="modal-content">{children}</div>
      </div>
    </div>
  );
};

export const ConfirmModal: React.FC<{
  isOpen: boolean;
  onClose: () => void;
  icon?: string;
  title: string;
  description: string;
  confirmLabel: string;
  onConfirm: () => void;
}> = ({ isOpen, onClose, icon, title, description, confirmLabel, onConfirm }) => (
  <Modal isOpen={isOpen} onClose={onClose} label={title} showCloseButton={false}>
    <div className="confirm-modal-content">
      {icon && <div className="confirm-modal-icon">{icon}</div>}
      <h3 className="confirm-modal-title">{title}</h3>
      <p className="confirm-modal-description">{description}</p>
    </div>
    <div className="modal-footer">
      <Button onClick={onClose} className="flex-1">Cancel</Button>
      <Button variant="primary" onClick={onConfirm} className="flex-1">{confirmLabel}</Button>
    </div>
  </Modal>
);

// Day-view list scroller with a touch-draggable overlay scrollbar. Scrolling
// moves the thumb straight in the DOM (no React render per scroll event); state
// only changes when the thumb's size or visibility does.
const MIN_THUMB = 40;

export const ScrollArea: React.FC<{ children: React.ReactNode; className?: string }> = ({ children, className = '' }) => {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const thumbRef = useRef<HTMLDivElement>(null);
  const dragPointerRef = useRef<number | null>(null);
  const [thumbSize, setThumbSize] = useState(0); // 0 = nothing to scroll
  const [dragging, setDragging] = useState(false);

  const sync = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const H = el.clientHeight;
    const S = el.scrollHeight;
    const size = S <= H + 1 ? 0 : Math.max(MIN_THUMB, (H / S) * H);
    setThumbSize(size);
    if (size && thumbRef.current) {
      thumbRef.current.style.transform = `translateY(${(el.scrollTop / (S - H)) * (H - size)}px)`;
    }
  }, []);

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(sync);
    ro.observe(el);
    if (el.firstElementChild) ro.observe(el.firstElementChild);
    return () => ro.disconnect();
  }, [sync]);

  // The thumb mounts after the first measurement, so place it once it exists.
  useLayoutEffect(() => {
    const el = scrollerRef.current;
    if (!el || !thumbSize || !thumbRef.current) return;
    const H = el.clientHeight;
    thumbRef.current.style.transform = `translateY(${(el.scrollTop / (el.scrollHeight - H)) * (H - thumbSize)}px)`;
  }, [thumbSize]);

  const followPointer = (clientY: number) => {
    const el = scrollerRef.current;
    const track = trackRef.current;
    if (!el || !track || !thumbSize) return;
    const H = el.clientHeight;
    const t = Math.min(Math.max(clientY - track.getBoundingClientRect().top - thumbSize / 2, 0), H - thumbSize);
    el.scrollTop = (t / (H - thumbSize)) * (el.scrollHeight - H);
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    dragPointerRef.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    followPointer(e.clientY);
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragPointerRef.current !== e.pointerId) return;
    e.preventDefault();
    followPointer(e.clientY);
  };

  const endDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragPointerRef.current !== e.pointerId) return;
    dragPointerRef.current = null;
    setDragging(false);
  };

  const stopTouch = (e: React.TouchEvent) => e.stopPropagation();
  // The track drags with touch-action:none, which would swallow the next tap (see guardFling).
  const guardTrack = useFlingGuardRef<HTMLDivElement>();
  const setTrack = useCallback((el: HTMLDivElement | null) => { trackRef.current = el; guardTrack(el); }, [guardTrack]);

  return (
    <div className={`scroll-area ${className}`}>
      <div ref={scrollerRef} className="scroll-area-scroller" onScroll={sync}>{children}</div>
      {thumbSize > 0 && (
        <div
          ref={setTrack}
          className={`scrollbar-track${dragging ? ' scrollbar-track-dragging' : ''}`}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onTouchStart={stopTouch}
          onTouchMove={stopTouch}
          onTouchEnd={stopTouch}
        >
          <div ref={thumbRef} className="scrollbar-thumb" style={{ height: thumbSize }} />
        </div>
      )}
    </div>
  );
};
