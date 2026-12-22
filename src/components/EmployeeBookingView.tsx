import { useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, Lock, ChevronLeft, ChevronRight, CalendarClock } from 'lucide-react';
import {
  type BookingSettings,
  type DirectoryEmployee,
  type LeaveBooking,
  type RequestType,
  type TeamDateSlot,
  TEAM_LIST,
  type TeamId,
  TEAMS,
} from '../types/leave';
import {
  addMonths,
  buildCalendarGrid,
  formatISTTimestamp,
  formatMonthLabel,
  formatShortDate,
  getPrevMonthOpenDate,
} from '../lib/dateIST';
import { BookingConflictError, BookingRuleError } from '../lib/leaveService';

interface EmployeeBookingViewProps {
  visitorName: string;
  visitorTeam: TeamId;
  visitorCode: string;
  onChangeVisitor: (next: { name: string; teamId: TeamId; code: string }) => void;
  allEmployees: DirectoryEmployee[];
  month: string;
  onChangeMonth: (nextMonth: string) => void;
  slots: TeamDateSlot[];
  bookings: LeaveBooking[];
  settings: BookingSettings | null;
  onSubmitBooking: (params: {
    name: string;
    teamId: TeamId;
    employeeCode: string;
    selectedDates: string[];
    requestType: RequestType;
    reason: string;
  }) => Promise<LeaveBooking>;
  onSelectBooking: (booking: LeaveBooking) => void;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function EmployeeBookingView({
  visitorName,
  visitorTeam,
  visitorCode,
  onChangeVisitor,
  allEmployees,
  month,
  onChangeMonth,
  slots,
  bookings,
  settings,
  onSubmitBooking,
  onSelectBooking,
}: EmployeeBookingViewProps) {
  const [requestType, setRequestType] = useState<RequestType>('normal');
  const [selectedDates, setSelectedDates] = useState<string[]>([]);
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [conflictDates, setConflictDates] = useState<string[]>([]);
  const [confirmation, setConfirmation] = useState<LeaveBooking | null>(null);

  const team = TEAMS[visitorTeam];
  const normalLimit = settings?.normalDaysLimit ?? 2;
  const cells = useMemo(() => buildCalendarGrid(month), [month]);
  const cleanName = visitorName.trim();

  // Slots booked by the selected team
  const ownTeamSlotMap = useMemo(() => {
    const map = new Map<string, TeamDateSlot>();
    slots.forEach((s) => {
      if (s.teamId === visitorTeam) {
        map.set(s.date, s);
      }
    });
    return map;
  }, [slots, visitorTeam]);

  // Slots booked by other teams (still selectable!)
  const otherTeamCountMap = useMemo(() => {
    const map = new Map<string, TeamDateSlot[]>();
    slots.forEach((s) => {
      if (s.teamId !== visitorTeam) {
        const list = map.get(s.date) || [];
        list.push(s);
        map.set(s.date, list);
      }
    });
    return map;
  }, [slots, visitorTeam]);

  // Bookings matching the entered employee name + team
  const employeeMonthBookings = useMemo(() => {
    if (!cleanName) return [];
    const target = cleanName.toLowerCase();
    return bookings.filter(
      (b) => b.teamId === visitorTeam && b.employeeName.toLowerCase() === target,
    );
  }, [bookings, visitorTeam, cleanName]);

  const usedActiveDays = useMemo(() => {
    const set = new Set<string>();
    employeeMonthBookings
      .filter((b) => b.status === 'Reserved' || b.status === 'Approved')
      .forEach((b) => b.dates.forEach((d) => set.add(d)));
    return set;
  }, [employeeMonthBookings]);

  const maxAllowedThisRequest =
    requestType === 'normal'
      ? Math.max(0, normalLimit - usedActiveDays.size)
      : Math.max(0, 4 - usedActiveDays.size);

  const usedThreeDayExceptions = useMemo(
    () =>
      bookings.filter(
        (b) =>
          b.requestType === 'exception' &&
          b.dayCount === 3 &&
          (b.status === 'Reserved' || b.status === 'Approved'),
      ).length,
    [bookings],
  );

  const openDateStr = settings
    ? getPrevMonthOpenDate(settings.targetMonth, settings.openDayOfPrevMonth)
    : '';
  const windowStatus = useMemo(() => {
    if (!settings) return { label: 'Open for booking', blocked: false };
    if (!settings.enforceBookingWindow) {
      return {
        label: `Booking open · deadline ${formatShortDate(settings.deadlineDate)} ${settings.deadlineTimeIST} IST`,
        blocked: false,
      };
    }
    const now = Date.now();
    if (now < settings.windowOpenAt.toMillis()) {
      return {
        label: `Opens ${formatShortDate(openDateStr)} at ${settings.openTimeIST} IST`,
        blocked: true,
      };
    }
    if (now > settings.windowCloseAt.toMillis()) {
      return {
        label: `Closed on ${formatShortDate(settings.deadlineDate)} at ${settings.deadlineTimeIST} IST`,
        blocked: true,
      };
    }
    return {
      label: `Open until ${formatShortDate(settings.deadlineDate)} ${settings.deadlineTimeIST} IST`,
      blocked: false,
    };
  }, [settings, openDateStr]);

  const toggleDate = (date: string) => {
    setErrorMsg(null);
    setConflictDates([]);
    setConfirmation(null);

    if (ownTeamSlotMap.has(date)) return;
    if (selectedDates.includes(date)) {
      setSelectedDates((prev) => prev.filter((d) => d !== date));
      return;
    }
    if (selectedDates.length >= maxAllowedThisRequest) {
      setErrorMsg(
        requestType === 'normal'
          ? `Up to ${maxAllowedThisRequest} more standard day${maxAllowedThisRequest === 1 ? '' : 's'} allowed this month. Switch to Extra Days for 3–4 days.`
          : `Maximum 4 leave days total allowed per month (${usedActiveDays.size} already booked).`,
      );
      return;
    }
    setSelectedDates((prev) => [...prev, date].sort());
  };

  const handleSubmit = async () => {
    if (!cleanName) {
      setErrorMsg('Enter your full name before submitting your leave request.');
      return;
    }
    if (selectedDates.length === 0) return;

    setSubmitting(true);
    setErrorMsg(null);
    setConflictDates([]);
    setConfirmation(null);

    try {
      const created = await onSubmitBooking({
        name: cleanName,
        teamId: visitorTeam,
        employeeCode: visitorCode,
        selectedDates,
        requestType,
        reason,
      });
      setConfirmation(created);
      setSelectedDates([]);
      setReason('');
    } catch (err) {
      if (err instanceof BookingConflictError) {
        setErrorMsg(err.message);
        setConflictDates(err.takenDates.map((c) => c.date));
        setSelectedDates((prev) => prev.filter((d) => !err.takenDates.some((c) => c.date === d)));
      } else if (err instanceof BookingRuleError) {
        setErrorMsg(err.message);
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to submit booking.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const switchMode = (nextMode: RequestType) => {
    setRequestType(nextMode);
    setSelectedDates([]);
    setErrorMsg(null);
    setConflictDates([]);
    setConfirmation(null);
  };

  const directoryOptions = useMemo(() => allEmployees.filter((e) => e.active), [allEmployees]);

  return (
    <div className="space-y-6">
      {/* Direct Employee Details Card (No sign-in required) */}
      <div className="bg-white border border-[#D2E2DA] rounded-2xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-bold text-[#0B2219]">Your details</h2>
            <p className="text-xs text-[#5C786C] flex items-center gap-1.5 mt-0.5">
              <CalendarClock className="w-3.5 h-3.5 shrink-0" />
              <span>{windowStatus.label}</span>
            </p>
          </div>
          <div className="sm:text-right">
            <p className="text-[11px] text-[#5C786C]">Monthly quota</p>
            <p className="font-mono text-lg font-semibold text-[#0B2219] tabular-nums leading-tight">
              {usedActiveDays.size} / {normalLimit}
              <span className="font-sans text-xs font-normal text-[#5C786C] ml-1">days used</span>
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
          <div className="sm:col-span-5">
            <label htmlFor="emp-name" className="block text-xs font-medium text-[#3D5B4F] mb-1">
              Full name
            </label>
            <input
              id="emp-name"
              type="text"
              maxLength={80}
              value={visitorName}
              onChange={(e) => onChangeVisitor({ name: e.target.value, teamId: visitorTeam, code: visitorCode })}
              placeholder="Type your name (e.g. Priya Sharma)"
              className="w-full h-11 px-3 rounded-lg border border-[#B8D0C4] bg-white text-sm text-[#0B2219] focus:outline-none focus:ring-2 focus:ring-[#007A53]/30 focus:border-[#007A53]"
            />
          </div>

          <div className="sm:col-span-4">
            <label htmlFor="emp-team" className="block text-xs font-medium text-[#3D5B4F] mb-1">
              Team
            </label>
            <select
              id="emp-team"
              value={visitorTeam}
              onChange={(e) => {
                onChangeVisitor({ name: visitorName, teamId: e.target.value as TeamId, code: visitorCode });
                setSelectedDates([]);
                setErrorMsg(null);
                setConflictDates([]);
                setConfirmation(null);
              }}
              className="w-full h-11 px-3 rounded-lg border border-[#B8D0C4] bg-white text-sm text-[#0B2219] focus:outline-none focus:ring-2 focus:ring-[#007A53]/30 focus:border-[#007A53] cursor-pointer"
            >
              {TEAM_LIST.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </div>

          <div className="sm:col-span-3">
            <label htmlFor="emp-code" className="block text-xs font-medium text-[#3D5B4F] mb-1">
              Employee ID <span className="font-normal text-[#5C786C]">(optional)</span>
            </label>
            <input
              id="emp-code"
              type="text"
              maxLength={24}
              value={visitorCode}
              onChange={(e) => onChangeVisitor({ name: visitorName, teamId: visitorTeam, code: e.target.value })}
              placeholder="e.g. RRD-304"
              className="w-full h-11 px-3 rounded-lg border border-[#B8D0C4] bg-white text-sm font-mono text-[#0B2219] focus:outline-none focus:ring-2 focus:ring-[#007A53]/30 focus:border-[#007A53]"
            />
          </div>
        </div>

        {directoryOptions.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <label htmlFor="quick-pick-emp" className="text-xs text-[#5C786C]">
              Or pick from directory:
            </label>
            <select
              id="quick-pick-emp"
              value=""
              onChange={(e) => {
                const picked = directoryOptions.find((d) => d.id === e.target.value);
                if (picked) {
                  onChangeVisitor({ name: picked.name, teamId: picked.teamId, code: picked.employeeCode });
                  setSelectedDates([]);
                  setErrorMsg(null);
                  setConflictDates([]);
                  setConfirmation(null);
                }
              }}
              className="h-9 px-2.5 rounded-lg border border-[#D2E2DA] bg-[#F3F8F5] text-xs text-[#0B2219] cursor-pointer"
            >
              <option value="">Select team member...</option>
              {directoryOptions.map((emp) => (
                <option key={emp.id} value={emp.id}>
                  {emp.name} — {TEAMS[emp.teamId].shortCode}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* Main Booking Split: Selectable Calendar (Left) + Request Panel (Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8 bg-white border border-[#D2E2DA] rounded-2xl overflow-hidden">
          <div className="p-4 sm:px-5 border-b border-[#D2E2DA] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex items-center gap-1 bg-[#F3F8F5] border border-[#D2E2DA] rounded-lg p-1 self-start">
              <button
                type="button"
                onClick={() => {
                  onChangeMonth(addMonths(month, -1));
                  setSelectedDates([]);
                }}
                aria-label="Previous month"
                className="min-w-[36px] min-h-[36px] rounded-md flex items-center justify-center text-[#3D5B4F] hover:text-[#0B2219] hover:bg-white cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="px-3 font-display text-sm font-semibold text-[#0B2219] min-w-[136px] text-center">
                {formatMonthLabel(month)}
              </span>
              <button
                type="button"
                onClick={() => {
                  onChangeMonth(addMonths(month, 1));
                  setSelectedDates([]);
                }}
                aria-label="Next month"
                className="min-w-[36px] min-h-[36px] rounded-md flex items-center justify-center text-[#3D5B4F] hover:text-[#0B2219] hover:bg-white cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#5C786C]">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-sm bg-[#007A53]" />
                Selected
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className={`w-3 h-3 rounded-sm border ${team.bgSoft} ${team.border}`} />
                Taken by {team.shortCode}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-sm bg-[#E6F4EE] border border-[#B8D0C4]" />
                Available
              </span>
            </div>
          </div>

          <div className="grid grid-cols-7 border-b border-[#D2E2DA] bg-[#F3F8F5]">
            {WEEKDAYS.map((day) => (
              <div key={day} className="py-2 text-center text-[11px] font-semibold text-[#5C786C]">
                {day}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 divide-x divide-y divide-[#E4EFEA]">
            {cells.map((cell) => {
              if (!cell.inMonth) {
                return <div key={cell.date} className="min-h-[56px] sm:min-h-[76px] bg-[#F3F8F5]/60" />;
              }

              const teamSlot = ownTeamSlotMap.get(cell.date);
              const isSelected = selectedDates.includes(cell.date);
              const isOwnBooking =
                Boolean(cleanName) && teamSlot?.employeeName.toLowerCase() === cleanName.toLowerCase();
              const isConflict = conflictDates.includes(cell.date);
              const others = otherTeamCountMap.get(cell.date) || [];

              return (
                <button
                  key={cell.date}
                  type="button"
                  disabled={Boolean(teamSlot)}
                  onClick={() => toggleDate(cell.date)}
                  className={`min-h-[58px] sm:min-h-[78px] p-1.5 flex flex-col justify-between text-left transition-colors relative ${
                    isSelected
                      ? 'bg-[#007A53] text-white cursor-pointer'
                      : isConflict
                        ? 'bg-[#FFF1F2] text-[#9F1239] ring-1 ring-inset ring-[#BE123C]'
                        : teamSlot
                          ? `${team.bgSoft} ${team.textDark} cursor-not-allowed opacity-90`
                          : 'bg-white text-[#0B2219] hover:bg-[#F3F8F5] cursor-pointer'
                  }`}
                >
                  <div className="flex items-start justify-between gap-1 w-full">
                    <span className="font-mono text-xs sm:text-sm font-semibold tabular-nums leading-none">
                      {cell.day}
                    </span>
                    {teamSlot && !isSelected && (
                      <Lock className="w-3 h-3 opacity-70 shrink-0" aria-hidden="true" />
                    )}
                  </div>

                  {isSelected ? (
                    <span className="text-[10px] font-medium text-white/95 leading-tight">
                      Selected
                    </span>
                  ) : teamSlot ? (
                    <span className="text-[10px] leading-tight truncate w-full font-medium">
                      {isOwnBooking ? 'Yours' : teamSlot.employeeName.split(' ')[0]}
                    </span>
                  ) : others.length > 0 ? (
                    <div className="flex items-center gap-0.5 flex-wrap">
                      {others.slice(0, 4).map((o) => (
                        <span
                          key={o.id}
                          title={`${TEAMS[o.teamId].name}: ${o.employeeName}`}
                          className={`w-1.5 h-1.5 rounded-full ${TEAMS[o.teamId].dotColor}`}
                        />
                      ))}
                    </div>
                  ) : (
                    <span className="sr-only">Available</span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Right: Request Builder & Confirmation */}
        <div className="lg:col-span-4 space-y-4">
          <div className="bg-white border border-[#D2E2DA] rounded-2xl p-5 space-y-4">
            <div className="grid grid-cols-2 gap-1 p-1 bg-[#E6F4EE] rounded-lg">
              <button
                type="button"
                onClick={() => switchMode('normal')}
                className={`min-h-[38px] px-2 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  requestType === 'normal'
                    ? 'bg-white text-[#0B2219] shadow-sm'
                    : 'text-[#5C786C] hover:text-[#0B2219]'
                }`}
              >
                Standard (≤{normalLimit}d)
              </button>
              <button
                type="button"
                onClick={() => switchMode('exception')}
                className={`min-h-[38px] px-2 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  requestType === 'exception'
                    ? 'bg-white text-[#0B2219] shadow-sm'
                    : 'text-[#5C786C] hover:text-[#0B2219]'
                }`}
              >
                Extra Days (3–4d)
              </button>
            </div>

            {requestType === 'exception' && (
              <div className="text-xs text-[#3D5B4F] bg-[#F3F8F5] border border-[#D2E2DA] rounded-lg p-3 leading-relaxed">
                <p className="font-medium text-[#0B2219] mb-0.5">Lead-approved exception request</p>
                <p className="tabular-nums">
                  3-day slots used: {usedThreeDayExceptions} / {settings?.threeDayExceptionSlots ?? 1} ·
                  4-day slots allowed: {settings?.fourDayExceptionSlots ?? 0}
                </p>
              </div>
            )}

            <div>
              <p className="text-xs font-medium text-[#5C786C] mb-2">
                Selected dates ({selectedDates.length} / {maxAllowedThisRequest} remaining)
              </p>
              {selectedDates.length === 0 ? (
                <p className="text-sm text-[#5C786C] py-3 px-3 rounded-lg border border-dashed border-[#B8D0C4] text-center">
                  Tap available dates on the calendar
                </p>
              ) : (
                <ul className="divide-y divide-[#E4EFEA] border border-[#D2E2DA] rounded-lg overflow-hidden">
                  {selectedDates.map((d) => (
                    <li
                      key={d}
                      className="px-3 py-2 text-sm text-[#0B2219] flex items-center justify-between"
                    >
                      <span className="font-medium">{formatShortDate(d)}</span>
                      <button
                        type="button"
                        onClick={() => toggleDate(d)}
                        className="text-xs text-[#BE123C] hover:underline cursor-pointer"
                      >
                        Remove
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div>
              <label htmlFor="booking-reason" className="block text-xs font-medium text-[#5C786C] mb-1.5">
                {requestType === 'exception' ? 'Reason for extra leave days' : 'Note (optional)'}
              </label>
              <textarea
                id="booking-reason"
                rows={2}
                maxLength={300}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder={
                  requestType === 'exception'
                    ? 'Briefly explain why you need extra leave days'
                    : 'Optional note for your lead'
                }
                className="w-full px-3 py-2 rounded-lg border border-[#B8D0C4] text-sm text-[#0B2219] focus:outline-none focus:ring-2 focus:ring-[#007A53]/30 resize-none"
              />
            </div>

            {errorMsg && (
              <div className="p-3 rounded-lg bg-[#FFF1F2] border border-[#FECDD3] text-xs text-[#9F1239] flex items-start gap-2 leading-relaxed">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            {confirmation && (
              <div className="p-3.5 rounded-lg bg-[#ECFDF5] border border-[#A7F3D0] text-xs text-[#065F46] space-y-1">
                <div className="flex items-center gap-1.5 font-semibold text-sm">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>Dates reserved</span>
                </div>
                <p>
                  Booked: <span className="font-semibold">{confirmation.dates.map(formatShortDate).join(', ')}</span>
                </p>
                <p>Status: {confirmation.status} · awaiting lead confirmation</p>
                <p className="font-mono text-[11px] tabular-nums">
                  Recorded (IST): {formatISTTimestamp(new Date())}
                </p>
              </div>
            )}

            <button
              type="button"
              disabled={submitting || selectedDates.length === 0 || windowStatus.blocked}
              onClick={handleSubmit}
              className="w-full h-12 rounded-lg bg-[#007A53] text-white text-sm font-semibold hover:bg-[#006142] active:scale-[0.99] disabled:opacity-50 disabled:cursor-not-allowed transition-all cursor-pointer"
            >
              {submitting
                ? 'Checking availability...'
                : requestType === 'exception'
                  ? 'Submit exception request'
                  : 'Submit leave request'}
            </button>
          </div>

          {cleanName && (
            <div className="bg-white border border-[#D2E2DA] rounded-2xl p-5">
              <h3 className="font-display text-sm font-semibold text-[#0B2219] mb-3">
                {cleanName}’s bookings · {formatMonthLabel(month)}
              </h3>
              {employeeMonthBookings.length === 0 ? (
                <p className="text-xs text-[#5C786C]">No requests submitted for this month yet.</p>
              ) : (
                <ul className="divide-y divide-[#E4EFEA]">
                  {employeeMonthBookings.map((b) => (
                    <li key={b.id}>
                      <button
                        type="button"
                        onClick={() => onSelectBooking(b)}
                        className="w-full py-2.5 text-left flex items-center justify-between gap-2 hover:bg-[#F3F8F5] -mx-2 px-2 rounded-lg transition-colors cursor-pointer"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-[#0B2219] truncate">
                            {b.dates.map(formatShortDate).join(', ')}
                          </p>
                          <p className="text-[11px] text-[#5C786C] font-mono tabular-nums truncate">
                            {formatISTTimestamp(b.submittedAt)}
                          </p>
                        </div>
                        <span
                          className={`text-xs font-semibold shrink-0 ${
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
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
