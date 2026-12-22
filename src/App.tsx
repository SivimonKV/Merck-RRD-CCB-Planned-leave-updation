import { useEffect, useMemo, useState } from 'react';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  where,
} from 'firebase/firestore';
import { CalendarDays, CalendarPlus, ClipboardList, LayoutDashboard } from 'lucide-react';
import { db, handleFirestoreError, OperationType, testConnection } from './lib/firebase';
import {
  type AuditLog,
  type BookingSettings,
  type DirectoryEmployee,
  type LeadAccessConfig,
  type LeaveBooking,
  type RequestType,
  type TeamDateSlot,
  type TeamId,
} from './types/leave';
import { getDefaultTargetMonth } from './lib/dateIST';
import {
  addDirectoryEmployee,
  clearAllPlannedLeave,
  ensureGlobalSettings,
  findOrCreatePublicEmployee,
  saveBookingSettings,
  saveLeadAccessConfig,
  seedSampleTeamAndBookings,
  submitLeaveBookingAtomic,
  updateBookingStatusAtomic,
} from './lib/leaveService';
import { ErrorBoundary } from './components/ErrorBoundary';
import { CommonCalendarView } from './components/CommonCalendarView';
import { EmployeeBookingView } from './components/EmployeeBookingView';
import { MyBookingsView } from './components/MyBookingsView';
import { LeadDashboardView } from './components/LeadDashboardView';
import { LeadGateView } from './components/LeadGateView';
import { BookingDetailSheet } from './components/BookingDetailSheet';

type AppView = 'calendar' | 'book' | 'mine' | 'lead';

const STORAGE_KEY = 'merck_rrd_ccb_visitor_v1';
const LEAD_SESSION_KEY = 'merck_rrd_ccb_lead_hash_v1';

interface SavedVisitor {
  name: string;
  teamId: TeamId;
  code: string;
}

function loadSavedVisitor(): SavedVisitor {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<SavedVisitor>;
      const validTeams: TeamId[] = ['uipath', 'oracle', 'rrd', 'onboarding', 'ccb'];
      if (parsed.teamId && validTeams.includes(parsed.teamId)) {
        return {
          name: typeof parsed.name === 'string' ? parsed.name : '',
          teamId: parsed.teamId,
          code: typeof parsed.code === 'string' ? parsed.code : '',
        };
      }
    }
  } catch {
    // Ignore storage issues
  }
  return { name: '', teamId: 'uipath', code: '' };
}

function MerckRrdCcbApp() {
  const [view, setView] = useState<AppView>('calendar');
  const [activeMonth, setActiveMonth] = useState<string>(getDefaultTargetMonth);
  const [selectedBooking, setSelectedBooking] = useState<LeaveBooking | null>(null);

  // Visitor preference stored locally (convenience only — all bookings live in shared Firestore)
  const [visitor, setVisitor] = useState<SavedVisitor>(loadSavedVisitor);

  // Live Firestore collections
  const [settings, setSettings] = useState<BookingSettings | null>(null);
  const [bookings, setBookings] = useState<LeaveBooking[]>([]);
  const [slots, setSlots] = useState<TeamDateSlot[]>([]);
  const [directory, setDirectory] = useState<DirectoryEmployee[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [dataLoading, setDataLoading] = useState(true);
  const [leadConfig, setLeadConfig] = useState<LeadAccessConfig | null>(null);
  const [leadConfigLoading, setLeadConfigLoading] = useState(true);
  const [leadSessionHash, setLeadSessionHash] = useState<string>(() => {
    try {
      return window.sessionStorage.getItem(LEAD_SESSION_KEY) || '';
    } catch {
      return '';
    }
  });

  const isLeadUnlocked = Boolean(
    leadConfig && leadSessionHash && leadSessionHash === leadConfig.passcodeHash,
  );

  const handleUnlockLead = (verifiedHash: string) => {
    setLeadSessionHash(verifiedHash);
    try {
      window.sessionStorage.setItem(LEAD_SESSION_KEY, verifiedHash);
    } catch {
      // Ignore storage issues
    }
  };

  const handleLockLead = () => {
    setLeadSessionHash('');
    try {
      window.sessionStorage.removeItem(LEAD_SESSION_KEY);
    } catch {
      // Ignore storage issues
    }
  };

  const handleChangeVisitor = (next: SavedVisitor) => {
    setVisitor(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota issues
    }
  };

  useEffect(() => {
    void testConnection();
    void ensureGlobalSettings().then((cfg) => {
      if (cfg) {
        setSettings(cfg);
        setActiveMonth(cfg.targetMonth);
      }
    });
  }, []);

  // Subscribe to global settings
  useEffect(() => {
    const unsub = onSnapshot(
      doc(db, 'settings', 'global'),
      (snap) => {
        if (snap.exists()) {
          setSettings(snap.data() as BookingSettings);
        }
      },
      (err) => handleFirestoreError(err, OperationType.GET, 'settings/global'),
    );
    return unsub;
  }, []);

  // Subscribe to transferable lead access configuration
  useEffect(() => {
    const unsub = onSnapshot(
      doc(db, 'leadAccess', 'config'),
      (snap) => {
        setLeadConfig(snap.exists() ? (snap.data() as LeadAccessConfig) : null);
        setLeadConfigLoading(false);
      },
      (err) => {
        setLeadConfigLoading(false);
        handleFirestoreError(err, OperationType.GET, 'leadAccess/config');
      },
    );
    return unsub;
  }, []);

  // Subscribe to team directory (no PII)
  useEffect(() => {
    const q = query(collection(db, 'directory'), limit(200));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as DirectoryEmployee)
          .sort((a, b) => a.teamId.localeCompare(b.teamId) || a.name.localeCompare(b.name));
        setDirectory(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'directory'),
    );
    return unsub;
  }, []);

  // Subscribe to live bookings for the active month
  useEffect(() => {
    setDataLoading(true);
    const q = query(
      collection(db, 'bookings'),
      where('targetMonth', '==', activeMonth),
      limit(500),
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        setBookings(snap.docs.map((d) => d.data() as LeaveBooking));
        setDataLoading(false);
      },
      (err) => {
        setDataLoading(false);
        handleFirestoreError(err, OperationType.LIST, 'bookings');
      },
    );
    return unsub;
  }, [activeMonth]);

  // Subscribe to live atomic team-date slot locks for the active month
  useEffect(() => {
    const q = query(
      collection(db, 'teamDateSlots'),
      where('month', '==', activeMonth),
      limit(500),
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        setSlots(snap.docs.map((d) => d.data() as TeamDateSlot));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'teamDateSlots'),
    );
    return unsub;
  }, [activeMonth]);

  // Subscribe to audit history
  useEffect(() => {
    const q = query(collection(db, 'auditLogs'), orderBy('createdAt', 'desc'), limit(200));
    const unsub = onSnapshot(
      q,
      (snap) => {
        setAuditLogs(snap.docs.map((d) => d.data() as AuditLog));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'auditLogs'),
    );
    return unsub;
  }, []);

  const liveSelectedBooking = useMemo(() => {
    if (!selectedBooking) return null;
    return bookings.find((b) => b.id === selectedBooking.id) || selectedBooking;
  }, [selectedBooking, bookings]);

  const handleSubmitBooking = async (params: {
    name: string;
    teamId: TeamId;
    employeeCode: string;
    selectedDates: string[];
    requestType: RequestType;
    reason: string;
  }) => {
    const employee = await findOrCreatePublicEmployee({
      name: params.name,
      teamId: params.teamId,
      employeeCode: params.employeeCode,
      existingDirectory: directory,
    });
    return submitLeaveBookingAtomic({
      employee,
      targetMonth: activeMonth,
      selectedDates: params.selectedDates,
      requestType: params.requestType,
      reason: params.reason,
      settings,
    });
  };

  const handleUpdateBookingStatus = async (
    booking: LeaveBooking,
    newStatus: 'Approved' | 'Rejected' | 'Cancelled',
    decisionNote: string,
  ) => {
    const actorName =
      newStatus === 'Cancelled'
        ? visitor.name.trim() || booking.employeeName
        : leadConfig?.leadName || 'Team Lead';
    await updateBookingStatusAtomic({
      booking,
      newStatus,
      actorName,
      decisionNote,
    });
  };

  const handleSaveSettings = async (
    next: Omit<BookingSettings, 'windowOpenAt' | 'windowCloseAt' | 'updatedAt' | 'updatedByUid'>,
  ) => {
    await saveBookingSettings({
      next,
      actorName: leadConfig?.leadName || 'Team Lead',
    });
    setActiveMonth(next.targetMonth);
  };

  const handleSetupLead = async (params: { leadName: string; passcode: string }) => {
    const saved = await saveLeadAccessConfig({
      leadName: params.leadName,
      passcode: params.passcode,
      updatedBy: params.leadName,
      isTransfer: false,
      month: activeMonth,
    });
    handleUnlockLead(saved.passcodeHash);
  };

  const handleTransferLeadership = async (params: { newLeadName: string; newPasscode: string }) => {
    await saveLeadAccessConfig({
      leadName: params.newLeadName,
      passcode: params.newPasscode,
      updatedBy: leadConfig?.leadName || 'Previous Lead',
      isTransfer: true,
      month: activeMonth,
    });
    handleLockLead();
  };

  const handleAddEmployee = async (params: {
    name: string;
    employeeCode: string;
    teamId: TeamId;
  }) => {
    await addDirectoryEmployee({
      name: params.name,
      employeeCode: params.employeeCode,
      teamId: params.teamId,
      isSample: false,
    });
  };

  const handleSeedSample = async () => {
    await seedSampleTeamAndBookings({ month: activeMonth });
  };

  const handleClearAllLeave = async (params: {
    scope: 'month' | 'all';
    removeSampleEmployees: boolean;
  }) => {
    return clearAllPlannedLeave({
      scope: params.scope,
      month: activeMonth,
      removeSampleEmployees: params.removeSampleEmployees,
    });
  };

  const navItems: { id: AppView; label: string; shortLabel: string; icon: typeof CalendarDays }[] = [
    { id: 'calendar', label: 'Live calendar', shortLabel: 'Calendar', icon: CalendarDays },
    { id: 'book', label: 'Book leave', shortLabel: 'Book', icon: CalendarPlus },
    { id: 'mine', label: 'My bookings', shortLabel: 'Mine', icon: ClipboardList },
    { id: 'lead', label: 'Lead dashboard', shortLabel: 'Lead', icon: LayoutDashboard },
  ];

  const pendingCount = bookings.filter((b) => b.status === 'Reserved').length;

  return (
    <div className="min-h-screen bg-[#F3F8F5] flex flex-col">
      {/* Sticky Top Header: 52px on mobile, 64px on desktop (Clean 3-Zone Contract) */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-[#D2E2DA]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-[52px] lg:h-16 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => setView('calendar')}
            className="font-display text-lg font-bold tracking-tight text-[#007A53] whitespace-nowrap shrink-0 cursor-pointer"
          >
            Merck RRD CCB
          </button>

          <nav className="hidden lg:flex items-center gap-7" aria-label="Primary navigation">
            {navItems.map((item) => {
              const active = view === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setView(item.id)}
                  className={`text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer py-1 border-b-2 ${
                    active
                      ? 'text-[#007A53] border-[#007A53]'
                      : 'text-[#5C786C] border-transparent hover:text-[#0B2219]'
                  }`}
                >
                  {item.label}
                  {item.id === 'lead' && pendingCount > 0 ? ` (${pendingCount})` : ''}
                </button>
              );
            })}
          </nav>

          <button
            type="button"
            onClick={() => setView('book')}
            className="h-9 px-4 rounded-lg bg-[#007A53] text-white text-xs font-semibold hover:bg-[#006142] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Book leave
          </button>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 pt-6 pb-24 lg:pb-12">
        {view === 'calendar' && (
          <CommonCalendarView
            month={activeMonth}
            onChangeMonth={setActiveMonth}
            bookings={bookings}
            loading={dataLoading}
            onSelectBooking={setSelectedBooking}
          />
        )}

        {view === 'book' && (
          <EmployeeBookingView
            visitorName={visitor.name}
            visitorTeam={visitor.teamId}
            visitorCode={visitor.code}
            onChangeVisitor={handleChangeVisitor}
            allEmployees={directory}
            month={activeMonth}
            onChangeMonth={setActiveMonth}
            slots={slots}
            bookings={bookings}
            settings={settings}
            onSubmitBooking={handleSubmitBooking}
            onSelectBooking={setSelectedBooking}
          />
        )}

        {view === 'mine' && (
          <MyBookingsView
            visitorName={visitor.name}
            visitorTeam={visitor.teamId}
            month={activeMonth}
            bookings={bookings}
            onSelectBooking={setSelectedBooking}
            onGoToBook={() => setView('book')}
          />
        )}

        {view === 'lead' &&
          (isLeadUnlocked && leadConfig ? (
            <LeadDashboardView
              month={activeMonth}
              onChangeMonth={setActiveMonth}
              bookings={bookings}
              directory={directory}
              auditLogs={auditLogs}
              settings={settings}
              onSelectBooking={setSelectedBooking}
              onQuickDecision={handleUpdateBookingStatus}
              onSaveSettings={handleSaveSettings}
              onAddEmployee={handleAddEmployee}
              onSeedSampleData={handleSeedSample}
              onClearAllLeave={handleClearAllLeave}
              leadName={leadConfig.leadName}
              onLockLead={handleLockLead}
              onTransferLeadership={handleTransferLeadership}
            />
          ) : (
            <LeadGateView
              leadConfig={leadConfig}
              loading={leadConfigLoading}
              onUnlock={handleUnlockLead}
              onSetupLead={handleSetupLead}
            />
          ))}
      </main>

      {/* Mobile Fixed Bottom Navigation */}
      <nav
        aria-label="Mobile navigation"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-30 bg-white/95 backdrop-blur-md border-t border-[#D2E2DA] pb-safe grid grid-cols-4"
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = view === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setView(item.id)}
              className={`h-[60px] flex flex-col items-center justify-center gap-1 transition-colors cursor-pointer ${
                active ? 'text-[#007A53]' : 'text-[#5C786C]'
              }`}
            >
              <Icon className="w-5 h-5" strokeWidth={active ? 2.25 : 1.75} />
              <span className="text-[11px] font-medium leading-none">{item.shortLabel}</span>
            </button>
          );
        })}
      </nav>

      {/* Booking Detail Bottom Sheet / Modal */}
      <BookingDetailSheet
        booking={liveSelectedBooking}
        onClose={() => setSelectedBooking(null)}
        settings={settings}
        isLeadUnlocked={isLeadUnlocked}
        onUpdateStatus={handleUpdateBookingStatus}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <MerckRrdCcbApp />
    </ErrorBoundary>
  );
}
