import { useState, useEffect, useMemo, useCallback, useRef, useLayoutEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { App as CapacitorApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { Header } from './Header';
import { EntryEditor } from './EntryEditor';
import { SettingsDialog } from './SettingsDialog';
import { VIEW_ORDER, type CalendarView } from './types';
import { formatDate, parseDate } from './utils';
import { CalendarCarousel } from './swipe';
import { ScrollArea, closeTopModal } from './ui';
import { MonthView, YearView, DayView } from './calendar';
import { useStore, saveEntry, loadReport, setStorageErrorHandler } from './store';
import './styles.css';

// Toast message that hides itself after 3 seconds.
function useStatusMessage() {
  const [statusMessage, setStatusMessage] = useState<{ text: string; type: 'success' | 'error' } | null>(null);
  const timeoutRef = useRef<ReturnType<typeof setTimeout>>();

  const showMessage = useCallback((message: string, type: 'success' | 'error' = 'success') => {
    clearTimeout(timeoutRef.current);
    setStatusMessage({ text: message, type });
    timeoutRef.current = setTimeout(() => setStatusMessage(null), 3000);
  }, []);

  useEffect(() => () => clearTimeout(timeoutRef.current), []);
  return { statusMessage, showMessage };
}

function App() {
  const [currentDate, setCurrentDate] = useState(new Date());
  const [yearDate, setYearDate] = useState(new Date());
  const [activeView, setActiveView] = useState<CalendarView>('month');
  const { statusMessage, showMessage } = useStatusMessage();
  const entries = useStore(s => s.entries);
  const isLightMode = useStore(s => s.settings.isLightMode);
  const hasBackgroundImage = useStore(s => !!s.settings.backgroundImage);

  const [selectedDate, setSelectedDate] = useState<Date | null>(null);
  // The month grid's tapped-day selection (ring + entry preview). Owned here so
  // it survives the month panel unmounting while another view is shown.
  const [monthSelectedDate, setMonthSelectedDate] = useState<Date | null>(new Date());
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [zoomTrigger, setZoomTrigger] = useState<{ direction: 'in' | 'out'; origin: { x: number; y: number } } | null>(null);
  const editorCloseRef = useRef<(() => void) | null>(null);
  const [zoomOrigin, setZoomOrigin] = useState<{ x: number; y: number } | null>(null);
  // Optimistic header-only date shown while a vertical month/year swipe is
  // still animating; the real date change happens at animation end.
  const [headerDateOverride, setHeaderDateOverride] = useState<Date | null>(null);

  // "Today" is read while rendering, so an app left open (or resumed from the
  // background) past midnight kept showing yesterday as today. When the page
  // becomes visible on a new day, re-render the calendar and, if the user was
  // on yesterday's month/day, follow to the new today.
  const [todayKey, setTodayKey] = useState(() => formatDate(new Date()));
  const todayKeyRef = useRef(todayKey);
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      const now = new Date();
      const key = formatDate(now);
      const previous = todayKeyRef.current;
      if (key === previous) return;
      todayKeyRef.current = key;
      const was = parseDate(previous);
      setTodayKey(key);
      setCurrentDate(d => (d.getFullYear() === was.getFullYear() && d.getMonth() === was.getMonth() ? now : d));
      setMonthSelectedDate(d => (d && formatDate(d) === previous ? now : d));
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);

  useEffect(() => {
    setStorageErrorHandler(() => showMessage('Could not save: device storage is full.', 'error'));
    return () => setStorageErrorHandler(null);
  }, [showMessage]);

  // Damaged rows in storage are dropped on load; the count is reported once.
  useEffect(() => {
    const n = loadReport.skipped;
    if (!n) return;
    loadReport.skipped = 0;
    showMessage(`Skipped ${n} damaged ${n === 1 ? 'entry' : 'entries'} while loading.`, 'error');
  }, [showMessage]);

  // The listener is registered once; it always calls the latest handler.
  const backHandlerRef = useRef<() => void>(() => {});
  backHandlerRef.current = () => {
    if (selectedDate) {
      if (editorCloseRef.current) editorCloseRef.current();
      else setSelectedDate(null);
    } else if (!closeTopModal()) {
      const idx = VIEW_ORDER.indexOf(activeView);
      if (idx < VIEW_ORDER.length - 1) setActiveView(VIEW_ORDER[idx + 1]);
      else CapacitorApp.exitApp();
    }
  };

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    const registration = CapacitorApp.addListener('backButton', () => backHandlerRef.current());
    return () => { registration.then(handle => handle.remove()); };
  }, []);

  const backgroundClass = hasBackgroundImage ? '' : 'bg-dynamic-gradient';
  const activeViewIndex = VIEW_ORDER.indexOf(activeView);

  const changeView = (view: CalendarView) => {
    setHeaderDateOverride(null);
    setActiveView(view);
  };

  const handleZoomIn = () => {
    if (activeViewIndex <= 0) return;
    // Mirror handleZoomOut: zooming in from year view must land on a month in
    // the year on screen. Otherwise the month panel animates out of the right
    // tile but shows a stale year, and the mid-zoom origin re-measure can't
    // find that tile and falls back to a grid estimate — a visible hop mid-path.
    if (activeView === 'year') setCurrentDate(new Date(yearDate.getFullYear(), currentDate.getMonth(), 1));
    changeView(VIEW_ORDER[activeViewIndex - 1]);
  };

  const handleZoomOut = () => {
    if (activeViewIndex >= VIEW_ORDER.length - 1) return;
    if (activeView === 'month') setYearDate(new Date(currentDate.getFullYear(), 0, 1));
    changeView(VIEW_ORDER[activeViewIndex + 1]);
  };

  const handleMonthZoomIn = useCallback((origin: { x: number; y: number }, monthDate: Date) => {
    setCurrentDate(monthDate);
    setYearDate(new Date(monthDate.getFullYear(), 0, 1));
    setHeaderDateOverride(null);
    setZoomTrigger({ direction: 'in', origin });
  }, []);

  // Keep yearDate synced with currentDate's year so the off-screen YearView panel
  // always has mini-month tiles for the correct year (the zoom-origin lookup depends on it).
  // Only sync month→year, never year→month, so navigating years in year view
  // does not change the month view's position.
  useLayoutEffect(() => {
    if (activeView !== 'year' && currentDate.getFullYear() !== yearDate.getFullYear()) {
      setYearDate(new Date(currentDate.getFullYear(), 0, 1));
    }
  }, [currentDate, yearDate, activeView]);

  // The month tile that year↔month zooms anchor on, as a % of the viewport.
  // Measured after the DOM commit so the positions are current.
  useLayoutEffect(() => {
    if (activeView === 'day') { setZoomOrigin(null); return; }
    // A running zoom scales its panels: any rect measured now is the scaled
    // one, and storing it would anchor the next zoom on a shifted point.
    // Skip instead — the last clean at-rest measurement stays the anchor.
    if (document.querySelector('.zoom-in-incoming, .zoom-in-outgoing, .zoom-out-incoming, .zoom-out-outgoing, .pinch-active')) return;
    const month = currentDate.getMonth();
    const year = (activeView === 'year' ? yearDate : currentDate).getFullYear();
    const tile = document.querySelector<HTMLElement>(`[data-month-key="${year}-${month}"]`);
    const rect = tile?.getBoundingClientRect();
    const carousel = tile?.closest('.carousel-container');

    if (tile && rect && rect.width > 0 && rect.height > 0 && carousel) {
      // The tile sits in a track panel that may be translated away from the carousel's origin.
      const panel = tile.closest('.carousel-panel')!;
      const panelOffset = panel.getBoundingClientRect().left - carousel.getBoundingClientRect().left;
      const x = ((rect.left - panelOffset + rect.width / 2) / window.innerWidth) * 100;
      const y = ((rect.top + rect.height / 2) / window.innerHeight) * 100;
      setZoomOrigin(prev => (prev && prev.x === x && prev.y === y ? prev : { x, y }));
      return;
    }

    // Tile not laid out yet: estimate from the responsive grid.
    const cols = window.innerWidth >= 1280 ? 6 : window.innerWidth >= 1024 ? 4 : 3;
    const x = (((month % cols) + 0.5) / cols) * 100;
    const y = ((Math.floor(month / cols) + 0.5) / Math.ceil(12 / cols)) * 100;
    setZoomOrigin(prev => (prev && prev.x === x && prev.y === y ? prev : { x, y }));
  }, [activeView, currentDate, yearDate]);

  const carouselViews = useMemo(() => [
    { key: 'day', content: (
      <ScrollArea className="h-full">
        <DayView entries={entries} onEntryClick={entry => setSelectedDate(parseDate(entry.date))} searchQuery={searchQuery} />
      </ScrollArea>
    )},
    { key: 'month', content: (
      <div className="h-full">
        <MonthView currentDate={currentDate} entries={entries} selectedDate={monthSelectedDate} onSelectDate={setMonthSelectedDate} onEntryEdit={setSelectedDate} onDateChange={setCurrentDate} onCommitStart={setHeaderDateOverride} />
      </div>
    )},
    { key: 'year', content: (
      <YearView currentDate={yearDate} entries={entries} onDateChange={setYearDate} onMonthZoomIn={handleMonthZoomIn} onCommitStart={setHeaderDateOverride} />
    )},
  // todayKey: the views read today's date while rendering, so a new day rebuilds them.
  ], [searchQuery, currentDate, entries, yearDate, handleMonthZoomIn, monthSelectedDate, todayKey]);

  return (
    <div className={`h-full ${isLightMode ? 'light-mode' : ''} ${backgroundClass}`} style={{ overflow: 'hidden' }}>
      <div className="container mx-auto max-w-7xl app-layout">
        <Header
          currentDate={headerDateOverride ?? (activeView === 'year' ? yearDate : currentDate)}
          onDateChange={d => { setHeaderDateOverride(null); (activeView === 'year' ? setYearDate : setCurrentDate)(d); }}
          activeView={activeView}
          onViewChange={changeView}
          onSettingsClick={() => setIsSettingsOpen(true)}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          isSettingsOpen={isSettingsOpen}
        />
        <main className="app-main">
          <CalendarCarousel
            views={carouselViews}
            activeIndex={activeViewIndex}
            onIndexChange={i => setActiveView(VIEW_ORDER[i])}
            onCommitStart={i => changeView(VIEW_ORDER[i])}
            onZoomIn={handleZoomIn}
            onZoomOut={handleZoomOut}
            zoomOrigin={zoomOrigin}
            zoomTrigger={zoomTrigger}
            onZoomTriggerConsumed={() => setZoomTrigger(null)}
            className="app-carousel"
          />
        </main>
        {selectedDate && (
          <EntryEditor
            key={formatDate(selectedDate)}
            onClose={() => setSelectedDate(null)}
            date={selectedDate}
            entry={entries.find(e => e.date === formatDate(selectedDate))}
            onSave={saveEntry}
            closeRef={editorCloseRef}
          />
        )}
        {isSettingsOpen && <SettingsDialog onClose={() => setIsSettingsOpen(false)} showMessage={showMessage} />}
        {statusMessage && (
          <div className={`status-message ${statusMessage.type === 'error' ? 'status-error' : 'status-success'}`}>
            {statusMessage.text}
          </div>
        )}
      </div>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<App />);

// The service worker is for the installed web app; the Android app already
// ships its files locally, so a worker there is only extra work per request.
if (import.meta.env.PROD && 'serviceWorker' in navigator && !Capacitor.isNativePlatform()) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}
