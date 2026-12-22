import type { Timestamp } from 'firebase/firestore';

export type TeamId = 'uipath' | 'oracle' | 'rrd' | 'onboarding' | 'ccb';

export type BookingStatus = 'Reserved' | 'Approved' | 'Rejected' | 'Cancelled';

export type RequestType = 'normal' | 'exception';

export type UserRole = 'employee' | 'lead';

export type AuditAction =
  | 'created'
  | 'exception_requested'
  | 'approved'
  | 'rejected'
  | 'cancelled'
  | 'settings_updated'
  | 'sample_seeded'
  | 'cleared_all'
  | 'leadership_transferred';

export interface TeamMeta {
  id: TeamId;
  name: string;
  shortCode: string;
  color: string;
  bgSoft: string;
  bgSolid: string;
  border: string;
  textDark: string;
  dotColor: string;
}

export const TEAMS: Record<TeamId, TeamMeta> = {
  uipath: {
    id: 'uipath',
    name: 'UiPath',
    shortCode: 'UI',
    color: '#1D4ED8',
    bgSoft: 'bg-[#EFF6FF]',
    bgSolid: 'bg-[#1D4ED8]',
    border: 'border-[#BFDBFE]',
    textDark: 'text-[#1E40AF]',
    dotColor: 'bg-[#1D4ED8]',
  },
  oracle: {
    id: 'oracle',
    name: 'Oracle',
    shortCode: 'OR',
    color: '#BE123C',
    bgSoft: 'bg-[#FFF1F2]',
    bgSolid: 'bg-[#BE123C]',
    border: 'border-[#FECDD3]',
    textDark: 'text-[#9F1239]',
    dotColor: 'bg-[#BE123C]',
  },
  rrd: {
    id: 'rrd',
    name: 'RRD',
    shortCode: 'RRD',
    color: '#047857',
    bgSoft: 'bg-[#ECFDF5]',
    bgSolid: 'bg-[#047857]',
    border: 'border-[#A7F3D0]',
    textDark: 'text-[#065F46]',
    dotColor: 'bg-[#047857]',
  },
  onboarding: {
    id: 'onboarding',
    name: 'Onboarding & Offboarding',
    shortCode: 'O&O',
    color: '#B45309',
    bgSoft: 'bg-[#FFFBEB]',
    bgSolid: 'bg-[#B45309]',
    border: 'border-[#FDE68A]',
    textDark: 'text-[#92400E]',
    dotColor: 'bg-[#B45309]',
  },
  ccb: {
    id: 'ccb',
    name: 'CCB',
    shortCode: 'CCB',
    color: '#4338CA',
    bgSoft: 'bg-[#EEF2FF]',
    bgSolid: 'bg-[#4338CA]',
    border: 'border-[#C7D2FE]',
    textDark: 'text-[#3730A3]',
    dotColor: 'bg-[#4338CA]',
  },
};

export const TEAM_LIST: TeamMeta[] = [
  TEAMS.uipath,
  TEAMS.oracle,
  TEAMS.rrd,
  TEAMS.onboarding,
  TEAMS.ccb,
];

export interface LeadAccessConfig {
  leadName: string;
  passcodeHash: string; // SHA-256 hex digest (never plaintext)
  updatedBy: string;
  updatedAt?: Timestamp | null;
}

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  employeeId: string;
  teamId: TeamId;
  role: UserRole;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface DirectoryEmployee {
  id: string;
  uid: string;
  name: string;
  employeeCode: string;
  teamId: TeamId;
  role: UserRole;
  isSample: boolean;
  active: boolean;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface BookingSettings {
  targetMonth: string; // YYYY-MM
  openDayOfPrevMonth: number; // 1..28, default 21
  openTimeIST: string; // HH:mm, default 09:00
  deadlineDate: string; // YYYY-MM-DD
  deadlineTimeIST: string; // HH:mm, default 18:00
  windowOpenAt: Timestamp;
  windowCloseAt: Timestamp;
  normalDaysLimit: number; // default 2
  threeDayExceptionSlots: number; // default 1
  fourDayExceptionSlots: number; // default 0
  allowEmployeeCancel: boolean; // default true
  allowCancelAfterApproval: boolean; // default false
  enforceBookingWindow: boolean; // default false initially so testing works smoothly, toggleable by lead
  updatedByUid: string;
  updatedAt?: Timestamp | null;
}

export interface LeaveBooking {
  id: string;
  employeeId: string;
  employeeUid: string;
  bookedByUid: string;
  employeeName: string;
  teamId: TeamId;
  targetMonth: string; // YYYY-MM
  dates: string[]; // sorted YYYY-MM-DD[]
  dayCount: number;
  requestType: RequestType;
  status: BookingStatus;
  reason: string;
  decisionNote: string;
  decidedByUid: string;
  decidedByName: string;
  isSample: boolean;
  submittedAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface TeamDateSlot {
  id: string; // `${teamId}_${YYYY-MM-DD}`
  teamId: TeamId;
  date: string; // YYYY-MM-DD
  month: string; // YYYY-MM
  bookingId: string;
  employeeId: string;
  employeeUid: string;
  bookedByUid: string;
  employeeName: string;
  status: 'Reserved' | 'Approved';
  isSample: boolean;
  createdAt?: Timestamp | null;
}

export interface EmployeeMonthUsage {
  id: string; // `${employeeId}_${YYYY-MM}`
  employeeId: string;
  employeeUid: string;
  bookedByUid: string;
  teamId: TeamId;
  month: string; // YYYY-MM
  bookedDates: string[];
  updatedAt?: Timestamp | null;
}

export interface AuditLog {
  id: string;
  bookingId: string;
  action: AuditAction;
  actorUid: string;
  actorName: string;
  employeeName: string;
  teamId: TeamId | 'all';
  month: string;
  dates: string[];
  summary: string;
  createdAt?: Timestamp | null;
}
