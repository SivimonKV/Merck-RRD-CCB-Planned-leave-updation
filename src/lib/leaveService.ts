import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  runTransaction,
  serverTimestamp,
  where,
  writeBatch,
  type Transaction,
} from 'firebase/firestore';
import {
  type AuditAction,
  type BookingSettings,
  type BookingStatus,
  type DirectoryEmployee,
  type LeaveBooking,
  type RequestType,
  type TeamDateSlot,
  type TeamId,
  TEAMS,
} from '../types/leave';
import {
  formatShortDate,
  getDefaultDeadlineDate,
  getDefaultTargetMonth,
  getPrevMonthOpenDate,
  istLocalToTimestamp,
} from './dateIST';
import { db, handleFirestoreError, OperationType } from './firebase';

export const PUBLIC_ACTOR_ID = 'public_user';
export const PUBLIC_LEAD_ID = 'public_lead';

function safeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 9);
  return `${prefix}_${Date.now()}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '_');
}

function sanitizeText(value: string, maxLen: number): string {
  return value.trim().slice(0, maxLen);
}

function slugId(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
}

export async function hashLeadPasscode(passcode: string): Promise<string> {
  const data = new TextEncoder().encode(`merck_rrd_ccb_lead_v1:${passcode.trim()}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function saveLeadAccessConfig(params: {
  leadName: string;
  passcode: string;
  updatedBy: string;
  isTransfer: boolean;
  month: string;
}): Promise<{ leadName: string; passcodeHash: string }> {
  const cleanName = sanitizeText(params.leadName, 80);
  const cleanBy = sanitizeText(params.updatedBy, 80) || cleanName;
  if (!cleanName) {
    throw new BookingRuleError('Enter the team lead’s name.');
  }
  if (params.passcode.trim().length < 6) {
    throw new BookingRuleError('Lead passcode must be at least 6 characters.');
  }

  const passcodeHash = await hashLeadPasscode(params.passcode);
  const logId = safeId('log');
  const batch = writeBatch(db);
  batch.set(doc(db, 'leadAccess', 'config'), {
    leadName: cleanName,
    passcodeHash,
    updatedBy: cleanBy,
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'auditLogs', logId), {
    id: logId,
    bookingId: '',
    action: 'leadership_transferred' as AuditAction,
    actorUid: PUBLIC_LEAD_ID,
    actorName: cleanBy,
    employeeName: cleanName,
    teamId: 'all',
    month: params.month,
    dates: [],
    summary: sanitizeText(
      params.isTransfer
        ? `Leadership transferred to ${cleanName} by ${cleanBy}.`
        : `Team lead configured as ${cleanName}.`,
      400,
    ),
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'leadAccess/config');
  }
  return { leadName: cleanName, passcodeHash };
}

export class BookingConflictError extends Error {
  public readonly takenDates: { date: string; employeeName: string; teamId: TeamId }[];

  constructor(message: string, takenDates: { date: string; employeeName: string; teamId: TeamId }[]) {
    super(message);
    this.name = 'BookingConflictError';
    this.takenDates = takenDates;
  }
}

export class BookingRuleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BookingRuleError';
  }
}

export function buildDefaultSettings(updatedByUid = PUBLIC_LEAD_ID): BookingSettings {
  const targetMonth = getDefaultTargetMonth();
  const openDay = 21;
  const openTimeIST = '09:00';
  const openDate = getPrevMonthOpenDate(targetMonth, openDay);
  const deadlineDate = getDefaultDeadlineDate(targetMonth);
  const deadlineTimeIST = '18:00';
  return {
    targetMonth,
    openDayOfPrevMonth: openDay,
    openTimeIST,
    deadlineDate,
    deadlineTimeIST,
    windowOpenAt: istLocalToTimestamp(openDate, openTimeIST),
    windowCloseAt: istLocalToTimestamp(deadlineDate, deadlineTimeIST),
    normalDaysLimit: 2,
    threeDayExceptionSlots: 1,
    fourDayExceptionSlots: 0,
    allowEmployeeCancel: true,
    allowCancelAfterApproval: false,
    enforceBookingWindow: false,
    updatedByUid,
  };
}

export async function ensureGlobalSettings(updatedByUid = PUBLIC_LEAD_ID): Promise<BookingSettings | null> {
  const ref = doc(db, 'settings', 'global');
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return snap.data() as BookingSettings;
    }
    const defaults = buildDefaultSettings(updatedByUid);
    await runTransaction(db, async (tx) => {
      const check = await tx.get(ref);
      if (!check.exists()) {
        tx.set(ref, { ...defaults, updatedAt: serverTimestamp() });
      }
    });
    const created = await getDoc(ref);
    return created.exists() ? (created.data() as BookingSettings) : defaults;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'settings/global');
  }
}

export async function saveBookingSettings(params: {
  next: Omit<BookingSettings, 'windowOpenAt' | 'windowCloseAt' | 'updatedAt' | 'updatedByUid'>;
  actorName?: string;
}): Promise<void> {
  const { next } = params;
  const actorName = sanitizeText(params.actorName || 'Team Lead', 80);
  const openDate = getPrevMonthOpenDate(next.targetMonth, next.openDayOfPrevMonth);
  const windowOpenAt = istLocalToTimestamp(openDate, next.openTimeIST);
  const windowCloseAt = istLocalToTimestamp(next.deadlineDate, next.deadlineTimeIST);

  const batch = writeBatch(db);
  batch.set(doc(db, 'settings', 'global'), {
    targetMonth: next.targetMonth,
    openDayOfPrevMonth: Math.max(1, Math.min(28, Math.round(next.openDayOfPrevMonth))),
    openTimeIST: next.openTimeIST,
    deadlineDate: next.deadlineDate,
    deadlineTimeIST: next.deadlineTimeIST,
    windowOpenAt,
    windowCloseAt,
    normalDaysLimit: Math.max(1, Math.min(4, Math.round(next.normalDaysLimit))),
    threeDayExceptionSlots: Math.max(0, Math.min(20, Math.round(next.threeDayExceptionSlots))),
    fourDayExceptionSlots: Math.max(0, Math.min(20, Math.round(next.fourDayExceptionSlots))),
    allowEmployeeCancel: Boolean(next.allowEmployeeCancel),
    allowCancelAfterApproval: Boolean(next.allowCancelAfterApproval),
    enforceBookingWindow: Boolean(next.enforceBookingWindow),
    updatedByUid: PUBLIC_LEAD_ID,
    updatedAt: serverTimestamp(),
  });

  const logId = safeId('log');
  batch.set(doc(db, 'auditLogs', logId), {
    id: logId,
    bookingId: '',
    action: 'settings_updated' as AuditAction,
    actorUid: PUBLIC_LEAD_ID,
    actorName,
    employeeName: actorName,
    teamId: 'all',
    month: next.targetMonth,
    dates: [],
    summary: sanitizeText(
      `Updated rules for ${next.targetMonth}: opens ${openDate} ${next.openTimeIST} IST, closes ${next.deadlineDate} ${next.deadlineTimeIST} IST, ${next.normalDaysLimit} normal days, ${next.threeDayExceptionSlots}×3-day & ${next.fourDayExceptionSlots}×4-day exceptions.`,
      400,
    ),
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'settings/global');
  }
}

export async function addDirectoryEmployee(params: {
  name: string;
  employeeCode: string;
  teamId: TeamId;
  isSample?: boolean;
}): Promise<DirectoryEmployee> {
  const id = safeId(params.isSample ? 'sample' : 'emp');
  const cleanName = sanitizeText(params.name, 80);
  const cleanCode = sanitizeText(params.employeeCode, 24) || `EMP-${id.slice(-4).toUpperCase()}`;
  const docData = {
    id,
    uid: `dir_${id}`,
    name: cleanName,
    employeeCode: cleanCode,
    teamId: params.teamId,
    role: 'employee' as const,
    isSample: Boolean(params.isSample),
    active: true,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const batch = writeBatch(db);
  batch.set(doc(db, 'directory', id), docData);
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `directory/${id}`);
  }

  return { ...docData, createdAt: null, updatedAt: null };
}

/**
 * Resolves a public visitor's employee record by name + team without requiring sign-in.
 */
export async function findOrCreatePublicEmployee(params: {
  name: string;
  teamId: TeamId;
  employeeCode?: string;
  existingDirectory: DirectoryEmployee[];
}): Promise<DirectoryEmployee> {
  const cleanName = sanitizeText(params.name, 80);
  if (!cleanName) {
    throw new BookingRuleError('Please enter your name before booking leave.');
  }

  const normalized = cleanName.toLowerCase();
  const match = params.existingDirectory.find(
    (e) => e.active && e.teamId === params.teamId && e.name.toLowerCase() === normalized,
  );
  if (match) return match;

  const deterministicId = `pub_${params.teamId}_${slugId(cleanName) || 'member'}`;
  const empRef = doc(db, 'directory', deterministicId);
  const cleanCode =
    sanitizeText(params.employeeCode || '', 24) ||
    `${TEAMS[params.teamId].shortCode.replace(/[^A-Z0-9]/g, '')}-${deterministicId.slice(-4).toUpperCase()}`;

  try {
    const existing = await getDoc(empRef);
    if (existing.exists()) {
      return existing.data() as DirectoryEmployee;
    }

    const docData = {
      id: deterministicId,
      uid: `uid_${deterministicId}`,
      name: cleanName,
      employeeCode: cleanCode,
      teamId: params.teamId,
      role: 'employee' as const,
      isSample: false,
      active: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    const batch = writeBatch(db);
    batch.set(empRef, docData);
    await batch.commit();
    return { ...docData, createdAt: null, updatedAt: null };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `directory/${deterministicId}`);
  }
}

export interface SubmitBookingParams {
  employee: DirectoryEmployee;
  targetMonth: string;
  selectedDates: string[];
  requestType: RequestType;
  reason: string;
  settings: BookingSettings | null;
}

/**
 * Atomic, all-or-nothing leave reservation enforced via Firestore Transaction.
 * - Re-checks every team-date slot lock inside the transaction.
 * - Re-checks employee's monthly quota usage doc inside the transaction.
 * - If ANY date is taken, aborts without booking ANY date and returns exact conflicts.
 */
export async function submitLeaveBookingAtomic(params: SubmitBookingParams): Promise<LeaveBooking> {
  const { employee, targetMonth, requestType, settings } = params;
  const uniqueDates = Array.from(new Set(params.selectedDates)).sort();
  const cleanReason = sanitizeText(params.reason, 300);

  if (uniqueDates.length === 0) {
    throw new BookingRuleError('Select at least one date to submit a leave request.');
  }

  if (uniqueDates.some((d) => !d.startsWith(`${targetMonth}-`))) {
    throw new BookingRuleError('All selected dates must belong to the active booking month.');
  }

  const normalLimit = settings?.normalDaysLimit ?? 2;
  if (requestType === 'normal' && uniqueDates.length > normalLimit) {
    throw new BookingRuleError(
      `Standard requests allow up to ${normalLimit} day${normalLimit === 1 ? '' : 's'} per month. Use the Extra Days tab for 3 or 4 days.`,
    );
  }

  if (requestType === 'exception' && uniqueDates.length > 4) {
    throw new BookingRuleError('Exception requests cannot exceed 4 leave days in a month.');
  }

  if (settings?.enforceBookingWindow) {
    const nowMs = Date.now();
    const openMs = settings.windowOpenAt.toMillis();
    const closeMs = settings.windowCloseAt.toMillis();
    if (nowMs < openMs) {
      throw new BookingRuleError('The booking window has not opened yet.');
    }
    if (nowMs > closeMs) {
      throw new BookingRuleError('The monthly booking deadline has passed.');
    }
  }

  const bookingId = safeId('bkg');
  const logId = safeId('log');
  const usageId = `${employee.id}_${targetMonth}`;
  const isSampleBooking = Boolean(employee.isSample);

  try {
    const created = await runTransaction(db, async (tx: Transaction) => {
      const slotRefs = uniqueDates.map((date) => doc(db, 'teamDateSlots', `${employee.teamId}_${date}`));
      const slotSnaps = await Promise.all(slotRefs.map((ref) => tx.get(ref)));

      const usageRef = doc(db, 'employeeMonthUsage', usageId);
      const usageSnap = await tx.get(usageRef);

      const conflicts: { date: string; employeeName: string; teamId: TeamId }[] = [];
      slotSnaps.forEach((snap, idx) => {
        if (snap.exists()) {
          const data = snap.data() as TeamDateSlot;
          conflicts.push({
            date: uniqueDates[idx],
            employeeName: data.employeeName,
            teamId: data.teamId,
          });
        }
      });

      if (conflicts.length > 0) {
        const list = conflicts
          .map((c) => `${formatShortDate(c.date)} (taken by ${c.employeeName})`)
          .join(', ');
        throw new BookingConflictError(
          `No dates were booked because ${conflicts.length === 1 ? 'this date is' : 'these dates are'} already taken for ${TEAMS[employee.teamId].name}: ${list}. Please pick other dates.`,
          conflicts,
        );
      }

      const existingDates: string[] = usageSnap.exists()
        ? ((usageSnap.data().bookedDates as string[]) || [])
        : [];
      const mergedDates = Array.from(new Set([...existingDates, ...uniqueDates])).sort();

      if (requestType === 'normal' && mergedDates.length > normalLimit) {
        throw new BookingRuleError(
          `${employee.name} already has ${existingDates.length} day${existingDates.length === 1 ? '' : 's'} booked for ${targetMonth}. Normal limit is ${normalLimit} days per month — submit an Extra Days Exception instead.`,
        );
      }

      if (requestType === 'exception' && mergedDates.length > 4) {
        throw new BookingRuleError(
          `Combined active leave (${mergedDates.length} days) would exceed the 4-day monthly maximum.`,
        );
      }

      const bookingRef = doc(db, 'bookings', bookingId);
      const bookingData = {
        id: bookingId,
        employeeId: employee.id,
        employeeUid: employee.uid,
        bookedByUid: PUBLIC_ACTOR_ID,
        employeeName: sanitizeText(employee.name, 80),
        teamId: employee.teamId,
        targetMonth,
        dates: uniqueDates,
        dayCount: uniqueDates.length,
        requestType,
        status: 'Reserved' as BookingStatus,
        reason: cleanReason,
        decisionNote: '',
        decidedByUid: '',
        decidedByName: '',
        isSample: isSampleBooking,
        submittedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      tx.set(bookingRef, bookingData);

      slotRefs.forEach((slotRef, idx) => {
        const date = uniqueDates[idx];
        tx.set(slotRef, {
          id: `${employee.teamId}_${date}`,
          teamId: employee.teamId,
          date,
          month: targetMonth,
          bookingId,
          employeeId: employee.id,
          employeeUid: employee.uid,
          bookedByUid: PUBLIC_ACTOR_ID,
          employeeName: sanitizeText(employee.name, 80),
          status: 'Reserved',
          isSample: isSampleBooking,
          createdAt: serverTimestamp(),
        });
      });

      if (usageSnap.exists()) {
        tx.update(usageRef, {
          bookedDates: mergedDates,
          bookedByUid: PUBLIC_ACTOR_ID,
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.set(usageRef, {
          id: usageId,
          employeeId: employee.id,
          employeeUid: employee.uid,
          bookedByUid: PUBLIC_ACTOR_ID,
          teamId: employee.teamId,
          month: targetMonth,
          bookedDates: mergedDates,
          updatedAt: serverTimestamp(),
        });
      }

      tx.set(doc(db, 'auditLogs', logId), {
        id: logId,
        bookingId,
        action: (requestType === 'exception' ? 'exception_requested' : 'created') as AuditAction,
        actorUid: PUBLIC_ACTOR_ID,
        actorName: sanitizeText(employee.name, 80),
        employeeName: sanitizeText(employee.name, 80),
        teamId: employee.teamId,
        month: targetMonth,
        dates: uniqueDates,
        summary: sanitizeText(
          `${employee.name} (${TEAMS[employee.teamId].name}) reserved ${uniqueDates.map(formatShortDate).join(', ')}${requestType === 'exception' ? ' [Extra-Day Exception]' : ''}.`,
          400,
        ),
        createdAt: serverTimestamp(),
      });

      return { ...bookingData, submittedAt: null, updatedAt: null } as LeaveBooking;
    });

    return created;
  } catch (error) {
    if (error instanceof BookingConflictError || error instanceof BookingRuleError) {
      throw error;
    }
    const msg = error instanceof Error ? error.message : String(error);
    if (msg.toLowerCase().includes('permission-denied') || msg.toLowerCase().includes('missing or insufficient permissions')) {
      throw new BookingRuleError(
        'Booking was rejected by server rules. Check that your team slot is still available and the booking window is open.',
      );
    }
    handleFirestoreError(error, OperationType.WRITE, 'bookings');
  }
}

export async function updateBookingStatusAtomic(params: {
  booking: LeaveBooking;
  newStatus: 'Approved' | 'Rejected' | 'Cancelled';
  actorName: string;
  decisionNote?: string;
}): Promise<void> {
  const { booking, newStatus } = params;
  const actorName = sanitizeText(params.actorName || 'Team Lead', 80);
  const cleanNote = sanitizeText(params.decisionNote || '', 300);
  const bookingRef = doc(db, 'bookings', booking.id);
  const usageId = `${booking.employeeId}_${booking.targetMonth}`;
  const usageRef = doc(db, 'employeeMonthUsage', usageId);
  const logId = safeId('log');
  const actorUid = newStatus === 'Cancelled' ? PUBLIC_ACTOR_ID : PUBLIC_LEAD_ID;

  try {
    await runTransaction(db, async (tx) => {
      const bSnap = await tx.get(bookingRef);
      if (!bSnap.exists()) {
        throw new BookingRuleError('This booking no longer exists.');
      }
      const current = bSnap.data() as LeaveBooking;
      if (current.status === 'Cancelled' || current.status === 'Rejected') {
        throw new BookingRuleError(`Booking is already ${current.status}.`);
      }

      const slotRefs = current.dates.map((date) => doc(db, 'teamDateSlots', `${current.teamId}_${date}`));
      const slotSnaps = await Promise.all(slotRefs.map((ref) => tx.get(ref)));
      const usageSnap = await tx.get(usageRef);

      tx.update(bookingRef, {
        status: newStatus,
        decisionNote: cleanNote,
        decidedByUid: actorUid,
        decidedByName: actorName,
        updatedAt: serverTimestamp(),
      });

      if (newStatus === 'Approved') {
        slotSnaps.forEach((snap, idx) => {
          if (snap.exists()) {
            tx.update(slotRefs[idx], { status: 'Approved' });
          }
        });
      } else {
        slotSnaps.forEach((snap, idx) => {
          if (snap.exists()) {
            const slot = snap.data() as TeamDateSlot;
            if (slot.bookingId === current.id) {
              tx.delete(slotRefs[idx]);
            }
          }
        });

        if (usageSnap.exists()) {
          const existingDates = (usageSnap.data().bookedDates as string[]) || [];
          const remaining = existingDates.filter((d) => !current.dates.includes(d));
          tx.update(usageRef, {
            bookedDates: remaining,
            bookedByUid: actorUid,
            updatedAt: serverTimestamp(),
          });
        }
      }

      const actionMap: Record<'Approved' | 'Rejected' | 'Cancelled', AuditAction> = {
        Approved: 'approved',
        Rejected: 'rejected',
        Cancelled: 'cancelled',
      };

      tx.set(doc(db, 'auditLogs', logId), {
        id: logId,
        bookingId: current.id,
        action: actionMap[newStatus],
        actorUid,
        actorName,
        employeeName: current.employeeName,
        teamId: current.teamId,
        month: current.targetMonth,
        dates: current.dates,
        summary: sanitizeText(
          `${actorName} marked ${current.employeeName}'s leave (${current.dates.map(formatShortDate).join(', ')}) as ${newStatus}${cleanNote ? ` — "${cleanNote}"` : ''}.`,
          400,
        ),
        createdAt: serverTimestamp(),
      });
    });
  } catch (error) {
    if (error instanceof BookingRuleError) throw error;
    handleFirestoreError(error, OperationType.UPDATE, `bookings/${booking.id}`);
  }
}

async function deleteCollectionRefsInChunks(refs: ReturnType<typeof doc>[]): Promise<number> {
  let deleted = 0;
  for (let i = 0; i < refs.length; i += 400) {
    const chunk = refs.slice(i, i + 400);
    const batch = writeBatch(db);
    chunk.forEach((ref) => batch.delete(ref));
    await batch.commit();
    deleted += chunk.length;
  }
  return deleted;
}

/**
 * Deletes planned leave records (bookings, slot locks, usage counters) so the calendar is completely clear for public launch.
 */
export async function clearAllPlannedLeave(params: {
  scope: 'month' | 'all';
  month: string;
  removeSampleEmployees?: boolean;
}): Promise<{ bookingsDeleted: number; slotsDeleted: number; employeesDeleted: number }> {
  const { scope, month, removeSampleEmployees = false } = params;

  try {
    const bQuery =
      scope === 'month'
        ? query(collection(db, 'bookings'), where('targetMonth', '==', month), limit(500))
        : query(collection(db, 'bookings'), limit(500));
    const sQuery =
      scope === 'month'
        ? query(collection(db, 'teamDateSlots'), where('month', '==', month), limit(500))
        : query(collection(db, 'teamDateSlots'), limit(500));
    const uQuery =
      scope === 'month'
        ? query(collection(db, 'employeeMonthUsage'), where('month', '==', month), limit(500))
        : query(collection(db, 'employeeMonthUsage'), limit(500));

    const [bSnap, sSnap, uSnap] = await Promise.all([
      getDocs(bQuery),
      getDocs(sQuery),
      getDocs(uQuery),
    ]);

    const slotsDeleted = await deleteCollectionRefsInChunks(sSnap.docs.map((d) => d.ref));
    const bookingsDeleted = await deleteCollectionRefsInChunks(bSnap.docs.map((d) => d.ref));
    await deleteCollectionRefsInChunks(uSnap.docs.map((d) => d.ref));

    let employeesDeleted = 0;
    if (removeSampleEmployees) {
      const dSnap = await getDocs(query(collection(db, 'directory'), limit(200)));
      const sampleRefs = dSnap.docs.filter((d) => d.data().isSample === true).map((d) => d.ref);
      employeesDeleted = await deleteCollectionRefsInChunks(sampleRefs);
    }

    const logId = safeId('log');
    const logBatch = writeBatch(db);
    logBatch.set(doc(db, 'auditLogs', logId), {
      id: logId,
      bookingId: '',
      action: 'cleared_all' as AuditAction,
      actorUid: PUBLIC_LEAD_ID,
      actorName: 'Team Lead',
      employeeName: 'All Teams',
      teamId: 'all',
      month,
      dates: [],
      summary: sanitizeText(
        `Cleared ${bookingsDeleted} booking${bookingsDeleted === 1 ? '' : 's'} and ${slotsDeleted} slot lock${slotsDeleted === 1 ? '' : 's'} (${scope === 'all' ? 'all months' : month})${employeesDeleted > 0 ? ` and removed ${employeesDeleted} sample employees` : ''}.`,
        400,
      ),
      createdAt: serverTimestamp(),
    });
    await logBatch.commit();

    return { bookingsDeleted, slotsDeleted, employeesDeleted };
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, 'clear_all_planned_leave');
  }
}

const SAMPLE_EMPLOYEES: { id: string; name: string; code: string; teamId: TeamId }[] = [
  { id: 'sample_uipath_priya', name: 'Priya Sharma', code: 'UI-101', teamId: 'uipath' },
  { id: 'sample_uipath_rohan', name: 'Rohan Mehta', code: 'UI-102', teamId: 'uipath' },
  { id: 'sample_uipath_sneha', name: 'Sneha Kulkarni', code: 'UI-103', teamId: 'uipath' },
  { id: 'sample_oracle_arjun', name: 'Arjun Verma', code: 'OR-201', teamId: 'oracle' },
  { id: 'sample_oracle_meera', name: 'Meera Iyer', code: 'OR-202', teamId: 'oracle' },
  { id: 'sample_oracle_vikram', name: 'Vikram Singh', code: 'OR-203', teamId: 'oracle' },
  { id: 'sample_rrd_ananya', name: 'Ananya Nair', code: 'RRD-301', teamId: 'rrd' },
  { id: 'sample_rrd_karthik', name: 'Karthik Rao', code: 'RRD-302', teamId: 'rrd' },
  { id: 'sample_rrd_divya', name: 'Divya Menon', code: 'RRD-303', teamId: 'rrd' },
  { id: 'sample_oo_siddharth', name: 'Siddharth Joshi', code: 'OO-401', teamId: 'onboarding' },
  { id: 'sample_oo_kavya', name: 'Kavya Reddy', code: 'OO-402', teamId: 'onboarding' },
  { id: 'sample_oo_nikhil', name: 'Nikhil Gupta', code: 'OO-403', teamId: 'onboarding' },
  { id: 'sample_ccb_rahul', name: 'Rahul Deshmukh', code: 'CCB-501', teamId: 'ccb' },
  { id: 'sample_ccb_pooja', name: 'Pooja Bhat', code: 'CCB-502', teamId: 'ccb' },
  { id: 'sample_ccb_aditya', name: 'Aditya Joshi', code: 'CCB-503', teamId: 'ccb' },
];

export async function seedSampleTeamAndBookings(params: { month: string }): Promise<{
  employeesAdded: number;
  bookingsAdded: number;
}> {
  const { month } = params;

  const dirBatch = writeBatch(db);
  for (const emp of SAMPLE_EMPLOYEES) {
    dirBatch.set(doc(db, 'directory', emp.id), {
      id: emp.id,
      uid: `uid_${emp.id}`,
      name: emp.name,
      employeeCode: emp.code,
      teamId: emp.teamId,
      role: 'employee',
      isSample: true,
      active: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }
  await dirBatch.commit();

  const samplePlan: {
    id: string;
    emp: (typeof SAMPLE_EMPLOYEES)[number];
    dates: string[];
    status: 'Reserved' | 'Approved';
    requestType: RequestType;
    reason: string;
  }[] = [
    {
      id: `sample_bkg_rrd_${month.replace('-', '')}`,
      emp: SAMPLE_EMPLOYEES[6],
      dates: [`${month}-12`, `${month}-13`],
      status: 'Approved',
      requestType: 'normal',
      reason: 'Family function in Kochi',
    },
    {
      id: `sample_bkg_ui_${month.replace('-', '')}`,
      emp: SAMPLE_EMPLOYEES[0],
      dates: [`${month}-12`, `${month}-13`],
      status: 'Reserved',
      requestType: 'normal',
      reason: 'Personal travel',
    },
    {
      id: `sample_bkg_or_${month.replace('-', '')}`,
      emp: SAMPLE_EMPLOYEES[3],
      dates: [`${month}-19`, `${month}-20`],
      status: 'Approved',
      requestType: 'normal',
      reason: 'Medical check-up & recovery',
    },
    {
      id: `sample_bkg_oo_${month.replace('-', '')}`,
      emp: SAMPLE_EMPLOYEES[9],
      dates: [`${month}-15`],
      status: 'Reserved',
      requestType: 'normal',
      reason: 'Home maintenance',
    },
    {
      id: `sample_bkg_exc_${month.replace('-', '')}`,
      emp: SAMPLE_EMPLOYEES[4],
      dates: [`${month}-25`, `${month}-26`, `${month}-27`],
      status: 'Reserved',
      requestType: 'exception',
      reason: 'Sister’s wedding out of town (3-day exception)',
    },
    {
      id: `sample_bkg_ccb_${month.replace('-', '')}`,
      emp: SAMPLE_EMPLOYEES[12],
      dates: [`${month}-12`, `${month}-14`],
      status: 'Reserved',
      requestType: 'normal',
      reason: 'Personal errand & family visit',
    },
  ];

  let bookingsAdded = 0;
  for (const item of samplePlan) {
    try {
      await runTransaction(db, async (tx) => {
        const bRef = doc(db, 'bookings', item.id);
        const existingB = await tx.get(bRef);
        if (existingB.exists()) return;

        const slotRefs = item.dates.map((d) => doc(db, 'teamDateSlots', `${item.emp.teamId}_${d}`));
        const slotSnaps = await Promise.all(slotRefs.map((ref) => tx.get(ref)));
        if (slotSnaps.some((s) => s.exists())) return;

        const usageRef = doc(db, 'employeeMonthUsage', `${item.emp.id}_${month}`);
        const usageSnap = await tx.get(usageRef);
        const existingDates: string[] = usageSnap.exists() ? usageSnap.data().bookedDates || [] : [];
        const merged = Array.from(new Set([...existingDates, ...item.dates])).sort().slice(0, 4);

        tx.set(bRef, {
          id: item.id,
          employeeId: item.emp.id,
          employeeUid: `uid_${item.emp.id}`,
          bookedByUid: PUBLIC_LEAD_ID,
          employeeName: item.emp.name,
          teamId: item.emp.teamId,
          targetMonth: month,
          dates: item.dates,
          dayCount: item.dates.length,
          requestType: item.requestType,
          status: item.status,
          reason: item.reason,
          decisionNote: item.status === 'Approved' ? 'Approved in initial sample roster.' : '',
          decidedByUid: item.status === 'Approved' ? PUBLIC_LEAD_ID : '',
          decidedByName: item.status === 'Approved' ? 'Team Lead' : '',
          isSample: true,
          submittedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        slotRefs.forEach((sRef, i) => {
          tx.set(sRef, {
            id: `${item.emp.teamId}_${item.dates[i]}`,
            teamId: item.emp.teamId,
            date: item.dates[i],
            month,
            bookingId: item.id,
            employeeId: item.emp.id,
            employeeUid: `uid_${item.emp.id}`,
            bookedByUid: PUBLIC_LEAD_ID,
            employeeName: item.emp.name,
            status: item.status,
            isSample: true,
            createdAt: serverTimestamp(),
          });
        });

        if (usageSnap.exists()) {
          tx.update(usageRef, {
            bookedDates: merged,
            bookedByUid: PUBLIC_LEAD_ID,
            updatedAt: serverTimestamp(),
          });
        } else {
          tx.set(usageRef, {
            id: `${item.emp.id}_${month}`,
            employeeId: item.emp.id,
            employeeUid: `uid_${item.emp.id}`,
            bookedByUid: PUBLIC_LEAD_ID,
            teamId: item.emp.teamId,
            month,
            bookedDates: merged,
            updatedAt: serverTimestamp(),
          });
        }
        bookingsAdded++;
      });
    } catch (error) {
      console.warn('Skipped sample booking item:', item.id, error);
    }
  }

  const logId = safeId('log');
  const logBatch = writeBatch(db);
  logBatch.set(doc(db, 'auditLogs', logId), {
    id: logId,
    bookingId: '',
    action: 'sample_seeded' as AuditAction,
    actorUid: PUBLIC_LEAD_ID,
    actorName: 'Team Lead',
    employeeName: 'Sample Team',
    teamId: 'all',
    month,
    dates: [],
    summary: `Loaded ${SAMPLE_EMPLOYEES.length} sample employees and ${bookingsAdded} sample bookings for ${month}.`,
    createdAt: serverTimestamp(),
  });
  await logBatch.commit();

  return { employeesAdded: SAMPLE_EMPLOYEES.length, bookingsAdded };
}

export async function clearSampleData(month: string): Promise<void> {
  try {
    const bSnap = await getDocs(
      query(collection(db, 'bookings'), where('targetMonth', '==', month), limit(500)),
    );
    const sSnap = await getDocs(
      query(collection(db, 'teamDateSlots'), where('month', '==', month), limit(500)),
    );
    const dSnap = await getDocs(query(collection(db, 'directory'), limit(200)));
    const uSnap = await getDocs(
      query(collection(db, 'employeeMonthUsage'), where('month', '==', month), limit(500)),
    );

    const refs = [
      ...sSnap.docs.filter((d) => d.data().isSample === true).map((d) => d.ref),
      ...bSnap.docs.filter((d) => d.data().isSample === true).map((d) => d.ref),
      ...dSnap.docs.filter((d) => d.data().isSample === true).map((d) => d.ref),
      ...uSnap.docs.filter((d) => d.id.startsWith('sample_')).map((d) => d.ref),
    ];
    await deleteCollectionRefsInChunks(refs);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, 'sample_data');
  }
}
