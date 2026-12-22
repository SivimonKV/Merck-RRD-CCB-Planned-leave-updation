import { useState } from 'react';
import { Check, X, Ban, Clock, Calendar } from 'lucide-react';
import { type BookingSettings, type LeaveBooking, TEAMS } from '../types/leave';
import { formatDayWithWeekday, formatISTTimestamp } from '../lib/dateIST';

interface BookingDetailSheetProps {
  booking: LeaveBooking | null;
  onClose: () => void;
  settings: BookingSettings | null;
  isLeadUnlocked: boolean;
  onUpdateStatus: (
    booking: LeaveBooking,
    newStatus: 'Approved' | 'Rejected' | 'Cancelled',
    decisionNote: string,
  ) => Promise<void>;
}

const STATUS_STYLE: Record<LeaveBooking['status'], string> = {
  Reserved: 'text-[#B45309] font-semibold',
  Approved: 'text-[#15803D] font-semibold',
  Rejected: 'text-[#BE123C] font-semibold',
  Cancelled: 'text-[#5C786C] font-semibold',
};

export function BookingDetailSheet({
  booking,
  onClose,
  settings,
  isLeadUnlocked,
  onUpdateStatus,
}: BookingDetailSheetProps) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!booking) return null;

  const team = TEAMS[booking.teamId];
  const isActive = booking.status === 'Reserved' || booking.status === 'Approved';
  const canCancel =
    isActive &&
    (isLeadUnlocked ||
      ((settings?.allowEmployeeCancel ?? true) &&
        (booking.status === 'Reserved' || (settings?.allowCancelAfterApproval ?? false))));

  const handleAction = async (status: 'Approved' | 'Rejected' | 'Cancelled') => {
    setBusy(true);
    setError(null);
    try {
      await onUpdateStatus(booking, status, note);
      setNote('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#0B2219]/45 backdrop-blur-[2px] p-0 sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="booking-detail-title"
    >
      <div
        className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-2xl border border-[#D2E2DA] animate-sheet-up max-h-[88vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sm:hidden w-10 h-1 bg-[#B8D0C4] rounded-full mx-auto mt-3 mb-1 shrink-0" aria-hidden="true" />

        <div className="px-5 pt-4 pb-3 border-b border-[#D2E2DA] flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs text-[#5C786C] mb-1">
              <span className={`w-2 h-2 rounded-sm shrink-0 ${team.dotColor}`} aria-hidden="true" />
              <span className="font-medium text-[#0B2219]">{team.name}</span>
              <span aria-hidden="true">·</span>
              <span className={STATUS_STYLE[booking.status]}>{booking.status}</span>
            </div>
            <h2 id="booking-detail-title" className="font-display text-lg font-bold text-[#0B2219] truncate">
              {booking.employeeName}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close booking details"
            className="min-w-[40px] min-h-[40px] rounded-lg flex items-center justify-center text-[#5C786C] hover:text-[#0B2219] hover:bg-[#E6F4EE] transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-5 py-4 space-y-4 overflow-y-auto">
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-xs font-medium text-[#5C786C]">
              <Calendar className="w-3.5 h-3.5" />
              <span>
                {booking.dayCount} day{booking.dayCount === 1 ? '' : 's'}
                {booking.requestType === 'exception' ? ' · Extra-day exception' : ' · Standard leave'}
              </span>
            </div>
            <ul className="divide-y divide-[#E4EFEA] border border-[#D2E2DA] rounded-xl overflow-hidden">
              {booking.dates.map((d) => (
                <li key={d} className="px-3.5 py-2.5 text-sm font-medium text-[#0B2219] flex items-center justify-between">
                  <span>{formatDayWithWeekday(d)}</span>
                  <span className="font-mono text-xs text-[#5C786C] tabular-nums">{d}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="space-y-2 text-sm">
            <div className="flex items-start gap-2.5 text-[#3D5B4F]">
              <Clock className="w-4 h-4 shrink-0 mt-0.5 text-[#5C786C]" />
              <div>
                <p className="text-xs text-[#5C786C]">Submitted (Server Clock · IST)</p>
                <p className="font-mono text-xs text-[#0B2219] tabular-nums mt-0.5">
                  {formatISTTimestamp(booking.submittedAt)}
                </p>
              </div>
            </div>

            {booking.reason && (
              <div className="pt-2 border-t border-[#E4EFEA]">
                <p className="text-xs text-[#5C786C] mb-1">Note from employee</p>
                <p className="text-sm text-[#0B2219] leading-relaxed">{booking.reason}</p>
              </div>
            )}

            {booking.decidedByName && (
              <div className="pt-2 border-t border-[#E4EFEA]">
                <p className="text-xs text-[#5C786C] mb-1">
                  Updated by {booking.decidedByName} · <span className="font-mono tabular-nums">{formatISTTimestamp(booking.updatedAt)}</span>
                </p>
                {booking.decisionNote && (
                  <p className="text-sm text-[#0B2219]">{booking.decisionNote}</p>
                )}
              </div>
            )}
          </div>

          {isActive && (isLeadUnlocked || canCancel) && (
            <div className="pt-3 border-t border-[#D2E2DA] space-y-3">
              <div>
                <label htmlFor="decision-note" className="block text-xs font-medium text-[#3D5B4F] mb-1.5">
                  {isLeadUnlocked ? 'Decision / cancellation note (optional)' : 'Cancellation reason (optional)'}
                </label>
                <input
                  id="decision-note"
                  type="text"
                  maxLength={300}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Add an optional note or cancellation reason"
                  className="w-full h-10 px-3 rounded-lg border border-[#B8D0C4] text-sm text-[#0B2219] focus:outline-none focus:ring-2 focus:ring-[#007A53]/30"
                />
              </div>

              {error && (
                <p className="text-xs text-[#9F1239] bg-[#FFF1F2] border border-[#FECDD3] rounded-lg px-3 py-2">
                  {error}
                </p>
              )}

              <div className="flex flex-wrap gap-2">
                {isLeadUnlocked && booking.status === 'Reserved' && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleAction('Approved')}
                    className="flex-1 min-w-[110px] h-11 px-4 rounded-lg bg-[#007A53] text-white text-sm font-medium hover:bg-[#006142] disabled:opacity-60 inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Check className="w-4 h-4" />
                    Approve
                  </button>
                )}
                {isLeadUnlocked && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleAction('Rejected')}
                    className="flex-1 min-w-[110px] h-11 px-4 rounded-lg bg-[#BE123C] text-white text-sm font-medium hover:bg-[#9F1239] disabled:opacity-60 inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                    Reject
                  </button>
                )}
                {canCancel && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleAction('Cancelled')}
                    className="w-full h-10 px-4 rounded-lg border border-[#B8D0C4] text-[#3D5B4F] text-sm font-medium hover:bg-[#E6F4EE] disabled:opacity-60 inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Ban className="w-4 h-4" />
                    Cancel &amp; release dates
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
