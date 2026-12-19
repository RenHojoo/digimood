import { useRef, useMemo, useState, useCallback, useEffect, useDeferredValue, memo, useLayoutEffect, type KeyboardEvent } from 'react';
import type { CSSProperties, MouseEvent } from 'react';
import type { MoodEntry, MoodColor } from './types';
import { navigateDate, getMonthsInYear, getMonthName, parseDate, areSameDates, isCurrentMonth, isToday, formatDate, getCalendarGrid, formatDisplayDate } from './utils';
import { filterEntriesBySearch, sortEntriesByDate, indexEntriesByDate } from './data';
import { cleanDiaryHtml, renderSearchExcerpt, renderHighlightedText, searchTerms, fold } from './rich-text';
import { useHorizontalSwipe, VerticalSwipeTrack } from './swipe';
import { Pencil } from './ui';
import { MoodShape } from './MoodComponents';
import { useStore } from './store';

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

// Keyboard activation for non-<button> controls. Ignores keys that bubble up
// from nested buttons, which handle Enter/Space themselves.
const activateOnKey = (fn: () => void) => (e: KeyboardEvent) => {
  if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); fn(); }
};

const CalendarDay = memo<{
  date: Date;
  mood: MoodColor;
  hasEntry: boolean;
  isToday: boolean;
  isCurrentMonth: boolean;
  isSelected: boolean;
  onDayClick: (date: Date) => void;
}>(({ date, mood, hasEntry, isToday, isCurrentMonth, isSelected, onDayClick }) => {
  const className = [
    'calendar-day-base',
    'calendar-day-medium',
    !isCurrentMonth && 'calendar-day-not-current-month',
    hasEntry && !isToday && 'calendar-day-has-entry',
    isSelected && 'calendar-day-selected',
  ].filter(Boolean).join(' ');

  return (
    <button
      onClick={() => onDayClick(date)}
      className={className}
      aria-label={`${date.toDateString()}, ${hasEntry ? 'Has entry' : 'No entry'}`}
      type="button"
    >
      <MoodShape date={date} mood={mood} selected={isSelected} hasEntry={hasEntry} />
      <span className="calendar-day-number">{date.getDate()}</span>
    </button>
  );
});

const EmptyState = ({ searching }: { searching: boolean }) => (
  <div className="empty-state">
    <h3 className="empty-state-title">{searching ? 'No results found...' : 'No journal entries yet...'}</h3>
    <p className="empty-state-subtitle">{searching ? 'There aren\u2019t any matching entries yet!' : 'All your entries will appear here!'}</p>
  </div>
);

const EntryPreview = memo<{
  date: Date;
  entry?: MoodEntry;
  onEdit: () => void;
  searchQuery?: string;
  onSwipePrev?: () => void;
  onSwipeNext?: () => void;
  // Day-view cards only: long entries collapse to a few lines and expand on
  // tap, one at a time (the list owns which card is open).
  expanded?: boolean;
  onToggleExpand?: (key: string) => void;
}>(({ date, entry, onEdit, searchQuery = '', onSwipePrev, onSwipeNext, expanded = false, onToggleExpand }) => {
  const dayViewPreviewLines = useStore(s => s.settings.dayViewPreviewLines);
  const customLabels = useStore(s => s.settings.customLabels);
  const fontScale = useStore(s => s.settings.fontScale);
  const containerRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLParagraphElement>(null);
  const [needsTruncation, setNeedsTruncation] = useState(false);
  const [fullHeight, setFullHeight] = useState<number | null>(null);
  const [swipeOffset, setSwipeOffset] = useState(0);
  const scrollRaf = useRef<number>();

  const key = entry?.date ?? '';
  const inList = onToggleExpand !== undefined;
  const isSearching = searchQuery.trim().length > 0;
  const formattedDate = formatDisplayDate(date);
  // Highlight exactly what the search matched: date text, mood label, diary.
  const terms = isSearching ? searchTerms(searchQuery) : [];
  const labelMatch = isSearching && entry && terms.some(t => fold(customLabels[entry.mood]).includes(t));

  // Glide the card to the top over the same 600ms as the expand/collapse
  // height transition. The target position is re-measured every frame, so the
  // height a collapsing card above gives back (or this card's own growth)
  // is compensated as it happens instead of the landing spot being guessed
  // once up front. Easing keeps both the start and the finish calm.
  const scrollToTop = () => {
    const el = containerRef.current;
    if (!el) return;
    let ancestor = el.parentElement;
    while (ancestor && !/(auto|scroll)/.test(getComputedStyle(ancestor).overflowY)) ancestor = ancestor.parentElement;
    const box = ancestor;
    if (!box) return;
    cancelAnimationFrame(scrollRaf.current ?? 0);
    const startTop = box.scrollTop;
    const startTime = performance.now();
    const DURATION = 600;
    const easeInOut = (t: number) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
    const step = (now: number) => {
      const target = el.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop;
      const progress = Math.min((now - startTime) / DURATION, 1);
      box.scrollTop = startTop + (target - startTop) * easeInOut(progress);
      if (progress < 1) scrollRaf.current = requestAnimationFrame(step);
    };
    scrollRaf.current = requestAnimationFrame(step);
  };

  // One tap does everything: the card glides to the top and, when it is
  // truncated, expands in the same calm motion. The list only ever moves
  // from this handler, so scrolling and expanding can never fight.
  const handleCardClick = () => {
    if (!inList) return;
    scrollToTop();
    toggleExpanded();
  };

  const toggleExpanded = () => {
    // Measure the natural height first: CSS can only animate to a known value.
    if (!expanded && contentRef.current) setFullHeight(contentRef.current.scrollHeight);
    onToggleExpand?.(key);
  };

  // While searching, the part of the diary around the hit is highlighted;
  // otherwise the stored HTML is shown as is, so the card matches the editor.
  const diary = entry?.diary;
  const excerpt = useMemo(
    () => (isSearching && diary ? renderSearchExcerpt(diary, searchQuery) : null),
    [diary, searchQuery, isSearching],
  );
  const diaryHtml = useMemo(() => (diary && !excerpt ? cleanDiaryHtml(diary) : ''), [diary, excerpt]);
  useLayoutEffect(() => {
    const el = contentRef.current;
    if (!inList || isSearching || !el) return;
    const lineHeight = parseFloat(getComputedStyle(el).lineHeight);
    setNeedsTruncation(el.scrollHeight > lineHeight * (dayViewPreviewLines + 0.5));
  }, [inList, isSearching, diary, dayViewPreviewLines, fontScale]);

  const swipe = useHorizontalSwipe({
    threshold: 60,
    onSwipe: direction => (direction === 'backward' ? onSwipePrev : onSwipeNext)?.(),
    onDragOffset: setSwipeOffset,
  });
  useEffect(() => () => cancelAnimationFrame(scrollRaf.current ?? 0), []);
  const hasSwipe = !!(onSwipePrev || onSwipeNext);
  const finishSwipe = () => { swipe.end(); setSwipeOffset(0); };

  const editEntry = (e: MouseEvent) => { e.stopPropagation(); onEdit(); };
  const editLabel = entry ? 'Edit entry' : 'Add entry';
  const contentProps = {
    ref: contentRef,
    className: `entry-content${inList && !isSearching && needsTruncation ? ` entry-content-truncated needs-truncation${expanded ? ' entry-expanded' : ''}` : ''}`,
    style: { '--preview-lines': dayViewPreviewLines, ...(fullHeight !== null && { '--full-height': `${fullHeight}px` }) } as CSSProperties,
  };

  return (
    <div
      ref={containerRef}
      onClick={handleCardClick}
      className="card-base entry-preview-centered"
      {...(inList && { role: 'button', tabIndex: 0, onKeyDown: activateOnKey(handleCardClick), 'aria-label': `Entry for ${formattedDate}` })}
      onTouchStart={hasSwipe ? e => { e.stopPropagation(); swipe.begin(e.touches[0].clientX, e.touches[0].clientY); } : undefined}
      onTouchMove={hasSwipe ? e => { if (swipe.move(e.touches[0].clientX, e.touches[0].clientY)) e.stopPropagation(); } : undefined}
      onTouchEnd={hasSwipe ? e => { if (swipe.isDragging()) e.stopPropagation(); finishSwipe(); } : undefined}
      onMouseDown={hasSwipe ? e => { e.stopPropagation(); swipe.begin(e.clientX, e.clientY); } : undefined}
      onMouseMove={hasSwipe ? e => { if (e.buttons === 1) swipe.move(e.clientX, e.clientY); } : undefined}
      onMouseUp={hasSwipe ? e => { e.stopPropagation(); finishSwipe(); } : undefined}
      onMouseLeave={hasSwipe ? finishSwipe : undefined}
      style={hasSwipe && swipeOffset !== 0 ? { transform: `translateX(${swipeOffset}px)` } : undefined}
    >
      <div className="entry-header">
        <h3 className="entry-date">{isSearching ? renderHighlightedText(formattedDate, searchQuery) : formattedDate}</h3>
        <div className="entry-mood-indicator">
          <div className="flex items-center gap-2">
            <button onClick={editEntry} className="icon-button p-1 flex-shrink-0" aria-label={editLabel} type="button">
              <Pencil className="w-4 h-4" />
            </button>
            <button
              onClick={editEntry}
              className="flex-shrink-0"
              aria-label={editLabel}
              type="button"
              style={labelMatch ? { backgroundColor: 'var(--c-accent)' } : undefined}
            >
              <MoodShape date={date} mood={entry?.mood || 'grey'} hasEntry={!!entry} className="entry-mood-shape" />
            </button>
          </div>
        </div>
      </div>
      {entry?.diary && (excerpt
        ? <p {...contentProps}>{excerpt}</p>
        : <p {...contentProps} dangerouslySetInnerHTML={{ __html: diaryHtml }} />)}
    </div>
  );
});

const MiniMonth = memo<{
  monthDate: Date;
  entriesMap: Map<string, MoodEntry>;
  onMonthClick: (date: Date, element: HTMLElement) => void;
}>(({ monthDate, entriesMap, onMonthClick }) => {
  const days = useMemo(() => getCalendarGrid(monthDate).map((date, i) =>
    isCurrentMonth(date, monthDate)
      ? <MoodShape key={i} date={date} mood={entriesMap.get(formatDate(date))?.mood || 'grey'} hasEntry={entriesMap.has(formatDate(date))} size="sm" className="mini-month-shape" />
      : <div key={i} className="mini-month-shape" />,
  ), [monthDate, entriesMap]);

  const monthName = getMonthName(monthDate);

  return (
    <button
      onClick={e => onMonthClick(monthDate, e.currentTarget)}
      className="mini-month-container"
      style={{ backgroundColor: 'var(--c-base-adj)' }}
      aria-label={`View ${monthName} ${monthDate.getFullYear()}`}
      data-month-key={`${monthDate.getFullYear()}-${monthDate.getMonth()}`}
      type="button"
    >
      <h3 className="mini-month-title">{monthName}</h3>
      <div className="mini-month-grid">{days}</div>
    </button>
  );
});

// The list renders a page at a time and appends the next one as the end comes
// into view, so a journal of thousands of entries costs the same as a short one.
// A spacer after the rendered entries stands in for the ones not rendered yet,
// sized from the average height of those on screen. That keeps the scroll
// area, and so the scrollbar, the size of the whole journal instead of
// growing a page at a time.
const PAGE_SIZE = 30;
// Dragging the scrollbar far down asks for many pages at once; they are added
// in steps so the interface stays responsive while the list catches up.
const MAX_PAGES_PER_STEP = 4;
const LOAD_AHEAD_PX = 1200;

export const DayView = memo<{
  entries: MoodEntry[];
  onEntryClick: (entry: MoodEntry) => void;
  searchQuery?: string;
}>(({ entries, onEntryClick, searchQuery = '' }) => {
  const customLabels = useStore(s => s.settings.customLabels);
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  // Typing stays instant; the list catches up in the background.
  const query = useDeferredValue(searchQuery);
  const [paging, setPaging] = useState({ query, count: PAGE_SIZE });
  const count = paging.query === query ? paging.count : PAGE_SIZE;

  const newestFirst = useMemo(() => sortEntriesByDate(entries, false), [entries]);
  const sortedEntries = useMemo(
    () => filterEntriesBySearch(newestFirst, query, customLabels),
    [newestFirst, query, customLabels],
  );

  const toggleExpanded = useCallback((key: string) => setExpandedKey(k => (k === key ? null : key)), []);

  const total = sortedEntries.length;
  const shown = Math.min(count, total);
  const remaining = total - shown;

  const listRef = useRef<HTMLDivElement>(null);
  const spacerRef = useRef<HTMLDivElement>(null);
  const averageRef = useRef(0); // px per entry, gap included
  const [spacerHeight, setSpacerHeight] = useState(1);

  useLayoutEffect(() => {
    const list = listRef.current;
    const spacer = spacerRef.current;
    const first = list?.firstElementChild;
    if (!list || !spacer || !(first instanceof HTMLElement) || first === spacer) return;
    const measure = () => {
      const average = (spacer.offsetTop - first.offsetTop) / shown;
      averageRef.current = average;
      // The spacer already carries one gap above it.
      const gap = parseFloat(getComputedStyle(spacer).marginTop) || 0;
      setSpacerHeight(Math.max(1, Math.round(remaining * average - gap)));
    };
    measure();
    // Expanding an entry or changing the font size changes the average.
    const observer = new ResizeObserver(measure);
    observer.observe(list);
    return () => observer.disconnect();
  }, [shown, remaining, query]);

  const hasMore = remaining > 0;
  useEffect(() => {
    const spacer = spacerRef.current;
    if (!spacer) return;
    const scroller = spacer.closest('.scroll-area-scroller');
    const observer = new IntersectionObserver(
      ([hit]) => {
        if (!hit.isIntersecting) return;
        let target = count + PAGE_SIZE;
        const first = listRef.current?.firstElementChild;
        if (scroller && first && averageRef.current > 0) {
          // Enough entries to fill the view, plus the look-ahead, from wherever it is.
          const reach = scroller.getBoundingClientRect().bottom + LOAD_AHEAD_PX - first.getBoundingClientRect().top;
          target = Math.min(Math.max(target, Math.ceil(reach / averageRef.current)), count + MAX_PAGES_PER_STEP * PAGE_SIZE);
        }
        setPaging({ query, count: target });
      },
      { root: scroller, rootMargin: `${LOAD_AHEAD_PX}px 0px` },
    );
    observer.observe(spacer);
    return () => observer.disconnect();
  }, [hasMore, count, query]);

  if (total === 0) {
    return <EmptyState searching={query.trim().length > 0} />;
  }

  return (
    <div ref={listRef} className="app-gap-list" role="group" aria-label="Mood entries">
      {sortedEntries.slice(0, shown).map(entry => (
        <EntryPreview
          key={entry.date}
          date={parseDate(entry.date)}
          entry={entry}
          onEdit={() => onEntryClick(entry)}
          searchQuery={query}
          expanded={expandedKey === entry.date}
          onToggleExpand={toggleExpanded}
        />
      ))}
      {hasMore && <div ref={spacerRef} aria-hidden="true" style={{ height: spacerHeight }} />}
    </div>
  );
});

const MonthGrid = memo<{
  monthDate: Date;
  entriesMap: Map<string, MoodEntry>;
  selectedDateKey: string | null;
  onDayClick: (date: Date) => void;
}>(({ monthDate, entriesMap, selectedDateKey, onDayClick }) => {
  const calendarDays = useMemo(() => {
    const grid = getCalendarGrid(monthDate);
    return grid.map((date, i) => {
      const dateKey = formatDate(date);
      const entry = entriesMap.get(dateKey);
      return (
        <CalendarDay key={i} date={date} mood={entry?.mood || 'grey'} hasEntry={!!entry}
          isToday={isToday(date)} isCurrentMonth={isCurrentMonth(date, monthDate)}
          isSelected={selectedDateKey === dateKey} onDayClick={onDayClick} />
      );
    });
  }, [monthDate, entriesMap, selectedDateKey, onDayClick]);

  return (
    <div className="card-base p-responsive-lg month-view-calendar">
      <div className="grid-calendar grid-calendar-weekdays">
        {WEEKDAYS.map(day => <div key={day} className="calendar-weekday">{day}</div>)}
      </div>
      <div className="grid-calendar">{calendarDays}</div>
    </div>
  );
});

// Props for the vertical month/year pager. Index 0 is the previous period and
// 2 the next. The real date changes when the animation ends (changing it
// earlier would recompute the panels mid-swipe); the header gets the target
// date at animation start.
function pagerProps(date: Date, unit: 'month' | 'year', onDateChange: (d: Date) => void, onCommitStart?: (d: Date) => void) {
  const target = (index: number) => (index === 1 ? null : navigateDate(date, index === 0 ? -1 : 1, unit));
  return {
    onIndexChange: (index: number) => { const d = target(index); if (d) onDateChange(d); },
    onCommitStart: (index: number) => { const d = target(index); if (d) onCommitStart?.(d); },
  };
}

const PANEL_KEYS = ['prev', 'current', 'next'];

export const MonthView = memo<{
  currentDate: Date;
  entries: MoodEntry[];
  selectedDate: Date | null;
  onSelectDate: (date: Date | null) => void;
  onEntryEdit: (date: Date) => void;
  onDateChange: (date: Date) => void;
  onCommitStart?: (date: Date) => void;
}>(({ currentDate, entries, selectedDate, onSelectDate, onEntryEdit, onDateChange, onCommitStart }) => {
  // Selection state lives in App: the zoom renders this view twice (a
  // throwaway overlay copy over the hidden real panel) and local state would
  // let the two copies disagree, popping content in at the end of the zoom.
  const [previewDirection, setPreviewDirection] = useState<'left' | 'right' | null>(null);
  const [animationKey, setAnimationKey] = useState(0);
  const entriesMap = useMemo(() => indexEntriesByDate(entries), [entries]);

  const handleDayClick = useCallback((date: Date) => {
    onSelectDate(selectedDate && areSameDates(selectedDate, date) ? null : date);
  }, [selectedDate, onSelectDate]);

  const selectedEntry = selectedDate ? entriesMap.get(formatDate(selectedDate)) : undefined;

  const navigatePreview = useCallback((direction: -1 | 1) => {
    if (!selectedDate) return;
    const d = new Date(selectedDate);
    d.setDate(d.getDate() + direction);
    if (!isCurrentMonth(d, currentDate)) onDateChange(new Date(d.getFullYear(), d.getMonth(), 1));
    setPreviewDirection(direction > 0 ? 'right' : 'left');
    setAnimationKey(k => k + 1);
    onSelectDate(d);
  }, [selectedDate, currentDate, onDateChange, onSelectDate]);

  const selectedDateKey = selectedDate ? formatDate(selectedDate) : null;

  // One Date object per panel, rebuilt only when the month changes. The grids
  // are memoized, so re-rendering the track per drag frame must not hand them
  // fresh Date props or all three repaint every frame.
  const panelDates = useMemo(
    () => PANEL_KEYS.map((_, i) => navigateDate(currentDate, i - 1, 'month')),
    [currentDate],
  );

  const monthItems = PANEL_KEYS.map((key, i) => ({
    key,
    render: () => (
      <MonthGrid
        monthDate={panelDates[i]}
        entriesMap={entriesMap}
        selectedDateKey={selectedDateKey}
        onDayClick={handleDayClick}
      />
    ),
  }));

  return (
    <div className="month-view-layout">
      <VerticalSwipeTrack
        items={monthItems}
        {...pagerProps(currentDate, 'month', onDateChange, onCommitStart)}
        className="month-view-track"
        contentClassName="month-view-content"
        fitToContent
      />

      {selectedDate && (
        <div className="month-view-preview">
          <div
            key={animationKey}
            className={previewDirection === 'right' ? 'preview-slide-in-right' : previewDirection === 'left' ? 'preview-slide-in-left' : ''}
            onAnimationEnd={() => setPreviewDirection(null)}
          >
            <EntryPreview
              date={selectedDate}
              entry={selectedEntry}
              onEdit={() => onEntryEdit(selectedDate)}
              onSwipePrev={() => navigatePreview(-1)}
              onSwipeNext={() => navigatePreview(1)}
            />
          </div>
        </div>
      )}
    </div>
  );
});

const YearGrid = memo<{
  year: number;
  entriesMap: Map<string, MoodEntry>;
  onMonthClick: (monthDate: Date, element: HTMLElement) => void;
}>(({ year, entriesMap, onMonthClick }) => {
  // Stable Date identities per year: the three panels share this list across
  // renders, so swiping into an adjacent year updates the mini-months in place
  // instead of tearing down and remounting all ~500 mood shapes.
  const months = useMemo(() => getMonthsInYear(year), [year]);
  return (
    <div className="grid-responsive-3-4-6 app-gap-grid">
      {months.map(monthDate => (
        <MiniMonth
          key={monthDate.getMonth()}
          monthDate={monthDate}
          entriesMap={entriesMap}
          onMonthClick={onMonthClick}
        />
      ))}
    </div>
  );
});

export const YearView = memo<{
  currentDate: Date;
  entries: MoodEntry[];
  onDateChange: (date: Date) => void;
  onMonthZoomIn: (origin: { x: number; y: number }, monthDate: Date) => void;
  onCommitStart?: (date: Date) => void;
}>(({ currentDate, entries, onDateChange, onMonthZoomIn, onCommitStart }) => {
  const displayYear = currentDate.getFullYear();
  const entriesMap = useMemo(() => indexEntriesByDate(entries), [entries]);

  const handleMonthClick = useCallback((monthDate: Date, element: HTMLElement) => {
    const rect = element.getBoundingClientRect();
    onMonthZoomIn({
      x: ((rect.left + rect.width / 2) / window.innerWidth) * 100,
      y: ((rect.top + rect.height / 2) / window.innerHeight) * 100,
    }, monthDate);
  }, [onMonthZoomIn]);

  const yearItems = PANEL_KEYS.map((key, i) => ({
    key,
    render: () => <YearGrid year={displayYear + i - 1} entriesMap={entriesMap} onMonthClick={handleMonthClick} />,
  }));
  return (
    <VerticalSwipeTrack
      items={yearItems}
      {...pagerProps(currentDate, 'year', onDateChange, onCommitStart)}
      className="year-view-track"
      contentClassName="year-view-content"
    />
  );
});
