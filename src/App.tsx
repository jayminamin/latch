import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Check,
  ChevronDown,
  Download,
  Globe,
  Laptop,
  Palette,
  Shield,
} from 'lucide-react';
import { motion } from 'motion/react';
import { LatchLogo, buildAutoContrastSvgFaviconUri } from './components/LatchLogo';
import {
  AppearanceConfig,
  AuthConfig,
  ConsoleSection,
  LatchState,
  LockBackgroundPattern,
  LockScreenLayout,
  SecurityQuestionItem,
  SecuritySettings,
  SimTab,
  SiteRule,
} from './types/latch';
import { DEFAULT_LATCH_STATE, INITIAL_SIM_TABS } from './data/presets';
import {
  deriveSiteColors,
  doesRuleMatchUrl,
  extractDomain,
  generateSalt,
  getContrastText,
  getEffectiveRuleGrantKey,
  getGrantExpirationMs,
  hashSecret,
  isSetupComplete,
  isUnlockGrantValid,
  resolveAutoSiteColors,
  resolveDarkBgPalette,
  resolveEffectiveIdleMinutes,
  resolveLightBgPalette,
  resolveRuleMutePause,
  resolveRuleTabSwitch,
} from './utils/crypto';
import { ChromeSimulator } from './components/ChromeSimulator';
import { RulesPanel } from './components/RulesAndVaultsPanel';
import { AppearancePanel } from './components/AppearancePanel';
import { SecurityPanel } from './components/SecurityPanel';
import { HowItWorksPanel } from './components/HowItWorksPanel';
import { ExportPanel } from './components/ExportPanel';
import { FirstRunSetupCard } from './components/FirstRunSetupCard';
import { LiquidGlassGate } from './components/LiquidGlassGate';
import { HoverTip } from './components/HoverTip';
import { summarizePendingChanges } from './utils/pendingChanges';

const STORAGE_KEY = 'latch_studio_state_v1';
const SETTINGS_SECTIONS: ConsoleSection[] = ['rules', 'security', 'appearance', 'export'];

type LatchConfigSnapshot = Pick<LatchState, 'auth' | 'appearance' | 'rules' | 'settings'>;
const pickConfigSnapshot = (s: LatchState): LatchConfigSnapshot => ({
  auth: s.auth,
  appearance: s.appearance,
  rules: s.rules,
  settings: s.settings,
});

const DOCK_ITEMS: { id: ConsoleSection; label: string; tip: string; icon: typeof Laptop }[] = [
  { id: 'simulator', label: 'Simulator', tip: 'Test locking tabs, sites, activity & passwords live', icon: Laptop },
  { id: 'rules', label: 'Rules & Passwords', tip: 'Add locked websites and custom passwords', icon: Globe },
  { id: 'security', label: 'Security', tip: 'Inactivity defaults, access guards, password & recovery', icon: Shield },
  { id: 'appearance', label: 'Theme', tip: 'Customize theme, clock, layout, accent color & glow', icon: Palette },
  { id: 'how-it-works', label: 'Help', tip: 'Setup guide, Backup & Restore, OS lock & feature reference', icon: BookOpen },
  { id: 'export', label: 'Export', tip: 'Inspect and download the browser extension (.zip)', icon: Download },
];

function getSettingsPatternStyle(
  pattern: LockBackgroundPattern,
  isDark: boolean,
  opacityPercent: number
): React.CSSProperties | null {
  const line = isDark ? 'rgba(242, 236, 228, 0.08)' : 'rgba(24, 25, 28, 0.07)';
  const strong = isDark ? 'rgba(242, 236, 228, 0.14)' : 'rgba(24, 25, 28, 0.11)';
  const opacity = (Math.max(0, Math.min(100, opacityPercent)) / 100) * 0.72;

  switch (pattern) {
    case 'none':
    case 'grain':
      return null;
    case 'grid':
      return {
        backgroundImage: `linear-gradient(to right, ${line} 1px, transparent 1px), linear-gradient(to bottom, ${line} 1px, transparent 1px)`,
        backgroundSize: '28px 28px',
        opacity,
      };
    case 'dots':
      return {
        backgroundImage: `radial-gradient(${strong} 1.25px, transparent 1.25px)`,
        backgroundSize: '18px 18px',
        opacity,
      };
    case 'diagonal':
      return {
        backgroundImage: `repeating-linear-gradient(135deg, ${line} 0px, ${line} 1px, transparent 1px, transparent 14px)`,
        opacity,
      };
    case 'crosshatch':
      return {
        backgroundImage: `repeating-linear-gradient(45deg, ${line} 0px, ${line} 1px, transparent 1px, transparent 16px), repeating-linear-gradient(-45deg, ${line} 0px, ${line} 1px, transparent 1px, transparent 16px)`,
        opacity,
      };
    case 'rings':
      return {
        backgroundImage: `repeating-radial-gradient(circle at 50% 50%, transparent 0px, transparent 22px, ${line} 23px, transparent 24px)`,
        opacity,
      };
    case 'plus': {
      const stroke = isDark ? 'rgba(242,236,228,0.16)' : 'rgba(24,25,28,0.13)';
      const svg = encodeURIComponent(
        `<svg width="24" height="24" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path d="M12 8v8M8 12h8" stroke="${stroke}" stroke-width="1.15" stroke-linecap="round"/></svg>`
      );
      return {
        backgroundImage: `url("data:image/svg+xml,${svg}")`,
        backgroundSize: '24px 24px',
        opacity,
      };
    }
    case 'waves': {
      const stroke = isDark ? 'rgba(242,236,228,0.12)' : 'rgba(24,25,28,0.10)';
      const svg = encodeURIComponent(
        `<svg width="64" height="24" viewBox="0 0 64 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M0 12 Q 16 2 32 12 T 64 12" stroke="${stroke}" stroke-width="1.2"/></svg>`
      );
      return {
        backgroundImage: `url("data:image/svg+xml,${svg}")`,
        backgroundSize: '64px 24px',
        opacity,
      };
    }
    default:
      return null;
  }
}

export default function App() {
  const [state, setState] = useState<LatchState>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as Partial<LatchState>;
        if (parsed && parsed.appearance && parsed.settings) {
          const normalizedAuth: AuthConfig = {
            ...DEFAULT_LATCH_STATE.auth,
            ...(parsed.auth || {}),
            securityQuestions: Array.isArray(parsed.auth?.securityQuestions)
              ? parsed.auth.securityQuestions
              : [],
            profileLockAuthType:
              parsed.auth?.profileLockAuthType === 'custom-pin' ? 'custom-pin' : 'master',
            profileLockPinHash:
              typeof parsed.auth?.profileLockPinHash === 'string'
                ? parsed.auth.profileLockPinHash
                : null,
            profileLockPinSalt:
              typeof parsed.auth?.profileLockPinSalt === 'string'
                ? parsed.auth.profileLockPinSalt
                : null,
            settingsLockAuthType:
              parsed.auth?.settingsLockAuthType === 'custom-pin' ? 'custom-pin' : 'master',
            settingsLockPinHash:
              typeof parsed.auth?.settingsLockPinHash === 'string'
                ? parsed.auth.settingsLockPinHash
                : null,
            settingsLockPinSalt:
              typeof parsed.auth?.settingsLockPinSalt === 'string'
                ? parsed.auth.settingsLockPinSalt
                : null,
            extensionsGuardAuthType:
              parsed.auth?.extensionsGuardAuthType === 'custom-pin' ? 'custom-pin' : 'master',
            extensionsGuardPinHash:
              typeof parsed.auth?.extensionsGuardPinHash === 'string'
                ? parsed.auth.extensionsGuardPinHash
                : null,
            extensionsGuardPinSalt:
              typeof parsed.auth?.extensionsGuardPinSalt === 'string'
                ? parsed.auth.extensionsGuardPinSalt
                : null,
          };
          const normalizedSettings: SecuritySettings = {
            ...DEFAULT_LATCH_STATE.settings,
            ...parsed.settings,
            lockNewTabsForRules: Boolean(parsed.settings.lockNewTabsForRules),
            lockOnTabSwitch: Boolean(parsed.settings.lockOnTabSwitch),
            lockProfileOnStartup: Boolean(parsed.settings.lockProfileOnStartup),
            lockOnStartup: true,
            lockSettingsWithMaster: parsed.settings.lockSettingsWithMaster !== false,
            lockOnScreenLock: parsed.settings.lockOnScreenLock !== false,
            profileLockColor:
              typeof parsed.settings.profileLockColor === 'string' &&
              parsed.settings.profileLockColor.startsWith('#')
                ? parsed.settings.profileLockColor
                : null,
            settingsLockColor:
              typeof parsed.settings.settingsLockColor === 'string' &&
              parsed.settings.settingsLockColor.startsWith('#')
                ? parsed.settings.settingsLockColor
                : null,
            settingsLockIdleMinutes:
              typeof parsed.settings.settingsLockIdleMinutes === 'number'
                ? parsed.settings.settingsLockIdleMinutes
                : 0,
            settingsLockStealthMode:
              parsed.settings.settingsLockStealthMode === 'hide' ||
              parsed.settings.settingsLockStealthMode === 'show'
                ? parsed.settings.settingsLockStealthMode
                : 'default',
            settingsLockOnTabSwitchMode:
              parsed.settings.settingsLockOnTabSwitchMode === 'on' ||
              parsed.settings.settingsLockOnTabSwitchMode === 'off'
                ? parsed.settings.settingsLockOnTabSwitchMode
                : 'default',
            extensionsGuardColor:
              typeof parsed.settings.extensionsGuardColor === 'string' &&
              parsed.settings.extensionsGuardColor.startsWith('#')
                ? parsed.settings.extensionsGuardColor
                : null,
            extensionsGuardIdleMinutes:
              typeof parsed.settings.extensionsGuardIdleMinutes === 'number'
                ? parsed.settings.extensionsGuardIdleMinutes
                : 0,
            extensionsGuardStealthMode:
              parsed.settings.extensionsGuardStealthMode === 'hide' ||
              parsed.settings.extensionsGuardStealthMode === 'show'
                ? parsed.settings.extensionsGuardStealthMode
                : 'default',
            extensionsGuardOnTabSwitchMode:
              parsed.settings.extensionsGuardOnTabSwitchMode === 'on' ||
              parsed.settings.extensionsGuardOnTabSwitchMode === 'off'
                ? parsed.settings.extensionsGuardOnTabSwitchMode
                : 'default',
            stealthCloakGlobal: Boolean(
              parsed.settings.stealthCloakGlobal || parsed.settings.stealthHideDomain
            ),
            stealthHideDomain: Boolean(
              parsed.settings.stealthCloakGlobal || parsed.settings.stealthHideDomain
            ),
          };
          return {
            ...DEFAULT_LATCH_STATE,
            ...parsed,
            auth: normalizedAuth,
            appearance: {
              theme: parsed.appearance.theme === 'light' ? 'light' : 'dark',
              darkBgColor: resolveDarkBgPalette(parsed.appearance.darkBgColor).bg,
              lightBgColor: resolveLightBgPalette(parsed.appearance.lightBgColor).bg,
              glowIntensity:
                parsed.appearance.glowIntensity === 'soft' ? 'soft' : 'vivid',
              animateGlow: parsed.appearance.animateGlow !== false,
              accentColor:
                typeof parsed.appearance.accentColor === 'string' &&
                parsed.appearance.accentColor.startsWith('#')
                  ? parsed.appearance.accentColor
                  : '#E07A4B',
              useAccentOnly: Boolean(parsed.appearance.useAccentOnly),
              lockLayout: (
                [
                  'glass-card',
                  'editorial-split',
                  'minimal-spotlight',
                  'compact-bar',
                  'side-sheet',
                  'corner-dock',
                  'top-ribbon',
                  'inset-banner',
                ].includes(parsed.appearance.lockLayout as LockScreenLayout)
                  ? parsed.appearance.lockLayout
                  : 'compact-bar'
              ) as LockScreenLayout,
              bgPattern: (
                [
                  'none',
                  'grain',
                  'grid',
                  'dots',
                  'diagonal',
                  'crosshatch',
                  'rings',
                  'plus',
                  'waves',
                ].includes(parsed.appearance.bgPattern as LockBackgroundPattern)
                  ? parsed.appearance.bgPattern
                  : 'dots'
              ) as LockBackgroundPattern,
              bgPatternOpacity:
                typeof parsed.appearance.bgPatternOpacity === 'number' &&
                Number.isFinite(parsed.appearance.bgPatternOpacity)
                  ? Math.max(0, Math.min(100, parsed.appearance.bgPatternOpacity))
                  : 40,
              lockScale:
                typeof parsed.appearance.lockScale === 'number' &&
                Number.isFinite(parsed.appearance.lockScale)
                  ? Math.max(0.5, Math.min(2.5, parsed.appearance.lockScale))
                  : 1,
              showLockClock:
                parsed.appearance.showLockClock !== undefined
                  ? Boolean(parsed.appearance.showLockClock)
                  : true,
            },
            rules: Array.isArray(parsed.rules)
              ? parsed.rules.map((r) => ({
                  ...r,
                  useThemeColor: Boolean(r.useThemeColor),
                  stealthMode:
                    r.stealthMode === 'hide' || r.stealthMode === 'show' || r.stealthMode === 'default'
                      ? r.stealthMode
                      : r.stealthCloak
                        ? 'hide'
                        : 'default',
                  lockOnTabSwitchMode:
                    r.lockOnTabSwitchMode === 'on' || r.lockOnTabSwitchMode === 'off'
                      ? r.lockOnTabSwitchMode
                      : ('default' as const),
                  muteAndPauseMode:
                    r.muteAndPauseMode === 'on' || r.muteAndPauseMode === 'off'
                      ? r.muteAndPauseMode
                      : ('default' as const),
                  exceptions: Array.isArray(r.exceptions) ? r.exceptions : [],
                }))
              : DEFAULT_LATCH_STATE.rules,
            settings: normalizedSettings,
            profileLocked: Boolean(
              isSetupComplete(normalizedAuth) && normalizedSettings.lockProfileOnStartup
            ),
          };
        }
      }
    } catch {
      // ignore invalid stored state
    }
    return DEFAULT_LATCH_STATE;
  });

  const [section, setSection] = useState<ConsoleSection>('simulator');
  const [tabs, setTabs] = useState<SimTab[]>(INITIAL_SIM_TABS);
  const [activeTabId, setActiveTabId] = useState<string>(INITIAL_SIM_TABS[0].id);
  const [nowTick, setNowTick] = useState<number>(() => Date.now());
  const [draftConfig, setDraftConfig] = useState<LatchConfigSnapshot>(() =>
    pickConfigSnapshot(state)
  );
  const [justSaved, setJustSaved] = useState(false);
  const [discardTick, setDiscardTick] = useState(0);
  const [manualSettingsLock, setManualSettingsLock] = useState(false);
  const [focusMasterTrigger, setFocusMasterTrigger] = useState(0);
  const [focusOsLockHelpTrigger, setFocusOsLockHelpTrigger] = useState(0);
  const [preferredHelpOs, setPreferredHelpOs] = useState<'windows' | 'macos' | 'linux' | undefined>(undefined);
  const [preferredHelpBrowser, setPreferredHelpBrowser] = useState<
    'chrome' | 'edge' | 'brave' | 'vivaldi' | 'opera' | 'chromium' | undefined
  >(undefined);
  const [saveDropdownOpen, setSaveDropdownOpen] = useState(false);
  const saveDockRef = useRef<HTMLDivElement | null>(null);

  const savedSnapshot = useMemo(() => pickConfigSnapshot(state), [state]);
  const hasUnsavedConfigChanges = useMemo(
    () => JSON.stringify(savedSnapshot) !== JSON.stringify(draftConfig),
    [savedSnapshot, draftConfig]
  );
  const pendingChanges = useMemo(
    () => (hasUnsavedConfigChanges ? summarizePendingChanges(savedSnapshot, draftConfig) : []),
    [hasUnsavedConfigChanges, savedSnapshot, draftConfig]
  );

  useEffect(() => {
    if (!hasUnsavedConfigChanges) {
      setSaveDropdownOpen(false);
    }
  }, [hasUnsavedConfigChanges]);

  useEffect(() => {
    if (!saveDropdownOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (saveDockRef.current && !saveDockRef.current.contains(e.target as Node)) {
        setSaveDropdownOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSaveDropdownOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [saveDropdownOpen]);

  const setupComplete = isSetupComplete(state.auth);
  const draftSetupComplete = isSetupComplete(draftConfig.auth);
  const isSettingsSection = SETTINGS_SECTIONS.includes(section);
  const settingsGrant = state.unlockGrants['settings-console'];
  const isSettingsGrantValid = isUnlockGrantValid(
    settingsGrant,
    state.settings.settingsLockIdleMinutes ?? 0,
    state.settings.globalIdleMinutes,
    nowTick
  );
  const isSettingsLocked = Boolean(
    setupComplete &&
      isSettingsSection &&
      !isSettingsGrantValid &&
      (state.settings.lockSettingsWithMaster || manualSettingsLock)
  );

  const activeAppearance =
    !isSettingsLocked && section !== 'simulator'
      ? draftConfig.appearance
      : state.appearance;

  useEffect(() => {
    const isDark = activeAppearance.theme === 'dark';
    document.documentElement.classList.toggle('dark', isDark);
    const palette = isDark
      ? resolveDarkBgPalette(activeAppearance.darkBgColor)
      : resolveLightBgPalette(activeAppearance.lightBgColor);
    document.documentElement.style.setProperty('--latch-bg', palette.bg);
    document.documentElement.style.setProperty('--latch-surface', palette.surface);
    document.documentElement.style.setProperty('--latch-surface-2', palette.surface2);
  }, [activeAppearance.theme, activeAppearance.darkBgColor, activeAppearance.lightBgColor]);

  useEffect(() => {
    const accent = activeAppearance.accentColor || '#E07A4B';
    document.documentElement.style.setProperty('--latch-accent', accent);
    document.documentElement.style.setProperty('--latch-accent-fg', getContrastText(accent));
  }, [activeAppearance.accentColor]);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const syncFavicon = () => {
      let link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
      if (!link) {
        link = document.createElement('link');
        link.rel = 'icon';
        link.type = 'image/svg+xml';
        document.head.appendChild(link);
      }
      link.href = buildAutoContrastSvgFaviconUri(mq.matches);
    };
    syncFavicon();
    mq.addEventListener('change', syncFavicon);
    return () => mq.removeEventListener('change', syncFavicon);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // ignore quota
    }
  }, [state]);

  const prevActiveTabIdRef = useRef<string>(activeTabId);
  const tabsRef = useRef<SimTab[]>(tabs);
  const stateRef = useRef<LatchState>(state);
  tabsRef.current = tabs;
  stateRef.current = state;

  useEffect(() => {
    const prevTabId = prevActiveTabIdRef.current;
    prevActiveTabIdRef.current = activeTabId;
    if (!prevTabId || prevTabId === activeTabId) return;

    const currentTabs = tabsRef.current;
    const prevTab = currentTabs.find((t) => t.id === prevTabId);
    const curTab = currentTabs.find((t) => t.id === activeTabId);
    const s = stateRef.current;
    if (!prevTab || !isSetupComplete(s.auth) || s.profileLocked) return;

    if (prevTab.kind === 'extensions') {
      if (
        s.settings.guardExtensionsPage &&
        s.unlockGrants['extensions-guard'] &&
        resolveRuleTabSwitch(s.settings.extensionsGuardOnTabSwitchMode, s.settings)
      ) {
        setState((prev) => {
          if (!prev.unlockGrants['extensions-guard']) return prev;
          const nextGrants = { ...prev.unlockGrants };
          delete nextGrants['extensions-guard'];
          return { ...prev, unlockGrants: nextGrants };
        });
      }
      return;
    }

    const prevRule = s.rules.find((r) => r.enabled && doesRuleMatchUrl(prevTab.url, r));
    if (!prevTab.isManuallyLocked && prevRule && resolveRuleTabSwitch(prevRule, s.settings)) {
      const prevKey = getEffectiveRuleGrantKey(
        prevRule.id,
        prevTab.id,
        s.settings.lockNewTabsForRules
      );
      if (s.unlockGrants[prevKey]) {
        const sameSharedRuleOnNext =
          !s.settings.lockNewTabsForRules &&
          curTab &&
          !curTab.isManuallyLocked &&
          doesRuleMatchUrl(curTab.url, prevRule);
        if (!sameSharedRuleOnNext) {
          setState((prev) => {
            if (!prev.unlockGrants[prevKey]) return prev;
            const nextGrants = { ...prev.unlockGrants };
            delete nextGrants[prevKey];
            return { ...prev, unlockGrants: nextGrants };
          });
        }
      }
    }
  }, [activeTabId]);

  const prevSectionRef = useRef<ConsoleSection>(section);
  useEffect(() => {
    const prevSec = prevSectionRef.current;
    prevSectionRef.current = section;
    if (prevSec === section) return;
    const leftSettings =
      SETTINGS_SECTIONS.includes(prevSec) && !SETTINGS_SECTIONS.includes(section);
    if (!leftSettings) return;
    const s = stateRef.current;
    if (
      isSetupComplete(s.auth) &&
      !s.profileLocked &&
      s.settings.lockSettingsWithMaster &&
      s.unlockGrants['settings-console'] &&
      resolveRuleTabSwitch(s.settings.settingsLockOnTabSwitchMode, s.settings)
    ) {
      setState((prev) => {
        if (!prev.unlockGrants['settings-console']) return prev;
        const nextGrants = { ...prev.unlockGrants };
        delete nextGrants['settings-console'];
        return { ...prev, unlockGrants: nextGrants };
      });
    }
  }, [section]);

  useEffect(() => {
    const id = window.setInterval(() => {
      const now = Date.now();
      setNowTick(now);
      setState((prev) => {
        let changed = false;
        const nextGrants = { ...prev.unlockGrants };

        const lockNewTabs = Boolean(prev.settings.lockNewTabsForRules);
        const activeMediaGrants = new Set<string>();
        tabs.forEach((t) => {
          if (t.kind === 'media' && t.isPlayingMedia && !t.isManuallyLocked && !prev.sessionLocked) {
            const matchedRule = prev.rules.find((r) => r.enabled && doesRuleMatchUrl(t.url, r));
            if (matchedRule) {
              activeMediaGrants.add(getEffectiveRuleGrantKey(matchedRule.id, t.id, lockNewTabs));
            } else {
              activeMediaGrants.add('session-global');
            }
          }
        });

        for (const [key, grant] of Object.entries(nextGrants)) {
          const ruleId = key.includes('::tab:') ? key.split('::tab:')[0] : key;
          const matchedRule = prev.rules.find((r) => r.id === ruleId);
          const ruleIdleOverride =
            key === 'settings-console'
              ? prev.settings.settingsLockIdleMinutes ?? 0
              : key === 'extensions-guard'
                ? prev.settings.extensionsGuardIdleMinutes ?? 0
                : matchedRule?.inactivityMinutes;
          const isFixedOverride =
            typeof grant.overrideMinutes === 'number' && grant.overrideMinutes > 0;

          if (
            isUnlockGrantValid(
              grant,
              ruleIdleOverride,
              prev.settings.globalIdleMinutes,
              now
            )
          ) {
            if (activeMediaGrants.has(key) && !isFixedOverride && now - grant.lastActivityAt >= 1000) {
              nextGrants[key] = { ...grant, lastActivityAt: now };
              changed = true;
            }
          } else {
            delete nextGrants[key];
            changed = true;
          }
        }

        return changed ? { ...prev, unlockGrants: nextGrants } : prev;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [tabs]);

  const handleLockAll = useCallback(() => {
    if (!isSetupComplete(state.auth)) {
      setSection('security');
      return;
    }
    setState((prev) => ({
      ...prev,
      unlockGrants: {},
      sessionLocked: false,
    }));
    setTabs((prevTabs) =>
      prevTabs.map((t) =>
        t.kind === 'extensions'
          ? t
          : { ...t, isManuallyLocked: true, isPlayingMedia: false }
      )
    );
  }, [state.auth]);

  const handleLockProfile = useCallback(() => {
    if (!isSetupComplete(state.auth)) {
      setSection('security');
      setFocusMasterTrigger((n) => n + 1);
      return;
    }
    setState((prev) => ({
      ...prev,
      profileLocked: true,
    }));
    setTabs((prevTabs) =>
      prevTabs.map((t) =>
        t.isPlayingMedia ? { ...t, isPlayingMedia: false, isMutedByLatch: true } : t
      )
    );
  }, [state.auth]);

  const handleUnlockProfile = useCallback(() => {
    setState((prev) => ({
      ...prev,
      profileLocked: false,
    }));
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey && e.shiftKey && e.key.toLowerCase() === 'l') {
        e.preventDefault();
        handleLockAll();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleLockAll]);

  const getTabLockStatus = useCallback(
    (tab: SimTab): {
      isLocked: boolean;
      mode: 'site' | 'tab' | 'extensions' | 'session';
      matchedRule: SiteRule | null;
      grantKey: string;
      expiresInMs: number | null;
      activeGrantOverride?: number | null;
      timerTotalMinutes: number | null;
      timerMode: 'inactivity' | 'fixed' | 'never' | null;
    } => {
      if (!isSetupComplete(state.auth)) {
        return {
          isLocked: false,
          mode: 'site',
          matchedRule: null,
          grantKey: 'setup-pending',
          expiresInMs: null,
          activeGrantOverride: null,
          timerTotalMinutes: null,
          timerMode: null,
        };
      }

      if (tab.isManuallyLocked) {
        const matchedManualRule =
          tab.kind === 'extensions'
            ? null
            : state.rules.find((r) => r.enabled && doesRuleMatchUrl(tab.url, r)) || null;
        const cfgTabMins = matchedManualRule
          ? resolveEffectiveIdleMinutes(
              matchedManualRule.inactivityMinutes,
              state.settings.globalIdleMinutes
            )
          : state.settings.globalIdleMinutes > 0
            ? state.settings.globalIdleMinutes
            : 0;
        return {
          isLocked: true,
          mode: 'tab',
          matchedRule: matchedManualRule,
          grantKey: matchedManualRule
            ? getEffectiveRuleGrantKey(
                matchedManualRule.id,
                tab.id,
                state.settings.lockNewTabsForRules
              )
            : `tab:${tab.id}`,
          expiresInMs: null,
          activeGrantOverride: null,
          timerTotalMinutes: cfgTabMins > 0 ? cfgTabMins : null,
          timerMode: cfgTabMins > 0 ? 'inactivity' : 'never',
        };
      }

      if (tab.kind === 'extensions') {
        if (state.settings.guardExtensionsPage && state.auth.masterHash) {
          const grant = state.unlockGrants['extensions-guard'];
          const extIdle = state.settings.extensionsGuardIdleMinutes ?? 0;
          const idleLimit = state.settings.globalIdleMinutes;
          const valid = isUnlockGrantValid(grant, extIdle, idleLimit, nowTick);
          if (!valid || !grant) {
            const cfgExtMins = resolveEffectiveIdleMinutes(extIdle, idleLimit);
            return {
              isLocked: true,
              mode: 'extensions',
              matchedRule: null,
              grantKey: 'extensions-guard',
              expiresInMs: null,
              activeGrantOverride: null,
              timerTotalMinutes: cfgExtMins > 0 ? cfgExtMins : null,
              timerMode: cfgExtMins > 0 ? 'inactivity' : 'never',
            };
          }
          const expMs = getGrantExpirationMs(grant, extIdle, idleLimit);
          const expiresInMs = expMs !== null ? Math.max(0, expMs - nowTick) : null;
          const isFixed = typeof grant.overrideMinutes === 'number' && grant.overrideMinutes > 0;
          const totalMins = isFixed
            ? grant.overrideMinutes!
            : grant.overrideMinutes === -1
              ? null
              : resolveEffectiveIdleMinutes(extIdle, idleLimit) || null;
          const tMode: 'inactivity' | 'fixed' | 'never' = isFixed
            ? 'fixed'
            : totalMins && totalMins > 0
              ? 'inactivity'
              : 'never';
          return {
            isLocked: false,
            mode: 'extensions',
            matchedRule: null,
            grantKey: 'extensions-guard',
            expiresInMs,
            activeGrantOverride: grant.overrideMinutes ?? null,
            timerTotalMinutes: totalMins,
            timerMode: tMode,
          };
        }
        return {
          isLocked: false,
          mode: 'extensions',
          matchedRule: null,
          grantKey: 'extensions-guard',
          expiresInMs: null,
          activeGrantOverride: null,
          timerTotalMinutes: null,
          timerMode: null,
        };
      }

      const matchedRule =
        state.rules.find((r) => r.enabled && doesRuleMatchUrl(tab.url, r)) || null;

      const needsLock = Boolean(
        state.sessionLocked || (matchedRule && matchedRule.enabled)
      );

      if (!needsLock) {
        return {
          isLocked: false,
          mode: 'site',
          matchedRule,
          grantKey: matchedRule ? matchedRule.id : 'session-global',
          expiresInMs: null,
          activeGrantOverride: null,
          timerTotalMinutes: null,
          timerMode: null,
        };
      }

      const grantKey = matchedRule
        ? getEffectiveRuleGrantKey(
            matchedRule.id,
            tab.id,
            state.settings.lockNewTabsForRules
          )
        : 'session-global';
      const grant = state.unlockGrants[grantKey];

      const isGrantActive = isUnlockGrantValid(
        grant,
        matchedRule?.inactivityMinutes,
        state.settings.globalIdleMinutes,
        nowTick
      );

      if (isGrantActive && grant) {
        const expMs = getGrantExpirationMs(
          grant,
          matchedRule?.inactivityMinutes,
          state.settings.globalIdleMinutes
        );
        const expiresInMs = expMs !== null ? Math.max(0, expMs - nowTick) : null;
        const isFixed = typeof grant.overrideMinutes === 'number' && grant.overrideMinutes > 0;
        const totalMins = isFixed
          ? grant.overrideMinutes!
          : grant.overrideMinutes === -1
            ? null
            : resolveEffectiveIdleMinutes(
                matchedRule?.inactivityMinutes,
                state.settings.globalIdleMinutes
              ) || null;
        const tMode: 'inactivity' | 'fixed' | 'never' = isFixed
          ? 'fixed'
          : totalMins && totalMins > 0
            ? 'inactivity'
            : 'never';

        return {
          isLocked: false,
          mode: state.sessionLocked ? 'session' : 'site',
          matchedRule,
          grantKey,
          expiresInMs,
          activeGrantOverride: grant.overrideMinutes ?? null,
          timerTotalMinutes: totalMins,
          timerMode: tMode,
        };
      }

      const cfgIdleMins = resolveEffectiveIdleMinutes(
        matchedRule?.inactivityMinutes,
        state.settings.globalIdleMinutes
      );
      return {
        isLocked: true,
        mode: state.sessionLocked && !matchedRule ? 'session' : 'site',
        matchedRule,
        grantKey,
        expiresInMs: null,
        activeGrantOverride: null,
        timerTotalMinutes: cfgIdleMins > 0 ? cfgIdleMins : null,
        timerMode: cfgIdleMins > 0 ? 'inactivity' : 'never',
      };
    },
    [state, nowTick]
  );

  useEffect(() => {
    setTabs((prevTabs) => {
      let changed = false;
      const next = prevTabs.map((t) => {
        if (!t.isPlayingMedia) return t;
        const lockInfo = getTabLockStatus(t);
        const shouldMuteAndPause =
          state.profileLocked ||
          (lockInfo.isLocked && resolveRuleMutePause(lockInfo.matchedRule, state.settings));
        if (shouldMuteAndPause) {
          changed = true;
          return { ...t, isPlayingMedia: false, isMutedByLatch: true };
        }
        return t;
      });
      return changed ? next : prevTabs;
    });
  }, [
    state.rules,
    state.unlockGrants,
    state.sessionLocked,
    state.profileLocked,
    state.settings,
    getTabLockStatus,
  ]);

  const handleSetMasterPassword = async (password: string) => {
    const salt = generateSalt();
    const hash = await hashSecret(password, salt);
    setState((prev) => ({
      ...prev,
      auth: { ...prev.auth, masterHash: hash, masterSalt: salt },
    }));
    setDraftConfig((prev) => ({
      ...prev,
      auth: { ...prev.auth, masterHash: hash, masterSalt: salt },
    }));
  };

  const handleCompleteFirstRunSetup = async (
    password: string,
    questions: SecurityQuestionItem[]
  ) => {
    const salt = generateSalt();
    const hash = await hashSecret(password, salt);
    const now = Date.now();
    const applyAuth = (prevAuth: AuthConfig): AuthConfig => ({
      ...prevAuth,
      masterHash: hash,
      masterSalt: salt,
      securityQuestions: questions,
    });
    setState((prev) => ({
      ...prev,
      auth: applyAuth(prev.auth),
      unlockGrants: {
        ...prev.unlockGrants,
        'settings-console': {
          key: 'settings-console',
          grantedAt: now,
          lastActivityAt: now,
        },
      },
    }));
    setDraftConfig((prev) => ({
      ...prev,
      auth: applyAuth(prev.auth),
    }));
    setSection('rules');
  };

  const handleDraftSetMasterPassword = async (password: string) => {
    const salt = generateSalt();
    const hash = await hashSecret(password, salt);
    setDraftConfig((prev) => ({
      ...prev,
      auth: { ...prev.auth, masterHash: hash, masterSalt: salt },
    }));
  };

  const handleSaveConfigChanges = () => {
    if (!hasUnsavedConfigChanges) return;
    setSaveDropdownOpen(false);
    const now = Date.now();
    setState((prev) => {
      const nextGrants = { ...prev.unlockGrants };
      if (draftConfig.settings.lockSettingsWithMaster && !prev.settings.lockSettingsWithMaster) {
        nextGrants['settings-console'] = {
          key: 'settings-console',
          grantedAt: now,
          lastActivityAt: now,
        };
      }
      return {
        ...prev,
        unlockGrants: nextGrants,
        auth: draftConfig.auth,
        appearance: draftConfig.appearance,
        rules: draftConfig.rules,
        settings: draftConfig.settings,
      };
    });
    setJustSaved(true);
    window.setTimeout(() => setJustSaved(false), 1200);
  };

  const handleDiscardConfigChanges = () => {
    setSaveDropdownOpen(false);
    setDraftConfig(pickConfigSnapshot(state));
    setDiscardTick((n) => n + 1);
  };

  const handleResetRulePin = async (ruleId: string, newPin: string) => {
    const salt = generateSalt();
    const hash = await hashSecret(newPin, salt);
    setState((prev) => ({
      ...prev,
      rules: prev.rules.map((r) =>
        r.id === ruleId
          ? { ...r, authType: 'custom-pin', pinHash: hash, pinSalt: salt }
          : r
      ),
    }));
    setDraftConfig((prev) => ({
      ...prev,
      rules: prev.rules.map((r) =>
        r.id === ruleId
          ? { ...r, authType: 'custom-pin', pinHash: hash, pinSalt: salt }
          : r
      ),
    }));
  };

  const handleResetProfilePin = async (newPin: string) => {
    const salt = generateSalt();
    const hash = await hashSecret(newPin, salt);
    setState((prev) => ({
      ...prev,
      auth: {
        ...prev.auth,
        profileLockAuthType: 'custom-pin',
        profileLockPinHash: hash,
        profileLockPinSalt: salt,
      },
    }));
    setDraftConfig((prev) => ({
      ...prev,
      auth: {
        ...prev.auth,
        profileLockAuthType: 'custom-pin',
        profileLockPinHash: hash,
        profileLockPinSalt: salt,
      },
    }));
  };

  const handleResetSettingsPin = async (newPin: string) => {
    const salt = generateSalt();
    const hash = await hashSecret(newPin, salt);
    setState((prev) => ({
      ...prev,
      auth: {
        ...prev.auth,
        settingsLockAuthType: 'custom-pin',
        settingsLockPinHash: hash,
        settingsLockPinSalt: salt,
      },
    }));
    setDraftConfig((prev) => ({
      ...prev,
      auth: {
        ...prev.auth,
        settingsLockAuthType: 'custom-pin',
        settingsLockPinHash: hash,
        settingsLockPinSalt: salt,
      },
    }));
  };

  const handleResetExtensionsPin = async (newPin: string) => {
    const salt = generateSalt();
    const hash = await hashSecret(newPin, salt);
    setState((prev) => ({
      ...prev,
      auth: {
        ...prev.auth,
        extensionsGuardAuthType: 'custom-pin',
        extensionsGuardPinHash: hash,
        extensionsGuardPinSalt: salt,
      },
    }));
    setDraftConfig((prev) => ({
      ...prev,
      auth: {
        ...prev.auth,
        extensionsGuardAuthType: 'custom-pin',
        extensionsGuardPinHash: hash,
        extensionsGuardPinSalt: salt,
      },
    }));
  };

  const handleQuickLockSite = async (domain: string) => {
    if (!setupComplete) {
      setSection('security');
      return;
    }
    const cleaned = extractDomain(domain);
    if (!cleaned) return;
    const newId = `rule-${Date.now()}`;
    const createdAt = Date.now();
    const resolvedColors = await resolveAutoSiteColors(cleaned);
    const buildNextRules = (rules: SiteRule[], stealthGlobal: boolean) => {
      const existing = rules.find((r) => doesRuleMatchUrl(cleaned, r));
      if (existing) {
        return {
          existingId: existing.id,
          nextRules: rules.map((r) =>
            r.id === existing.id ? { ...r, enabled: true } : r
          ),
        };
      }
      const newRule: SiteRule = {
        id: newId,
        pattern: cleaned,
        label: cleaned,
        enabled: true,
        authType: 'master',
        pinHash: null,
        pinSalt: null,
        inactivityMinutes: 0,
        exceptions: [],
        accentColors: resolvedColors,
        stealthCloak: stealthGlobal,
        stealthMode: 'default',
        lockOnTabSwitchMode: 'default',
        muteAndPauseMode: 'default',
        createdAt,
      };
      return { existingId: null, nextRules: [newRule, ...rules] };
    };

    setState((prev) => {
      const nextGrants = { ...prev.unlockGrants };
      const { existingId, nextRules } = buildNextRules(
        prev.rules,
        Boolean(prev.settings.stealthCloakGlobal || prev.settings.stealthHideDomain)
      );
      if (existingId) {
        delete nextGrants[existingId];
        for (const k of Object.keys(nextGrants)) {
          if (k.startsWith(`${existingId}::tab:`)) delete nextGrants[k];
        }
      }
      return {
        ...prev,
        rules: nextRules,
        unlockGrants: nextGrants,
      };
    });
    setDraftConfig((prev) => ({
      ...prev,
      rules: buildNextRules(
        prev.rules,
        Boolean(prev.settings.stealthCloakGlobal || prev.settings.stealthHideDomain)
      ).nextRules,
    }));
  };

  const handleQuickLockTab = (tabId: string) => {
    if (!setupComplete) {
      setSection('security');
      return;
    }
    setTabs((prev) =>
      prev.map((t) =>
        t.id === tabId ? { ...t, isManuallyLocked: true, isPlayingMedia: false } : t
      )
    );
  };

  const handleUnlockTab = (tabId: string, grantKey: string, overrideMinutes?: number | null) => {
    setTabs((prev) =>
      prev.map((t) =>
        t.id === tabId ? { ...t, isManuallyLocked: false, isMutedByLatch: false } : t
      )
    );
    if (grantKey.startsWith('tab:')) {
      return;
    }

    const now = Date.now();
    setState((prev) => ({
      ...prev,
      sessionLocked: false,
      unlockGrants: {
        ...prev.unlockGrants,
        [grantKey]: {
          key: grantKey,
          grantedAt: now,
          lastActivityAt: now,
          overrideMinutes: overrideMinutes !== undefined ? overrideMinutes : null,
        },
      },
    }));
  };

  const handleToggleStealthHide = (targetKey: string | null, enableHide: boolean) => {
    const applyPatch = <T extends LatchConfigSnapshot>(prev: T): T => {
      if (targetKey === '__extensions__') {
        return {
          ...prev,
          settings: {
            ...prev.settings,
            extensionsGuardStealthMode: enableHide ? 'hide' : 'show',
          },
        };
      }
      if (targetKey === '__settings__') {
        return {
          ...prev,
          settings: {
            ...prev.settings,
            settingsLockStealthMode: enableHide ? 'hide' : 'show',
          },
        };
      }
      if (targetKey) {
        return {
          ...prev,
          rules: prev.rules.map((r) =>
            r.id === targetKey
              ? { ...r, stealthCloak: enableHide, stealthMode: enableHide ? 'hide' : 'show' }
              : r
          ),
          settings: enableHide
            ? prev.settings
            : {
                ...prev.settings,
                stealthCloakGlobal: false,
                stealthHideDomain: false,
              },
        };
      }
      return {
        ...prev,
        settings: {
          ...prev.settings,
          stealthCloakGlobal: enableHide,
          stealthHideDomain: enableHide,
        },
      };
    };

    setState((prev) => applyPatch(prev));
    setDraftConfig((prev) => applyPatch(prev));
  };

  const handleImportBackupConfig = (
    raw: unknown
  ): { ok: boolean; message: string } => {
    try {
      if (!raw || typeof raw !== 'object') {
        return { ok: false, message: 'Invalid Latch backup file.' };
      }
      const top = raw as Record<string, unknown>;
      const candidate =
        top.config && typeof top.config === 'object'
          ? (top.config as Record<string, unknown>)
          : top;
      if (
        !candidate.auth ||
        typeof candidate.auth !== 'object' ||
        !candidate.settings ||
        typeof candidate.settings !== 'object' ||
        !Array.isArray(candidate.rules)
      ) {
        return { ok: false, message: 'Backup file is missing required Latch fields.' };
      }

      const rawAuth = candidate.auth as Partial<AuthConfig>;
      const rawApp = (candidate.appearance || {}) as Partial<AppearanceConfig>;
      const rawSettings = candidate.settings as Partial<SecuritySettings>;

      const validLayouts: LockScreenLayout[] = [
        'glass-card',
        'editorial-split',
        'minimal-spotlight',
        'compact-bar',
        'side-sheet',
        'corner-dock',
        'top-ribbon',
        'inset-banner',
      ];
      const validPatterns: LockBackgroundPattern[] = [
        'none',
        'grain',
        'grid',
        'dots',
        'diagonal',
        'crosshatch',
        'rings',
        'plus',
        'waves',
      ];

      const discreet = Boolean(
        rawSettings.stealthCloakGlobal || rawSettings.stealthHideDomain
      );

      const normalized: LatchConfigSnapshot = {
        auth: {
          masterHash: typeof rawAuth.masterHash === 'string' ? rawAuth.masterHash : null,
          masterSalt: typeof rawAuth.masterSalt === 'string' ? rawAuth.masterSalt : null,
          profileLockAuthType:
            rawAuth.profileLockAuthType === 'custom-pin' ? 'custom-pin' : 'master',
          profileLockPinHash:
            typeof rawAuth.profileLockPinHash === 'string' ? rawAuth.profileLockPinHash : null,
          profileLockPinSalt:
            typeof rawAuth.profileLockPinSalt === 'string' ? rawAuth.profileLockPinSalt : null,
          settingsLockAuthType:
            rawAuth.settingsLockAuthType === 'custom-pin' ? 'custom-pin' : 'master',
          settingsLockPinHash:
            typeof rawAuth.settingsLockPinHash === 'string' ? rawAuth.settingsLockPinHash : null,
          settingsLockPinSalt:
            typeof rawAuth.settingsLockPinSalt === 'string' ? rawAuth.settingsLockPinSalt : null,
          extensionsGuardAuthType:
            rawAuth.extensionsGuardAuthType === 'custom-pin' ? 'custom-pin' : 'master',
          extensionsGuardPinHash:
            typeof rawAuth.extensionsGuardPinHash === 'string' ? rawAuth.extensionsGuardPinHash : null,
          extensionsGuardPinSalt:
            typeof rawAuth.extensionsGuardPinSalt === 'string' ? rawAuth.extensionsGuardPinSalt : null,
          securityQuestions: Array.isArray(rawAuth.securityQuestions)
            ? rawAuth.securityQuestions.filter(
                (q) =>
                  q &&
                  typeof q.question === 'string' &&
                  typeof q.answerHash === 'string' &&
                  typeof q.answerSalt === 'string'
              )
            : [],
        },
        appearance: {
          theme: rawApp.theme === 'light' ? 'light' : 'dark',
          darkBgColor: resolveDarkBgPalette(rawApp.darkBgColor).bg,
          lightBgColor: resolveLightBgPalette(rawApp.lightBgColor).bg,
          glowIntensity: rawApp.glowIntensity === 'soft' ? 'soft' : 'vivid',
          animateGlow: rawApp.animateGlow !== false,
          accentColor:
            typeof rawApp.accentColor === 'string' && rawApp.accentColor.startsWith('#')
              ? rawApp.accentColor
              : '#E07A4B',
          useAccentOnly: Boolean(rawApp.useAccentOnly),
          lockLayout: validLayouts.includes(rawApp.lockLayout as LockScreenLayout)
            ? (rawApp.lockLayout as LockScreenLayout)
            : 'compact-bar',
          bgPattern: validPatterns.includes(rawApp.bgPattern as LockBackgroundPattern)
            ? (rawApp.bgPattern as LockBackgroundPattern)
            : 'dots',
          bgPatternOpacity:
            typeof rawApp.bgPatternOpacity === 'number' &&
            Number.isFinite(rawApp.bgPatternOpacity)
              ? Math.max(0, Math.min(100, rawApp.bgPatternOpacity))
              : 40,
          lockScale:
            typeof rawApp.lockScale === 'number' && Number.isFinite(rawApp.lockScale)
              ? Math.max(0.5, Math.min(2.5, rawApp.lockScale))
              : 1,
          showLockClock:
            rawApp.showLockClock !== undefined ? Boolean(rawApp.showLockClock) : true,
        },
        rules: candidate.rules
          .filter(
            (r): r is SiteRule =>
              Boolean(
                r &&
                  typeof r === 'object' &&
                  typeof (r as SiteRule).id === 'string' &&
                  typeof (r as SiteRule).pattern === 'string'
              )
          )
          .map((r) => ({
            ...r,
            enabled: Boolean(r.enabled),
            useThemeColor: Boolean(r.useThemeColor),
            authType: r.authType === 'custom-pin' ? 'custom-pin' : 'master',
            pinHash: typeof r.pinHash === 'string' ? r.pinHash : null,
            pinSalt: typeof r.pinSalt === 'string' ? r.pinSalt : null,
            inactivityMinutes:
              typeof r.inactivityMinutes === 'number' ? r.inactivityMinutes : 0,
            exceptions: Array.isArray(r.exceptions) ? r.exceptions : [],
            stealthCloak: Boolean(r.stealthCloak),
            stealthMode:
              r.stealthMode === 'hide' || r.stealthMode === 'show' || r.stealthMode === 'default'
                ? r.stealthMode
                : r.stealthCloak
                  ? 'hide'
                  : 'default',
            lockOnTabSwitchMode:
              r.lockOnTabSwitchMode === 'on' || r.lockOnTabSwitchMode === 'off'
                ? r.lockOnTabSwitchMode
                : ('default' as const),
            muteAndPauseMode:
              r.muteAndPauseMode === 'on' || r.muteAndPauseMode === 'off'
                ? r.muteAndPauseMode
                : ('default' as const),
          })),
        settings: {
          ...DEFAULT_LATCH_STATE.settings,
          ...rawSettings,
          globalIdleMinutes:
            typeof rawSettings.globalIdleMinutes === 'number'
              ? rawSettings.globalIdleMinutes
              : DEFAULT_LATCH_STATE.settings.globalIdleMinutes,
          lockNewTabsForRules: Boolean(rawSettings.lockNewTabsForRules),
          lockOnTabSwitch: Boolean(rawSettings.lockOnTabSwitch),
          lockProfileOnStartup: Boolean(rawSettings.lockProfileOnStartup),
          lockOnStartup: true,
          lockOnScreenLock: rawSettings.lockOnScreenLock !== false,
          lockSettingsWithMaster: rawSettings.lockSettingsWithMaster !== false,
          guardExtensionsPage: Boolean(rawSettings.guardExtensionsPage),
          profileLockColor:
            typeof rawSettings.profileLockColor === 'string' &&
            rawSettings.profileLockColor.startsWith('#')
              ? rawSettings.profileLockColor
              : null,
          settingsLockColor:
            typeof rawSettings.settingsLockColor === 'string' &&
            rawSettings.settingsLockColor.startsWith('#')
              ? rawSettings.settingsLockColor
              : null,
          settingsLockIdleMinutes:
            typeof rawSettings.settingsLockIdleMinutes === 'number'
              ? rawSettings.settingsLockIdleMinutes
              : 0,
          settingsLockStealthMode:
            rawSettings.settingsLockStealthMode === 'hide' ||
            rawSettings.settingsLockStealthMode === 'show'
              ? rawSettings.settingsLockStealthMode
              : 'default',
          settingsLockOnTabSwitchMode:
            rawSettings.settingsLockOnTabSwitchMode === 'on' ||
            rawSettings.settingsLockOnTabSwitchMode === 'off'
              ? rawSettings.settingsLockOnTabSwitchMode
              : 'default',
          extensionsGuardColor:
            typeof rawSettings.extensionsGuardColor === 'string' &&
            rawSettings.extensionsGuardColor.startsWith('#')
              ? rawSettings.extensionsGuardColor
              : null,
          extensionsGuardIdleMinutes:
            typeof rawSettings.extensionsGuardIdleMinutes === 'number'
              ? rawSettings.extensionsGuardIdleMinutes
              : 0,
          extensionsGuardStealthMode:
            rawSettings.extensionsGuardStealthMode === 'hide' ||
            rawSettings.extensionsGuardStealthMode === 'show'
              ? rawSettings.extensionsGuardStealthMode
              : 'default',
          extensionsGuardOnTabSwitchMode:
            rawSettings.extensionsGuardOnTabSwitchMode === 'on' ||
            rawSettings.extensionsGuardOnTabSwitchMode === 'off'
              ? rawSettings.extensionsGuardOnTabSwitchMode
              : 'default',
          muteAndPauseOnLock: Boolean(rawSettings.muteAndPauseOnLock),
          stealthCloakGlobal: discreet,
          stealthHideDomain: discreet,
        },
      };

      setState((prev) => ({
        ...prev,
        ...normalized,
      }));
      setDraftConfig(normalized);
      return { ok: true, message: 'Backup restored.' };
    } catch {
      return { ok: false, message: 'Could not read Latch backup file.' };
    }
  };

  const handleUnlockSettings = (overrideMinutes?: number | null) => {
    const now = Date.now();
    setManualSettingsLock(false);
    setState((prev) => ({
      ...prev,
      unlockGrants: {
        ...prev.unlockGrants,
        'settings-console': {
          key: 'settings-console',
          grantedAt: now,
          lastActivityAt: now,
          overrideMinutes: overrideMinutes !== undefined ? overrideMinutes : null,
        },
      },
    }));
  };

  const handleLockSettingsNow = () => {
    if (!setupComplete) {
      setSection('security');
      return;
    }
    setManualSettingsLock(true);
    setState((prev) => {
      const nextGrants = { ...prev.unlockGrants };
      delete nextGrants['settings-console'];
      return { ...prev, unlockGrants: nextGrants };
    });
    if (!isSettingsSection) {
      setSection('rules');
    }
  };

  const touchSettingsActivity = () => {
    if (!state.settings.lockSettingsWithMaster || !state.auth.masterHash) return;
    if (!isSettingsSection || !isSettingsGrantValid || !settingsGrant) return;
    const isFixedOverride =
      typeof settingsGrant.overrideMinutes === 'number' && settingsGrant.overrideMinutes > 0;
    if (isFixedOverride) return;
    const now = Date.now();
    if (now - settingsGrant.lastActivityAt < 5000) return;
    setState((prev) => {
      const existing = prev.unlockGrants['settings-console'];
      if (!existing) return prev;
      if (typeof existing.overrideMinutes === 'number' && existing.overrideMinutes > 0) {
        return prev;
      }
      return {
        ...prev,
        unlockGrants: {
          ...prev.unlockGrants,
          'settings-console': { ...existing, lastActivityAt: now },
        },
      };
    });
  };

  const handleTouchSimulatorTabActivity = useCallback((grantKey: string) => {
    if (!grantKey || grantKey === 'setup-pending' || grantKey.startsWith('tab:')) return;
    const now = Date.now();
    setState((prev) => {
      const existing = prev.unlockGrants[grantKey];
      if (!existing) return prev;
      const isFixedOverride =
        typeof existing.overrideMinutes === 'number' && existing.overrideMinutes > 0;
      if (isFixedOverride || now - existing.lastActivityAt < 5000) return prev;
      return {
        ...prev,
        unlockGrants: {
          ...prev.unlockGrants,
          [grantKey]: { ...existing, lastActivityAt: now },
        },
      };
    });
  }, []);

  const handleSimulateIdleExpiry = () => {
    setState((prev) => ({
      ...prev,
      unlockGrants: {},
    }));
  };

  const handleSimulateScreenLock = () => {
    setState((prev) => {
      if (prev.settings.lockOnScreenLock === false) return prev;
      return {
        ...prev,
        unlockGrants: {},
      };
    });
  };

  const handleAddCustomTab = (rawInput: string) => {
    const cleaned = extractDomain(rawInput);
    if (!cleaned) return;
    const normalizedUrl = /^https?:\/\//i.test(rawInput.trim())
      ? rawInput.trim()
      : `https://${rawInput.trim().replace(/^\/+/, '')}`;
    const hasPath = rawInput.includes('/');
    const displayTitle = hasPath
      ? rawInput.trim().replace(/^https?:\/\//i, '').replace(/^www\./i, '')
      : cleaned;
    const newTab: SimTab = {
      id: `tab-${Date.now()}`,
      title: displayTitle,
      url: hasPath ? normalizedUrl : `https://${cleaned}/`,
      domain: cleaned,
      kind: 'docs',
      isManuallyLocked: false,
      isMutedByLatch: false,
      isPlayingMedia: false,
      accentColors: deriveSiteColors(cleaned),
    };
    setTabs((prev) => [...prev, newTab]);
    setActiveTabId(newTab.id);
  };

  const handleCloseTab = (tabId: string) => {
    if (tabs.length <= 1) return;
    const closedIdx = tabs.findIndex((t) => t.id === tabId);
    if (closedIdx === -1) return;
    const nextTabs = tabs.filter((t) => t.id !== tabId);
    setTabs(nextTabs);
    if (activeTabId === tabId) {
      const fallbackTab = nextTabs[Math.min(closedIdx, nextTabs.length - 1)] || nextTabs[0];
      if (fallbackTab) setActiveTabId(fallbackTab.id);
    }

    setState((prev) => {
      let changed = false;
      const nextGrants = { ...prev.unlockGrants };
      const suffix = `::tab:${tabId}`;
      for (const k of Object.keys(nextGrants)) {
        if (k.endsWith(suffix)) {
          delete nextGrants[k];
          changed = true;
        }
      }
      for (const rule of prev.rules) {
        if (!nextGrants[rule.id]) continue;
        const hasOpenSession = nextTabs.some(
          (t) => !t.isManuallyLocked && doesRuleMatchUrl(t.url, rule)
        );
        if (!hasOpenSession) {
          delete nextGrants[rule.id];
          changed = true;
        }
      }
      if (nextGrants['extensions-guard']) {
        const hasExtensionsOpen = nextTabs.some((t) => t.kind === 'extensions');
        if (!hasExtensionsOpen) {
          delete nextGrants['extensions-guard'];
          changed = true;
        }
      }
      return changed ? { ...prev, unlockGrants: nextGrants } : prev;
    });
  };

  const isDarkTheme = activeAppearance.theme === 'dark';
  const accentHex = activeAppearance.accentColor || '#E07A4B';
  const isVividGlow = activeAppearance.glowIntensity !== 'soft';
  const isGlowAnimated = activeAppearance.animateGlow !== false;
  const activePattern = activeAppearance.bgPattern || 'dots';
  const activePatOpacity = activeAppearance.bgPatternOpacity ?? 40;
  const settingsPatStyle = getSettingsPatternStyle(activePattern, isDarkTheme, activePatOpacity);
  const settingsGrainOpacity =
    (Math.max(0, Math.min(100, activePatOpacity)) / 100) * (isDarkTheme ? 0.34 : 0.16);

  return (
    <div className="relative min-h-screen flex flex-col bg-[var(--latch-bg)] text-[var(--latch-text)] transition-colors duration-200 overflow-x-clip">
      {/* Ambient gradient & pattern canvas across settings screens */}
      {section !== 'simulator' && (
        <div className="fixed inset-0 pointer-events-none overflow-hidden z-0">
          <div
            className={`${isGlowAnimated ? 'animate-orb-a ' : ''}absolute -top-36 -right-16 w-[560px] h-[520px] rounded-full blur-[120px] transition-colors duration-500`}
            style={{
              background: isDarkTheme
                ? `radial-gradient(circle, rgba(242,236,228,0.34) 0%, ${accentHex} 45%, transparent 100%)`
                : accentHex,
              opacity: isVividGlow ? (isDarkTheme ? 0.34 : 0.22) : isDarkTheme ? 0.2 : 0.12,
            }}
          />
          <div
            className={`${isGlowAnimated ? 'animate-orb-b ' : ''}absolute -bottom-32 -left-24 w-[500px] h-[460px] rounded-full blur-[130px] transition-colors duration-500`}
            style={{
              background: accentHex,
              opacity: isVividGlow ? (isDarkTheme ? 0.24 : 0.16) : isDarkTheme ? 0.14 : 0.09,
            }}
          />
          {activePattern === 'grain' && (
            <div
              className={`gradient-noise absolute inset-0 ${
                isDarkTheme ? 'mix-blend-soft-light' : 'mix-blend-multiply'
              }`}
              style={{ opacity: settingsGrainOpacity }}
            />
          )}
          {settingsPatStyle && <div className="absolute inset-0" style={settingsPatStyle} />}
        </div>
      )}

      {/* Main Content */}
      <main
        onPointerDown={touchSettingsActivity}
        onKeyDown={touchSettingsActivity}
        className="relative z-10 flex-1 px-4 sm:px-6 md:px-8 pt-7 pb-28 max-w-5xl w-full mx-auto"
      >
        {isSettingsLocked ? (
          <div className="rounded-2xl border border-[var(--latch-border)] overflow-hidden shadow-sm">
            <LiquidGlassGate
              targetLabel="Extension Settings"
              domain="Latch Settings"
              mode="settings"
              appearance={state.appearance}
              matchedRule={null}
              masterHash={state.auth.masterHash}
              masterSalt={state.auth.masterSalt}
              customAuthType={state.auth.settingsLockAuthType}
              customPinHash={state.auth.settingsLockPinHash}
              customPinSalt={state.auth.settingsLockPinSalt}
              customAccentColor={state.settings.settingsLockColor || null}
              securityQuestions={state.auth.securityQuestions}
              stealthHideDomain={(() => {
                const globalHide = Boolean(
                  state.settings.stealthCloakGlobal || state.settings.stealthHideDomain
                );
                const m = state.settings.settingsLockStealthMode || 'default';
                return m === 'hide' ? true : m === 'show' ? false : globalHide;
              })()}
              onSetMasterQuick={handleSetMasterPassword}
              onResetCustomPin={handleResetSettingsPin}
              onToggleStealthHide={(enableHide) =>
                handleToggleStealthHide('__settings__', enableHide)
              }
              onUnlockSuccess={handleUnlockSettings}
            />
          </div>
        ) : !setupComplete && section !== 'how-it-works' && section !== 'export' ? (
          <div className="animate-section-enter">
            <FirstRunSetupCard
              onCompleteSetup={handleCompleteFirstRunSetup}
              onRestoreBackup={handleImportBackupConfig}
            />
          </div>
        ) : (
          <div key={section} className="animate-section-enter">
            {section === 'simulator' && (
              <ChromeSimulator
                state={state}
                tabs={tabs}
                activeTabId={activeTabId}
                setActiveTabId={setActiveTabId}
                getTabLockStatus={getTabLockStatus}
                onSetMasterPassword={handleSetMasterPassword}
                onQuickLockSite={handleQuickLockSite}
                onQuickLockTab={handleQuickLockTab}
                onLockAll={handleLockAll}
                onLockProfile={handleLockProfile}
                onUnlockProfile={handleUnlockProfile}
                onSimulateIdleExpiry={handleSimulateIdleExpiry}
                onSimulateScreenLock={handleSimulateScreenLock}
                onUnlockTab={handleUnlockTab}
                onToggleStealthHide={handleToggleStealthHide}
                onResetRulePin={handleResetRulePin}
                onResetProfilePin={handleResetProfilePin}
                onResetExtensionsPin={handleResetExtensionsPin}
                onAddCustomTab={handleAddCustomTab}
                onCloseTab={handleCloseTab}
                onUnlockSettings={handleUnlockSettings}
                onOpenSettings={(targetSection = 'rules', focusMaster = false) => {
                  setSection(targetSection);
                  if (focusMaster) {
                    setFocusMasterTrigger((n) => n + 1);
                  }
                }}
                onMediaPlayStateChange={(tabId, isPlaying) =>
                  setTabs((prev) =>
                    prev.map((t) => (t.id === tabId ? { ...t, isPlayingMedia: isPlaying } : t))
                  )
                }
                onTabActivity={handleTouchSimulatorTabActivity}
              />
            )}

            {section === 'rules' && (
              <RulesPanel
                auth={draftConfig.auth}
                settings={draftConfig.settings}
                rules={draftConfig.rules}
                savedAuth={state.auth}
                savedSettings={state.settings}
                savedRules={state.rules}
                themeAccentColor={draftConfig.appearance.accentColor || '#E07A4B'}
                hasMaster={draftSetupComplete}
                savedHasMaster={setupComplete}
                hasUnsavedChanges={hasUnsavedConfigChanges}
                discardSignal={discardTick}
                onJumpToSecurity={(focusMaster = false) => {
                  setSection('security');
                  if (focusMaster) {
                    setFocusMasterTrigger((n) => n + 1);
                  }
                }}
                onUpdateAuth={(patch: Partial<AuthConfig>) =>
                  setDraftConfig((prev) => ({ ...prev, auth: { ...prev.auth, ...patch } }))
                }
                onUpdateSettings={(patch: Partial<SecuritySettings>) =>
                  setDraftConfig((prev) => ({
                    ...prev,
                    settings: { ...prev.settings, ...patch },
                  }))
                }
                onAddRule={(rule) =>
                  setDraftConfig((prev) => ({ ...prev, rules: [rule, ...prev.rules] }))
                }
                onUpdateRule={(id, patch) =>
                  setDraftConfig((prev) => ({
                    ...prev,
                    rules: prev.rules.map((r) => (r.id === id ? { ...r, ...patch } : r)),
                  }))
                }
                onDeleteRule={(id) =>
                  setDraftConfig((prev) => ({
                    ...prev,
                    rules: prev.rules.filter((r) => r.id !== id),
                  }))
                }
              />
            )}

            {section === 'appearance' && (
              <AppearancePanel
                appearance={draftConfig.appearance}
                savedAppearance={state.appearance}
                masterHash={draftConfig.auth.masterHash}
                masterSalt={draftConfig.auth.masterSalt}
                onUpdateAppearance={(patch: Partial<AppearanceConfig>) =>
                  setDraftConfig((prev) => ({
                    ...prev,
                    appearance: { ...prev.appearance, ...patch },
                  }))
                }
              />
            )}

            {section === 'security' && (
              <SecurityPanel
                auth={draftConfig.auth}
                settings={draftConfig.settings}
                savedAuth={state.auth}
                savedSettings={state.settings}
                focusMasterTrigger={focusMasterTrigger}
                hasUnsavedChanges={hasUnsavedConfigChanges}
                discardSignal={discardTick}
                onSetMasterPassword={handleDraftSetMasterPassword}
                onUpdateAuth={(patch: Partial<AuthConfig>) =>
                  setDraftConfig((prev) => ({ ...prev, auth: { ...prev.auth, ...patch } }))
                }
                onUpdateSettings={(patch: Partial<SecuritySettings>) =>
                  setDraftConfig((prev) => ({
                    ...prev,
                    settings: { ...prev.settings, ...patch },
                  }))
                }
                onOpenOsLockHelp={(os, browser) => {
                  if (os) setPreferredHelpOs(os);
                  if (browser) setPreferredHelpBrowser(browser);
                  setSection('how-it-works');
                  setFocusOsLockHelpTrigger((n) => n + 1);
                }}
              />
            )}

            {section === 'how-it-works' && (
              <HowItWorksPanel
                backupSnapshot={draftConfig}
                onImportBackup={handleImportBackupConfig}
                focusOsLockTrigger={focusOsLockHelpTrigger}
                preferredOs={preferredHelpOs}
                preferredBrowser={preferredHelpBrowser}
              />
            )}

            {section === 'export' && (
              <ExportPanel accentColor={draftConfig.appearance.accentColor} />
            )}
          </div>
        )}
      </main>

          {/* Bottom Floating Frosted-Glass Workspace Dock + Inline Save Changes */}
          <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-40 max-w-[calc(100vw-24px)] flex items-center justify-center gap-2.5 flex-wrap md:flex-nowrap">
            <nav aria-label="Workspace navigation" className="max-w-full">
              <div className="flex items-center gap-0.5 p-1.5 rounded-full border border-[var(--latch-border)] bg-[var(--latch-surface)]/88 backdrop-blur-2xl shadow-[0_18px_48px_rgba(0,0,0,0.28)] overflow-x-auto sm:overflow-visible no-scrollbar">
                {!isSettingsLocked && setupComplete ? (
                  <HoverTip tip="Lock extension settings now" position="top" align="left">
                    <button
                      type="button"
                      onClick={handleLockSettingsNow}
                      aria-label="Lock extension settings now"
                      className="inline-flex items-center justify-center w-8 h-8 rounded-full text-[var(--latch-muted)] hover:text-[var(--latch-text)] hover:bg-[var(--latch-surface-2)] transition-colors cursor-pointer shrink-0"
                    >
                      <LatchLogo size={18} color="currentColor" />
                    </button>
                  </HoverTip>
                ) : (
                  <div className="flex items-center justify-center w-8 h-8 text-[var(--latch-muted)] shrink-0" aria-hidden="true">
                    <LatchLogo size={18} color="currentColor" />
                  </div>
                )}
                <span className="h-5 w-px bg-[var(--latch-border)] mx-1 shrink-0" aria-hidden="true" />

            {DOCK_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSection(item.id)}
                  style={active ? { color: 'var(--latch-accent-fg)' } : undefined}
                  className={`relative inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    active ? '' : 'text-[var(--latch-muted)] hover:text-[var(--latch-text)]'
                  }`}
                >
                  {active && (
                    <motion.div
                      layoutId="bottom-dock-pill"
                      transition={{ type: 'spring', stiffness: 440, damping: 34 }}
                      style={{ backgroundColor: 'var(--latch-accent)' }}
                      className="absolute inset-0 rounded-full shadow-sm"
                    />
                  )}
                  <Icon className="w-3.5 h-3.5 relative z-10 shrink-0" />
                  <span className="relative z-10">{item.label}</span>
                </button>
              );
            })}
          </div>
        </nav>

        {!isSettingsLocked && setupComplete && section !== 'simulator' && (
          <div
            ref={saveDockRef}
            className="relative flex items-center gap-1 p-1.5 rounded-full border border-[var(--latch-border)] bg-[var(--latch-surface)]/88 backdrop-blur-2xl shadow-[0_18px_48px_rgba(0,0,0,0.28)] shrink-0"
          >
            {saveDropdownOpen && hasUnsavedConfigChanges && pendingChanges.length > 0 && (
              <div
                role="region"
                aria-label="Pending changes"
                className="animate-section-enter absolute bottom-full right-0 mb-3 z-50 w-80 max-w-[calc(100vw-24px)] rounded-2xl border border-[var(--latch-border)] bg-[var(--latch-surface)]/95 backdrop-blur-2xl shadow-[0_24px_60px_rgba(0,0,0,0.42)] overflow-hidden"
              >
                <div className="px-4 py-2.5 border-b border-[var(--latch-border)] flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[var(--latch-text)]">
                    Changes to save
                  </span>
                  <span className="px-1.5 py-0.5 rounded-md bg-emerald-500/10 border border-emerald-500/20 text-[10px] font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
                    {pendingChanges.length}
                  </span>
                </div>
                <div className="max-h-64 overflow-y-auto divide-y divide-[var(--latch-border)]/70">
                  {pendingChanges.map((item) => (
                    <div key={item.id} className="px-4 py-2.5 flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-[var(--latch-text)] truncate">
                          {item.label}
                        </div>
                        {item.detail && (
                          <div className="text-[11px] text-[var(--latch-muted)] mt-0.5 truncate">
                            {item.detail}
                          </div>
                        )}
                      </div>
                      <span className="px-1.5 py-0.5 rounded-md bg-[var(--latch-surface-2)] text-[10px] font-medium text-[var(--latch-muted)] shrink-0">
                        {item.section}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {hasUnsavedConfigChanges && (
              <button
                type="button"
                onClick={handleDiscardConfigChanges}
                className="px-3.5 py-2 rounded-full text-xs font-medium text-[var(--latch-muted)] hover:text-[var(--latch-text)] hover:bg-[var(--latch-surface-2)] transition-colors cursor-pointer whitespace-nowrap"
              >
                Discard
              </button>
            )}

            {hasUnsavedConfigChanges ? (
              <div
                style={{
                  backgroundColor: 'var(--latch-accent)',
                  color: 'var(--latch-accent-fg)',
                }}
                className="inline-flex items-center rounded-full shadow-sm overflow-hidden"
              >
                <button
                  type="button"
                  onClick={handleSaveConfigChanges}
                  className="inline-flex items-center justify-center gap-1.5 pl-4 pr-3 py-2 text-xs font-semibold hover:brightness-110 transition-all cursor-pointer whitespace-nowrap"
                >
                  <span
                    className="w-1.5 h-1.5 rounded-full shrink-0"
                    style={{ backgroundColor: 'currentColor' }}
                  />
                  <span>Save Changes</span>
                </button>
                <span className="h-4 w-px bg-current/25 shrink-0" aria-hidden="true" />
                <button
                  type="button"
                  onClick={() => setSaveDropdownOpen((o) => !o)}
                  aria-label="View pending changes"
                  aria-expanded={saveDropdownOpen}
                  className="inline-flex items-center justify-center pl-2 pr-3 py-2 hover:brightness-110 transition-all cursor-pointer"
                >
                  <ChevronDown
                    className={`w-3.5 h-3.5 transition-transform duration-150 ${
                      saveDropdownOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled
                className={`inline-flex items-center justify-center gap-1.5 px-5 py-2 rounded-full text-xs font-semibold transition-all duration-200 whitespace-nowrap ${
                  justSaved
                    ? 'bg-emerald-500/15 border border-emerald-500/35 text-emerald-600 dark:text-emerald-300 opacity-100 cursor-default'
                    : 'text-[var(--latch-muted)] opacity-60 cursor-default'
                }`}
              >
                {justSaved ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-500 animate-check-pop" />
                    <span>Saved</span>
                  </>
                ) : (
                  <span>Save Changes</span>
                )}
              </button>
            )}
          </div>
        )}
          </div>
    </div>
  );
}
