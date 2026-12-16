import React, { useEffect, useRef, useState } from 'react';
import {
  Clock,
  Globe,
  Lock,
  Pause,
  Play,
  Plus,
  Shield,
  ShieldAlert,
  Unlock,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { ConsoleSection, LatchState, SimTab, SiteRule } from '../types/latch';
import {
  deriveSiteColors,
  extractDomain,
  formatDisplayUrl,
  formatDurationCompact,
  resolveRuleMutePause,
  resolveRuleStealth,
} from '../utils/crypto';
import { LiquidGlassGate } from './LiquidGlassGate';
import { ToolbarPopup } from './ToolbarPopup';
import { LatchLogo, LatchToolbarIcon } from './LatchLogo';

interface ChromeSimulatorProps {
  state: LatchState;
  tabs: SimTab[];
  activeTabId: string;
  setActiveTabId: (id: string) => void;
  getTabLockStatus: (tab: SimTab) => {
    isLocked: boolean;
    mode: 'site' | 'tab' | 'extensions' | 'session';
    matchedRule: SiteRule | null;
    grantKey: string;
    expiresInMs: number | null;
    activeGrantOverride?: number | null;
    timerTotalMinutes?: number | null;
    timerMode?: 'inactivity' | 'fixed' | 'never' | null;
  };
  onSetMasterPassword: (password: string) => Promise<void>;
  onQuickLockSite: (domain: string) => void;
  onQuickLockTab: (tabId: string) => void;
  onLockAll: () => void;
  onLockProfile: () => void;
  onUnlockProfile: () => void;
  onSimulateIdleExpiry: () => void;
  onSimulateScreenLock: () => void;
  onUnlockTab: (tabId: string, grantKey: string, overrideMinutes?: number | null) => void;
  onToggleStealthHide?: (matchedRuleId: string | null, enableHide: boolean) => void;
  onResetRulePin: (ruleId: string, newPin: string) => Promise<void>;
  onResetProfilePin: (newPin: string) => Promise<void>;
  onResetExtensionsPin: (newPin: string) => Promise<void>;
  onAddCustomTab: (urlOrDomain: string) => void;
  onCloseTab?: (tabId: string) => void;
  onUnlockSettings: () => void;
  onOpenSettings: (targetSection?: ConsoleSection, focusMaster?: boolean) => void;
  onMediaPlayStateChange: (tabId: string, isPlaying: boolean) => void;
  onTabActivity?: (grantKey: string) => void;
}

export const ChromeSimulator: React.FC<ChromeSimulatorProps> = ({
  state,
  tabs,
  activeTabId,
  setActiveTabId,
  getTabLockStatus,
  onSetMasterPassword,
  onQuickLockSite,
  onQuickLockTab,
  onLockAll,
  onLockProfile,
  onUnlockProfile,
  onSimulateIdleExpiry,
  onSimulateScreenLock,
  onUnlockTab,
  onToggleStealthHide,
  onResetRulePin,
  onResetProfilePin,
  onResetExtensionsPin,
  onAddCustomTab,
  onCloseTab,
  onUnlockSettings,
  onOpenSettings,
  onMediaPlayStateChange,
  onTabActivity,
}) => {
  const [popupOpen, setPopupOpen] = useState(false);
  const [newTabInput, setNewTabInput] = useState('');
  const [showNewTabForm, setShowNewTabForm] = useState(false);
  const [mediaSeconds, setMediaSeconds] = useState(42);
  const [audioEnabled, setAudioEnabled] = useState(false);
  const [windowCloseWarning, setWindowCloseWarning] = useState(false);
  const [profileWinShaking, setProfileWinShaking] = useState(false);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const gainRef = useRef<GainNode | null>(null);

  const activeTab = tabs.find((t) => t.id === activeTabId) || tabs[0];
  const lockStatus = getTabLockStatus(activeTab);

  const globalStealth = Boolean(state.settings.stealthCloakGlobal || state.settings.stealthHideDomain);
  const resolveTabStealth = (tab: SimTab, tabLock: ReturnType<typeof getTabLockStatus>) => {
    if (tab.kind === 'extensions') {
      const m = state.settings.extensionsGuardStealthMode || 'default';
      return m === 'hide' ? true : m === 'show' ? false : globalStealth;
    }
    return resolveRuleStealth(tabLock.matchedRule, state.settings);
  };

  const mediaTab = tabs.find((t) => t.kind === 'media');
  const mediaTabLocked = mediaTab ? getTabLockStatus(mediaTab).isLocked : false;
  const mediaPlaying = Boolean(
    mediaTab?.isPlayingMedia && !mediaTabLocked && !state.profileLocked
  );

  useEffect(() => {
    if (!state.profileLocked) {
      setWindowCloseWarning(false);
      setProfileWinShaking(false);
    }
  }, [state.profileLocked]);

  const handleProfileWindowCloseAttempt = () => {
    setWindowCloseWarning(true);
    setProfileWinShaking(false);
    requestAnimationFrame(() => setProfileWinShaking(true));
  };

  useEffect(() => {
    if (!mediaPlaying || !audioEnabled) {
      if (gainRef.current && audioCtxRef.current) {
        gainRef.current.gain.setTargetAtTime(0, audioCtxRef.current.currentTime, 0.04);
      }
      return;
    }

    try {
      if (!audioCtxRef.current) {
        const Ctx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const ctx = new Ctx();
        const masterGain = ctx.createGain();
        masterGain.gain.value = 0.06;
        masterGain.connect(ctx.destination);

        [261.63, 329.63, 392.0, 493.88].forEach((freq) => {
          const osc = ctx.createOscillator();
          osc.type = 'sine';
          osc.frequency.value = freq;
          const oscGain = ctx.createGain();
          oscGain.gain.value = 0.25;
          osc.connect(oscGain);
          oscGain.connect(masterGain);
          osc.start();
        });

        audioCtxRef.current = ctx;
        gainRef.current = masterGain;
      } else {
        if (audioCtxRef.current.state === 'suspended') {
          audioCtxRef.current.resume();
        }
        if (gainRef.current) {
          gainRef.current.gain.setTargetAtTime(0.06, audioCtxRef.current.currentTime, 0.05);
        }
      }
    } catch {
      // ignore AudioContext restriction
    }
  }, [mediaPlaying, audioEnabled]);

  useEffect(() => {
    return () => {
      if (audioCtxRef.current) {
        audioCtxRef.current.close().catch(() => {});
      }
    };
  }, []);

  useEffect(() => {
    if (!mediaPlaying) return;
    const timer = window.setInterval(() => {
      setMediaSeconds((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [mediaPlaying]);

  const handleToggleMediaPlay = () => {
    if (!mediaTab) return;
    const next = !mediaTab.isPlayingMedia;
    if (next) setAudioEnabled(true);
    onMediaPlayStateChange(mediaTab.id, next);
  };

  const handleCreateTab = (e: React.FormEvent) => {
    e.preventDefault();
    const raw = newTabInput.trim();
    const cleaned = extractDomain(raw);
    if (!cleaned) return;
    onAddCustomTab(raw);
    setNewTabInput('');
    setShowNewTabForm(false);
  };

  const renderSimulatedPageContent = (tab: SimTab) => {
    if (tab.kind === 'media') {
      return (
        <div className="p-6 md:p-8 bg-[var(--latch-bg)] text-[var(--latch-text)] min-h-[450px] flex items-center justify-center">
          <div className="w-full max-w-2xl rounded-2xl overflow-hidden bg-[#18191C] text-[#F2ECE4] aspect-video flex flex-col justify-between p-6 relative border border-[#F2ECE4]/10">
            <div
              className="absolute inset-0 opacity-40 pointer-events-none"
              style={{
                background:
                  'radial-gradient(circle at 30% 35%, #ef4444 0%, transparent 55%), radial-gradient(circle at 75% 70%, #fb7185 0%, transparent 55%)',
              }}
            />
            <div className="relative z-10 flex items-center justify-between text-xs text-[#F2ECE4]/75">
              <span>youtube.com</span>
              <span className="inline-flex items-center gap-1.5">
                {mediaPlaying && audioEnabled ? (
                  <>
                    <Volume2 className="w-3.5 h-3.5 text-emerald-400" />
                    Sound On
                  </>
                ) : (
                  <>
                    <VolumeX className="w-3.5 h-3.5 text-[#9397A1]" />
                    {mediaPlaying ? 'Playing' : 'Paused'}
                  </>
                )}
              </span>
            </div>

            <div className="relative z-10 flex flex-col items-center justify-center my-auto gap-3">
              <div className="flex items-end gap-1.5 h-12">
                {[0.45, 0.85, 0.6, 1, 0.72, 0.5, 0.9, 0.65].map((h, idx) => (
                  <div
                    key={idx}
                    className={`w-1.5 rounded-full bg-[#F2ECE4]/85 transition-all duration-300 ${
                      mediaPlaying ? 'animate-pulse' : 'opacity-30'
                    }`}
                    style={{
                      height: mediaPlaying ? `${Math.round(h * 46)}px` : '8px',
                      animationDelay: `${idx * 90}ms`,
                    }}
                  />
                ))}
              </div>
              <p className="font-display text-base font-semibold">Lo-Fi Study Stream</p>
            </div>

            <div className="relative z-10 flex items-center justify-between gap-4 pt-3 border-t border-[#F2ECE4]/15">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleToggleMediaPlay}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#F2ECE4] text-[#18191C] text-xs font-semibold hover:opacity-90 transition-opacity cursor-pointer"
                >
                  {mediaPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                  <span>{mediaPlaying ? 'Pause' : 'Play'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setAudioEnabled((a) => !a)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#F2ECE4]/15 text-[#F2ECE4] text-xs font-medium hover:bg-[#F2ECE4]/25 transition-colors cursor-pointer"
                >
                  {audioEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
                  <span>{audioEnabled ? 'Mute' : 'Unmute'}</span>
                </button>
              </div>
              <span className="text-xs tabular-nums text-[#F2ECE4]/75">
                {formatDurationCompact(mediaSeconds * 1000)}
              </span>
            </div>
          </div>
        </div>
      );
    }

    if (tab.kind === 'extensions') {
      return (
        <div className="p-8 bg-[var(--latch-bg)] text-[var(--latch-text)] min-h-[450px] flex items-center justify-center">
          <div className="w-full max-w-lg rounded-2xl border border-[var(--latch-border)] bg-[var(--latch-surface)] p-6 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <LatchLogo size={40} className="shrink-0" />
              <div>
                <h4 className="font-display font-semibold text-sm">Latch</h4>
                <p className="text-xs text-[var(--latch-muted)] flex items-center gap-1.5 mt-0.5">
                  <Unlock className="w-3 h-3 text-emerald-500" />
                  Extensions page unlocked
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onLockAll}
              style={{
                backgroundColor: 'var(--latch-accent)',
                color: 'var(--latch-accent-fg)',
              }}
              className="px-4 py-2 rounded-full text-xs font-semibold cursor-pointer hover:brightness-110 transition-all"
            >
              Re-lock
            </button>
          </div>
        </div>
      );
    }

    const [c1, c2] = tab.accentColors || deriveSiteColors(tab.domain);
    return (
      <div className="p-8 bg-[var(--latch-bg)] text-[var(--latch-text)] min-h-[450px] flex items-center justify-center">
        <div className="w-full max-w-lg rounded-2xl border border-[var(--latch-border)] bg-[var(--latch-surface)] p-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <div
              className="w-10 h-10 rounded-xl flex items-center justify-center text-white font-display font-semibold text-sm shrink-0"
              style={{ background: `linear-gradient(135deg, ${c1}, ${c2})` }}
            >
              {tab.domain.charAt(0).toUpperCase()}
            </div>
            <div className="min-w-0">
              <h3 className="font-display font-semibold text-sm truncate">{tab.title}</h3>
              <p className="text-xs text-[var(--latch-muted)] truncate mt-0.5">{tab.domain}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onQuickLockSite(tab.domain)}
            style={{
              backgroundColor: 'var(--latch-accent)',
              color: 'var(--latch-accent-fg)',
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs font-semibold transition-all hover:brightness-110 cursor-pointer shrink-0"
          >
            <Lock className="w-3.5 h-3.5" />
            <span>Lock</span>
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 px-1">
        <span className="inline-flex items-center gap-2 text-xs text-[var(--latch-muted)] tabular-nums">
          <Clock className="w-3.5 h-3.5" />
          {lockStatus.activeGrantOverride === -1
            ? 'Unlocked for this session'
            : lockStatus.expiresInMs !== null
              ? `Auto-locks in ${formatDurationCompact(lockStatus.expiresInMs)}`
              : state.settings.globalIdleMinutes > 0
                ? `Auto-lock after inactivity: ${state.settings.globalIdleMinutes} min`
                : 'Auto-lock after inactivity: Never'}
        </span>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setPopupOpen(false);
              onLockProfile();
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border border-[var(--latch-border)] bg-[var(--latch-surface)] text-xs font-medium hover:bg-[var(--latch-surface-2)] transition-colors cursor-pointer whitespace-nowrap"
          >
            <Lock className="w-3.5 h-3.5" />
            <span>Lock Profile</span>
          </button>
          <button
            type="button"
            onClick={onSimulateScreenLock}
            className="px-3.5 py-1.5 rounded-full border border-[var(--latch-border)] bg-[var(--latch-surface)] text-xs font-medium hover:bg-[var(--latch-surface-2)] transition-colors cursor-pointer whitespace-nowrap"
          >
            Lock Screen
          </button>
          <button
            type="button"
            onClick={onSimulateIdleExpiry}
            className="px-3.5 py-1.5 rounded-full border border-[var(--latch-border)] bg-[var(--latch-surface)] text-xs font-medium hover:bg-[var(--latch-surface-2)] transition-colors cursor-pointer whitespace-nowrap"
          >
            Simulate Idle
          </button>
          <button
            type="button"
            onClick={onLockAll}
            style={{
              backgroundColor: 'var(--latch-accent)',
              color: 'var(--latch-accent-fg)',
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold hover:brightness-110 transition-all cursor-pointer whitespace-nowrap"
          >
            <ShieldAlert className="w-3.5 h-3.5" />
            <span>Lock All</span>
          </button>
        </div>
      </div>

      <div className="relative">
        <div
          aria-hidden={state.profileLocked}
          className={`relative rounded-2xl border border-[var(--latch-border)] bg-[var(--latch-surface)] overflow-hidden shadow-sm transition-all duration-300 ${
            state.profileLocked
              ? 'pointer-events-none select-none opacity-85 scale-[0.99]'
              : ''
          }`}
          onClick={() => popupOpen && setPopupOpen(false)}
        >
        <div className="flex items-center gap-1 px-3 pt-2.5 bg-[var(--latch-surface-2)] border-b border-[var(--latch-border)] overflow-x-auto">
          {tabs.map((tab) => {
            const tabLock = getTabLockStatus(tab);
            const isSelected = !state.profileLocked && tab.id === activeTab.id;
            const cloakTitle = tabLock.isLocked && resolveTabStealth(tab, tabLock);
            const displayTitle = cloakTitle ? 'Locked Tab' : tab.title;

            return (
              <div
                key={tab.id}
                className={`group flex items-center gap-1.5 pl-3 pr-2 py-2 rounded-t-xl text-xs font-medium max-w-[200px] shrink-0 transition-colors ${
                  isSelected
                    ? 'bg-[var(--latch-surface)] text-[var(--latch-text)]'
                    : 'text-[var(--latch-muted)] hover:text-[var(--latch-text)]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setActiveTabId(tab.id)}
                  className="flex items-center gap-2 min-w-0 cursor-pointer"
                >
                  {tabLock.isLocked ? (
                    <Lock className="w-3 h-3 shrink-0" style={{ color: 'var(--latch-accent)' }} />
                  ) : (
                    <Globe className="w-3 h-3 text-[var(--latch-muted)] shrink-0" />
                  )}
                  <span className="truncate">{displayTitle}</span>
                  {tab.kind === 'media' &&
                    tabLock.isLocked &&
                    resolveRuleMutePause(tabLock.matchedRule, state.settings) && (
                    <span className="inline-flex shrink-0" aria-label="Muted">
                      <VolumeX className="w-3 h-3 text-[var(--latch-muted)]" />
                    </span>
                  )}
                </button>
                {onCloseTab && tabs.length > 1 && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onCloseTab(tab.id);
                    }}
                    aria-label={`Close ${displayTitle} tab`}
                    className="p-0.5 rounded-md text-[var(--latch-muted)] hover:text-[var(--latch-text)] hover:bg-[var(--latch-surface-2)] opacity-70 hover:opacity-100 transition-all cursor-pointer shrink-0"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            );
          })}

          {state.profileLocked && (
            <div className="flex items-center gap-2 px-3 py-2 rounded-t-xl text-xs font-medium max-w-[210px] shrink-0 bg-[var(--latch-surface)] text-[var(--latch-text)]">
              <Lock className="w-3 h-3 shrink-0" style={{ color: 'var(--latch-accent)' }} />
              <span className="truncate">Latch — Profile Lock</span>
            </div>
          )}

          <button
            type="button"
            onClick={() => setShowNewTabForm((v) => !v)}
            aria-label="New simulated tab"
            className="p-1.5 rounded-lg text-[var(--latch-muted)] hover:text-[var(--latch-text)] shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
          </button>
        </div>

        {showNewTabForm && (
          <form
            onSubmit={handleCreateTab}
            className="flex items-center gap-2 px-4 py-2 bg-[var(--latch-surface)] border-b border-[var(--latch-border)]"
          >
            <input
              type="text"
              value={newTabInput}
              onChange={(e) => setNewTabInput(e.target.value)}
              placeholder="spotify.com or github.com/settings/tokens"
              className="flex-1 rounded-full border border-[var(--latch-border)] bg-[var(--latch-surface-2)] text-[var(--latch-text)] px-3.5 py-1.5 text-xs outline-none"
            />
            <button
              type="submit"
              style={{
                backgroundColor: 'var(--latch-accent)',
                color: 'var(--latch-accent-fg)',
              }}
              className="px-3.5 py-1.5 rounded-full text-xs font-semibold hover:brightness-110 transition-all cursor-pointer"
            >
              Open
            </button>
          </form>
        )}

        <div className="relative flex items-center gap-3 px-4 py-2.5 bg-[var(--latch-surface)] border-b border-[var(--latch-border)]">
          <div className="flex-1 flex items-center gap-2 rounded-full bg-[var(--latch-surface-2)] px-3.5 py-1.5 text-xs text-[var(--latch-muted)]">
            {state.profileLocked || lockStatus.isLocked ? (
              <Lock className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--latch-accent)' }} />
            ) : (
              <Shield className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
            )}
            <span className="truncate">
              {state.profileLocked
                ? 'latch://profile-lock'
                : lockStatus.isLocked
                  ? resolveTabStealth(activeTab, lockStatus)
                    ? 'latch://protected'
                    : `latch://locked/${formatDisplayUrl(activeTab.url) || activeTab.domain}`
                  : activeTab.url}
            </span>
          </div>

          <div className="relative">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setPopupOpen((o) => !o);
              }}
              aria-label="Open Latch extension popup"
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-full border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                popupOpen
                  ? 'border-[var(--latch-accent)] bg-[var(--latch-surface-2)] text-[var(--latch-text)]'
                  : 'border-[var(--latch-border)] bg-[var(--latch-surface-2)]/60 text-[var(--latch-text)] hover:bg-[var(--latch-surface-2)]'
              }`}
            >
              <LatchToolbarIcon
                size={20}
                accentColor={state.appearance.accentColor || 'var(--latch-accent)'}
                lockColor="var(--latch-accent-fg)"
              />
              <span>Latch</span>
            </button>

            {popupOpen && (
              <div className="absolute right-0 top-full mt-2 z-40">
                <ToolbarPopup
                  activeTab={activeTab}
                  state={state}
                  isActiveTabLocked={lockStatus.isLocked}
                  lockMode={lockStatus.mode}
                  matchedRule={lockStatus.matchedRule}
                  grantKey={lockStatus.grantKey}
                  expiresInMs={lockStatus.expiresInMs}
                  activeGrantOverride={lockStatus.activeGrantOverride}
                  timerTotalMinutes={lockStatus.timerTotalMinutes}
                  timerMode={lockStatus.timerMode}
                  onSetMasterPassword={onSetMasterPassword}
                  onQuickLockTab={onQuickLockTab}
                  onUnlockTab={onUnlockTab}
                  onLockAll={onLockAll}
                  onLockProfile={onLockProfile}
                  onUnlockSettings={onUnlockSettings}
                  onOpenSettings={onOpenSettings}
                  onClose={() => setPopupOpen(false)}
                />
              </div>
            )}
          </div>
        </div>

        <div
          className={`relative ${state.profileLocked ? 'min-h-[560px]' : 'min-h-[450px]'}`}
          onPointerMove={() => {
            if (!lockStatus.isLocked && onTabActivity) onTabActivity(lockStatus.grantKey);
          }}
          onPointerDown={() => {
            if (!lockStatus.isLocked && onTabActivity) onTabActivity(lockStatus.grantKey);
          }}
          onKeyDown={() => {
            if (!lockStatus.isLocked && onTabActivity) onTabActivity(lockStatus.grantKey);
          }}
          onWheel={() => {
            if (!lockStatus.isLocked && onTabActivity) onTabActivity(lockStatus.grantKey);
          }}
          onScroll={() => {
            if (!lockStatus.isLocked && onTabActivity) onTabActivity(lockStatus.grantKey);
          }}
        >
          {state.profileLocked ? (
            <LiquidGlassGate
              coverOnly
              targetLabel="Browser Profile"
              domain="Browser Profile"
              mode="profile"
              appearance={state.appearance}
              matchedRule={null}
              masterHash={state.auth.masterHash}
              masterSalt={state.auth.masterSalt}
              customAccentColor={state.settings.profileLockColor || null}
              onUnlockSuccess={() => {}}
            />
          ) : lockStatus.isLocked ? (
            <LiquidGlassGate
              targetLabel={activeTab.url}
              domain={activeTab.domain}
              mode={lockStatus.mode}
              appearance={state.appearance}
              matchedRule={lockStatus.matchedRule}
              masterHash={state.auth.masterHash}
              masterSalt={state.auth.masterSalt}
              customAuthType={
                lockStatus.mode === 'extensions' ? state.auth.extensionsGuardAuthType : undefined
              }
              customPinHash={
                lockStatus.mode === 'extensions' ? state.auth.extensionsGuardPinHash : undefined
              }
              customPinSalt={
                lockStatus.mode === 'extensions' ? state.auth.extensionsGuardPinSalt : undefined
              }
              customAccentColor={
                lockStatus.mode === 'extensions'
                  ? state.settings.extensionsGuardColor || null
                  : null
              }
              securityQuestions={state.auth.securityQuestions}
              stealthHideDomain={resolveTabStealth(activeTab, lockStatus)}
              onUnlockSuccess={(overrideMinutes) =>
                onUnlockTab(activeTab.id, lockStatus.grantKey, overrideMinutes)
              }
              onToggleStealthHide={(enableHide) =>
                onToggleStealthHide?.(
                  lockStatus.mode === 'extensions'
                    ? '__extensions__'
                    : lockStatus.matchedRule?.id || null,
                  enableHide
                )
              }
              onSetMasterQuick={onSetMasterPassword}
              onResetRulePin={onResetRulePin}
              onResetCustomPin={
                lockStatus.mode === 'extensions' ? onResetExtensionsPin : undefined
              }
            />
          ) : (
            renderSimulatedPageContent(activeTab)
          )}
        </div>
        </div>

        {state.profileLocked && (
          <div className="absolute inset-0 z-30 flex items-center justify-center p-4 sm:p-5">
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Latch Profile Lock Window"
              className={`w-full max-w-[440px] aspect-[4/5] max-h-full flex flex-col rounded-2xl border border-[var(--latch-border)] bg-[var(--latch-surface)] shadow-[0_28px_80px_rgba(0,0,0,0.45)] overflow-hidden ${
                profileWinShaking ? 'animate-latch-shake' : ''
              }`}
            >
              <div className="flex items-center justify-between px-3.5 py-2.5 bg-[var(--latch-surface-2)] border-b border-[var(--latch-border)] shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  <LatchLogo size={18} />
                  <span className="font-display text-xs font-semibold truncate">
                    Latch — Profile Lock
                  </span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={handleProfileWindowCloseAttempt}
                    aria-label="Close lock window"
                    className="p-1 rounded-lg text-[var(--latch-muted)] hover:text-[var(--latch-text)] hover:bg-[var(--latch-surface)] transition-colors cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {windowCloseWarning && (
                <div className="px-3.5 py-2 text-[11px] font-medium text-amber-500 bg-amber-500/10 border-b border-amber-500/20 text-center shrink-0">
                  Profile stays suspended until unlocked — closing re-opens this window.
                </div>
              )}

              <div className="flex-1 min-h-0 overflow-y-auto">
                <LiquidGlassGate
                  compact
                  targetLabel="Browser Profile"
                  domain="Browser Profile"
                  mode="profile"
                  appearance={state.appearance}
                  matchedRule={null}
                  masterHash={state.auth.masterHash}
                  masterSalt={state.auth.masterSalt}
                  customAuthType={state.auth.profileLockAuthType}
                  customPinHash={state.auth.profileLockPinHash}
                  customPinSalt={state.auth.profileLockPinSalt}
                  customAccentColor={state.settings.profileLockColor || null}
                  securityQuestions={state.auth.securityQuestions}
                  stealthHideDomain={false}
                  onUnlockSuccess={onUnlockProfile}
                  onSetMasterQuick={onSetMasterPassword}
                  onResetCustomPin={onResetProfilePin}
                />
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
