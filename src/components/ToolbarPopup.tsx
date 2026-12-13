import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Clock,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  LockOpen,
  Settings,
  ShieldCheck,
  Timer,
  Unlock,
} from 'lucide-react';
import { ConsoleSection, LatchState, SimTab, SiteRule } from '../types/latch';
import {
  formatDisplayUrl,
  formatDurationCompact,
  getContrastText,
  isSetupComplete,
  resolveRuleStealth,
  verifySecret,
} from '../utils/crypto';
import { LatchLogo } from './LatchLogo';
import { MinutesInput } from './MinutesInput';
import { HoverTip } from './HoverTip';

interface ToolbarPopupProps {
  activeTab: SimTab;
  state: LatchState;
  isActiveTabLocked: boolean;
  lockMode?: 'site' | 'tab' | 'extensions' | 'session' | 'settings';
  matchedRule?: SiteRule | null;
  grantKey?: string;
  expiresInMs?: number | null;
  activeGrantOverride?: number | null;
  timerTotalMinutes?: number | null;
  timerMode?: 'inactivity' | 'fixed' | 'never' | null;
  onSetMasterPassword?: (password: string) => Promise<void>;
  onQuickLockTab: (tabId: string) => void;
  onUnlockTab?: (tabId: string, grantKey: string, overrideMinutes?: number | null) => void;
  onLockAll: () => void;
  onLockProfile: () => void;
  onUnlockSettings: () => void;
  onOpenSettings: (targetSection?: ConsoleSection, focusMaster?: boolean) => void;
  onClose: () => void;
}

export const ToolbarPopup: React.FC<ToolbarPopupProps> = ({
  activeTab,
  state,
  isActiveTabLocked,
  lockMode = 'site',
  matchedRule = null,
  grantKey = '',
  expiresInMs = null,
  activeGrantOverride = null,
  timerTotalMinutes = null,
  timerMode = null,
  onQuickLockTab,
  onUnlockTab,
  onLockAll,
  onLockProfile,
  onOpenSettings,
  onClose,
}) => {
  const [verifyMode, setVerifyMode] = useState<'none' | 'unlock-tab'>('none');
  const [gatePass, setGatePass] = useState('');
  const [gateError, setGateError] = useState<string | null>(null);
  const [gateErrorGlow, setGateErrorGlow] = useState(false);
  const gateErrorTimerRef = useRef<number | null>(null);
  const [showPass, setShowPass] = useState(false);
  const [shaking, setShaking] = useState(false);
  const [unlockTimed, setUnlockTimed] = useState(false);
  const [unlockMinutes, setUnlockMinutes] = useState<number>(15);
  const [isUnlockingTab, setIsUnlockingTab] = useState(false);

  useEffect(() => {
    return () => {
      if (gateErrorTimerRef.current !== null) {
        window.clearTimeout(gateErrorTimerRef.current);
      }
    };
  }, []);

  const hasMaster = isSetupComplete(state.auth);
  const isExtensionsTab =
    activeTab.kind === 'extensions' ||
    /^(chrome|edge|brave|opera|vivaldi|arc|chromium|comet|thorium|sidekick|whale|browser):\/\//i.test(
      activeTab.domain
    );
  const accent = state.appearance.accentColor || '#E07A4B';
  const [c1, c2] = [accent, accent];

  const usesExtensionsCustomPass = Boolean(
    lockMode === 'extensions' &&
      state.auth.extensionsGuardAuthType === 'custom-pin' &&
      state.auth.extensionsGuardPinHash &&
      state.auth.extensionsGuardPinSalt
  );
  const usesCustomPass = Boolean(
    usesExtensionsCustomPass || (matchedRule?.authType === 'custom-pin' && matchedRule.pinHash)
  );
  const hideDomainInPopup = Boolean(
    isActiveTabLocked &&
      (lockMode === 'extensions'
        ? state.settings.extensionsGuardStealthMode === 'hide'
          ? true
          : state.settings.extensionsGuardStealthMode === 'show'
            ? false
            : Boolean(state.settings.stealthCloakGlobal || state.settings.stealthHideDomain)
        : resolveRuleStealth(matchedRule, state.settings))
  );

  const clearGateErrorState = () => {
    if (gateErrorTimerRef.current !== null) {
      window.clearTimeout(gateErrorTimerRef.current);
      gateErrorTimerRef.current = null;
    }
    setGateErrorGlow(false);
    setGateError(null);
  };

  const triggerPopupShake = (msg?: string) => {
    if (msg) {
      if (gateErrorTimerRef.current !== null) {
        window.clearTimeout(gateErrorTimerRef.current);
      }
      setGateError(msg);
      setGateErrorGlow(true);
      gateErrorTimerRef.current = window.setTimeout(() => {
        setGateErrorGlow(false);
        gateErrorTimerRef.current = null;
      }, 2000);
    }
    setShaking(false);
    requestAnimationFrame(() => setShaking(true));
  };

  const handleOpenSettingsClick = () => {
    onOpenSettings(hasMaster ? 'rules' : 'security', !hasMaster);
    onClose();
  };

  const handleUnlockTabSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isUnlockingTab || !onUnlockTab) return;
    if (!gatePass.trim()) {
      triggerPopupShake('Enter password.');
      return;
    }
    let ok = false;
    if (usesExtensionsCustomPass && state.auth.extensionsGuardPinHash && state.auth.extensionsGuardPinSalt) {
      ok = await verifySecret(
        gatePass,
        state.auth.extensionsGuardPinHash,
        state.auth.extensionsGuardPinSalt
      );
    } else if (usesCustomPass && matchedRule) {
      ok = await verifySecret(gatePass, matchedRule.pinHash, matchedRule.pinSalt);
    }
    if (!ok && state.auth.masterHash) {
      ok = await verifySecret(gatePass, state.auth.masterHash, state.auth.masterSalt);
    }
    if (!ok) {
      setGatePass('');
      triggerPopupShake('Incorrect password.');
      return;
    }
    clearGateErrorState();
    setGatePass('');
    setIsUnlockingTab(true);
    window.setTimeout(() => {
      onUnlockTab(activeTab.id, grantKey, lockMode === 'tab' ? undefined : unlockTimed ? unlockMinutes : null);
      setIsUnlockingTab(false);
      setVerifyMode('none');
      onClose();
    }, 180);
  };

  const hasActiveTimer = Boolean(
    !isActiveTabLocked &&
      timerTotalMinutes &&
      timerTotalMinutes > 0 &&
      expiresInMs !== null &&
      (timerMode === 'inactivity' || timerMode === 'fixed')
  );
  const totalTimerMs = timerTotalMinutes ? timerTotalMinutes * 60000 : 0;
  const clampedRemainingMs =
    hasActiveTimer && expiresInMs !== null
      ? Math.max(0, Math.min(totalTimerMs, expiresInMs))
      : 0;
  const ringProgress = isActiveTabLocked
    ? timerTotalMinutes && timerTotalMinutes > 0
      ? 1
      : 0
    : hasActiveTimer && totalTimerMs > 0
      ? Math.max(0, Math.min(1, clampedRemainingMs / totalTimerMs))
      : 0;
  const isFixedTimer = timerMode === 'fixed';
  const showCircularTimer = true;

  const ringRadius = 36;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringDashOffset = ringCircumference * (1 - ringProgress);
  const ringColor = isActiveTabLocked
    ? 'var(--latch-muted)'
    : hasActiveTimer
      ? isFixedTimer
        ? '#f59e0b'
        : '#10b981'
      : 'var(--latch-muted)';

  const centerTimerText = isActiveTabLocked
    ? timerTotalMinutes && timerTotalMinutes > 0
      ? formatDurationCompact(timerTotalMinutes * 60000)
      : 'Off'
    : hasActiveTimer
      ? formatDurationCompact(clampedRemainingMs)
      : 'Off';

  const timerHeadline = isActiveTabLocked
    ? timerTotalMinutes
      ? 'Locks after inactivity'
      : 'No auto-lock timer'
    : hasActiveTimer
      ? isFixedTimer
        ? 'Locks even while active'
        : 'Locks after inactivity'
      : 'No auto-lock timer';

  const timerSubline = isActiveTabLocked
    ? timerTotalMinutes
      ? `Paused until unlocked · ${timerTotalMinutes} min limit`
      : 'Stays open once unlocked'
    : hasActiveTimer && timerTotalMinutes
      ? isFixedTimer
        ? `Fixed countdown · ${timerTotalMinutes} min total`
        : `Resets while active · ${timerTotalMinutes} min limit`
      : timerMode === 'never'
        ? 'Stays open until locked or closed'
        : 'Use Lock this tab only to lock';

  const statusText = isActiveTabLocked
    ? 'Locked'
    : activeGrantOverride === -1
      ? 'Session'
      : hasActiveTimer
        ? 'Unlocked'
        : timerMode === 'never'
          ? 'Unlocked'
          : 'Open';

  const displayLabel = hideDomainInPopup
    ? 'Protected Tab'
    : formatDisplayUrl(activeTab.url) || activeTab.domain;

  const metaLine = isActiveTabLocked
    ? lockMode === 'tab'
      ? 'Tab lock · Manual lock'
      : lockMode === 'extensions'
        ? 'Access guard · Browser extensions'
        : lockMode === 'settings'
          ? 'Access guard · Extension settings'
          : matchedRule
            ? 'Site rule · Password required'
            : 'Session lock · Password required'
    : isExtensionsTab
      ? state.settings.guardExtensionsPage
        ? 'Access guard · Unlocked'
        : 'Browser page · Native'
      : matchedRule
        ? 'Rule unlocked · Re-locks on close'
        : 'Active tab · Unprotected';

  return (
    <div
      className="relative w-[340px] rounded-xl border border-[var(--latch-border)] bg-[var(--latch-surface)] text-[var(--latch-text)] shadow-2xl overflow-hidden"
      onClick={(e) => e.stopPropagation()}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-20 -right-14 w-52 h-48 rounded-full blur-2xl opacity-30"
        style={{
          background: `radial-gradient(circle, color-mix(in srgb, ${accent} 42%, transparent) 0%, transparent 72%)`,
        }}
      />

      <div className="relative z-10 flex items-center justify-between px-4 py-3 border-b border-[var(--latch-border)]">
        <div className="flex items-center gap-2.5">
          <LatchLogo size={24} />
          <span className="font-display font-bold text-sm tracking-tight">Latch</span>
        </div>
        <button
          type="button"
          onClick={handleOpenSettingsClick}
          aria-label="Open extension settings"
          className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--latch-muted)] hover:text-[var(--latch-text)] hover:bg-[var(--latch-surface-2)] transition-colors cursor-pointer"
        >
          <Settings className="w-4 h-4" />
        </button>
      </div>

      <div className={`relative z-10 p-3.5 space-y-2.5 ${shaking ? 'animate-latch-shake' : ''}`}>
        {!hasMaster ? (
          <div className="space-y-2.5">
            <div className="flex items-start gap-2.5 rounded-xl bg-[var(--latch-surface-2)] p-3">
              <div
                className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 bg-[var(--latch-surface)]"
                style={{ color: 'var(--latch-accent)' }}
              >
                <KeyRound className="w-4 h-4" />
              </div>
              <div className="min-w-0 space-y-1">
                <p className="font-display text-[13.5px] font-semibold leading-tight">
                  Complete first-time setup
                </p>
                <p className="text-[11.5px] leading-relaxed text-[var(--latch-muted)]">
                  Set your Master Password and 2 Recovery Questions to activate Latch.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                onOpenSettings('security', true);
                onClose();
              }}
              style={{
                backgroundColor: 'var(--latch-accent)',
                color: 'var(--latch-accent-fg)',
              }}
              className="w-full h-10 inline-flex items-center justify-center gap-2 rounded-xl px-4 text-xs font-semibold cursor-pointer hover:brightness-110 transition-all shadow-sm"
            >
              <span>Complete Setup</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : verifyMode === 'unlock-tab' ? (
          <form onSubmit={handleUnlockTabSubmit} className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <p className="font-display text-[13px] font-semibold truncate">
                {hideDomainInPopup ? 'Unlock Protected Tab' : `Unlock ${activeTab.domain}`}
              </p>
              <span className="text-[11px] font-medium text-[var(--latch-muted)] shrink-0">
                {usesCustomPass ? 'Custom or Master' : 'Master Password'}
              </span>
            </div>
            <div
              className={`flex items-center gap-1 pl-3 pr-1 py-0.5 rounded-xl border bg-[var(--latch-surface-2)] focus-within:bg-[var(--latch-surface)] transition-all duration-300 ${
                gateErrorGlow
                  ? 'border-red-500/70 shadow-[0_0_12px_rgba(239,68,68,0.22)] focus-within:border-red-500'
                  : 'border-[var(--latch-border)] focus-within:border-[var(--latch-accent)]'
              }`}
            >
              <input
                type={showPass ? 'text' : 'password'}
                value={gatePass}
                onChange={(e) => {
                  setGatePass(e.target.value);
                  if (gateError || gateErrorGlow) clearGateErrorState();
                }}
                placeholder={gateError || 'Enter Password'}
                autoFocus
                className={`flex-1 min-w-0 bg-transparent py-1.5 text-[13px] outline-none transition-colors duration-300 ${
                  gateErrorGlow ? 'placeholder:text-red-600 dark:placeholder:text-red-300' : ''
                }`}
              />
              <button
                type="button"
                onClick={() => setShowPass((s) => !s)}
                aria-label={showPass ? 'Hide password' : 'Show password'}
                className="w-8 h-8 rounded-lg flex items-center justify-center text-[var(--latch-muted)] hover:text-[var(--latch-text)] hover:bg-[var(--latch-surface-2)] cursor-pointer transition-colors shrink-0"
              >
                {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            {lockMode !== 'tab' && (
              <div className="flex justify-center py-0.5">
                <div className="inline-flex items-center justify-center gap-2.5 select-none">
                  <span className="inline-flex items-center gap-[2px] text-xs font-medium text-[var(--latch-muted)]">
                    <span
                      onClick={() => setUnlockTimed((v) => !v)}
                      className="cursor-pointer"
                    >
                      Unlock for
                    </span>
                    <HoverTip
                      tip={`Unlocks this page for a fixed ${unlockMinutes} minutes regardless of activity, then re-locks automatically—even while you're active.`}
                    >
                      <MinutesInput
                        value={unlockMinutes}
                        onChange={(mins) => {
                          setUnlockMinutes(mins);
                          setUnlockTimed(true);
                        }}
                        ariaLabel="Unlock duration minutes"
                        themeMode="auto"
                        stealthUntilHover
                      />
                    </HoverTip>
                    <span
                      onClick={() => setUnlockTimed((v) => !v)}
                      className="cursor-pointer"
                    >
                      min
                    </span>
                  </span>
                  <HoverTip
                    tip={`Unlocks this page for a fixed ${unlockMinutes} minutes regardless of activity, then re-locks automatically—even while you're active.`}
                  >
                    <button
                      type="button"
                      role="switch"
                      aria-checked={unlockTimed}
                      aria-label={`Unlock for ${unlockMinutes} minutes`}
                      onClick={() => setUnlockTimed((v) => !v)}
                      style={
                        unlockTimed ? { backgroundColor: 'var(--latch-accent)' } : undefined
                      }
                      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors duration-200 cursor-pointer focus:outline-none ${
                        unlockTimed
                          ? 'border-transparent'
                          : 'bg-[var(--latch-surface-2)] border-[var(--latch-border)]'
                      }`}
                    >
                      <span
                        className={`pointer-events-none inline-block h-4 w-4 rounded-full bg-white shadow-sm transform transition-transform duration-200 ${
                          unlockTimed ? 'translate-x-6' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </HoverTip>
                </div>
              </div>
            )}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setVerifyMode('none');
                  clearGateErrorState();
                }}
                className="flex-1 h-9 rounded-xl bg-[var(--latch-surface-2)] text-xs font-medium cursor-pointer hover:brightness-95 transition-all"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isUnlockingTab}
                style={{
                  backgroundColor: 'var(--latch-accent)',
                  color: 'var(--latch-accent-fg)',
                }}
                className="flex-1 h-9 inline-flex items-center justify-center gap-1.5 rounded-xl text-xs font-semibold cursor-pointer hover:brightness-110 transition-all"
              >
                {isUnlockingTab ? (
                  <>
                    <LockOpen className="w-3.5 h-3.5 animate-check-pop" />
                    <span>Unlocked</span>
                  </>
                ) : (
                  <>
                    <LockOpen className="w-3.5 h-3.5" />
                    <span>Unlock</span>
                  </>
                )}
              </button>
            </div>
          </form>
        ) : (
          <>
            <div className="rounded-xl bg-[var(--latch-surface-2)] px-3.5 py-3">
              {showCircularTimer && (
                <div
                  className={`pb-3 mb-2.5 border-b border-[var(--latch-border)]/75 flex flex-col items-center text-center transition-opacity ${
                    isActiveTabLocked ? 'opacity-45 grayscale' : ''
                  }`}
                >
                  <div className="relative w-[86px] h-[86px] flex items-center justify-center">
                    <svg
                      viewBox="0 0 88 88"
                      className="w-full h-full -rotate-90"
                      aria-hidden="true"
                    >
                      <circle
                        cx="44"
                        cy="44"
                        r={ringRadius}
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="6"
                        className="text-[var(--latch-surface)]"
                      />
                      <circle
                        cx="44"
                        cy="44"
                        r={ringRadius}
                        fill="none"
                        stroke={ringColor}
                        strokeWidth="6"
                        strokeLinecap="round"
                        strokeDasharray={ringCircumference}
                        strokeDashoffset={ringDashOffset}
                        style={{ transition: 'stroke-dashoffset 0.5s ease' }}
                      />
                    </svg>
                    <div className="absolute inset-0 flex flex-col items-center justify-center tabular-nums">
                      {timerTotalMinutes && timerTotalMinutes > 0 && activeGrantOverride !== -1 ? (
                        <>
                          <span
                            className={`${
                              centerTimerText.length >= 6 ? 'text-[12.5px]' : 'text-[15px]'
                            } font-bold leading-none tracking-tight text-[var(--latch-text)]`}
                          >
                            {centerTimerText}
                          </span>
                          <span className="text-[10px] font-medium text-[var(--latch-muted)] mt-1 leading-none">
                            {isActiveTabLocked ? 'Paused' : 'left'}
                          </span>
                        </>
                      ) : (
                        <>
                          <span className="text-[13px] font-semibold leading-none text-[var(--latch-text)]">
                            Off
                          </span>
                            <span className="text-[9.5px] font-medium text-[var(--latch-muted)] mt-1 leading-none">
                              {isActiveTabLocked
                                ? 'Paused'
                                : timerMode === 'never'
                                  ? 'Session'
                                  : 'Open'}
                            </span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="mt-2 inline-flex items-center justify-center gap-1.5 max-w-full">
                    {!isActiveTabLocked && hasActiveTimer && isFixedTimer ? (
                      <Timer className="w-3.5 h-3.5 shrink-0 text-amber-500" />
                    ) : !isActiveTabLocked && hasActiveTimer ? (
                      <Clock className="w-3.5 h-3.5 shrink-0 text-emerald-500" />
                    ) : (
                      <Clock className="w-3.5 h-3.5 shrink-0 text-[var(--latch-muted)]" />
                    )}
                    <span className="text-[12px] font-semibold text-[var(--latch-text)] truncate">
                      {timerHeadline}
                    </span>
                  </div>
                  <div className="mt-0.5 text-[10.5px] text-[var(--latch-muted)] tabular-nums leading-snug">
                    {timerSubline}
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between gap-2.5">
                <div className="flex-1 min-w-0">
                  <div className="text-[13px] font-semibold tracking-tight truncate">
                    {displayLabel}
                  </div>
                  <div className="text-[11px] text-[var(--latch-muted)] truncate tabular-nums">
                    {metaLine}
                  </div>
                </div>
                <span
                  className={`inline-flex items-center gap-1 text-[11.5px] font-semibold shrink-0 tabular-nums ${
                    isActiveTabLocked ? 'text-red-500' : 'text-emerald-500'
                  }`}
                >
                  {isActiveTabLocked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                  {statusText}
                </span>
              </div>
            </div>

            {isActiveTabLocked && onUnlockTab && (
              <button
                type="button"
                onClick={() => {
                  setVerifyMode('unlock-tab');
                  setGatePass('');
                  clearGateErrorState();
                  setShowPass(false);
                  setUnlockTimed(false);
                  setUnlockMinutes(15);
                }}
                style={{
                  background: `radial-gradient(circle at 50% 50%, rgba(255,255,255,0.22) 0%, transparent 70%), linear-gradient(135deg, ${c1} 0%, ${c2} 100%)`,
                  color: getContrastText(c1),
                }}
                className="w-full h-10 flex items-center justify-center gap-2 rounded-xl px-4 text-xs font-semibold transition-all hover:brightness-110 cursor-pointer shadow-sm"
              >
                <LockOpen className="w-3.5 h-3.5" />
                <span>{lockMode === 'tab' ? 'Unlock Tab' : 'Unlock'}</span>
              </button>
            )}

            {!isActiveTabLocked && (
              <button
                type="button"
                onClick={() => {
                  onQuickLockTab(activeTab.id);
                  onClose();
                }}
                style={{
                  background: `radial-gradient(circle at 50% 50%, rgba(255,255,255,0.22) 0%, transparent 70%), linear-gradient(135deg, ${c1} 0%, ${c2} 100%)`,
                  color: getContrastText(c1),
                }}
                className="w-full h-10 flex items-center justify-center gap-2 rounded-xl px-4 text-xs font-semibold transition-all hover:brightness-110 cursor-pointer shadow-sm"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>Lock this tab only</span>
              </button>
            )}

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  onLockAll();
                  onClose();
                }}
                className="flex flex-col items-start gap-1 px-2.5 py-2.5 rounded-xl border border-[var(--latch-border)] hover:bg-[var(--latch-surface-2)] hover:border-[var(--latch-accent)]/40 transition-colors cursor-pointer text-left min-w-0"
              >
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap">
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                  <span>Lock All</span>
                </span>
                <span className="text-[10.5px] text-[var(--latch-muted)] tabular-nums truncate w-full">
                  {state.settings.panicShortcut}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onLockProfile();
                  onClose();
                }}
                className="flex flex-col items-start gap-1 px-2.5 py-2.5 rounded-xl border border-[var(--latch-border)] hover:bg-[var(--latch-surface-2)] hover:border-[var(--latch-accent)]/40 transition-colors cursor-pointer text-left min-w-0"
              >
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap">
                  <Lock className="w-3.5 h-3.5 shrink-0" />
                  <span>Lock Profile</span>
                </span>
                <span className="text-[10.5px] text-[var(--latch-muted)] truncate w-full">
                  Suspend windows
                </span>
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
};

