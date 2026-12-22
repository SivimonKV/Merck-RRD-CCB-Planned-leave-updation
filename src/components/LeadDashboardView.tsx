import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  X,
  Download,
  FileSpreadsheet,
  ChevronLeft,
  ChevronRight,
  UserPlus,
  Database,
  Trash2,
  Lock,
  ArrowRightLeft,
} from 'lucide-react';
import {
  type AuditLog,
  type BookingSettings,
  type DirectoryEmployee,
  type LeaveBooking,
  TEAM_LIST,
  type TeamId,
  TEAMS,
} from '../types/leave';
import {
  addMonths,
  buildAllDatesInMonth,
  formatDayWithWeekday,
  formatISTTimestamp,
  formatMonthLabel,
  formatShortDate,
  getDefaultDeadlineDate,
  getPrevMonthOpenDate,
} from '../lib/dateIST';
import { exportRosterToCSV, exportRosterToExcel } from '../lib/exportRoster';

type LeadTab = 'roster' | 'requests' | 'settings' | 'history';

interface LeadDashboardViewProps {
  month: string;
  onChangeMonth: (nextMonth: string) => void;
  bookings: LeaveBooking[];
  directory: DirectoryEmployee[];
  auditLogs: AuditLog[];
  settings: BookingSettings | null;
  onSelectBooking: (booking: LeaveBooking) => void;
  onQuickDecision: (
    booking: LeaveBooking,
    newStatus: 'Approved' | 'Rejected',
    note: string,
  ) => Promise<void>;
  onSaveSettings: (
    next: Omit<BookingSettings, 'windowOpenAt' | 'windowCloseAt' | 'updatedAt' | 'updatedByUid'>,
  ) => Promise<void>;
  onAddEmployee: (params: { name: string; employeeCode: string; teamId: TeamId }) => Promise<void>;
  onSeedSampleData: () => Promise<void>;
  onClearAllLeave: (params: { scope: 'month' | 'all'; removeSampleEmployees: boolean }) => Promise<{
    bookingsDeleted: number;
    slotsDeleted: number;
    employeesDeleted: number;
  }>;
  leadName: string;
  onLockLead: () => void;
  onTransferLeadership: (params: { newLeadName: string; newPasscode: string }) => Promise<void>;
}

export function LeadDashboardView({
  month,
  onChangeMonth,
  bookings,
  directory,
  auditLogs,
  settings,
  onSelectBooking,
  onQuickDecision,
  onSaveSettings,
  onAddEmployee,
  onSeedSampleData,
  onClearAllLeave,
  leadName,
  onLockLead,
  onTransferLeadership,
}: LeadDashboardViewProps) {
  const [tab, setTab] = useState<LeadTab>('roster');
  const [reqFilter, setReqFilter] = useState<'all' | 'pending' | 'exception' | 'approved' | 'closed'>('all');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [hideEmptyDays, setHideEmptyDays] = useState(false);

  // Settings form state
  const [targetMonth, setTargetMonth] = useState(settings?.targetMonth || month);
  const [openDay, setOpenDay] = useState(settings?.openDayOfPrevMonth ?? 21);
  const [openTime, setOpenTime] = useState(settings?.openTimeIST || '09:00');
  const [deadlineDate, setDeadlineDate] = useState(settings?.deadlineDate || getDefaultDeadlineDate(month));
  const [deadlineTime, setDeadlineTime] = useState(settings?.deadlineTimeIST || '18:00');
  const [normalLimit, setNormalLimit] = useState(settings?.normalDaysLimit ?? 2);
  const [threeDaySlots, setThreeDaySlots] = useState(settings?.threeDayExceptionSlots ?? 1);
  const [fourDaySlots, setFourDaySlots] = useState(settings?.fourDayExceptionSlots ?? 0);
  const [allowEmpCancel, setAllowEmpCancel] = useState(settings?.allowEmployeeCancel ?? true);
  const [allowCancelApproved, setAllowCancelApproved] = useState(settings?.allowCancelAfterApproval ?? false);
  const [enforceWindow, setEnforceWindow] = useState(settings?.enforceBookingWindow ?? false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsFeedback, setSettingsFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (!settings) return;
    setTargetMonth(settings.targetMonth);
    setOpenDay(settings.openDayOfPrevMonth);
    setOpenTime(settings.openTimeIST);
    setDeadlineDate(settings.deadlineDate);
    setDeadlineTime(settings.deadlineTimeIST);
    setNormalLimit(settings.normalDaysLimit);
    setThreeDaySlots(settings.threeDayExceptionSlots);
    setFourDaySlots(settings.fourDayExceptionSlots);
    setAllowEmpCancel(settings.allowEmployeeCancel);
    setAllowCancelApproved(settings.allowCancelAfterApproval);
    setEnforceWindow(settings.enforceBookingWindow);
  }, [settings]);

  // Add employee state
  const [newEmpName, setNewEmpName] = useState('');
  const [newEmpCode, setNewEmpCode] = useState('');
  const [newEmpTeam, setNewEmpTeam] = useState<TeamId>('uipath');
  const [addingEmp, setAddingEmp] = useState(false);
  const [sampleBusy, setSampleBusy] = useState(false);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [clearScope, setClearScope] = useState<'month' | 'all'>('all');
  const [alsoRemoveSamples, setAlsoRemoveSamples] = useState(true);
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);

  // Leadership handover state
  const [nextLeadName, setNextLeadName] = useState('');
  const [nextLeadPasscode, setNextLeadPasscode] = useState('');
  const [transferBusy, setTransferBusy] = useState(false);
  const [transferError, setTransferError] = useState<string | null>(null);

  const monthDates = useMemo(() => buildAllDatesInMonth(month), [month]);
  const activeBookings = useMemo(
    () => bookings.filter((b) => b.status === 'Reserved' || b.status === 'Approved'),
    [bookings],
  );

  const queueBookings = useMemo(() => {
    const sorted = [...bookings].sort((a, b) => {
      const am = a.submittedAt ? a.submittedAt.toMillis() : Number.MAX_SAFE_INTEGER;
      const bm = b.submittedAt ? b.submittedAt.toMillis() : Number.MAX_SAFE_INTEGER;
      return am - bm;
    });
    return sorted.filter((b) => {
      if (reqFilter === 'pending') return b.status === 'Reserved';
      if (reqFilter === 'exception') return b.requestType === 'exception';
      if (reqFilter === 'approved') return b.status === 'Approved';
      if (reqFilter === 'closed') return b.status === 'Rejected' || b.status === 'Cancelled';
      return true;
    });
  }, [bookings, reqFilter]);

  const stats = useMemo(() => {
    const pending = bookings.filter((b) => b.status === 'Reserved').length;
    const exceptions = bookings.filter(
      (b) => b.requestType === 'exception' && (b.status === 'Reserved' || b.status === 'Approved'),
    ).length;
    const approved = bookings.filter((b) => b.status === 'Approved').length;
    const totalDaysBooked = activeBookings.reduce((sum, b) => sum + b.dayCount, 0);
    return { pending, exceptions, approved, totalDaysBooked };
  }, [bookings, activeBookings]);

  const hasSampleEmployees = useMemo(() => directory.some((e) => e.isSample), [directory]);

  const handleDecision = async (booking: LeaveBooking, status: 'Approved' | 'Rejected') => {
    setBusyId(booking.id);
    try {
      await onQuickDecision(booking, status, '');
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    setSettingsFeedback(null);
    try {
      await onSaveSettings({
        targetMonth,
        openDayOfPrevMonth: Number(openDay),
        openTimeIST: openTime,
        deadlineDate,
        deadlineTimeIST: deadlineTime,
        normalDaysLimit: Number(normalLimit),
        threeDayExceptionSlots: Number(threeDaySlots),
        fourDayExceptionSlots: Number(fourDaySlots),
        allowEmployeeCancel: allowEmpCancel,
        allowCancelAfterApproval: allowCancelApproved,
        enforceBookingWindow: enforceWindow,
      });
      setSettingsFeedback('Booking rules saved and logged to history.');
    } catch (err) {
      setSettingsFeedback(err instanceof Error ? err.message : 'Failed to save settings.');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleAddEmp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newEmpName.trim()) return;
    setAddingEmp(true);
    setActionFeedback(null);
    try {
      await onAddEmployee({
        name: newEmpName.trim(),
        employeeCode: newEmpCode.trim(),
        teamId: newEmpTeam,
      });
      setNewEmpName('');
      setNewEmpCode('');
      setActionFeedback('Employee added to the directory.');
    } catch (err) {
      setActionFeedback(err instanceof Error ? err.message : 'Could not add employee.');
    } finally {
      setAddingEmp(false);
    }
  };

  const handleSeed = async () => {
    setSampleBusy(true);
    setActionFeedback(null);
    try {
      await onSeedSampleData();
      setActionFeedback(`Sample team (15 employees across 5 teams) and demo bookings loaded for ${formatMonthLabel(month)}.`);
    } catch (err) {
      setActionFeedback(err instanceof Error ? err.message : 'Failed to load sample data.');
    } finally {
      setSampleBusy(false);
    }
  };

  const handleConfirmClearAll = async () => {
    setSampleBusy(true);
    setActionFeedback(null);
    try {
      const result = await onClearAllLeave({
        scope: clearScope,
        removeSampleEmployees: alsoRemoveSamples,
      });
      setConfirmClearAll(false);
      setActionFeedback(
        `Cleared ${result.bookingsDeleted} booking${result.bookingsDeleted === 1 ? '' : 's'} and ${result.slotsDeleted} slot lock${result.slotsDeleted === 1 ? '' : 's'}${result.employeesDeleted > 0 ? `, plus ${result.employeesDeleted} sample employees` : ''}. Calendar is now ready for public use.`,
      );
    } catch (err) {
      setActionFeedback(err instanceof Error ? err.message : 'Failed to clear planned leave.');
    } finally {
      setSampleBusy(false);
    }
  };

  const handleTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nextLeadName.trim()) {
      setTransferError('Enter the new team lead’s name.');
      return;
    }
    if (nextLeadPasscode.trim().length < 6) {
      setTransferError('New passcode must be at least 6 characters.');
      return;
    }
    setTransferBusy(true);
    setTransferError(null);
    try {
      await onTransferLeadership({
        newLeadName: nextLeadName.trim(),
        newPasscode: nextLeadPasscode.trim(),
      });
      setNextLeadName('');
      setNextLeadPasscode('');
    } catch (err) {
      setTransferError(err instanceof Error ? err.message : 'Could not transfer leadership.');
    } finally {
      setTransferBusy(false);
    }
  };

  const visibleDates = hideEmptyDays
    ? monthDates.filter((d) => activeBookings.some((b) => b.dates.includes(d)))
    : monthDates;

  const openDatePreview = getPrevMonthOpenDate(targetMonth, openDay);

  return (
    <div className="space-y-6">
      {/* Header + Month Picker + Export Actions */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="flex items-center gap-3 flex-wrap">
          <div>
            <h2 className="font-display text-2xl font-bold text-[#0B2219] tracking-tight">
              Lead Dashboard
            </h2>
            <p className="text-xs text-[#5C786C]">Assigned lead: {leadName}</p>
          </div>
          <div className="flex items-center gap-1 bg-white border border-[#D2E2DA] rounded-lg p-1">
            <button
              type="button"
              onClick={() => onChangeMonth(addMonths(month, -1))}
              aria-label="Previous month"
              className="min-w-[34px] min-h-[34px] rounded-md flex items-center justify-center text-[#3D5B4F] hover:text-[#0B2219] hover:bg-[#E6F4EE] cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="px-2.5 text-sm font-semibold text-[#0B2219] min-w-[132px] text-center whitespace-nowrap">
              {formatMonthLabel(month)}
            </span>
            <button
              type="button"
              onClick={() => onChangeMonth(addMonths(month, 1))}
              aria-label="Next month"
              className="min-w-[34px] min-h-[34px] rounded-md flex items-center justify-center text-[#3D5B4F] hover:text-[#0B2219] hover:bg-[#E6F4EE] cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => exportRosterToExcel({ month, bookings, auditLogs })}
            className="h-10 px-3.5 rounded-lg bg-[#007A53] text-white text-xs font-medium hover:bg-[#006142] inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
          >
            <FileSpreadsheet className="w-4 h-4" />
            Export Excel (.xlsx)
          </button>
          <button
            type="button"
            onClick={() => exportRosterToCSV({ month, bookings })}
            className="h-10 px-3.5 rounded-lg bg-white border border-[#B8D0C4] text-[#0B2219] text-xs font-medium hover:bg-[#F3F8F5] inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
          >
            <Download className="w-4 h-4" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={() => setConfirmClearAll(true)}
            className="h-10 px-3.5 rounded-lg bg-white border border-[#FECDD3] text-[#9F1239] text-xs font-medium hover:bg-[#FFF1F2] inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
          >
            <Trash2 className="w-4 h-4" />
            Clear all leave
          </button>
          <button
            type="button"
            onClick={onLockLead}
            className="h-10 px-3.5 rounded-lg bg-white border border-[#B8D0C4] text-[#3D5B4F] text-xs font-medium hover:bg-[#E6F4EE] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Lock className="w-3.5 h-3.5" />
            Lock
          </button>
        </div>
      </div>

      {/* Inline Confirm Clear All Panel */}
      {confirmClearAll && (
        <div className="bg-[#FFF1F2] border border-[#FECDD3] rounded-2xl p-4 sm:p-5 space-y-3">
          <div>
            <h3 className="text-sm font-semibold text-[#9F1239]">Clear planned leave records</h3>
            <p className="text-xs text-[#9F1239]/85 mt-0.5">
              This permanently removes booked leave dates and frees all locked slots so everyone starts fresh.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-xs text-[#0B2219]">
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="radio"
                name="clear-scope"
                checked={clearScope === 'all'}
                onChange={() => setClearScope('all')}
              />
              All months
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="radio"
                name="clear-scope"
                checked={clearScope === 'month'}
                onChange={() => setClearScope('month')}
              />
              Only {formatMonthLabel(month)}
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={alsoRemoveSamples}
                onChange={(e) => setAlsoRemoveSamples(e.target.checked)}
              />
              Also remove sample employees
            </label>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={sampleBusy}
              onClick={handleConfirmClearAll}
              className="h-9 px-4 rounded-lg bg-[#BE123C] text-white text-xs font-semibold hover:bg-[#9F1239] disabled:opacity-60 cursor-pointer"
            >
              {sampleBusy ? 'Clearing...' : 'Confirm & clear all'}
            </button>
            <button
              type="button"
              disabled={sampleBusy}
              onClick={() => setConfirmClearAll(false)}
              className="h-9 px-4 rounded-lg bg-white border border-[#B8D0C4] text-[#0B2219] text-xs font-medium hover:bg-[#F3F8F5] cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {actionFeedback && (
        <div className="text-xs text-[#065F46] bg-[#ECFDF5] border border-[#A7F3D0] rounded-lg px-4 py-2.5">
          {actionFeedback}
        </div>
      )}

      {/* Flat KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 bg-white border border-[#D2E2DA] rounded-2xl divide-x divide-y lg:divide-y-0 divide-[#D2E2DA] overflow-hidden">
        <div className="p-4 sm:p-5">
          <p className="text-xs text-[#5C786C]">Awaiting review</p>
          <p className="font-mono text-2xl font-semibold text-[#B45309] tabular-nums mt-1">
            {stats.pending}
          </p>
        </div>
        <div className="p-4 sm:p-5">
          <p className="text-xs text-[#5C786C]">Approved requests</p>
          <p className="font-mono text-2xl font-semibold text-[#15803D] tabular-nums mt-1">
            {stats.approved}
          </p>
        </div>
        <div className="p-4 sm:p-5">
          <p className="text-xs text-[#5C786C]">Exception slots used</p>
          <p className="font-mono text-2xl font-semibold text-[#0B2219] tabular-nums mt-1">
            {stats.exceptions}
            <span className="text-sm font-normal text-[#5C786C]">
              {' '}/ {(settings?.threeDayExceptionSlots ?? 1) + (settings?.fourDayExceptionSlots ?? 0)}
            </span>
          </p>
        </div>
        <div className="p-4 sm:p-5">
          <p className="text-xs text-[#5C786C]">Total leave days</p>
          <p className="font-mono text-2xl font-semibold text-[#0B2219] tabular-nums mt-1">
            {stats.totalDaysBooked}
          </p>
        </div>
      </div>

      {/* Sub-tab Segmented Navigation */}
      <div className="flex items-center gap-1 p-1 bg-[#E6F4EE] rounded-xl overflow-x-auto no-scrollbar w-full sm:w-fit">
        {[
          { id: 'roster' as LeadTab, label: 'Roster matrix' },
          { id: 'requests' as LeadTab, label: `Requests (${stats.pending})` },
          { id: 'settings' as LeadTab, label: 'Rules & window' },
          { id: 'history' as LeadTab, label: 'Team & history' },
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`min-h-[38px] px-4 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              tab === item.id ? 'bg-white text-[#0B2219] shadow-sm' : 'text-[#5C786C] hover:text-[#0B2219]'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* TAB 1: Monthly Roster Matrix grouped by Team */}
      {tab === 'roster' && (
        <div className="bg-white border border-[#D2E2DA] rounded-2xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#D2E2DA] flex items-center justify-between gap-3 flex-wrap">
            <p className="text-xs text-[#5C786C]">
              One row per day · grouped by team · tap any booked cell to review or update
            </p>
            <label className="inline-flex items-center gap-2 text-xs text-[#2A4A3D] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={hideEmptyDays}
                onChange={(e) => setHideEmptyDays(e.target.checked)}
                className="rounded border-[#B8D0C4] text-[#0B2219]"
              />
              Show only days with leave
            </label>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[800px]">
              <thead>
                <tr className="border-b border-[#D2E2DA] bg-[#F3F8F5]">
                  <th className="py-2.5 px-4 text-xs font-semibold text-[#3D5B4F] w-[150px]">Date</th>
                  {TEAM_LIST.map((team) => (
                    <th key={team.id} className="py-2.5 px-3 text-xs font-semibold text-[#0B2219]">
                      <div className="flex items-center gap-1.5">
                        <span className={`w-2 h-2 rounded-sm ${team.dotColor}`} aria-hidden="true" />
                        <span>{team.name}</span>
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4EFEA]">
                {visibleDates.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-sm text-[#5C786C]">
                      No leave booked in {formatMonthLabel(month)} yet.
                    </td>
                  </tr>
                ) : (
                  visibleDates.map((date) => (
                    <tr key={date} className="hover:bg-[#F3F8F5]/70 transition-colors">
                      <td className="py-2.5 px-4 text-xs font-mono text-[#2A4A3D] tabular-nums whitespace-nowrap">
                        {formatDayWithWeekday(date)}
                      </td>
                      {TEAM_LIST.map((team) => {
                        const match = activeBookings.find(
                          (b) => b.teamId === team.id && b.dates.includes(date),
                        );
                        return (
                          <td key={team.id} className="py-1.5 px-3">
                            {match ? (
                              <button
                                type="button"
                                onClick={() => onSelectBooking(match)}
                                className={`w-full text-left px-2.5 py-1.5 rounded-md border text-xs transition-opacity hover:opacity-85 cursor-pointer ${team.bgSoft} ${team.border} ${team.textDark}`}
                              >
                                <span className="font-semibold block truncate">{match.employeeName}</span>
                                <span className="text-[10px] opacity-80">
                                  {match.status}
                                  {match.requestType === 'exception' ? ' · Exception' : ''}
                                </span>
                              </button>
                            ) : (
                              <span className="text-xs text-[#B8D0C4]">—</span>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: Requests Queue in Submission-Time Order */}
      {tab === 'requests' && (
        <div className="space-y-4">
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            {[
              { id: 'all', label: 'All' },
              { id: 'pending', label: 'Pending review' },
              { id: 'exception', label: 'Exceptions (3–4d)' },
              { id: 'approved', label: 'Approved' },
              { id: 'closed', label: 'Rejected / Cancelled' },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setReqFilter(f.id as typeof reqFilter)}
                className={`min-h-[34px] px-3 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  reqFilter === f.id
                    ? 'bg-[#007A53] text-white border-[#007A53]'
                    : 'bg-white text-[#3D5B4F] border-[#D2E2DA] hover:bg-[#F3F8F5]'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div className="bg-white border border-[#D2E2DA] rounded-2xl overflow-hidden">
            {queueBookings.length === 0 ? (
              <div className="p-10 text-center text-sm text-[#5C786C]">
                No leave requests in this view.
              </div>
            ) : (
              <ul className="divide-y divide-[#E4EFEA]">
                {queueBookings.map((b, idx) => {
                  const team = TEAMS[b.teamId];
                  const isBusy = busyId === b.id;
                  return (
                    <li
                      key={b.id}
                      className="p-4 sm:px-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-[#F3F8F5]/60 transition-colors"
                    >
                      <button
                        type="button"
                        onClick={() => onSelectBooking(b)}
                        className="text-left min-w-0 flex-1 cursor-pointer"
                      >
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mb-1">
                          <span className="font-mono text-xs text-[#5C786C] tabular-nums">#{idx + 1}</span>
                          <span className={`w-2 h-2 rounded-sm shrink-0 ${team.dotColor}`} aria-hidden="true" />
                          <span className="text-sm font-semibold text-[#0B2219]">{b.employeeName}</span>
                          <span className="text-xs text-[#5C786C]">{team.name}</span>
                          {b.requestType === 'exception' && (
                            <span className="text-xs font-semibold text-[#B45309]">
                              · {b.dayCount}-day exception
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#3D5B4F]">
                          <span className="font-medium text-[#0B2219]">
                            {b.dates.map(formatShortDate).join(', ')}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums text-[#5C786C]">
                            {formatISTTimestamp(b.submittedAt)}
                          </span>
                        </div>
                        {b.reason && (
                          <p className="text-xs text-[#5C786C] mt-1 line-clamp-1">“{b.reason}”</p>
                        )}
                      </button>

                      <div className="flex items-center gap-2 shrink-0">
                        <span
                          className={`text-xs font-semibold mr-2 ${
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
                        {b.status === 'Reserved' && (
                          <>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleDecision(b, 'Approved')}
                              className="h-9 px-3 rounded-lg bg-[#007A53] text-white text-xs font-medium hover:bg-[#006142] disabled:opacity-60 inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Check className="w-3.5 h-3.5" />
                              Approve
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleDecision(b, 'Rejected')}
                              className="h-9 px-3 rounded-lg border border-[#FECDD3] bg-[#FFF1F2] text-[#9F1239] text-xs font-medium hover:bg-[#FFE4E6] disabled:opacity-60 inline-flex items-center gap-1 cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                              Reject
                            </button>
                          </>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: Configurable Window & Exception Settings */}
      {tab === 'settings' && (
        <form onSubmit={handleSaveSettings} className="bg-white border border-[#D2E2DA] rounded-2xl p-5 sm:p-6 max-w-2xl space-y-6">
          <div>
            <h3 className="font-display text-base font-semibold text-[#0B2219]">Monthly booking window (IST)</h3>
            <p className="text-xs text-[#5C786C] mt-0.5">
              Defaults to opening on the 21st of the previous month. Enforced using the Firestore server clock.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="cfg-month" className="block text-xs font-medium text-[#2A4A3D] mb-1">
                Active booking month
              </label>
              <input
                id="cfg-month"
                type="month"
                value={targetMonth}
                onChange={(e) => setTargetMonth(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-[#B8D0C4] text-sm font-mono tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="cfg-open-day" className="block text-xs font-medium text-[#2A4A3D] mb-1">
                Opening day of previous month
              </label>
              <input
                id="cfg-open-day"
                type="number"
                min={1}
                max={28}
                value={openDay}
                onChange={(e) => setOpenDay(Number(e.target.value))}
                className="w-full h-10 px-3 rounded-lg border border-[#B8D0C4] text-sm font-mono tabular-nums"
              />
              <p className="text-[11px] text-[#5C786C] mt-1 font-mono tabular-nums">
                Opens on {openDatePreview}
              </p>
            </div>
            <div>
              <label htmlFor="cfg-open-time" className="block text-xs font-medium text-[#2A4A3D] mb-1">
                Opening time (IST)
              </label>
              <input
                id="cfg-open-time"
                type="time"
                value={openTime}
                onChange={(e) => setOpenTime(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-[#B8D0C4] text-sm font-mono tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="cfg-deadline-date" className="block text-xs font-medium text-[#2A4A3D] mb-1">
                Deadline date (IST)
              </label>
              <input
                id="cfg-deadline-date"
                type="date"
                value={deadlineDate}
                onChange={(e) => setDeadlineDate(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-[#B8D0C4] text-sm font-mono tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="cfg-deadline-time" className="block text-xs font-medium text-[#2A4A3D] mb-1">
                Deadline time (IST)
              </label>
              <input
                id="cfg-deadline-time"
                type="time"
                value={deadlineTime}
                onChange={(e) => setDeadlineTime(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-[#B8D0C4] text-sm font-mono tabular-nums"
              />
            </div>
          </div>

          <div className="pt-4 border-t border-[#D2E2DA]">
            <h3 className="font-display text-base font-semibold text-[#0B2219] mb-3">Quotas &amp; exceptions</h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label htmlFor="cfg-normal" className="block text-xs font-medium text-[#2A4A3D] mb-1">
                  Normal days / month
                </label>
                <input
                  id="cfg-normal"
                  type="number"
                  min={1}
                  max={4}
                  value={normalLimit}
                  onChange={(e) => setNormalLimit(Number(e.target.value))}
                  className="w-full h-10 px-3 rounded-lg border border-[#B8D0C4] text-sm font-mono tabular-nums"
                />
              </div>
              <div>
                <label htmlFor="cfg-3day" className="block text-xs font-medium text-[#2A4A3D] mb-1">
                  3-day exception slots
                </label>
                <input
                  id="cfg-3day"
                  type="number"
                  min={0}
                  max={20}
                  value={threeDaySlots}
                  onChange={(e) => setThreeDaySlots(Number(e.target.value))}
                  className="w-full h-10 px-3 rounded-lg border border-[#B8D0C4] text-sm font-mono tabular-nums"
                />
              </div>
              <div>
                <label htmlFor="cfg-4day" className="block text-xs font-medium text-[#2A4A3D] mb-1">
                  4-day exception slots
                </label>
                <input
                  id="cfg-4day"
                  type="number"
                  min={0}
                  max={20}
                  value={fourDaySlots}
                  onChange={(e) => setFourDaySlots(Number(e.target.value))}
                  className="w-full h-10 px-3 rounded-lg border border-[#B8D0C4] text-sm font-mono tabular-nums"
                />
              </div>
            </div>
          </div>

          <div className="pt-4 border-t border-[#D2E2DA] space-y-3">
            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={enforceWindow}
                onChange={(e) => setEnforceWindow(e.target.checked)}
                className="mt-0.5 rounded border-[#B8D0C4]"
              />
              <span>
                <span className="text-sm font-medium text-[#0B2219] block">Enforce booking window dates</span>
                <span className="text-xs text-[#5C786C]">
                  When enabled, bookings are only accepted between the opening and deadline timestamps on the server clock.
                </span>
              </span>
            </label>

            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={allowEmpCancel}
                onChange={(e) => setAllowEmpCancel(e.target.checked)}
                className="mt-0.5 rounded border-[#B8D0C4]"
              />
              <span>
                <span className="text-sm font-medium text-[#0B2219] block">Allow employees to cancel reserved bookings</span>
                <span className="text-xs text-[#5C786C]">
                  Released dates immediately reopen for everyone else in that team.
                </span>
              </span>
            </label>

            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={allowCancelApproved}
                onChange={(e) => setAllowCancelApproved(e.target.checked)}
                className="mt-0.5 rounded border-[#B8D0C4]"
              />
              <span>
                <span className="text-sm font-medium text-[#0B2219] block">Allow cancellation after approval</span>
                <span className="text-xs text-[#5C786C]">
                  If disabled, leave cannot be cancelled directly after approval.
                </span>
              </span>
            </label>
          </div>

          {settingsFeedback && (
            <p className="text-xs text-[#065F46] bg-[#ECFDF5] border border-[#A7F3D0] rounded-lg px-3.5 py-2.5">
              {settingsFeedback}
            </p>
          )}

          <button
            type="submit"
            disabled={savingSettings}
            className="h-11 px-6 rounded-lg bg-[#007A53] text-white text-sm font-semibold hover:bg-[#006142] disabled:opacity-60 transition-colors cursor-pointer"
          >
            {savingSettings ? 'Saving rules...' : 'Save settings'}
          </button>
        </form>
      )}

      {/* TAB 4: Team Directory & Immutable Audit History */}
      {tab === 'history' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-5 space-y-5">
            <form onSubmit={handleAddEmp} className="bg-white border border-[#D2E2DA] rounded-2xl p-5 space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display text-base font-semibold text-[#0B2219]">Add team member</h3>
                <UserPlus className="w-4 h-4 text-[#5C786C]" />
              </div>
              <input
                type="text"
                required
                maxLength={80}
                value={newEmpName}
                onChange={(e) => setNewEmpName(e.target.value)}
                placeholder="Employee full name"
                className="w-full h-10 px-3 rounded-lg border border-[#B8D0C4] text-sm"
              />
              <div className="grid grid-cols-2 gap-2.5">
                <input
                  type="text"
                  maxLength={24}
                  value={newEmpCode}
                  onChange={(e) => setNewEmpCode(e.target.value)}
                  placeholder="Code (e.g. RRD-304)"
                  className="w-full h-10 px-3 rounded-lg border border-[#B8D0C4] text-xs font-mono"
                />
                <select
                  value={newEmpTeam}
                  onChange={(e) => setNewEmpTeam(e.target.value as TeamId)}
                  className="w-full h-10 px-2.5 rounded-lg border border-[#B8D0C4] text-xs bg-white"
                >
                  {TEAM_LIST.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="submit"
                disabled={addingEmp}
                className="w-full h-10 rounded-lg bg-[#007A53] text-white text-xs font-semibold hover:bg-[#006142] disabled:opacity-60 cursor-pointer"
              >
                {addingEmp ? 'Adding...' : 'Add employee'}
              </button>
            </form>

            <div className="bg-white border border-[#D2E2DA] rounded-2xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[#D2E2DA] flex items-center justify-between gap-2">
                <h3 className="font-display text-sm font-semibold text-[#0B2219]">
                  Directory ({directory.length})
                </h3>
                {!hasSampleEmployees && (
                  <button
                    type="button"
                    disabled={sampleBusy}
                    onClick={handleSeed}
                    className="text-xs font-medium text-[#007A53] hover:underline inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Database className="w-3.5 h-3.5" />
                    Load sample
                  </button>
                )}
              </div>
              {directory.length === 0 ? (
                <div className="p-6 text-center text-xs text-[#5C786C]">
                  No employees listed yet. Members appear here as soon as they submit a leave booking or are added above.
                </div>
              ) : (
                <ul className="divide-y divide-[#E4EFEA] max-h-[380px] overflow-y-auto">
                  {directory.map((emp) => {
                    const team = TEAMS[emp.teamId];
                    return (
                      <li key={emp.id} className="px-5 py-2.5 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-[#0B2219] truncate">
                            {emp.name}
                            {emp.isSample && (
                              <span className="text-[11px] font-normal text-[#B45309] ml-1.5">Sample</span>
                            )}
                          </p>
                          <p className="text-xs text-[#5C786C] flex items-center gap-1.5">
                            <span className={`w-2 h-2 rounded-sm ${team.dotColor}`} />
                            <span className="truncate">{team.name}</span>
                          </p>
                        </div>
                        <span className="font-mono text-xs text-[#5C786C] shrink-0">{emp.employeeCode}</span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            <form onSubmit={handleTransfer} className="bg-white border border-[#D2E2DA] rounded-2xl p-5 space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display text-base font-semibold text-[#0B2219]">Transfer leadership</h3>
                <ArrowRightLeft className="w-4 h-4 text-[#007A53]" />
              </div>
              <p className="text-xs text-[#5C786C] leading-relaxed">
                Hand over this dashboard to a new lead. Setting a new passcode immediately replaces the old one and locks your session.
              </p>
              <input
                type="text"
                required
                maxLength={80}
                value={nextLeadName}
                onChange={(e) => setNextLeadName(e.target.value)}
                placeholder="New team lead name"
                className="w-full h-10 px-3 rounded-lg border border-[#B8D0C4] text-sm"
              />
              <input
                type="password"
                required
                minLength={6}
                value={nextLeadPasscode}
                onChange={(e) => setNextLeadPasscode(e.target.value)}
                placeholder="New lead passcode (min 6 chars)"
                className="w-full h-10 px-3 rounded-lg border border-[#B8D0C4] text-sm"
              />
              {transferError && (
                <p className="text-xs text-[#9F1239] bg-[#FFF1F2] border border-[#FECDD3] rounded-lg px-3 py-2">
                  {transferError}
                </p>
              )}
              <button
                type="submit"
                disabled={transferBusy}
                className="w-full h-10 rounded-lg bg-[#007A53] text-white text-xs font-semibold hover:bg-[#006142] disabled:opacity-60 cursor-pointer"
              >
                {transferBusy ? 'Transferring...' : 'Transfer leadership & lock'}
              </button>
            </form>
          </div>

          <div className="lg:col-span-7 bg-white border border-[#D2E2DA] rounded-2xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#D2E2DA]">
              <h3 className="font-display text-sm font-semibold text-[#0B2219]">
                Audit history (immutable · IST)
              </h3>
            </div>
            {auditLogs.length === 0 ? (
              <div className="p-10 text-center text-sm text-[#5C786C]">
                Booking actions, approvals, cancellations, and rule updates will appear here.
              </div>
            ) : (
              <ul className="divide-y divide-[#E4EFEA] max-h-[540px] overflow-y-auto">
                {auditLogs.map((log) => (
                  <li key={log.id} className="px-5 py-3.5">
                    <p className="text-sm text-[#0B2219] leading-snug">{log.summary}</p>
                    <p className="text-xs text-[#5C786C] mt-1 font-mono tabular-nums">
                      {formatISTTimestamp(log.createdAt)} · {log.actorName} · {log.action.replace('_', ' ')}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
