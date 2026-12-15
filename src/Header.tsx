import { useState, useCallback } from 'react';
import { ChevronUp, ChevronDown, Calendar, Grid3x3, List, Settings as SettingsIcon, Search, Button, IconButton, Modal } from './ui';
import { VIEW_ORDER, type CalendarView } from './types';
import { navigateDate } from './utils';

const VIEW_CONFIG: Record<CalendarView, { icon: typeof List; title: string }> = {
  day: { icon: List, title: 'Day View' },
  month: { icon: Calendar, title: 'Month View' },
  year: { icon: Grid3x3, title: 'Year View' },
};

const DateNavigation = ({ currentDate, onDateChange, activeView }: {
  currentDate: Date;
  onDateChange: (date: Date) => void;
  activeView: 'month' | 'year';
}) => {
  const [pickerMode, setPickerMode] = useState<'month' | 'year' | null>(null);
  const [tempDate, setTempDate] = useState('');
  const [tempYear, setTempYear] = useState('');

  const handleDateClick = useCallback(() => {
    if (activeView === 'month') {
      setTempDate(`${currentDate.getFullYear()}-${String(currentDate.getMonth() + 1).padStart(2, '0')}`);
    } else {
      setTempYear(String(currentDate.getFullYear()));
    }
    setPickerMode(activeView);
  }, [activeView, currentDate]);

  const closePicker = useCallback(() => setPickerMode(null), []);

  const handleDateSubmit = useCallback(() => {
    if (pickerMode === 'month' && tempDate) {
      const [year, month] = tempDate.split('-').map(Number);
      const d = new Date(year, month - 1, 1);
      if (!isNaN(d.getTime())) onDateChange(d);
      closePicker();
    } else if (pickerMode === 'year' && tempYear) {
      const year = parseInt(tempYear, 10);
      if (year >= 1000 && year <= 9999) {
        const d = new Date(currentDate);
        const month = d.getMonth();
        const lastDay = new Date(year, month + 1, 0).getDate();
        d.setFullYear(year, month, Math.min(d.getDate(), lastDay));
        onDateChange(d);
      }
      closePicker();
    }
  }, [pickerMode, currentDate, onDateChange, tempDate, tempYear, closePicker]);

  const handleToday = useCallback(() => {
    const now = new Date();
    if (pickerMode === 'month') {
      setTempDate(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`);
    } else if (pickerMode === 'year') {
      setTempYear(String(now.getFullYear()));
    }
  }, [pickerMode]);

  const handleKeyPress = useCallback((e: React.KeyboardEvent) => {
    if (e.key === 'Enter') handleDateSubmit();
    else if (e.key === 'Escape') closePicker();
  }, [handleDateSubmit, closePicker]);

  const titleContent = activeView === 'year'
    ? <span className="nav-center-title text-lg sm:text-xl md:text-2xl lg:text-3xl xl:text-4xl font-bold">{currentDate.getFullYear()}</span>
    : (
      <div className="flex flex-col items-center nav-center-title">
        <span className="text-sm sm:text-lg md:text-xl lg:text-2xl xl:text-3xl font-bold leading-tight">
          {currentDate.toLocaleDateString(undefined, { month: 'long' })}
        </span>
        <span className="text-xs sm:text-sm md:text-base lg:text-lg opacity-70 leading-tight mt-1">
          {currentDate.getFullYear()}
        </span>
      </div>
    );

  return (
    <>
      <div className="nav-container">
        <IconButton
          icon={<ChevronUp size={20} className="sm:w-6 sm:h-6 md:w-7 md:h-7" />}
          onClick={() => onDateChange(navigateDate(currentDate, -1, activeView))}
          size="lg"
          aria-label="Previous"
        />
        <div className="nav-center">
          <button onClick={handleDateClick} className="hover:opacity-80 transition-colors cursor-pointer text-center">
            {titleContent}
          </button>
        </div>
        <IconButton
          icon={<ChevronDown size={20} className="sm:w-6 sm:h-6 md:w-7 md:h-7" />}
          onClick={() => onDateChange(navigateDate(currentDate, 1, activeView))}
          size="lg"
          aria-label="Next"
        />
      </div>

      <Modal isOpen={pickerMode !== null} onClose={closePicker} size="sm" showCloseButton={false}>
        <div className="flex gap-2 mb-4">
          {pickerMode === 'month' ? (
            <div className="month-input-wrapper flex-1">
              <input type="month" value={tempDate} onChange={e => setTempDate(e.target.value)} onKeyDown={handleKeyPress} className="input-base month-input" autoFocus aria-label="Choose month" />
              <Calendar className="month-input-icon" aria-hidden="true" />
            </div>
          ) : (
            <input type="number" value={tempYear} onChange={e => setTempYear(e.target.value)} onKeyDown={handleKeyPress} placeholder="Enter year" className="input-base flex-1" autoFocus />
          )}
          <Button variant="secondary" size="sm" onClick={handleToday} className="flex-shrink-0">Today</Button>
        </div>
        <div className="flex gap-3 w-full">
          <Button variant="secondary" onClick={closePicker} className="flex-1">Cancel</Button>
          <Button variant="primary" onClick={handleDateSubmit} className="flex-1">Go</Button>
        </div>
      </Modal>
    </>
  );
};

export const Header = ({ currentDate, onDateChange, activeView, highlightedView, onViewChange, onSettingsClick, searchQuery, onSearchChange, isSettingsOpen }: {
  currentDate: Date;
  onDateChange: (date: Date) => void;
  activeView: CalendarView;
  highlightedView: CalendarView;
  onViewChange: (view: CalendarView) => void;
  onSettingsClick: () => void;
  searchQuery: string;
  onSearchChange: (query: string) => void;
  isSettingsOpen: boolean;
}) => (
    <header className="card-base p-responsive-lg app-gap-mb">
      <div className="flex-between gap-responsive-md min-w-0">
        {activeView === 'day' ? (
          <div className="search-container">
            <Search size={18} className="icon-md flex-shrink-0" style={{ color: 'var(--c-accent)' }} />
            <input
              type="text"
              placeholder="Search..."
              value={searchQuery}
              onChange={e => onSearchChange(e.target.value)}
              className="search-input"
            />
          </div>
        ) : (
          <DateNavigation currentDate={currentDate} onDateChange={onDateChange} activeView={activeView} />
        )}
        <div className="nav-button-group">
          <div className="view-mode-toggle">
            {VIEW_ORDER.map(view => {
              const { icon: Icon, title } = VIEW_CONFIG[view];
              return (
                <button
                  key={view}
                  onClick={e => { e.currentTarget.blur(); onViewChange(view); }}
                  className={`view-mode-button ${highlightedView === view ? 'view-mode-button-active' : 'view-mode-button-inactive'}`}
                  title={title}
                >
                  <Icon size={16} className="sm:w-5 sm:h-5 md:w-6 md:h-6" />
                </button>
              );
            })}
          </div>
          <IconButton icon={<SettingsIcon size={18} className="icon-md" />} onClick={onSettingsClick} title="Settings" className={isSettingsOpen ? 'icon-button-active' : ''} />
        </div>
      </div>
    </header>
);
