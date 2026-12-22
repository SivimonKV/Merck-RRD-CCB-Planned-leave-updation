import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Calendar as CalendarIcon, List, X } from 'lucide-react';
import { type LeaveBooking, TEAM_LIST, type TeamId, TEAMS } from '../types/leave';
import {
  addMonths,
  buildCalendarGrid,
  formatDayWithWeekday,
  formatISTShort,
  formatMonthLabel,
  getCurrentISTDateString,
} from '../lib/dateIST';

interface CommonCalendarViewProps {
  month: string;
  onChangeMonth: (nextMonth: string) => void;
  bookings: LeaveBooking[];
  loading: boolean;
  onSelectBooking: (booking: LeaveBooking) => void;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function CommonCalendarView({
  month,
  onChangeMonth,
  bookings,
  loading,
  onSelectBooking,
}: CommonCalendarViewProps) {
  const [teamFilter, setTeamFilter] = useState<'all' | TeamId>('all');
  const [viewMode, setViewMode] = useState<'calendar' | 'list'>('calendar');
  const [selectedDaySheet, setSelectedDaySheet] = useState<string | null>(null);

  const todayIST = getCurrentISTDateString();
  const cells = useMemo(() => buildCalendarGrid(month), [month]);

  // Only Reserved and Approved occupy calendar slots; Rejected/Cancelled appear in history/list toggle
  const activeBookings = useMemo(
    () =>
      bookings.filter(
        (b) =>
          (b.status === 'Reserved' || b.status === 'Approved') &&
          (teamFilter === 'all' || b.teamId === teamFilter),
      ),
    [bookings, teamFilter],
  );

  const bookingsByDate = useMemo(() => {
    const map = new Map<string, LeaveBooking[]>();
    activeBookings.forEach((b) => {
      b.dates.forEach((date) => {
        const list = map.get(date) || [];
        list.push(b);
        map.set(date, list);
      });
    });
    // Sort consistently by team order
    map.forEach((list) => {
      list.sort((a, b) => TEAM_LIST.findIndex((t) => t.id === a.teamId) - TEAM_LIST.findIndex((t) => t.id === b.teamId));
    });
    return map;
  }, [activeBookings]);

  const sortedMonthBookings = useMemo(() => {
    const filtered = bookings.filter((b) => teamFilter === 'all' || b.teamId === teamFilter);
    return [...filtered].sort((a, b) => {
      const aFirst = a.dates[0] || '';
      const bFirst = b.dates[0] || '';
      return aFirst.localeCompare(bFirst);
    });
  }, [bookings, teamFilter]);

  const daySheetItems = selectedDaySheet ? bookingsByDate.get(selectedDaySheet) || [] : [];

  return (
    <div className="space-y-5">
      {/* Toolbar: Month navigation + team legend/filter + Calendar/List toggle */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="flex items-center justify-between sm:justify-start gap-3">
          <div className="flex items-center gap-1 bg-white border border-[#D2E2DA] rounded-lg p-1">
            <button
              type="button"
              onClick={() => onChangeMonth(addMonths(month, -1))}
              aria-label="Previous month"
              className="min-w-[38px] min-h-[38px] rounded-md flex items-center justify-center text-[#3D5B4F] hover:text-[#0B2219] hover:bg-[#E6F4EE] cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="px-3 font-display text-sm sm:text-base font-semibold text-[#0B2219] min-w-[144px] text-center whitespace-nowrap">
              {formatMonthLabel(month)}
            </span>
            <button
              type="button"
              onClick={() => onChangeMonth(addMonths(month, 1))}
              aria-label="Next month"
              className="min-w-[38px] min-h-[38px] rounded-md flex items-center justify-center text-[#3D5B4F] hover:text-[#0B2219] hover:bg-[#E6F4EE] cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <div className="flex items-center gap-1 p-1 bg-[#E6F4EE] rounded-lg shrink-0">
            <button
              type="button"
              onClick={() => setViewMode('calendar')}
              className={`min-h-[36px] px-3 rounded-md text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                viewMode === 'calendar' ? 'bg-white text-[#0B2219] shadow-sm' : 'text-[#5C786C] hover:text-[#0B2219]'
              }`}
            >
              <CalendarIcon className="w-3.5 h-3.5" />
              Grid
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={`min-h-[36px] px-3 rounded-md text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                viewMode === 'list' ? 'bg-white text-[#0B2219] shadow-sm' : 'text-[#5C786C] hover:text-[#0B2219]'
              }`}
            >
              <List className="w-3.5 h-3.5" />
              List
            </button>
          </div>
        </div>

        {/* Interactive Team Filter Bar */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1 lg:pb-0">
          <button
            type="button"
            onClick={() => setTeamFilter('all')}
            className={`min-h-[38px] px-3.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              teamFilter === 'all'
                ? 'bg-[#007A53] text-white border-[#007A53]'
                : 'bg-white text-[#3D5B4F] border-[#D2E2DA] hover:bg-[#F3F8F5]'
            }`}
          >
            All teams
          </button>
          {TEAM_LIST.map((team) => {
            const active = teamFilter === team.id;
            return (
              <button
                key={team.id}
                type="button"
                onClick={() => setTeamFilter(team.id)}
                className={`min-h-[38px] px-3 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-2 cursor-pointer ${
                  active
                    ? `${team.bgSoft} ${team.border} ${team.textDark}`
                    : 'bg-white text-[#3D5B4F] border-[#D2E2DA] hover:bg-[#F3F8F5]'
                }`}
              >
                <span className={`w-2.5 h-2.5 rounded-sm shrink-0 ${team.dotColor}`} aria-hidden="true" />
                <span>{team.name}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Subtle Summary Line (Zero-Pill unboxed metadata) */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#5C786C]">
        <span className="tabular-nums font-medium text-[#0B2219]">
          {activeBookings.length} active booking{activeBookings.length === 1 ? '' : 's'}
        </span>
        <span aria-hidden="true">·</span>
        <span>Tap any entry to view IST submission time &amp; status</span>
        <span aria-hidden="true">·</span>
        <span>Rejected &amp; cancelled dates release automatically</span>
      </div>

      {loading ? (
        <div className="bg-white border border-[#D2E2DA] rounded-2xl p-6 space-y-3">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="h-16 bg-[#E6F4EE] rounded-lg animate-pulse" />
          ))}
        </div>
      ) : viewMode === 'calendar' ? (
        <div className="bg-white border border-[#D2E2DA] rounded-2xl overflow-hidden">
          <div className="grid grid-cols-7 border-b border-[#D2E2DA] bg-[#F3F8F5]">
            {WEEKDAYS.map((day) => (
              <div
                key={day}
                className="py-2.5 text-center text-[11px] sm:text-xs font-semibold text-[#5C786C]"
              >
                {day}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 divide-x divide-y divide-[#E4EFEA]">
            {cells.map((cell) => {
              const items = cell.inMonth ? bookingsByDate.get(cell.date) || [] : [];
              const isToday = cell.date === todayIST;

              return (
                <div
                  key={cell.date}
                  onClick={() => {
                    if (cell.inMonth && items.length > 0 && window.innerWidth < 768) {
                      setSelectedDaySheet(cell.date);
                    }
                  }}
                  className={`min-h-[68px] md:min-h-[118px] p-1 md:p-1.5 flex flex-col transition-colors ${
                    !cell.inMonth
                      ? 'bg-[#F3F8F5]/70 text-[#B8D0C4]'
                      : cell.isWeekend
                        ? 'bg-[#F3F8F5]/40'
                        : 'bg-white'
                  } ${cell.inMonth && items.length > 0 ? 'cursor-pointer md:cursor-default' : ''}`}
                >
                  <div className="flex items-center justify-between px-0.5 mb-1">
                    <span
                      className={`font-mono text-xs tabular-nums leading-none ${
                        isToday
                          ? 'w-5 h-5 rounded-full bg-[#007A53] text-white flex items-center justify-center font-semibold'
                          : cell.inMonth
                            ? 'text-[#2A4A3D] font-medium'
                            : 'text-[#B8D0C4]'
                      }`}
                    >
                      {cell.day}
                    </span>
                    {items.length > 0 && (
                      <span className="md:hidden font-mono text-[10px] text-[#5C786C] tabular-nums">
                        {items.length}
                      </span>
                    )}
                  </div>

                  {/* Desktop: show employee name & team directly */}
                  <div className="hidden md:flex flex-col gap-1 flex-1 min-w-0">
                    {items.map((b) => {
                      const team = TEAMS[b.teamId];
                      return (
                        <button
                          key={`${b.id}_${cell.date}`}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectBooking(b);
                          }}
                          className={`w-full text-left px-1.5 py-1 rounded border text-[11px] leading-tight transition-opacity hover:opacity-85 cursor-pointer ${team.bgSoft} ${team.border} ${team.textDark}`}
                        >
                          <div className="font-semibold truncate">{b.employeeName}</div>
                          <div className="flex items-center justify-between gap-1 text-[10px] opacity-85">
                            <span className="truncate">{team.shortCode}</span>
                            <span className="shrink-0">{b.status}</span>
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {/* Mobile: compact high-contrast team code markers */}
                  <div className="flex md:hidden flex-col gap-0.5 flex-1">
                    {items.slice(0, 3).map((b) => {
                      const team = TEAMS[b.teamId];
                      return (
                        <div
                          key={`${b.id}_${cell.date}`}
                          className={`px-1 py-0.5 rounded text-[9px] font-semibold leading-none truncate ${team.bgSoft} ${team.textDark}`}
                        >
                          {team.shortCode} · {b.employeeName.split(' ')[0]}
                        </div>
                      );
                    })}
                    {items.length > 3 && (
                      <div className="text-[9px] text-[#5C786C] font-medium pl-0.5">
                        +{items.length - 3} more
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="bg-white border border-[#D2E2DA] rounded-2xl overflow-hidden">
          {sortedMonthBookings.length === 0 ? (
            <div className="p-10 text-center">
              <p className="text-sm font-medium text-[#0B2219]">No leave bookings for {formatMonthLabel(month)}</p>
              <p className="text-xs text-[#5C786C] mt-1">
                Switch months or clear the team filter to view other entries.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-[#E4EFEA]">
              {sortedMonthBookings.map((b) => {
                const team = TEAMS[b.teamId];
                return (
                  <li key={b.id}>
                    <button
                      type="button"
                      onClick={() => onSelectBooking(b)}
                      className="w-full px-4 sm:px-5 py-3.5 text-left hover:bg-[#F3F8F5] transition-colors flex items-center justify-between gap-4 cursor-pointer min-h-[60px]"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 mb-0.5">
                          <span className={`w-2.5 h-2.5 rounded-sm shrink-0 ${team.dotColor}`} aria-hidden="true" />
                          <span className="text-sm font-semibold text-[#0B2219] truncate">{b.employeeName}</span>
                          <span className="text-xs text-[#5C786C] truncate">{team.name}</span>
                        </div>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#5C786C]">
                          <span className="font-mono text-[#2A4A3D] tabular-nums">{b.dates.join(', ')}</span>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">{b.dayCount}d</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">{formatISTShort(b.submittedAt)}</span>
                        </div>
                      </div>
                      <span
                        className={`text-xs font-semibold whitespace-nowrap shrink-0 ${
                          b.status === 'Approved'
                            ? 'text-[#15803D]'
                            : b.status === 'Reserved'
                              ? 'text-[#B45309]'
                              : b.status === 'Rejected'
                                ? 'text-[#BE123C]'
                                : 'text-[#5C786C]'
                        }`}
                      >
                        {b.status}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      {/* Mobile Day Agenda Bottom Sheet */}
      {selectedDaySheet && (
        <div
          className="fixed inset-0 z-40 md:hidden flex items-end bg-[#0B2219]/45 backdrop-blur-[2px]"
          onClick={() => setSelectedDaySheet(null)}
        >
          <div
            className="w-full bg-white rounded-t-3xl border-t border-[#D2E2DA] animate-sheet-up max-h-[75vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1 bg-[#CBD5E1] rounded-full mx-auto mt-3 mb-1 shrink-0" />
            <div className="px-5 py-3 border-b border-[#D2E2DA] flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-[#0B2219]">
                {formatDayWithWeekday(selectedDaySheet)}
              </h3>
              <button
                type="button"
                onClick={() => setSelectedDaySheet(null)}
                aria-label="Close day list"
                className="min-w-[40px] min-h-[40px] rounded-lg flex items-center justify-center text-[#5C786C] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <ul className="divide-y divide-[#E4EFEA] overflow-y-auto px-5 pb-6">
              {daySheetItems.map((b) => {
                const team = TEAMS[b.teamId];
                return (
                  <li key={b.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedDaySheet(null);
                        onSelectBooking(b);
                      }}
                      className="w-full py-3.5 text-left flex items-center justify-between gap-3 cursor-pointer"
                    >
                      <div>
                        <p className="text-sm font-semibold text-[#0B2219]">{b.employeeName}</p>
                        <p className="text-xs text-[#5C786C] flex items-center gap-1.5 mt-0.5">
                          <span className={`w-2 h-2 rounded-sm ${team.dotColor}`} />
                          {team.name} · {formatISTShort(b.submittedAt)}
                        </p>
                      </div>
                      <span className="text-xs font-semibold text-[#2A4A3D]">{b.status}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}
