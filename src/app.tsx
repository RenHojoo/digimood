import { useState, useEffect, useMemo, useCallback, useRef, useLayoutEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { App as CapacitorApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { Header } from './Header';
import { EntryEditor } from './EntryEditor';
import { SettingsDialog } from './SettingsDialog';
import { VIEW_ORDER, type CalendarView, type MoodEntry, type Settings } from './types';
import { formatDate, parseDate } from './utils';
import { hasContent } from './data';
import { CalendarCarousel } from './swipe';
import { MonthView, YearView, DayView } from './calendar';
import { usePersistentStorage, useApplyTheme, useStatusMessage, parseSettings, parseEntries, SettingsContext } from './hooks';
import './styles.css';

function App() {
  const [currentDate, setCurrentDate] = useState(new Date());
  const [yearDate, setYearDate] = useState(new Date());
  const [activeView, setActiveView] = useState<CalendarView>('month');
  const { statusMessage, showMessage } = useStatusMessage();
  const onWriteError = useCallback(() => showMessage('Could not save: device storage is full.', 'error'), [showMessage]);
  // Damaged rows in storage are dropped on load; the count is reported once,
  // after mount (the load itself runs during the first render).
  const skippedRef = useRef(0);
  const loadEntries = useCallback((stored: unknown) => parseEntries(stored, n => { skippedRef.current = n; }), []);
  const [entries, setEntries] = usePersistentStorage('mood-entries', loadEntries, onWriteError);
  useEffect(() => {
    const n = skippedRef.current;
    if (!n) return;
    skippedRef.current = 0;
    showMessage(`Skipped ${n} damaged ${n === 1 ? 'entry' : 'entries'} while loading.`, 'error');
  }, [showMessage]);
  const [settings, setSettings] = usePersistentStorage('mood-settings', parseSettings, onWriteError);
  const [selectedDate, setSelectedDate] = useState<Date | null>(null);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [zoomTrigger, setZoomTrigger] = useState<{ direction: 'in' | 'out'; origin: { x: number; y: number } } | null>(null);
  const editorCloseRef = useRef<(() => void) | null>(null);
  const [zoomOrigin, setZoomOrigin] = useState<{ x: number; y: number } | null>(null);
  const [previewView, setPreviewView] = useState<CalendarView | null>(null);
  // Optimistic header-only date shown while a vertical month/year swipe is
  // still animating; the real date change happens at animation end.
  const [headerDateOverride, setHeaderDateOverride] = useState<Date | null>(null);

  useApplyTheme(settings);

  const updateSettings = useCallback((updates: Partial<Settings>) => {
    setSettings(prev => ({ ...prev, ...updates }));
  }, [setSettings]);

  // The listener is registered once; it always calls the latest handler.
  const backHandlerRef = useRef<() => void>(() => {});
  backHandlerRef.current = () => {
    if (selectedDate) {
      if (editorCloseRef.current) editorCloseRef.current();
      else setSelectedDate(null);
    } else if (isSettingsOpen) {
      setIsSettingsOpen(false);
    } else {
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

  // Saving an entry with no content deletes it.
  const handleSaveEntry = (entry: MoodEntry) => {
    setEntries(prev => {
      const existing = prev.find(e => e.date === entry.date);
      if (!hasContent(entry)) return existing ? prev.filter(e => e !== existing) : prev;
      if (existing?.mood === entry.mood && existing.diary === entry.diary) return prev;
      return [...prev.filter(e => e !== existing), entry];
    });
  };

  const validEntries = useMemo(() => entries.filter(hasContent), [entries]);
  const backgroundClass = settings.backgroundImage ? '' : 'bg-dynamic-gradient';
  const activeViewIndex = VIEW_ORDER.indexOf(activeView);
  const highlightedView = previewView ?? activeView;

  const changeView = (view: CalendarView) => {
    setHeaderDateOverride(null);
    setActiveView(view);
  };

  const handleZoomIn = () => {
    if (activeViewIndex > 0) changeView(VIEW_ORDER[activeViewIndex - 1]);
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
    const month = currentDate.getMonth();
    const year = (activeView === 'year' ? yearDate : currentDate).getFullYear();
    const tile = document.querySelector<HTMLElement>(`[data-month-key="${year}-${month}"]`);
    const rect = tile?.getBoundingClientRect();
    const carousel = tile?.closest('.carousel-container');

    if (tile && rect && rect.width > 0 && rect.height > 0 && carousel) {
      // The tile sits in a track panel that may be translated away from the carousel's origin.
      const panel = tile.closest('.carousel-panel')!;
      const panelOffset = panel.getBoundingClientRect().left - carousel.getBoundingClientRect().left;
      setZoomOrigin({
        x: ((rect.left - panelOffset + rect.width / 2) / window.innerWidth) * 100,
        y: ((rect.top + rect.height / 2) / window.innerHeight) * 100,
      });
      return;
    }

    // Tile not laid out yet: estimate from the responsive grid.
    const cols = window.innerWidth >= 1280 ? 6 : window.innerWidth >= 1024 ? 4 : 3;
    setZoomOrigin({
      x: (((month % cols) + 0.5) / cols) * 100,
      y: ((Math.floor(month / cols) + 0.5) / Math.ceil(12 / cols)) * 100,
    });
  }, [activeView, currentDate, yearDate]);

  const settingsValue = useMemo(() => ({
    settings, updateSettings,
  }), [settings, updateSettings]);

  const carouselViews = useMemo(() => [
    { key: 'day', content: (
      <div className="carousel-panel-scrollable h-full">
          <DayView entries={validEntries} onEntryClick={entry => setSelectedDate(parseDate(entry.date))} searchQuery={searchQuery} />
      </div>
    )},
    { key: 'month', content: (
      <div className="h-full">
          <MonthView currentDate={currentDate} entries={entries} onEntryEdit={setSelectedDate} onDateChange={setCurrentDate} onCommitStart={setHeaderDateOverride} />
      </div>
    )},
    { key: 'year', content: (
        <YearView currentDate={yearDate} entries={entries} onDateChange={setYearDate} onMonthZoomIn={handleMonthZoomIn} onCommitStart={setHeaderDateOverride} />
    )},
  ], [validEntries, searchQuery, currentDate, entries, yearDate, handleMonthZoomIn]);

  return (
    <SettingsContext.Provider value={settingsValue}>
      <div
        className={`h-full ${settings.isLightMode ? 'light-mode' : ''} ${backgroundClass}`}
        style={{ overflow: 'hidden' }}
      >
        <div className="container mx-auto max-w-7xl app-layout">
          <Header
            currentDate={headerDateOverride ?? (activeView === 'year' ? yearDate : currentDate)}
            onDateChange={d => { setHeaderDateOverride(null); (activeView === 'year' ? setYearDate : setCurrentDate)(d); }}
            activeView={activeView}
            highlightedView={highlightedView}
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
              onPreviewIndexChange={i => setPreviewView(i === null ? null : VIEW_ORDER[i])}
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
              onSave={handleSaveEntry}
              closeRef={editorCloseRef}
            />
          )}
          {isSettingsOpen && (
            <SettingsDialog
              onClose={() => setIsSettingsOpen(false)}
              entries={entries}
              setEntries={setEntries}
              showMessage={showMessage}
            />
          )}
          {statusMessage && (
            <div className={`status-message ${statusMessage.type === 'error' ? 'status-error' : 'status-success'}`}>
              {statusMessage.text}
            </div>
          )}
        </div>
      </div>
    </SettingsContext.Provider>
  );
}

createRoot(document.getElementById('root')!).render(<App />);

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}

requestAnimationFrame(() => {
  requestAnimationFrame(() => {
    const splash = document.getElementById('initial-splash');
    if (!splash) return;
    splash.style.opacity = '0';
    const removeSplash = () => splash.remove();
    splash.addEventListener('transitionend', removeSplash, { once: true });
    setTimeout(removeSplash, 600);
  });
});
