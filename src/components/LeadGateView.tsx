import React, { useState } from 'react';
import { Lock, ShieldCheck, KeyRound } from 'lucide-react';
import { type LeadAccessConfig } from '../types/leave';
import { hashLeadPasscode } from '../lib/leaveService';

interface LeadGateViewProps {
  leadConfig: LeadAccessConfig | null;
  loading: boolean;
  onUnlock: (verifiedHash: string) => void;
  onSetupLead: (params: { leadName: string; passcode: string }) => Promise<void>;
}

export function LeadGateView({ leadConfig, loading, onUnlock, onSetupLead }: LeadGateViewProps) {
  const [passcode, setPasscode] = useState('');
  const [confirmPasscode, setConfirmPasscode] = useState('');
  const [leadName, setLeadName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (loading) {
    return (
      <div className="bg-white border border-[#D2E2DA] rounded-2xl p-10 text-center">
        <div className="w-6 h-6 border-2 border-[#B8D0C4] border-t-[#007A53] rounded-full animate-spin mx-auto mb-3" />
        <p className="text-xs text-[#5C786C]">Checking lead access...</p>
      </div>
    );
  }

  const handleSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!leadName.trim()) {
      setError('Enter the name of the person taking leadership.');
      return;
    }
    if (passcode.trim().length < 6) {
      setError('Choose a passcode of at least 6 characters.');
      return;
    }
    if (passcode.trim() !== confirmPasscode.trim()) {
      setError('Passcodes do not match.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onSetupLead({ leadName: leadName.trim(), passcode: passcode.trim() });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save lead access.');
    } finally {
      setBusy(false);
    }
  };

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!leadConfig) return;
    setBusy(true);
    setError(null);
    try {
      const hash = await hashLeadPasscode(passcode);
      if (hash !== leadConfig.passcodeHash) {
        setError('Incorrect lead passcode. Please check with the current team lead.');
        return;
      }
      onUnlock(hash);
      setPasscode('');
    } catch {
      setError('Could not verify passcode. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  if (!leadConfig) {
    return (
      <div className="max-w-lg mx-auto py-4">
        <div className="bg-white border border-[#D2E2DA] rounded-2xl p-6 sm:p-8 space-y-5">
          <div className="w-11 h-11 rounded-xl bg-[#E6F4EE] text-[#007A53] flex items-center justify-center">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <h2 className="font-display text-xl font-bold text-[#0B2219]">
              Assign Team Lead
            </h2>
            <p className="text-sm text-[#5C786C] mt-1 leading-relaxed">
              No team lead is assigned yet. Enter the new lead’s name and set a passcode they can
              use to approve requests, configure booking dates, export rosters, and transfer ownership later.
            </p>
          </div>

          <form onSubmit={handleSetup} className="space-y-4">
            <div>
              <label htmlFor="setup-lead-name" className="block text-xs font-medium text-[#2A4A3D] mb-1.5">
                New team lead name
              </label>
              <input
                id="setup-lead-name"
                type="text"
                required
                maxLength={80}
                value={leadName}
                onChange={(e) => setLeadName(e.target.value)}
                placeholder="e.g. Manager / Lead name"
                className="w-full h-11 px-3.5 rounded-lg border border-[#B8D0C4] text-sm text-[#0B2219] focus:outline-none focus:ring-2 focus:ring-[#007A53]/30 focus:border-[#007A53]"
              />
            </div>

            <div>
              <label htmlFor="setup-lead-pass" className="block text-xs font-medium text-[#2A4A3D] mb-1.5">
                Lead passcode <span className="font-normal text-[#5C786C]">(minimum 6 characters)</span>
              </label>
              <input
                id="setup-lead-pass"
                type="password"
                required
                minLength={6}
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                placeholder="Create a lead passcode"
                className="w-full h-11 px-3.5 rounded-lg border border-[#B8D0C4] text-sm text-[#0B2219] focus:outline-none focus:ring-2 focus:ring-[#007A53]/30 focus:border-[#007A53]"
              />
            </div>

            <div>
              <label htmlFor="setup-lead-confirm" className="block text-xs font-medium text-[#2A4A3D] mb-1.5">
                Confirm passcode
              </label>
              <input
                id="setup-lead-confirm"
                type="password"
                required
                minLength={6}
                value={confirmPasscode}
                onChange={(e) => setConfirmPasscode(e.target.value)}
                placeholder="Re-enter passcode"
                className="w-full h-11 px-3.5 rounded-lg border border-[#B8D0C4] text-sm text-[#0B2219] focus:outline-none focus:ring-2 focus:ring-[#007A53]/30 focus:border-[#007A53]"
              />
            </div>

            {error && (
              <p className="text-xs text-[#9F1239] bg-[#FFF1F2] border border-[#FECDD3] rounded-lg px-3.5 py-2.5">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={busy}
              className="w-full h-12 rounded-lg bg-[#007A53] text-white text-sm font-semibold hover:bg-[#006142] disabled:opacity-60 transition-colors cursor-pointer"
            >
              {busy ? 'Saving...' : 'Assign lead & open dashboard'}
            </button>
          </form>

          <p className="text-xs text-[#5C786C] leading-relaxed">
            Employees never need this passcode to view the live calendar or book leave. Share the
            passcode privately only with the assigned team lead.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-md mx-auto py-8">
      <div className="bg-white border border-[#D2E2DA] rounded-2xl p-6 sm:p-8 space-y-5">
        <div className="w-11 h-11 rounded-xl bg-[#E6F4EE] text-[#007A53] flex items-center justify-center">
          <Lock className="w-5 h-5" />
        </div>
        <div>
          <p className="text-xs font-medium text-[#007A53] mb-1">
            Current Team Lead: {leadConfig.leadName}
          </p>
          <h2 className="font-display text-xl font-bold text-[#0B2219]">
            Unlock Lead Dashboard
          </h2>
          <p className="text-sm text-[#5C786C] mt-1">
            Enter the lead passcode to approve leave requests, change monthly rules, export the roster, or hand over leadership.
          </p>
        </div>

        <form onSubmit={handleUnlock} className="space-y-4">
          <div>
            <label htmlFor="unlock-pass" className="block text-xs font-medium text-[#2A4A3D] mb-1.5">
              Lead passcode
            </label>
            <div className="relative">
              <KeyRound className="w-4 h-4 text-[#5C786C] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                id="unlock-pass"
                type="password"
                required
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                placeholder="Enter lead passcode"
                className="w-full h-11 pl-10 pr-3.5 rounded-lg border border-[#B8D0C4] text-sm text-[#0B2219] focus:outline-none focus:ring-2 focus:ring-[#007A53]/30 focus:border-[#007A53]"
              />
            </div>
          </div>

          {error && (
            <p className="text-xs text-[#9F1239] bg-[#FFF1F2] border border-[#FECDD3] rounded-lg px-3.5 py-2.5">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={busy}
            className="w-full h-11 rounded-lg bg-[#007A53] text-white text-sm font-semibold hover:bg-[#006142] disabled:opacity-60 transition-colors cursor-pointer"
          >
            {busy ? 'Verifying...' : 'Unlock dashboard'}
          </button>
        </form>
      </div>
    </div>
  );
}
