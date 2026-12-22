import * as XLSX from 'xlsx';
import { type AuditLog, type LeaveBooking, TEAM_LIST, TEAMS } from '../types/leave';
import { buildAllDatesInMonth, formatDayWithWeekday, formatISTTimestamp } from './dateIST';

export function exportRosterToExcel(params: {
  month: string;
  bookings: LeaveBooking[];
  auditLogs: AuditLog[];
}): void {
  const { month, bookings, auditLogs } = params;
  const dates = buildAllDatesInMonth(month);
  const activeBookings = bookings.filter((b) => b.status === 'Reserved' || b.status === 'Approved');

  // Sheet 1: Daily Team Matrix (Date x 4 Teams)
  const matrixRows = dates.map((date) => {
    const row: Record<string, string> = {
      Date: date,
      Day: formatDayWithWeekday(date),
    };
    TEAM_LIST.forEach((team) => {
      const match = activeBookings.find((b) => b.teamId === team.id && b.dates.includes(date));
      row[team.name] = match ? `${match.employeeName} (${match.status})` : '';
    });
    return row;
  });

  // Sheet 2: All Requests in Submission-Time Order
  const sortedBookings = [...bookings].sort((a, b) => {
    const am = a.submittedAt ? a.submittedAt.toMillis() : 0;
    const bm = b.submittedAt ? b.submittedAt.toMillis() : 0;
    return am - bm;
  });
  const requestRows = sortedBookings.map((b, index) => ({
    'Queue #': index + 1,
    Employee: b.employeeName,
    Team: TEAMS[b.teamId].name,
    'Leave Dates': b.dates.join(', '),
    Days: b.dayCount,
    Type: b.requestType === 'exception' ? 'Extra-Day Exception' : 'Normal',
    Status: b.status,
    'Submitted (IST)': formatISTTimestamp(b.submittedAt),
    Reason: b.reason,
    'Decision Note': b.decisionNote,
    'Decided By': b.decidedByName,
  }));

  // Sheet 3: Audit History
  const logRows = auditLogs.map((l) => ({
    'Time (IST)': formatISTTimestamp(l.createdAt),
    Action: l.action,
    Employee: l.employeeName,
    Team: l.teamId === 'all' ? 'All Teams' : TEAMS[l.teamId].name,
    Dates: l.dates.join(', '),
    Actor: l.actorName,
    Summary: l.summary,
  }));

  const wb = XLSX.utils.book_new();
  const wsMatrix = XLSX.utils.json_to_sheet(matrixRows);
  wsMatrix['!cols'] = [{ wch: 12 }, { wch: 20 }, { wch: 24 }, { wch: 24 }, { wch: 24 }, { wch: 28 }, { wch: 24 }];
  XLSX.utils.book_append_sheet(wb, wsMatrix, 'Team Roster');

  const wsRequests = XLSX.utils.json_to_sheet(requestRows);
  wsRequests['!cols'] = [
    { wch: 8 },
    { wch: 22 },
    { wch: 24 },
    { wch: 28 },
    { wch: 6 },
    { wch: 20 },
    { wch: 12 },
    { wch: 26 },
    { wch: 30 },
    { wch: 28 },
    { wch: 20 },
  ];
  XLSX.utils.book_append_sheet(wb, wsRequests, 'All Requests');

  const wsLogs = XLSX.utils.json_to_sheet(logRows);
  wsLogs['!cols'] = [
    { wch: 26 },
    { wch: 18 },
    { wch: 20 },
    { wch: 22 },
    { wch: 24 },
    { wch: 20 },
    { wch: 52 },
  ];
  XLSX.utils.book_append_sheet(wb, wsLogs, 'Audit History');

  XLSX.writeFile(wb, `Merck_RRD_CCB_Roster_${month}.xlsx`);
}

function csvEscape(val: string | number): string {
  const s = String(val ?? '');
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function exportRosterToCSV(params: { month: string; bookings: LeaveBooking[] }): void {
  const { month, bookings } = params;
  const dates = buildAllDatesInMonth(month);
  const activeBookings = bookings.filter((b) => b.status === 'Reserved' || b.status === 'Approved');

  const headers = ['Date', 'Day', ...TEAM_LIST.map((t) => t.name)];
  const lines = [headers.map(csvEscape).join(',')];

  dates.forEach((date) => {
    const row = [
      date,
      formatDayWithWeekday(date),
      ...TEAM_LIST.map((team) => {
        const match = activeBookings.find((b) => b.teamId === team.id && b.dates.includes(date));
        return match ? `${match.employeeName} (${match.status})` : '';
      }),
    ];
    lines.push(row.map(csvEscape).join(','));
  });

  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `Merck_RRD_CCB_Roster_${month}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
