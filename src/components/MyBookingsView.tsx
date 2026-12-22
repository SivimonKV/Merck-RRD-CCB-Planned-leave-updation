import { CalendarDays, ChevronRight } from 'lucide-react';
import { type LeaveBooking, type TeamId, TEAMS } from '../types/leave';
import { formatISTTimestamp, formatMonthLabel, formatShortDate } from '../lib/dateIST';

interface MyBookingsViewProps {
  visitorName: string;
  visitorTeam: TeamId;
  month: string;
  bookings: LeaveBooking[];
  onSelectBooking: (booking: LeaveBooking) => void;
  onGoToBook: () => void;
}

export function MyBookingsView({
  visitorName,
  visitorTeam,
  month,
  bookings,
  onSelectBooking,
  onGoToBook,
}: MyBookingsViewProps) {
  const cleanName = visitorName.trim();
  const team = TEAMS[visitorTeam];
  const mine = cleanName
    ? bookings
        .filter(
          (b) => b.teamId === visitorTeam && b.employeeName.toLowerCase() === cleanName.toLowerCase(),
        )
        .sort((a, b) => (b.submittedAt?.toMillis() ?? 0) - (a.submittedAt?.toMillis() ?? 0))
    : [];

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <p className="text-xs text-[#5C786C] flex items-center gap-2 mb-1">
            <span className={`w-2.5 h-2.5 rounded-sm ${team.dotColor}`} aria-hidden="true" />
            <span>{team.name}</span>
            <span aria-hidden="true">·</span>
            <span>{formatMonthLabel(month)}</span>
          </p>
          <h2 className="font-display text-2xl font-bold text-[#0B2219] tracking-tight">
            {cleanName ? `${cleanName}’s bookings` : 'My bookings'}
          </h2>
        </div>
        <button
          type="button"
          onClick={onGoToBook}
          className="h-10 px-4 rounded-lg bg-[#007A53] text-white text-sm font-medium hover:bg-[#006142] transition-colors self-start sm:self-auto whitespace-nowrap cursor-pointer"
        >
          Book leave dates
        </button>
      </div>

      {!cleanName ? (
        <div className="bg-white border border-[#D2E2DA] rounded-2xl p-10 text-center">
          <div className="w-11 h-11 rounded-full bg-[#E6F4EE] text-[#007A53] flex items-center justify-center mx-auto mb-3">
            <CalendarDays className="w-5 h-5" />
          </div>
          <p className="text-sm font-semibold text-[#0B2219]">Enter your name to view your bookings</p>
          <p className="text-xs text-[#5C786C] mt-1 mb-5">
            No account required — enter your name and team on the Book Leave screen to check or cancel your dates.
          </p>
          <button
            type="button"
            onClick={onGoToBook}
            className="h-10 px-5 rounded-lg bg-[#007A53] text-white text-sm font-medium hover:bg-[#006142] transition-colors cursor-pointer"
          >
            Go to Book leave
          </button>
        </div>
      ) : mine.length === 0 ? (
        <div className="bg-white border border-[#D2E2DA] rounded-2xl p-10 text-center">
          <div className="w-11 h-11 rounded-full bg-[#E6F4EE] text-[#007A53] flex items-center justify-center mx-auto mb-3">
            <CalendarDays className="w-5 h-5" />
          </div>
          <p className="text-sm font-semibold text-[#0B2219]">No leave booked for {formatMonthLabel(month)}</p>
          <p className="text-xs text-[#5C786C] mt-1 mb-5">
            Select up to 2 available dates for {team.name} to reserve them on the live roster.
          </p>
          <button
            type="button"
            onClick={onGoToBook}
            className="h-10 px-5 rounded-lg bg-[#007A53] text-white text-sm font-medium hover:bg-[#006142] transition-colors cursor-pointer"
          >
            Choose dates
          </button>
        </div>
      ) : (
        <div className="bg-white border border-[#D2E2DA] rounded-2xl overflow-hidden">
          <ul className="divide-y divide-[#E4EFEA]">
            {mine.map((b) => (
              <li key={b.id}>
                <button
                  type="button"
                  onClick={() => onSelectBooking(b)}
                  className="w-full px-5 py-4 text-left hover:bg-[#F3F8F5] transition-colors flex items-center justify-between gap-4 cursor-pointer min-h-[68px]"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="text-sm font-semibold text-[#0B2219]">
                        {b.dates.map(formatShortDate).join(', ')}
                      </span>
                      <span aria-hidden="true" className="text-[#B8D0C4]">·</span>
                      <span className="text-xs text-[#5C786C] tabular-nums">
                        {b.dayCount} day{b.dayCount === 1 ? '' : 's'}
                      </span>
                      {b.requestType === 'exception' && (
                        <>
                          <span aria-hidden="true" className="text-[#B8D0C4]">·</span>
                          <span className="text-xs font-medium text-[#B45309]">Extra-day exception</span>
                        </>
                      )}
                    </div>
                    <p className="text-xs font-mono text-[#5C786C] tabular-nums mt-1">
                      Submitted: {formatISTTimestamp(b.submittedAt)}
                    </p>
                  </div>

                  <div className="flex items-center gap-2.5 shrink-0">
                    <span
                      className={`text-xs font-semibold ${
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
                    <ChevronRight className="w-4 h-4 text-[#94A3B8]" />
                  </div>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
