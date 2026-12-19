import React, { useRef, useState, useCallback, useEffect, useLayoutEffect, useMemo, startTransition } from 'react';

const SWIPE_DEADZONE = 8;

type Axis = 'horizontal' | 'vertical';
type Point = { x: number; y: number };

const leadingAxis = (dx: number, dy: number): Axis => (Math.abs(dx) >= Math.abs(dy) ? 'horizontal' : 'vertical');
const cancelRaf = (id?: number) => id !== undefined && cancelAnimationFrame(id);
const pastDeadzone = (dx: number, dy: number) => Math.abs(dx) > SWIPE_DEADZONE || Math.abs(dy) > SWIPE_DEADZONE;

// Root cause of "tap twice after every swipe". Chromium turns a flick into a
// fling even where touch-action stops the page from scrolling, and the next
// touch is then spent "stopping" that phantom fling: the tap is swallowed and
// no click fires. A touchmove that is cancelled never becomes a scroll or a
// fling, so nothing is swallowed. React registers touchmove as passive and
// cannot cancel it, hence this native listener. A vertical drag on an element
// that really scrolls (touch-action: pan-y) is left alone: stopping that scroll
// with a tap is normal. Returns the cleanup.
export function guardFling(el: HTMLElement): () => void {
  let sx = 0, sy = 0, lead: Axis | null = null, nativeScrollY = false;
  const onStart = (e: TouchEvent) => {
    if (e.touches.length !== 1) return;
    sx = e.touches[0].clientX;
    sy = e.touches[0].clientY;
    lead = null;
    nativeScrollY = getComputedStyle(el).touchAction.includes('pan-y');
  };
  const onMove = (e: TouchEvent) => {
    if (e.touches.length !== 1 || !e.cancelable) return;
    const dx = e.touches[0].clientX - sx;
    const dy = e.touches[0].clientY - sy;
    if (!pastDeadzone(dx, dy)) return;
    lead ??= leadingAxis(dx, dy);
    if (lead === 'vertical' && nativeScrollY) return;
    e.preventDefault();
  };
  el.addEventListener('touchstart', onStart, { passive: true });
  el.addEventListener('touchmove', onMove, { passive: false });
  return () => {
    el.removeEventListener('touchstart', onStart);
    el.removeEventListener('touchmove', onMove);
  };
}

// Callback ref for elements that mount and unmount on their own.
export function useFlingGuardRef<T extends HTMLElement>() {
  const cleanup = useRef<() => void>();
  return useCallback((el: T | null) => {
    cleanup.current?.();
    cleanup.current = el ? guardFling(el) : undefined;
  }, []);
}

// Card swipe for the day-view list. The direction locks the first time a move
// clears the dead zone, so a vertical scroll that drifts sideways never turns
// into a horizontal swipe mid-gesture.
export function useHorizontalSwipe({ threshold = 60, onSwipe, onDragOffset }: {
  threshold?: number;
  onSwipe: (direction: 'forward' | 'backward') => void;
  onDragOffset?: (offset: number) => void;
}) {
  const g = useRef({ startX: 0, startY: 0, lead: null as Axis | null, offset: 0, dragging: false });
  const onSwipeRef = useRef(onSwipe);
  onSwipeRef.current = onSwipe;
  const onDragOffsetRef = useRef(onDragOffset);
  onDragOffsetRef.current = onDragOffset;

  // Publish the drag offset at most once per frame.
  const rafRef = useRef<number>();
  const cancelFrame = () => {
    cancelRaf(rafRef.current);
    rafRef.current = undefined;
  };
  useEffect(() => cancelFrame, []);

  const begin = (x: number, y: number) => {
    cancelFrame();
    Object.assign(g.current, { startX: x, startY: y, lead: null, offset: 0, dragging: false });
  };

  // Returns true while a horizontal drag is in progress.
  const move = (x: number, y: number): boolean => {
    const s = g.current;
    const dx = x - s.startX;
    const dy = y - s.startY;
    if (!pastDeadzone(dx, dy)) return false;
    s.lead ??= leadingAxis(dx, dy);
    if (s.lead !== 'horizontal') return false;
    s.dragging = true;
    s.offset = dx;
    rafRef.current ??= requestAnimationFrame(() => {
      rafRef.current = undefined;
      onDragOffsetRef.current?.(g.current.offset);
    });
    return true;
  };

  const end = () => {
    cancelFrame();
    const s = g.current;
    if (s.dragging && Math.abs(s.offset) > threshold) onSwipeRef.current(s.offset < 0 ? 'forward' : 'backward');
    Object.assign(s, { lead: null, offset: 0, dragging: false });
  };

  return { begin, move, end, isDragging: () => g.current.dragging };
}

// --- Swipe track: shared engine for the horizontal view carousel and the vertical month/year pager ---

const RUBBERBAND_RESISTANCE = 0.35;
const SWIPE_THRESHOLD_RATIO = 0.12;
const SWIPE_ANIMATION_MS = 300;
const BOUNCE_MS = 250;

function useSwipeTrack(
  axis: 'x' | 'y',
  activeIndex: number,
  itemCount: number,
  onIndexChange: (index: number) => void,
  getContainerSize: (el: HTMLElement) => number,
  pinchEnabled = false,
  onAnimateStart?: (index: number) => void,
) {
  const axisName: Axis = axis === 'x' ? 'horizontal' : 'vertical';
  const containerRef = useRef<HTMLDivElement>(null);
  const gapPx = useRef(0);
  const g = useRef({
    start: 0,
    startCross: 0,
    offset: 0,
    dragging: false,
    lead: null as Axis | null, // locked the first time a move clears the dead zone
    pinching: false,
    multiTouch: false, // a two-finger gesture must never commit as a swipe
  });

  // `offset` is only the settle target of a running animation. The live finger
  // offset never goes through React: each frame writes the track's transform
  // directly (a custom property would restyle every descendant instead), so a
  // drag costs no renders. The caller supplies `transformRef` (px -> transform)
  // and applies it after every render, so React never fights the direct writes.
  const [offset, setOffset] = useState(0);
  const [dragging, setDragging] = useState(false);
  const transformRef = useRef<(px: number) => string>(() => '');
  const offsetRef = useRef(0);
  const draggingRef = useRef(false); // mirrors `dragging` so moves don't re-set state
  const [isAnimating, setIsAnimating] = useState(false);
  const [isBouncing, setIsBouncing] = useState(false);
  const [containerSize, setContainerSize] = useState(0);
  const [internalIndex, setInternalIndex] = useState(activeIndex);

  const onIndexChangeRef = useRef(onIndexChange);
  onIndexChangeRef.current = onIndexChange;
  const onAnimateStartRef = useRef(onAnimateStart);
  onAnimateStartRef.current = onAnimateStart;

  const timeoutRef = useRef<ReturnType<typeof setTimeout>>();
  const rafRef = useRef<number>();

  const measure = useCallback(() => {
    const el = containerRef.current;
    if (!el) return 0;
    const gapRem = parseFloat(getComputedStyle(el).getPropertyValue('--app-gap'));
    gapPx.current = isNaN(gapRem) ? 0 : gapRem * parseFloat(getComputedStyle(document.documentElement).fontSize);
    return getContainerSize(el);
  }, [getContainerSize]);

  const remeasure = useCallback(() => {
    const size = measure();
    if (size > 0) setContainerSize(size);
  }, [measure]);

  // Measure before the first paint, otherwise one frame shows an unmeasured track.
  useLayoutEffect(() => {
    remeasure();
    window.addEventListener('resize', remeasure);
    return () => window.removeEventListener('resize', remeasure);
  }, [remeasure]);

  const animTargetRef = useRef<number | null>(null); // the index a running animation is moving to

  const prevActiveIndexRef = useRef(activeIndex);

  // An external index change (e.g. a header tap mid-swipe) aborts the running
  // animation so its completion timer can't commit a stale index over it.
  // The change the animation itself triggered (commit-at-start echoes back the
  // same target) is not external and must let the animation finish. Only an
  // actual activeIndex change counts as external: the vertical pager keeps a
  // constant index, so the isAnimating flip at animation start must not be
  // read as one, or every swipe there would be aborted before it ran.
  useLayoutEffect(() => {
    const external = prevActiveIndexRef.current !== activeIndex;
    prevActiveIndexRef.current = activeIndex;
    if (!isAnimating) {
      setInternalIndex(activeIndex);
    } else if (external && activeIndex !== animTargetRef.current) {
      clearTimeout(timeoutRef.current);
      animTargetRef.current = null;
      setOffset(0);
      setIsAnimating(false);
      setInternalIndex(activeIndex);
    }
  }, [activeIndex, isAnimating]);

  useEffect(() => () => {
    clearTimeout(timeoutRef.current);
    cancelRaf(rafRef.current);
  }, []);

  useEffect(() => (containerRef.current ? guardFling(containerRef.current) : undefined), []);

  const animateTo = (targetOffset: number, index: number) => {
    clearTimeout(timeoutRef.current);
    animTargetRef.current = index;
    setIsAnimating(true);
    setOffset(targetOffset);
    // Fire at the start so header chrome updates in sync with the transition.
    onAnimateStartRef.current?.(index);
    timeoutRef.current = setTimeout(() => {
      onIndexChangeRef.current(index);
      animTargetRef.current = null;
      setInternalIndex(index);
      setOffset(0);
      setIsAnimating(false);
    }, SWIPE_ANIMATION_MS);
  };

  // A touch (tap or drag) during a running animation finishes it on the spot,
  // so the gesture starts from the settled view instead of a moving one.
  const interruptAnimation = () => {
    if (!isAnimating) return;
    clearTimeout(timeoutRef.current);
    const target = animTargetRef.current;
    animTargetRef.current = null;
    setOffset(0);
    setIsAnimating(false);
    if (target !== null) {
      onIndexChangeRef.current(target);
      setInternalIndex(target);
    }
  };

  // Aborts a pending swipe so its completion timer can't unlock input mid-zoom.
  const cancelAnimation = () => {
    clearTimeout(timeoutRef.current);
    animTargetRef.current = null;
    setOffset(0);
    setIsAnimating(false);
  };

  // Zooms animate outside this engine but must share the animating flag and
  // target, so a mid-zoom index change aborts the same way a swipe does.
  const beginMove = (index: number) => {
    clearTimeout(timeoutRef.current);
    animTargetRef.current = index;
    setIsAnimating(true);
  };
  const endMove = () => {
    animTargetRef.current = null;
    setIsAnimating(false);
  };

  const setDrag = (px: number) => {
    const track = containerRef.current?.firstElementChild as HTMLElement | null;
    if (track) track.style.transform = transformRef.current(offsetRef.current + px);
  };

  offsetRef.current = offset;

  // Runs after every render, so a re-render mid-drag keeps the finger offset.
  useLayoutEffect(() => {
    const track = containerRef.current?.firstElementChild as HTMLElement | null;
    const live = g.current.dragging && g.current.lead === axisName ? g.current.offset : 0;
    if (track) track.style.transform = transformRef.current(offset + live);
  });

  const resetDrag = () => {
    Object.assign(g.current, { dragging: false, lead: null, offset: 0 });
    cancelRaf(rafRef.current);
    draggingRef.current = false;
    setDragging(false);
    setOffset(0);
  };

  const begin = (p: { clientX: number; clientY: number }) => {
    // A plain press must not land a running slide: interrupting here replaces
    // the content under the finger before release, so the click fires on the
    // wrong element and the tap is lost. A developing drag lands it instead —
    // move() interrupts once the dead zone is cleared.
    const [primary, cross] = axis === 'x' ? [p.clientX, p.clientY] : [p.clientY, p.clientX];
    Object.assign(g.current, { start: primary, startCross: cross, offset: 0, dragging: true, lead: null });
  };

  const move = (p: { clientX: number; clientY: number }) => {
    const s = g.current;
    if (!s.dragging) return;
    const [primary, cross] = axis === 'x' ? [p.clientX, p.clientY] : [p.clientY, p.clientX];
    const along = primary - s.start;
    const across = cross - s.startCross;
    const dx = axis === 'x' ? along : across;
    const dy = axis === 'x' ? across : along;
    if (!pastDeadzone(dx, dy)) return;
    s.lead ??= leadingAxis(dx, dy);
    if (s.lead !== axisName) return;
    if (isAnimating) interruptAnimation();
    const atEdge = (activeIndex <= 0 && along > 0) || (activeIndex >= itemCount - 1 && along < 0);
    s.offset = atEdge ? along * RUBBERBAND_RESISTANCE : along;
    cancelRaf(rafRef.current);
    if (!draggingRef.current) { draggingRef.current = true; setDragging(true); }
    rafRef.current = requestAnimationFrame(() => setDrag(s.offset));
  };

  const release = () => {
    const s = g.current;
    if (!s.dragging) return;
    cancelRaf(rafRef.current);
    const { offset: raw, lead, multiTouch } = s;
    Object.assign(s, { dragging: false, lead: null, offset: 0, multiTouch: false });
    // No directional intent (a plain tap or jitter) settles nothing: resetting
    // the offset here would yank a running animation back to its start panel.
    if (lead === null) return;
    draggingRef.current = false;
    setDragging(false);

    const size = containerSize || measure();
    const threshold = size * SWIPE_THRESHOLD_RATIO;
    const committed = !multiTouch && lead === axisName && size > 0;
    const step = size + gapPx.current;
    if (committed && raw < -threshold && activeIndex < itemCount - 1) animateTo(-step, activeIndex + 1);
    else if (committed && raw > threshold && activeIndex > 0) animateTo(step, activeIndex - 1);
    else {
      setOffset(0);
      if (raw !== 0) {
        setIsBouncing(true);
        setTimeout(() => setIsBouncing(false), BOUNCE_MS);
      }
    }
  };

  const onTouchStart = (e: React.TouchEvent) => {
    const s = g.current;
    if (e.touches.length >= 2) s.multiTouch = true;
    if (pinchEnabled && e.touches.length >= 2) {
      resetDrag();
      s.pinching = true;
      return;
    }
    if (s.pinching || e.touches.length !== 1) return;
    s.multiTouch = false;
    begin(e.touches[0]);
  };

  const onTouchMove = (e: React.TouchEvent) => {
    const s = g.current;
    if (e.touches.length >= 2) s.multiTouch = true;
    if (s.pinching) return;
    if (pinchEnabled && e.touches.length >= 2) {
      resetDrag();
      s.pinching = true;
      return;
    }
    if (e.touches.length === 1) move(e.touches[0]);
  };

  const onTouchEnd = (e: React.TouchEvent) => {
    if (g.current.pinching) {
      if (e.touches.length === 0) g.current.pinching = false;
    } else if (e.touches.length > 0) resetDrag();
    else release();
  };

  const onTouchCancel = () => {
    Object.assign(g.current, { pinching: false, multiTouch: false });
    resetDrag();
  };

  const bind = {
    onTouchStart,
    onTouchMove,
    onTouchEnd,
    onTouchCancel,
    onMouseDown: (e: React.MouseEvent) => begin(e),
    onMouseMove: (e: React.MouseEvent) => move(e),
    onMouseUp: release,
    onMouseLeave: release,
  };

  return {
    bind, dragging, transformRef, isAnimating, isBouncing, internalIndex, containerRef, containerSize,
    gapPx: gapPx.current, remeasure, cancelAnimation, beginMove, endMove,
  };
}

// Panels next to the visible one are built after the first paint, in a
// transition React can interrupt for touch input, so startup only pays for what
// is on screen. A drag or zoom that starts earlier builds them on the spot.
const WARM_UP_DELAY_MS = 300;
function useWarmUp(): boolean {
  const [warm, setWarm] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => startTransition(() => setWarm(true)), WARM_UP_DELAY_MS);
    return () => clearTimeout(id);
  }, []);
  return warm;
}

// --- Carousel: horizontal year/month/day views with pinch-to-zoom ---

interface Zoom {
  direction: 'in' | 'out';
  source: number;
  target: number;
  origin: Point | null;
  startScale: number;
}

interface CalendarCarouselProps {
  views: { key: string; content: React.ReactNode }[];
  activeIndex: number;
  onIndexChange: (index: number) => void;
  onZoomIn?: () => void;
  onZoomOut?: () => void;
  zoomOrigin?: Point | null;
  className?: string;
  zoomTrigger?: { direction: 'in' | 'out'; origin: Point } | null;
  onZoomTriggerConsumed?: () => void;
  onCommitStart?: (index: number) => void;
}

const PINCH_OUT_THRESHOLD = 0.96;
const PINCH_IN_THRESHOLD = 1.04;
const PINCH_SCALE_MIN = 0.85;
const PINCH_SCALE_MAX = 1.15;
const PINCH_COOLDOWN_MS = 250;
// Both cover the 420ms zoom animation plus one frame of slack.
const PINCH_SETTLE_MS = 440;
const ZOOM_MS = 440;

const touchDistance = (t: React.TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);

export const CalendarCarousel: React.FC<CalendarCarouselProps> = ({
  views, activeIndex, onIndexChange, onZoomIn, onZoomOut, zoomOrigin, className = '',
  zoomTrigger, onZoomTriggerConsumed, onCommitStart,
}) => {
  const swipe = useSwipeTrack('x', activeIndex, views.length, onIndexChange, el => el.offsetWidth, true, onCommitStart);
  const warm = useWarmUp();

  const pinchStartDistance = useRef(0);
  const pinchCooldown = useRef(false); // swallows the trailing touchstart after a pinch
  const pinchCommitted = useRef(false); // the zoom already started during touchmove
  const [pinchScale, setPinchScale] = useState(1);
  const [pinchActive, setPinchActive] = useState(false);
  const [pinchSettling, setPinchSettling] = useState(false);
  const [zoom, setZoom] = useState<Zoom | null>(null);
  // Tile-tap zooms: index of the target panel mounted (offscreen, in its track
  // slot) one painted frame before the animation starts, so the first animated
  // frame doesn't pay for building the view. The pinch path already premounts
  // its neighbours while the gesture is live.
  const [zoomPremount, setZoomPremount] = useState<number | null>(null);

  const pinchRaf = useRef<number>();
  const premountRaf = useRef<number>();
  const settleRaf = useRef<number>();
  const settleTimeout = useRef<ReturnType<typeof setTimeout>>();
  const zoomTimeout = useRef<ReturnType<typeof setTimeout>>();

  const onIndexChangeRef = useRef(onIndexChange);
  onIndexChangeRef.current = onIndexChange;
  const activeIndexRef = useRef(activeIndex);
  activeIndexRef.current = activeIndex;

  useEffect(() => () => {
    clearTimeout(zoomTimeout.current);
    clearTimeout(settleTimeout.current);
    cancelRaf(pinchRaf.current);
    cancelRaf(premountRaf.current);
    cancelRaf(settleRaf.current);
  }, []);

  const isZooming = zoom !== null;
  const zoomTargetOf = (direction: 'in' | 'out') => (direction === 'in' ? activeIndex - 1 : activeIndex + 1);

  // Year↔month zooms anchor on the selected month's tile; every other
  // transition anchors on the panel center.
  const usesTileOrigin = (target: number) => {
    const pair = [views[activeIndex]?.key, views[target]?.key].sort().join();
    return pair === 'month,year';
  };

  const startZoom = (direction: 'in' | 'out', origin: Point | null, onDone: () => void, startScale = 1) => {
    const target = zoomTargetOf(direction);
    const source = activeIndex;
    if (pinchSettling) cancelSettle();
    setZoom({ direction, source, target, origin, startScale });
    swipe.beginMove(target);
    onCommitStart?.(target);
    clearTimeout(zoomTimeout.current);
    zoomTimeout.current = setTimeout(() => {
      setZoom(null);
      swipe.endMove();
      // A header tap during the zoom already changed the view; don't override it.
      if (activeIndexRef.current === source) onDone();
    }, ZOOM_MS);
  };

  useEffect(() => {
    if (!zoomTrigger) return;
    if (swipe.isAnimating) swipe.cancelAnimation();
    const target = zoomTargetOf(zoomTrigger.direction);
    cancelRaf(premountRaf.current);
    setZoomPremount(target);
    premountRaf.current = requestAnimationFrame(() => {
      premountRaf.current = requestAnimationFrame(() => {
        premountRaf.current = undefined;
        setZoomPremount(null);
        startZoom(zoomTrigger.direction, zoomTrigger.origin, () => onIndexChangeRef.current(target));
      });
    });
    onZoomTriggerConsumed?.();
  }, [zoomTrigger]);

  const endPinch = () => {
    pinchStartDistance.current = 0;
    cancelRaf(pinchRaf.current);
    pinchCooldown.current = true;
    setTimeout(() => { pinchCooldown.current = false; }, PINCH_COOLDOWN_MS);
  };

  // Ease the panel back from the live pinch scale to 1 instead of snapping.
  const settlePinch = () => {
    setPinchSettling(true);
    cancelRaf(settleRaf.current);
    settleRaf.current = requestAnimationFrame(() => {
      settleRaf.current = requestAnimationFrame(() => setPinchScale(1));
    });
    clearTimeout(settleTimeout.current);
    settleTimeout.current = setTimeout(() => setPinchSettling(false), PINCH_SETTLE_MS);
  };

  // A zoom can start while a pinch is settling: the settling scale on the
  // source panel would fight the zoom's own transform, so cancel it.
  const cancelSettle = () => {
    clearTimeout(settleTimeout.current);
    cancelRaf(settleRaf.current);
    setPinchSettling(false);
    setPinchScale(1);
  };

  const onTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length === 2) {
      clearTimeout(settleTimeout.current);
      cancelRaf(settleRaf.current);
      setPinchSettling(false);
      pinchStartDistance.current = touchDistance(e.touches);
      pinchCooldown.current = false;
      pinchCommitted.current = false;
      setPinchActive(true);
      setPinchScale(1);
    } else if (pinchCooldown.current) {
      pinchCooldown.current = false;
      return;
    }
    // The track also sees the second finger so a drag the first finger started is cancelled.
    swipe.bind.onTouchStart(e);
  };

  const onTouchMove = (e: React.TouchEvent) => {
    if (e.touches.length >= 2 && pinchStartDistance.current > 0) {
      const scale = Math.max(PINCH_SCALE_MIN, Math.min(PINCH_SCALE_MAX, touchDistance(e.touches) / pinchStartDistance.current));
      cancelRaf(pinchRaf.current);
      pinchRaf.current = requestAnimationFrame(() => {
        // A pinch that ended before this frame must not stick its scale on the settled view.
        if (pinchStartDistance.current > 0) setPinchScale(scale);
      });

      // Commit the instant the pinch crosses the threshold, while the gesture is still live.
      const direction = scale < PINCH_OUT_THRESHOLD ? 'out' : scale > PINCH_IN_THRESHOLD ? 'in' : null;
      const callback = direction === 'in' ? onZoomIn : onZoomOut;
      if (direction && callback && !pinchCommitted.current && !isZooming) {
        const target = zoomTargetOf(direction);
        if (target >= 0 && target < views.length) {
          pinchCommitted.current = true;
          // A swipe animation still settling underneath would fight the zoom
          // overlay for the track; drop it and zoom from the resting panel.
          if (swipe.isAnimating) swipe.cancelAnimation();
          endPinch();
          setPinchScale(1);
          setPinchActive(false);
          startZoom(direction, usesTileOrigin(target) ? zoomOrigin ?? null : null, callback, scale);
        }
      }
    }
    swipe.bind.onTouchMove(e);
  };

  const onTouchEnd = (e: React.TouchEvent) => {
    if (pinchCommitted.current) {
      // The zoom already started; only clean up, never fire a second one.
      pinchCommitted.current = false;
      endPinch();
      setPinchActive(false);
    } else if (pinchStartDistance.current > 0 && e.touches.length === 0) {
      endPinch();
      swipe.bind.onTouchEnd(e);
      setPinchActive(false);
      settlePinch();
      return;
    } else if (e.touches.length > 0) {
      return;
    }
    swipe.bind.onTouchEnd(e);
  };

  const onTouchCancel = () => {
    pinchCommitted.current = false;
    endPinch();
    setPinchActive(false);
    swipe.bind.onTouchCancel();
    settlePinch();
  };

  const trackIndex = swipe.internalIndex;
  const shownIndex = zoom?.source ?? trackIndex;
  swipe.transformRef.current = px => `translateX(calc(${-shownIndex * 100}% - ${shownIndex} * var(--app-gap) + ${px}px))`;
  const pinching = pinchScale !== 1 || pinchSettling;

  // While a pinch is live, anchor on the tile only if it will zoom year↔month, so the commit starts from the same origin.
  const liveOrigin = pinchScale !== 1 && zoomOrigin && usesTileOrigin(pinchScale < 1 ? activeIndex + 1 : activeIndex - 1)
    ? zoomOrigin
    : null;
  const origin = zoom?.origin ?? liveOrigin;

  const originStyle = useMemo((): React.CSSProperties => {
    const rect = origin && swipe.containerRef.current?.getBoundingClientRect();
    if (!origin || !rect || rect.width === 0 || rect.height === 0) return {};
    const xPct = (((origin.x / 100) * window.innerWidth - rect.left) / rect.width) * 100;
    const yPct = (((origin.y / 100) * window.innerHeight - rect.top) / rect.height) * 100;
    return { transformOrigin: `${xPct}% ${yPct}%` };
  }, [origin?.x, origin?.y]);

  const panelClass = (i: number) =>
    zoom && i === zoom.source ? `carousel-panel zoom-${zoom.direction}-outgoing`
    : zoom && i === zoom.target ? `carousel-panel zoom-${zoom.direction}-incoming`
    : !zoom && pinching && i === trackIndex ? 'carousel-panel pinch-active'
    : 'carousel-panel';

  const panelStyle = (i: number): React.CSSProperties => {
    if (zoom) {
      if (i === zoom.source) return { ...originStyle, '--zoom-from': zoom.startScale } as React.CSSProperties;
      // The target is the real track panel, slid over the source and carrying
      // the whole zoom animation itself: nothing is rebuilt mid-zoom and the
      // end of the zoom is just the track translating one panel over.
      const shift = zoom.source - zoom.target;
      return {
        ...originStyle,
        '--zoom-pos': `translateX(calc(${shift * 100}% + ${shift} * var(--app-gap)))`,
      } as React.CSSProperties;
    }
    if (pinching && i === trackIndex) {
      return {
        transform: `scale(${pinchScale})`,
        transition: pinchSettling ? 'transform 250ms ease-out' : 'none',
        ...originStyle,
      };
    }
    return {};
  };

  const isMounted = (i: number) => {
    if (zoom) return i === zoom.source || i === zoom.target;
    if (i === zoomPremount) return true;
    const center = pinchActive ? activeIndex : trackIndex;
    const moving = warm || pinchActive || swipe.isAnimating || swipe.dragging;
    return i === center || (moving && Math.abs(i - center) <= 1);
  };

  return (
    <div
      ref={swipe.containerRef}
      className={`carousel-container ${className}${views[activeIndex]?.key === 'day' ? ' carousel-scroll-y' : ''}`}
      {...swipe.bind}
      onTouchStart={onTouchStart}
      onTouchMove={onTouchMove}
      onTouchEnd={onTouchEnd}
      onTouchCancel={onTouchCancel}
    >
      <div
        className={`carousel-track ${swipe.isBouncing ? 'carousel-track-bouncing' : swipe.isAnimating ? 'carousel-track-animating' : ''}`}
      >
        {views.map((view, i) => (
          <div key={view.key} className={panelClass(i)} style={panelStyle(i)}>
            {isMounted(i) ? view.content : null}
          </div>
        ))}
      </div>
    </div>
  );
};

// --- Vertical pager for the month/year views (always a [-1, 0, 1] three-panel track centred on index 1) ---

const CENTER = 1;

export const VerticalSwipeTrack: React.FC<{
  items: { key: string; render: () => React.ReactNode }[];
  onIndexChange: (index: number) => void;
  className?: string;
  contentClassName?: string;
  fitToContent?: boolean;
  onCommitStart?: (index: number) => void;
}> = ({ items, onIndexChange, className = '', contentClassName = '', fitToContent = false, onCommitStart }) => {
  const trackRef = useRef<HTMLDivElement>(null);

  const centerContent = () => {
    const panel = trackRef.current?.children[CENTER] as HTMLElement | undefined;
    return { panel, content: panel?.firstElementChild as HTMLElement | null | undefined };
  };

  const getContainerSize = useCallback((el: HTMLElement): number => {
    if (!fitToContent) return el.offsetHeight;
    const { panel, content } = centerContent();
    return content ? content.scrollHeight : panel?.offsetHeight ?? el.offsetHeight;
  }, [fitToContent]);

  const swipe = useSwipeTrack('y', CENTER, items.length, onIndexChange, getContainerSize, false, onCommitStart);
  const warm = useWarmUp();

  // Keep the container as tall as the centre panel's content. The first
  // measurement can run before the grid or fonts settle and clip the bottom
  // row, so a ResizeObserver re-applies the height after any later layout shift.
  useLayoutEffect(() => {
    const container = swipe.containerRef.current;
    const { content } = centerContent();
    if (!fitToContent || !container || !content) return;

    const applyHeight = () => {
      const h = getContainerSize(container);
      if (h <= 0) return;
      container.style.height = `${h}px`;
      swipe.remeasure(); // the swipe step derives from the measured size
    };
    applyHeight();
    const observer = new ResizeObserver(applyHeight);
    observer.observe(content);
    return () => observer.disconnect();
  }, [fitToContent, getContainerSize, swipe.containerSize, swipe.internalIndex]);

  const step = swipe.containerSize + swipe.gapPx;
  swipe.transformRef.current = px => `translateY(${-swipe.internalIndex * step + px}px)`;

  return (
    <div
      ref={swipe.containerRef}
      className={`vswipe-container ${fitToContent ? 'vswipe-fit-content' : ''} ${className}`}
      {...swipe.bind}
    >
      <div
        ref={trackRef}
        className={`vswipe-track ${swipe.isBouncing ? 'vswipe-track-bouncing' : swipe.isAnimating ? 'vswipe-track-animating' : ''}`}
      >
        {items.map((item, i) => (
          <div key={item.key} className="vswipe-panel">
            <div className={`vswipe-panel-content ${contentClassName}`}>
              {i === swipe.internalIndex || ((warm || swipe.isAnimating || swipe.dragging) && Math.abs(i - swipe.internalIndex) <= 1)
                ? item.render()
                : null}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
