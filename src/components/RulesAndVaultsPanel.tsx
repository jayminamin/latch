import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  Eye,
  EyeOff,
  Globe,
  KeyRound,
  ListFilter,
  Plus,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import {
  AuthConfig,
  RuleAuthType,
  RuleMutePauseMode,
  RuleStealthMode,
  RuleTabSwitchMode,
  SecuritySettings,
  SiteRule,
} from '../types/latch';
import {
  deriveSecondaryColor,
  extractDomain,
  formatIdleLabel,
  generateSalt,
  hashSecret,
  normalizeExceptionPattern,
  normalizeRulePattern,
  resolveAutoSiteColors,
  resolveEffectiveIdleMinutes,
  resolveRuleMutePause,
  resolveRuleStealth,
  resolveRuleTabSwitch,
} from '../utils/crypto';
import {
  isGuardEdited,
  isGuardFieldEdited,
  isRuleEdited,
  isRuleFieldEdited,
} from '../utils/pendingChanges';
import { ToggleSwitch } from './ToggleSwitch';
import { HoverTip } from './HoverTip';
import { ThematicColorPicker } from './ThematicColorPicker';
import { LatchSelect } from './LatchSelect';
import { IdleMinutesSelector } from './MinutesInput';

const EditedTag: React.FC<{ label?: 'Edited' | 'New' }> = ({ label = 'Edited' }) => (
  <span className="inline-flex items-center rounded-md border border-emerald-500/25 bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-emerald-600 dark:text-emerald-400 shrink-0">
    {label}
  </span>
);

const AnimatedDrawer: React.FC<{ open: boolean; children: React.ReactNode }> = ({
  open,
  children,
}) => {
  const [rendered, setRendered] = useState(open);
  const [visible, setVisible] = useState(false);

  useLayoutEffect(() => {
    if (open) {
      setRendered(true);
    } else {
      setVisible(false);
    }
  }, [open]);

  useEffect(() => {
    if (open && rendered) {
      let raf2 = 0;
      const raf1 = requestAnimationFrame(() => {
        raf2 = requestAnimationFrame(() => setVisible(true));
      });
      return () => {
        cancelAnimationFrame(raf1);
        cancelAnimationFrame(raf2);
      };
    }
    if (!open && rendered) {
      const timer = window.setTimeout(() => setRendered(false), 300);
      return () => window.clearTimeout(timer);
    }
  }, [open, rendered]);

  if (!rendered) return null;

  return (
    <div className={`latch-drawer-collapse ${visible ? 'open' : ''}`}>
      <div className="latch-drawer-clip">
        <div className="latch-drawer-inner">{children}</div>
      </div>
    </div>
  );
};

interface RulesPanelProps {
  auth: AuthConfig;
  settings: SecuritySettings;
  rules: SiteRule[];
  savedAuth?: AuthConfig;
  savedSettings?: SecuritySettings;
  savedRules?: SiteRule[];
  themeAccentColor: string;
  hasMaster: boolean;
  savedHasMaster: boolean;
  hasUnsavedChanges?: boolean;
  discardSignal?: number;
  onJumpToSecurity: (focusMaster?: boolean) => void;
  onUpdateAuth: (patch: Partial<AuthConfig>) => void;
  onUpdateSettings: (patch: Partial<SecuritySettings>) => void;
  onAddRule: (rule: SiteRule) => void;
  onUpdateRule: (id: string, patch: Partial<SiteRule>) => void;
  onDeleteRule: (id: string) => void;
}

type GuardId = 'profile' | 'settings' | 'extensions';

export const RulesPanel: React.FC<RulesPanelProps> = ({
  auth,
  settings,
  rules,
  savedAuth,
  savedSettings,
  savedRules,
  themeAccentColor,
  hasMaster,
  savedHasMaster,
  hasUnsavedChanges = true,
  discardSignal = 0,
  onJumpToSecurity,
  onUpdateAuth,
  onUpdateSettings,
  onAddRule,
  onUpdateRule,
  onDeleteRule,
}) => {
  const [patternInput, setPatternInput] = useState('');
  const [newRuleColorMode, setNewRuleColorMode] = useState<'auto' | 'theme' | 'custom'>('auto');
  const [customNewColor, setCustomNewColor] = useState<string | null>(null);
  const [authType, setAuthType] = useState<RuleAuthType>('master');
  const [pinInput, setPinInput] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [idleMinutes, setIdleMinutes] = useState(0);
  const [stealthMode, setStealthMode] = useState<RuleStealthMode>('default');
  const [tabSwitchMode, setTabSwitchMode] = useState<RuleTabSwitchMode>('default');
  const [mutePauseMode, setMutePauseMode] = useState<RuleMutePauseMode>('default');
  const [addOptionsOpen, setAddOptionsOpen] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [expandedGuardId, setExpandedGuardId] = useState<GuardId | null>(null);
  const [guardPinValue, setGuardPinValue] = useState('');
  const [showGuardPin, setShowGuardPin] = useState(false);
  const [guardPinError, setGuardPinError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<
    'all' | 'active' | 'inactive' | 'master' | 'custom-pin'
  >('all');
  const [filterMenuOpen, setFilterMenuOpen] = useState(false);
  const filterMenuRef = useRef<HTMLDivElement | null>(null);
  const [expandedRuleId, setExpandedRuleId] = useState<string | null>(null);
  const [newPinValue, setNewPinValue] = useState('');
  const [showInlinePin, setShowInlinePin] = useState(false);
  const [rulePinError, setRulePinError] = useState<string | null>(null);
  const [exceptionInput, setExceptionInput] = useState('');
  const [isAddingRule, setIsAddingRule] = useState(false);

  useEffect(() => {
    if (!filterMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (filterMenuRef.current && !filterMenuRef.current.contains(e.target as Node)) {
        setFilterMenuOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFilterMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [filterMenuOpen]);

  useEffect(() => {
    if (discardSignal <= 0) return;
    setFormError(null);
    setPinInput('');
    setGuardPinError(null);
    setGuardPinValue('');
    setExpandedGuardId(null);
    setRulePinError(null);
    setNewPinValue('');
    setExpandedRuleId(null);
  }, [discardSignal]);

  const globalIdleMinutes = settings.globalIdleMinutes;
  const globalStealth = Boolean(settings.stealthCloakGlobal || settings.stealthHideDomain);
  const globalStealthLabel = globalStealth ? 'Hidden' : 'Off';
  const globalTabSwitch = Boolean(settings.lockOnTabSwitch);
  const globalTabSwitchLabel = globalTabSwitch ? 'On' : 'Off';
  const globalMutePause = Boolean(settings.muteAndPauseOnLock);
  const globalMutePauseLabel = globalMutePause ? 'On' : 'Off';

  const getRuleStealthSelectValue = (rule: SiteRule): RuleStealthMode => {
    if (rule.stealthMode === 'default' || rule.stealthMode === 'hide' || rule.stealthMode === 'show') {
      return rule.stealthMode;
    }
    return rule.stealthCloak ? 'hide' : 'default';
  };

  const getRuleTabSwitchSelectValue = (rule: SiteRule): RuleTabSwitchMode => {
    if (
      rule.lockOnTabSwitchMode === 'default' ||
      rule.lockOnTabSwitchMode === 'on' ||
      rule.lockOnTabSwitchMode === 'off'
    ) {
      return rule.lockOnTabSwitchMode;
    }
    return 'default';
  };

  const getRuleMutePauseSelectValue = (rule: SiteRule): RuleMutePauseMode => {
    if (
      rule.muteAndPauseMode === 'default' ||
      rule.muteAndPauseMode === 'on' ||
      rule.muteAndPauseMode === 'off'
    ) {
      return rule.muteAndPauseMode;
    }
    return 'default';
  };

  const handleGuardAuthChange = (guardId: GuardId, nextType: RuleAuthType) => {
    setGuardPinError(null);
    setGuardPinValue('');
    if (guardId === 'profile') {
      if (nextType === 'master') {
        onUpdateAuth({
          profileLockAuthType: 'master',
          profileLockPinHash: null,
          profileLockPinSalt: null,
        });
      } else {
        onUpdateAuth({ profileLockAuthType: 'custom-pin' });
      }
      return;
    }
    if (guardId === 'settings') {
      if (nextType === 'master') {
        onUpdateAuth({
          settingsLockAuthType: 'master',
          settingsLockPinHash: null,
          settingsLockPinSalt: null,
        });
      } else {
        onUpdateAuth({ settingsLockAuthType: 'custom-pin' });
      }
      return;
    }
    if (nextType === 'master') {
      onUpdateAuth({
        extensionsGuardAuthType: 'master',
        extensionsGuardPinHash: null,
        extensionsGuardPinSalt: null,
      });
    } else {
      onUpdateAuth({ extensionsGuardAuthType: 'custom-pin' });
    }
  };

  const handleSaveGuardPin = async (guardId: GuardId) => {
    const cleaned = guardPinValue.trim();
    if (cleaned.length < 4) {
      setGuardPinError('Password must be at least 4 characters.');
      return;
    }
    const salt = generateSalt();
    const hash = await hashSecret(cleaned, salt);
    if (guardId === 'profile') {
      onUpdateAuth({
        profileLockAuthType: 'custom-pin',
        profileLockPinHash: hash,
        profileLockPinSalt: salt,
      });
    } else if (guardId === 'settings') {
      onUpdateAuth({
        settingsLockAuthType: 'custom-pin',
        settingsLockPinHash: hash,
        settingsLockPinSalt: salt,
      });
    } else {
      onUpdateAuth({
        extensionsGuardAuthType: 'custom-pin',
        extensionsGuardPinHash: hash,
        extensionsGuardPinSalt: salt,
      });
    }
    setGuardPinValue('');
    setGuardPinError(null);
  };

  const handleCreateRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isAddingRule) return;
    const cleaned = normalizeRulePattern(patternInput);
    if (!cleaned) {
      setFormError('Enter a valid domain or URL pattern.');
      return;
    }
    if (authType === 'custom-pin' && pinInput.trim().length < 4) {
      setAddOptionsOpen(true);
      setFormError('Custom password must be at least 4 characters.');
      return;
    }

    setIsAddingRule(true);
    try {
      let pinHash: string | null = null;
      let pinSalt: string | null = null;
      if (authType === 'custom-pin') {
        pinSalt = generateSalt();
        pinHash = await hashSecret(pinInput.trim(), pinSalt);
      }

      const resolvedColors: [string, string] =
        newRuleColorMode === 'theme'
          ? [themeAccentColor, deriveSecondaryColor(themeAccentColor)]
          : newRuleColorMode === 'custom' && customNewColor
            ? [customNewColor, deriveSecondaryColor(customNewColor)]
            : await resolveAutoSiteColors(extractDomain(cleaned));

      onAddRule({
        id: `rule-${Date.now()}`,
        pattern: cleaned,
        label: cleaned,
        enabled: true,
        authType,
        pinHash,
        pinSalt,
        inactivityMinutes: idleMinutes,
        accentColors: resolvedColors,
        useThemeColor: newRuleColorMode === 'theme',
        stealthCloak: stealthMode === 'hide',
        stealthMode,
        lockOnTabSwitchMode: tabSwitchMode,
        muteAndPauseMode: mutePauseMode,
        exceptions: [],
        createdAt: Date.now(),
      });

      setPatternInput('');
      setNewRuleColorMode('auto');
      setCustomNewColor(null);
      setPinInput('');
      setFormError(null);
    } finally {
      setIsAddingRule(false);
    }
  };

  const handleSaveInlinePin = async (ruleId: string) => {
    const cleaned = newPinValue.trim();
    if (cleaned.length < 4) {
      setRulePinError('Custom password must be at least 4 characters.');
      return;
    }
    const salt = generateSalt();
    const hash = await hashSecret(cleaned, salt);
    onUpdateRule(ruleId, {
      authType: 'custom-pin',
      pinHash: hash,
      pinSalt: salt,
    });
    setNewPinValue('');
    setRulePinError(null);
  };

  const searchFilteredRules = rules.filter((rule) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return rule.pattern.toLowerCase().includes(q) || rule.label.toLowerCase().includes(q);
  });

  const filterCounts = {
    all: searchFilteredRules.length,
    active: searchFilteredRules.filter((r) => r.enabled).length,
    inactive: searchFilteredRules.filter((r) => !r.enabled).length,
    master: searchFilteredRules.filter((r) => r.authType === 'master').length,
    'custom-pin': searchFilteredRules.filter((r) => r.authType === 'custom-pin').length,
  };

  const filterLabels: Record<typeof filter, string> = {
    all: 'All',
    active: 'Active',
    inactive: 'Inactive',
    master: 'Master Password',
    'custom-pin': 'Custom Password',
  };

  const filteredRules = searchFilteredRules.filter((rule) => {
    if (filter === 'active') return rule.enabled;
    if (filter === 'inactive') return !rule.enabled;
    if (filter === 'master') return rule.authType === 'master';
    if (filter === 'custom-pin') return rule.authType === 'custom-pin';
    return true;
  });

  const handleAddException = (rule: SiteRule) => {
    const cleaned = normalizeExceptionPattern(exceptionInput);
    if (!cleaned) return;
    const current = rule.exceptions || [];
    if (!current.includes(cleaned)) {
      onUpdateRule(rule.id, { exceptions: [...current, cleaned] });
    }
    setExceptionInput('');
  };

  const handleRemoveException = (rule: SiteRule, exc: string) => {
    const current = rule.exceptions || [];
    onUpdateRule(rule.id, { exceptions: current.filter((item) => item !== exc) });
  };

  const profileAuthType: RuleAuthType =
    auth.profileLockAuthType === 'custom-pin' ? 'custom-pin' : 'master';
  const hasProfilePin = Boolean(auth.profileLockPinHash && auth.profileLockPinSalt);

  const settingsAuthType: RuleAuthType =
    auth.settingsLockAuthType === 'custom-pin' ? 'custom-pin' : 'master';
  const hasSettingsPin = Boolean(auth.settingsLockPinHash && auth.settingsLockPinSalt);
  const settingsIdleVal = settings.settingsLockIdleMinutes ?? 0;
  const settingsEffectiveIdle = resolveEffectiveIdleMinutes(settingsIdleVal, globalIdleMinutes);
  const settingsStealthMode: RuleStealthMode =
    settings.settingsLockStealthMode === 'hide' || settings.settingsLockStealthMode === 'show'
      ? settings.settingsLockStealthMode
      : 'default';
  const settingsEffectiveStealth =
    settingsStealthMode === 'hide' ? true : settingsStealthMode === 'show' ? false : globalStealth;
  const settingsTabSwitchMode: RuleTabSwitchMode =
    settings.settingsLockOnTabSwitchMode === 'on' ||
    settings.settingsLockOnTabSwitchMode === 'off'
      ? settings.settingsLockOnTabSwitchMode
      : 'default';
  const settingsEffectiveTabSwitch = resolveRuleTabSwitch(settingsTabSwitchMode, settings);

  const extAuthType: RuleAuthType =
    auth.extensionsGuardAuthType === 'custom-pin' ? 'custom-pin' : 'master';
  const hasExtPin = Boolean(auth.extensionsGuardPinHash && auth.extensionsGuardPinSalt);
  const extIdleVal = settings.extensionsGuardIdleMinutes ?? 0;
  const extEffectiveIdle = resolveEffectiveIdleMinutes(extIdleVal, globalIdleMinutes);
  const extStealthMode: RuleStealthMode =
    settings.extensionsGuardStealthMode === 'hide' || settings.extensionsGuardStealthMode === 'show'
      ? settings.extensionsGuardStealthMode
      : 'default';
  const extEffectiveStealth =
    extStealthMode === 'hide' ? true : extStealthMode === 'show' ? false : globalStealth;
  const extTabSwitchMode: RuleTabSwitchMode =
    settings.extensionsGuardOnTabSwitchMode === 'on' ||
    settings.extensionsGuardOnTabSwitchMode === 'off'
      ? settings.extensionsGuardOnTabSwitchMode
      : 'default';
  const extEffectiveTabSwitch = resolveRuleTabSwitch(extTabSwitchMode, settings);

  const guardRows: {
    id: GuardId;
    title: string;
    subtitle: string;
    enabled: boolean;
    onToggle: (v: boolean) => void;
    authType: RuleAuthType;
    hasPin: boolean;
    customColor: string | null | undefined;
    onColorChange: (hex: string | null) => void;
    idleVal?: number;
    onIdleChange?: (val: number) => void;
    stealthVal?: RuleStealthMode;
    onStealthChange?: (mode: RuleStealthMode) => void;
    tabSwitchVal?: RuleTabSwitchMode;
    onTabSwitchChange?: (mode: RuleTabSwitchMode) => void;
  }[] = [
    {
      id: 'profile',
      title: 'Lock browser profile on startup',
      subtitle: `${
        profileAuthType === 'custom-pin'
          ? hasProfilePin
            ? 'Dedicated password'
            : 'Master (Password not set)'
          : 'Master'
      } · ${settings.lockProfileOnStartup ? 'Active on startup' : 'Manual lock only'}${
        settings.profileLockColor ? ` · ${settings.profileLockColor.toUpperCase()}` : ''
      }`,
      enabled: Boolean(settings.lockProfileOnStartup),
      onToggle: (v) => onUpdateSettings({ lockProfileOnStartup: v }),
      authType: profileAuthType,
      hasPin: hasProfilePin,
      customColor: settings.profileLockColor,
      onColorChange: (hex) => onUpdateSettings({ profileLockColor: hex }),
    },
    {
      id: 'settings',
      title: 'Lock extension settings with Master Password',
      subtitle: `${
        settingsAuthType === 'custom-pin'
          ? hasSettingsPin
            ? 'Custom password'
            : 'Master (Password not set)'
          : 'Master'
      } · ${
        settingsIdleVal === 0
          ? `Global (${formatIdleLabel(settingsEffectiveIdle)})`
          : formatIdleLabel(settingsIdleVal)
      }${settingsEffectiveTabSwitch ? ' · Lock on tab switch' : ''}${
        settingsEffectiveStealth ? ' · Title & domain hidden' : ''
      }${settings.settingsLockColor ? ` · ${settings.settingsLockColor.toUpperCase()}` : ''}`,
      enabled: Boolean(settings.lockSettingsWithMaster),
      onToggle: (v) => onUpdateSettings({ lockSettingsWithMaster: v }),
      authType: settingsAuthType,
      hasPin: hasSettingsPin,
      customColor: settings.settingsLockColor,
      onColorChange: (hex) => onUpdateSettings({ settingsLockColor: hex }),
      idleVal: settingsIdleVal,
      onIdleChange: (val) => onUpdateSettings({ settingsLockIdleMinutes: val }),
      stealthVal: settingsStealthMode,
      onStealthChange: (mode) => onUpdateSettings({ settingsLockStealthMode: mode }),
      tabSwitchVal: settingsTabSwitchMode,
      onTabSwitchChange: (mode) => onUpdateSettings({ settingsLockOnTabSwitchMode: mode }),
    },
    {
      id: 'extensions',
      title: "Password-protect browser's Extensions page",
      subtitle: `${
        extAuthType === 'custom-pin'
          ? hasExtPin
            ? 'Custom password'
            : 'Master (Password not set)'
          : 'Master'
      } · ${
        extIdleVal === 0 ? `Global (${formatIdleLabel(extEffectiveIdle)})` : formatIdleLabel(extIdleVal)
      }${extEffectiveTabSwitch ? ' · Lock on tab switch' : ''}${
        extEffectiveStealth ? ' · Title & domain hidden' : ''
      }${settings.extensionsGuardColor ? ` · ${settings.extensionsGuardColor.toUpperCase()}` : ''}`,
      enabled: Boolean(settings.guardExtensionsPage),
      onToggle: (v) => onUpdateSettings({ guardExtensionsPage: v }),
      authType: extAuthType,
      hasPin: hasExtPin,
      customColor: settings.extensionsGuardColor,
      onColorChange: (hex) => onUpdateSettings({ extensionsGuardColor: hex }),
      idleVal: extIdleVal,
      onIdleChange: (val) => onUpdateSettings({ extensionsGuardIdleMinutes: val }),
      stealthVal: extStealthMode,
      onStealthChange: (mode) => onUpdateSettings({ extensionsGuardStealthMode: mode }),
      tabSwitchVal: extTabSwitchMode,
      onTabSwitchChange: (mode) => onUpdateSettings({ extensionsGuardOnTabSwitchMode: mode }),
    },
  ];

  return (
    <div className="space-y-6">
      {!hasMaster ? (
        <div className="rounded-2xl border border-[var(--latch-accent)]/35 bg-[var(--latch-surface)]/92 backdrop-blur-xl px-5 py-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
              style={{
                backgroundColor: 'color-mix(in srgb, var(--latch-accent) 16%, transparent)',
                color: 'var(--latch-accent)',
              }}
            >
              <KeyRound className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-[var(--latch-text)]">
                Complete your Master Password &amp; Recovery Questions to activate locking
              </p>
              <p className="text-xs text-[var(--latch-muted)] mt-0.5">
                All rules start turned off until first-time setup is finished.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onJumpToSecurity(true)}
            style={{
              backgroundColor: 'var(--latch-accent)',
              color: 'var(--latch-accent-fg)',
            }}
            className="inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold hover:brightness-110 transition-all cursor-pointer shrink-0 whitespace-nowrap"
          >
            <span>Complete Setup</span>
          </button>
        </div>
      ) : !savedHasMaster ? (
        <div className="rounded-2xl border border-emerald-500/25 bg-[var(--latch-surface)]/92 backdrop-blur-xl px-5 py-3.5 flex items-center justify-between gap-4">
          <div className="inline-flex items-center gap-2 text-xs font-medium text-emerald-600 dark:text-emerald-400">
            <Check className="w-3.5 h-3.5 shrink-0" />
            <span>Setup staged — save changes to activate.</span>
          </div>
        </div>
      ) : null}

      {/* Access Guards (mirrors Security & supports per-guard configuration) */}
      <div className="rounded-2xl border border-[var(--latch-border)] bg-[var(--latch-surface)]/90 backdrop-blur-xl">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-b border-[var(--latch-border)] rounded-t-2xl">
          <h3 className="font-display font-semibold text-sm">Access Guards</h3>
          <span className="text-[11px] text-[var(--latch-muted)]">
            Synced with Security
          </span>
        </div>

        <div className="divide-y divide-[var(--latch-border)]">
          {guardRows.map((guard) => {
            const isExpanded = expandedGuardId === guard.id;
            const dotPrimary = guard.customColor || themeAccentColor;
            const dotSecondary = deriveSecondaryColor(dotPrimary);
            const guardDirty = Boolean(
              savedAuth && savedSettings && isGuardEdited(savedAuth, savedSettings, auth, settings, guard.id)
            );
            const authDirty = Boolean(
              savedAuth && savedSettings && isGuardFieldEdited(savedAuth, savedSettings, auth, settings, guard.id, 'auth')
            );
            const idleDirty = Boolean(
              savedAuth && savedSettings && isGuardFieldEdited(savedAuth, savedSettings, auth, settings, guard.id, 'idle')
            );
            const colorDirty = Boolean(
              savedAuth && savedSettings && isGuardFieldEdited(savedAuth, savedSettings, auth, settings, guard.id, 'color')
            );
            const stealthDirty = Boolean(
              savedAuth && savedSettings && isGuardFieldEdited(savedAuth, savedSettings, auth, settings, guard.id, 'stealth')
            );
            const tabSwitchDirty = Boolean(
              savedAuth && savedSettings && isGuardFieldEdited(savedAuth, savedSettings, auth, settings, guard.id, 'tabSwitch')
            );

            return (
              <div key={guard.id} className="transition-colors last:rounded-b-2xl">
                <div className="px-5 py-3.5 flex items-center justify-between gap-4 hover:bg-[var(--latch-surface-2)]/35 transition-colors">
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className="w-3 h-3 rounded-full shrink-0"
                      style={{
                        background: `linear-gradient(135deg, ${dotPrimary}, ${dotSecondary})`,
                      }}
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-sm font-semibold truncate">{guard.title}</span>
                        {guardDirty && <EditedTag />}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 text-xs text-[var(--latch-muted)] mt-0.5">
                        <span>{guard.subtitle}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setExpandedGuardId(isExpanded ? null : guard.id);
                        setGuardPinValue('');
                        setGuardPinError(null);
                      }}
                      aria-expanded={isExpanded}
                      style={
                        isExpanded
                          ? {
                              borderColor: 'var(--latch-accent)',
                              backgroundColor:
                                'color-mix(in srgb, var(--latch-accent) 14%, transparent)',
                              boxShadow:
                                '0 0 0 1px color-mix(in srgb, var(--latch-accent) 26%, transparent)',
                              color: 'var(--latch-text)',
                            }
                          : undefined
                      }
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs transition-colors cursor-pointer ${
                        isExpanded
                          ? 'font-semibold'
                          : 'font-medium border-[var(--latch-border)] text-[var(--latch-muted)] hover:text-[var(--latch-text)] hover:bg-[var(--latch-surface-2)]/60'
                      }`}
                    >
                      <SlidersHorizontal
                        className="w-3.5 h-3.5"
                        style={isExpanded ? { color: 'var(--latch-accent)' } : undefined}
                      />
                      <span>Configure</span>
                    </button>

                    <ToggleSwitch
                      checked={guard.enabled}
                      onChange={guard.onToggle}
                      ariaLabel={guard.title}
                    />
                  </div>
                </div>

                <AnimatedDrawer open={isExpanded}>
                  <div className="px-5 pb-4 pt-3.5 border-t border-[var(--latch-border)]/45 space-y-3.5 text-xs">
                    <div className="grid grid-cols-1 md:grid-cols-2">
                      {/* Row 1 Col 1: Unlock */}
                      <div className="pb-3 md:pt-0 md:pb-3 md:pr-5 border-b border-[var(--latch-border)]/75 md:border-r flex flex-col justify-center gap-1 min-w-0">
                        <div className="flex items-center justify-between gap-3 flex-nowrap min-w-0">
                          <div className="inline-flex items-center gap-1.5 text-[var(--latch-muted)] font-medium min-w-0">
                            <span>Unlock</span>
                            {authDirty && <EditedTag />}
                          </div>
                          <div className="flex items-center justify-end gap-1.5 flex-wrap min-w-0">
                            <LatchSelect<RuleAuthType>
                              value={guard.authType}
                              options={[
                                { value: 'master', label: 'Master Password' },
                                {
                                  value: 'custom-pin',
                                  label:
                                    guard.id === 'profile'
                                      ? 'Dedicated Password'
                                      : 'Custom Password',
                                },
                              ]}
                              onChange={(val) => handleGuardAuthChange(guard.id, val)}
                              ariaLabel={`Unlock method for ${guard.title}`}
                              menuAlign="right"
                              className={`h-[34px] py-0 shrink-0 ${
                                guard.authType === 'custom-pin' ? 'w-[148px] px-2.5' : 'w-[212px] px-3'
                              }`}
                            />

                            {guard.authType === 'custom-pin' && (
                              <>
                                <div className="w-28 h-[34px] shrink-0 rounded-xl border border-transparent bg-[var(--latch-surface-2)] flex items-center focus-within:border-[var(--latch-accent)]">
                                  <input
                                    type={showGuardPin ? 'text' : 'password'}
                                    value={guardPinValue}
                                    onChange={(e) => {
                                      setGuardPinValue(e.target.value);
                                      if (guardPinError) setGuardPinError(null);
                                    }}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') {
                                        e.preventDefault();
                                        handleSaveGuardPin(guard.id);
                                      }
                                    }}
                                    placeholder={guard.hasPin ? 'New (4+)' : '4+ chars'}
                                    aria-label={`Custom password for ${guard.title}`}
                                    className="flex-1 min-w-0 bg-transparent pl-2.5 pr-0.5 py-1 text-xs text-[var(--latch-text)] outline-none"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => setShowGuardPin((s) => !s)}
                                    aria-label={showGuardPin ? 'Hide password' : 'Show password'}
                                    className="px-1.5 py-1 text-[var(--latch-muted)] hover:text-[var(--latch-text)] cursor-pointer shrink-0"
                                  >
                                    {showGuardPin ? (
                                      <EyeOff className="w-3.5 h-3.5" />
                                    ) : (
                                      <Eye className="w-3.5 h-3.5" />
                                    )}
                                  </button>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => handleSaveGuardPin(guard.id)}
                                  style={{
                                    backgroundColor: 'var(--latch-accent)',
                                    color: 'var(--latch-accent-fg)',
                                  }}
                                  className={`h-[34px] shrink-0 px-3 rounded-xl text-xs font-semibold cursor-pointer transition-opacity ${
                                    guardPinValue.trim().length < 4 ? 'opacity-65 hover:opacity-90' : ''
                                  }`}
                                >
                                  {guard.hasPin ? 'Update' : 'Save'}
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                        {guard.authType === 'custom-pin' &&
                          guardPinValue.trim().length > 0 &&
                          guardPinValue.trim().length < 4 && (
                            <span className="text-right text-[11px] font-medium text-amber-500 whitespace-nowrap">
                              Min 4 chars ({guardPinValue.trim().length}/4)
                            </span>
                          )}
                      </div>

                      {/* Row 1 Col 2: Auto-lock */}
                      <div
                        className={`py-3 md:pt-0 md:pb-3 md:pl-5 border-b border-[var(--latch-border)]/75 flex items-center justify-between gap-3 min-w-0 ${
                          guard.idleVal === undefined ? 'opacity-50' : ''
                        }`}
                      >
                        <div className="inline-flex items-center gap-2 text-[var(--latch-muted)] font-medium min-w-0">
                          <span>Auto-lock</span>
                          {idleDirty && <EditedTag />}
                        </div>
                        <IdleMinutesSelector
                          allowGlobal
                          disabled={guard.idleVal === undefined || !guard.onIdleChange}
                          disabledLabel="Startup & manual only"
                          value={guard.idleVal !== undefined ? guard.idleVal : -1}
                          onChange={(val) => guard.onIdleChange?.(val)}
                          ariaLabel={`Auto-lock after inactivity for ${guard.title}`}
                          className="w-[212px] shrink-0"
                        />
                      </div>

                      {/* Row 2 Col 1: Color */}
                      <div className="py-3 md:pr-5 border-b border-[var(--latch-border)]/75 md:border-r flex items-center justify-between gap-3 min-w-0">
                        <div className="inline-flex items-center gap-2 text-[var(--latch-muted)] font-medium min-w-0">
                          <span>Color</span>
                          {colorDirty && <EditedTag />}
                        </div>
                        <ThematicColorPicker
                          color={guard.customColor || themeAccentColor}
                          onChange={(hex) => guard.onColorChange(hex)}
                          variant="pill"
                          align="right"
                          isAuto={!guard.customColor}
                          autoLabel="Theme"
                          onResetAuto={() => guard.onColorChange(null)}
                          resetLabel="Use Theme Accent"
                          ariaLabel={`Lock screen color for ${guard.title}`}
                          buttonClassName="w-[212px] justify-between shrink-0"
                        />
                      </div>

                      {/* Row 2 Col 2: Hide title & domain */}
                      <div
                        className={`py-3 md:pl-5 border-b border-[var(--latch-border)]/75 flex items-center justify-between gap-3 min-w-0 ${
                          guard.stealthVal === undefined ? 'opacity-50' : ''
                        }`}
                      >
                        <div className="inline-flex items-center gap-2 text-[var(--latch-muted)] font-medium min-w-0">
                          <span>Hide title &amp; domain</span>
                          {stealthDirty && <EditedTag />}
                        </div>
                        <LatchSelect<RuleStealthMode>
                          disabled={guard.stealthVal === undefined || !guard.onStealthChange}
                          value={guard.stealthVal ?? 'show'}
                          options={
                            guard.stealthVal === undefined
                              ? [{ value: 'show', label: 'Not applicable' }]
                              : [
                                  { value: 'default', label: `${globalStealthLabel} (Global)` },
                                  { value: 'show', label: 'Off' },
                                  { value: 'hide', label: 'Hidden' },
                                ]
                          }
                          onChange={(val) => guard.onStealthChange?.(val)}
                          ariaLabel={`Hide tab title and domain for ${guard.title}`}
                          menuAlign="right"
                          className="w-[212px] h-[34px] py-0 px-3 shrink-0"
                        />
                      </div>

                      {/* Row 3 Col 1: Auto-lock on tab switch */}
                      <div
                        className={`py-3 md:pt-3 md:pb-0 md:pr-5 border-b md:border-b-0 border-[var(--latch-border)]/75 md:border-r flex items-center justify-between gap-3 min-w-0 ${
                          guard.tabSwitchVal === undefined ? 'opacity-50' : ''
                        }`}
                      >
                        <div className="inline-flex items-center gap-2 text-[var(--latch-muted)] font-medium min-w-0">
                          <span>Auto-lock on tab switch</span>
                          {tabSwitchDirty && <EditedTag />}
                        </div>
                        <LatchSelect<RuleTabSwitchMode>
                          disabled={guard.tabSwitchVal === undefined || !guard.onTabSwitchChange}
                          value={guard.tabSwitchVal ?? 'off'}
                          options={
                            guard.tabSwitchVal === undefined
                              ? [{ value: 'off', label: 'Not applicable' }]
                              : [
                                  { value: 'default', label: `${globalTabSwitchLabel} (Global)` },
                                  { value: 'on', label: 'On' },
                                  { value: 'off', label: 'Off' },
                                ]
                          }
                          onChange={(val) => guard.onTabSwitchChange?.(val)}
                          ariaLabel={`Auto-lock on tab switch for ${guard.title}`}
                          menuAlign="right"
                          className="w-[212px] h-[34px] py-0 px-3 shrink-0"
                        />
                      </div>

                      {/* Row 3 Col 2: Pause tab & audio */}
                      <div className="pt-3 md:pl-5 flex items-center justify-between gap-3 min-w-0 opacity-50">
                        <div className="inline-flex items-center gap-2 text-[var(--latch-muted)] font-medium min-w-0">
                          <span>Pause tab &amp; audio</span>
                        </div>
                        <LatchSelect<RuleMutePauseMode>
                          disabled
                          value="off"
                          options={[{ value: 'off', label: 'Not applicable' }]}
                          onChange={() => {}}
                          ariaLabel={`Pause tab activity and silence audio for ${guard.title}`}
                          menuAlign="right"
                          className="w-[212px] h-[34px] py-0 px-3 shrink-0"
                        />
                      </div>
                    </div>

                    {guardPinError && <p className="text-xs text-red-500">{guardPinError}</p>}
                  </div>
                </AnimatedDrawer>
              </div>
            );
          })}
        </div>
      </div>

      {/* Add Rule Card */}
      <form
        onSubmit={handleCreateRule}
        className="rounded-2xl border border-[var(--latch-border)] bg-[var(--latch-surface)]/90 backdrop-blur-xl p-5"
      >
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
          <div className="flex-1 min-w-0 h-11 rounded-xl border border-transparent bg-[var(--latch-surface-2)] flex items-center pl-3.5 pr-2 gap-2 focus-within:border-[var(--latch-accent)] transition-colors">
            <Globe className="w-4 h-4 text-[var(--latch-muted)] shrink-0" />
            <input
              type="text"
              value={patternInput}
              onChange={(e) => {
                setPatternInput(e.target.value);
                if (formError) setFormError(null);
              }}
              placeholder="Domain or URL (e.g. netflix.com)"
              aria-label="Domain or URL pattern"
              className="flex-1 min-w-0 bg-transparent text-sm outline-none placeholder:text-[var(--latch-muted)]/75"
            />
            {patternInput && (
              <button
                type="button"
                onClick={() => setPatternInput('')}
                aria-label="Clear domain input"
                className="p-1 rounded-md text-[var(--latch-muted)] hover:text-[var(--latch-text)] cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
            <span className="h-5 w-px bg-[var(--latch-border)] shrink-0" aria-hidden="true" />
            <ThematicColorPicker
              color={
                newRuleColorMode === 'theme'
                  ? themeAccentColor
                  : customNewColor || themeAccentColor
              }
              onChange={(hex) => {
                setNewRuleColorMode('custom');
                setCustomNewColor(hex);
              }}
              variant="inline-swatch"
              align="right"
              isAuto={newRuleColorMode === 'auto'}
              autoLabel="Auto"
              themeColor={themeAccentColor}
              isThemeSelected={newRuleColorMode === 'theme'}
              themeLabel="Use Theme Color"
              onSelectThemeColor={() => {
                setNewRuleColorMode('theme');
                setCustomNewColor(null);
              }}
              onResetAuto={() => {
                setNewRuleColorMode('auto');
                setCustomNewColor(null);
              }}
              resetLabel="Use Auto Site Color"
              ariaLabel="Pick lock screen color for new rule"
            />
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setAddOptionsOpen((o) => !o)}
              className={`h-11 inline-flex items-center justify-center gap-1.5 rounded-xl border px-3.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                addOptionsOpen
                  ? 'border-[var(--latch-accent)] bg-[var(--latch-surface-2)] text-[var(--latch-text)]'
                  : 'border-[var(--latch-border)] text-[var(--latch-muted)] hover:text-[var(--latch-text)] hover:bg-[var(--latch-surface-2)]/60'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Options</span>
            </button>

            <button
              type="submit"
              disabled={isAddingRule}
              style={{
                backgroundColor: 'var(--latch-accent)',
                color: 'var(--latch-accent-fg)',
              }}
              className="h-11 inline-flex items-center justify-center gap-1.5 rounded-xl px-6 text-sm font-semibold hover:brightness-110 transition-all cursor-pointer whitespace-nowrap disabled:opacity-60"
            >
              <Plus className="w-4 h-4" />
              <span>{isAddingRule ? 'Adding...' : 'Add'}</span>
            </button>
          </div>
        </div>

        <AnimatedDrawer open={addOptionsOpen}>
          <div className="pt-3">
            <div className="pt-3.5 border-t border-[var(--latch-border)]/60 grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-3 text-xs text-[var(--latch-muted)]">
            <div className="flex items-center justify-between gap-3 min-w-0">
              <span>Unlock with</span>
              <HoverTip tip="Unlock with your Master Password or assign a separate custom password just for this rule." align="right">
                <LatchSelect<RuleAuthType>
                  value={authType}
                  options={[
                    { value: 'master', label: 'Master Password' },
                    { value: 'custom-pin', label: 'Custom Password' },
                  ]}
                  onChange={(val) => {
                    setAuthType(val);
                    if (formError) setFormError(null);
                  }}
                  ariaLabel="Unlock method"
                  menuAlign="right"
                  className="w-[212px] h-[34px] py-0 px-3 shrink-0"
                />
              </HoverTip>
            </div>

            {authType === 'custom-pin' && (
              <div className="flex flex-col gap-1 min-w-0">
                <div className="flex items-center justify-between gap-3 min-w-0">
                  <span>Site password</span>
                  <div className="w-[212px] h-[34px] shrink-0 rounded-xl border border-[var(--latch-border)] bg-[var(--latch-surface-2)] flex items-center focus-within:border-[var(--latch-accent)]">
                    <input
                      type={showPin ? 'text' : 'password'}
                      value={pinInput}
                      onChange={(e) => {
                        setPinInput(e.target.value);
                        if (formError) setFormError(null);
                      }}
                      placeholder="4+ characters"
                      className="flex-1 min-w-0 bg-transparent pl-3 pr-1 py-1 text-xs text-[var(--latch-text)] outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPin((s) => !s)}
                      aria-label={showPin ? 'Hide password' : 'Show password'}
                      className="px-2.5 py-1 text-[var(--latch-muted)] hover:text-[var(--latch-text)] cursor-pointer shrink-0"
                    >
                      {showPin ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>
                {pinInput.trim().length > 0 && pinInput.trim().length < 4 && (
                  <span className="text-right text-[11px] font-medium text-amber-500 whitespace-nowrap">
                    Min 4 chars ({pinInput.trim().length}/4)
                  </span>
                )}
              </div>
            )}

            <div className="flex items-center justify-between gap-3 min-w-0">
              <span>Auto-lock</span>
              <HoverTip tip="Auto-lock after inactivity: use your Security setting or pick a timeout for this rule." align="right">
                <IdleMinutesSelector
                  allowGlobal
                  value={idleMinutes}
                  onChange={setIdleMinutes}
                  ariaLabel="Auto-lock after inactivity"
                  className="w-[212px] shrink-0"
                />
              </HoverTip>
            </div>

            <div className="flex items-center justify-between gap-3 min-w-0">
              <span>Hide title &amp; domain</span>
              <HoverTip tip={`Hides this site's browser tab title behind "Locked Tab" and shows "Protected Tab" on lock screens and in the popup.`} align="right">
                <LatchSelect<RuleStealthMode>
                  value={stealthMode}
                  options={[
                    { value: 'default', label: `${globalStealthLabel} (Global)` },
                    { value: 'show', label: 'Off' },
                    { value: 'hide', label: 'Hidden' },
                  ]}
                  onChange={setStealthMode}
                  ariaLabel="Hide tab title and domain"
                  menuAlign="right"
                  className="w-[212px] h-[34px] py-0 px-3 shrink-0"
                />
              </HoverTip>
            </div>

            <div className="flex items-center justify-between gap-3 min-w-0">
              <span>Auto-lock on tab switch</span>
              <HoverTip tip="Immediately locks this site whenever you switch away to another tab, or follows your global Security default." align="right">
                <LatchSelect<RuleTabSwitchMode>
                  value={tabSwitchMode}
                  options={[
                    { value: 'default', label: `${globalTabSwitchLabel} (Global)` },
                    { value: 'on', label: 'On' },
                    { value: 'off', label: 'Off' },
                  ]}
                  onChange={setTabSwitchMode}
                  ariaLabel="Auto-lock on tab switch"
                  menuAlign="right"
                  className="w-[212px] h-[34px] py-0 px-3 shrink-0"
                />
              </HoverTip>
            </div>

            <div className="flex items-center justify-between gap-3 min-w-0">
              <span>Pause tab &amp; audio</span>
              <HoverTip tip="Halts active page scripts, timers, background requests, and tab audio whenever this site locks, or follows your global Security default." align="right">
                <LatchSelect<RuleMutePauseMode>
                  value={mutePauseMode}
                  options={[
                    { value: 'default', label: `${globalMutePauseLabel} (Global)` },
                    { value: 'on', label: 'On' },
                    { value: 'off', label: 'Off' },
                  ]}
                  onChange={setMutePauseMode}
                  ariaLabel="Pause tab activity and silence audio when locked"
                  menuAlign="right"
                  className="w-[212px] h-[34px] py-0 px-3 shrink-0"
                />
              </HoverTip>
            </div>
            </div>
          </div>
        </AnimatedDrawer>

        {formError && <p className="text-xs text-red-500 mt-3">{formError}</p>}
      </form>

      {/* Rules Grouped Table */}
      <div className="rounded-2xl border border-[var(--latch-border)] bg-[var(--latch-surface)]/90 backdrop-blur-xl">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-b border-[var(--latch-border)] rounded-t-2xl">
          <div className="relative flex-1 min-w-[180px] max-w-xs">
            <Search className="w-4 h-4 text-[var(--latch-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search rules..."
              className={`w-full rounded-xl bg-[var(--latch-surface-2)] pl-9 py-1.5 text-xs outline-none border border-transparent focus:border-[var(--latch-accent)] transition-colors ${
                search ? 'pr-7' : 'pr-3'
              }`}
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 rounded text-[var(--latch-muted)] hover:text-[var(--latch-text)] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div ref={filterMenuRef} className="relative shrink-0">
            <button
              type="button"
              onClick={() => setFilterMenuOpen((o) => !o)}
              aria-haspopup="listbox"
              aria-expanded={filterMenuOpen}
              style={
                filter !== 'all'
                  ? {
                      borderColor: 'var(--latch-accent)',
                      backgroundColor:
                        'color-mix(in srgb, var(--latch-accent) 12%, transparent)',
                      boxShadow:
                        '0 0 0 1px color-mix(in srgb, var(--latch-accent) 22%, transparent)',
                    }
                  : undefined
              }
              className={`min-w-[196px] inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                filter !== 'all'
                  ? 'text-[var(--latch-text)] font-semibold'
                  : 'border-[var(--latch-border)] bg-[var(--latch-surface-2)]/85 text-[var(--latch-text)] hover:bg-[var(--latch-surface-2)]'
              }`}
            >
              <ListFilter
                className="w-3.5 h-3.5 shrink-0"
                style={{
                  color: filter !== 'all' ? 'var(--latch-accent)' : 'var(--latch-muted)',
                }}
              />
              <span className="text-[var(--latch-muted)] font-normal">Filter:</span>
              <span>{filterLabels[filter]}</span>
              <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1.5 rounded-md bg-[var(--latch-surface)]/80 border border-[var(--latch-border)] text-[10px] font-semibold tabular-nums text-[var(--latch-muted)]">
                {filterCounts[filter]}
              </span>
              <ChevronDown
                className={`ml-auto w-3.5 h-3.5 text-[var(--latch-muted)] transition-transform duration-150 ${
                  filterMenuOpen ? 'rotate-180' : ''
                }`}
              />
            </button>

            {filterMenuOpen && (
              <div
                role="listbox"
                aria-label="Filter rules"
                className="animate-section-enter absolute right-0 top-full mt-2 z-50 w-full rounded-2xl border border-[var(--latch-border)] bg-[var(--latch-surface)]/96 backdrop-blur-2xl p-1.5 shadow-[0_20px_50px_rgba(0,0,0,0.34)]"
              >
                {(
                  [
                    { id: 'all', label: 'All', dot: null },
                    { id: 'active', label: 'Active', dot: '#10b981' },
                    { id: 'inactive', label: 'Inactive', dot: 'var(--latch-muted)' },
                  ] as const
                ).map((item) => {
                  const selected = filter === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      onClick={() => {
                        setFilter(item.id);
                        setFilterMenuOpen(false);
                      }}
                      className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-xs transition-colors cursor-pointer text-left ${
                        selected
                          ? 'bg-[var(--latch-surface-2)] text-[var(--latch-text)] font-semibold'
                          : 'text-[var(--latch-muted)] hover:bg-[var(--latch-surface-2)]/70 hover:text-[var(--latch-text)] font-medium'
                      }`}
                    >
                      <span className="inline-flex items-center gap-2 min-w-0">
                        {item.dot && (
                          <span
                            className="w-1.5 h-1.5 rounded-full shrink-0"
                            style={{ backgroundColor: item.dot }}
                          />
                        )}
                        <span className="truncate">{item.label}</span>
                      </span>
                      <span className="inline-flex items-center gap-2 shrink-0">
                        <span className="text-[11px] tabular-nums text-[var(--latch-muted)]">
                          {filterCounts[item.id]}
                        </span>
                        {selected && (
                          <Check
                            className="w-3.5 h-3.5"
                            style={{ color: 'var(--latch-accent)' }}
                          />
                        )}
                      </span>
                    </button>
                  );
                })}

                <div className="my-1 border-t border-[var(--latch-border)]" />

                {(
                  [
                    { id: 'master', label: 'Master Password' },
                    { id: 'custom-pin', label: 'Custom Password' },
                  ] as const
                ).map((item) => {
                  const selected = filter === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      onClick={() => {
                        setFilter(item.id);
                        setFilterMenuOpen(false);
                      }}
                      className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-xs transition-colors cursor-pointer text-left ${
                        selected
                          ? 'bg-[var(--latch-surface-2)] text-[var(--latch-text)] font-semibold'
                          : 'text-[var(--latch-muted)] hover:bg-[var(--latch-surface-2)]/70 hover:text-[var(--latch-text)] font-medium'
                      }`}
                    >
                      <span className="truncate">{item.label}</span>
                      <span className="inline-flex items-center gap-2 shrink-0">
                        <span className="text-[11px] tabular-nums text-[var(--latch-muted)]">
                          {filterCounts[item.id]}
                        </span>
                        {selected && (
                          <Check
                            className="w-3.5 h-3.5"
                            style={{ color: 'var(--latch-accent)' }}
                          />
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {filteredRules.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <Globe className="w-7 h-7 text-[var(--latch-muted)] opacity-40 mx-auto" />
            <p className="text-sm font-medium">
              {filter !== 'all' || search.trim() ? 'No matching rules' : 'No rules'}
            </p>
            {(filter !== 'all' || search.trim()) && (
              <button
                type="button"
                onClick={() => {
                  setFilter('all');
                  setSearch('');
                }}
                className="inline-flex items-center px-3 py-1 rounded-lg border border-[var(--latch-border)] text-xs font-medium text-[var(--latch-muted)] hover:text-[var(--latch-text)] hover:bg-[var(--latch-surface-2)] transition-colors cursor-pointer"
              >
                Reset filters
              </button>
            )}
          </div>
        ) : (
          <div className="divide-y divide-[var(--latch-border)]">
            {filteredRules.map((rule) => {
              const effectiveIdle = resolveEffectiveIdleMinutes(
                rule.inactivityMinutes,
                globalIdleMinutes
              );
              const effectiveStealth = resolveRuleStealth(rule, {
                stealthHideDomain: globalStealth,
              });
              const ruleStealthVal = getRuleStealthSelectValue(rule);
              const effectiveTabSwitch = resolveRuleTabSwitch(rule, settings);
              const ruleTabSwitchVal = getRuleTabSwitchSelectValue(rule);
              const effectiveMutePause = resolveRuleMutePause(rule, settings);
              const ruleMutePauseVal = getRuleMutePauseSelectValue(rule);
              const isExpanded = expandedRuleId === rule.id;
              const [dotPrimary, dotSecondary] = rule.useThemeColor
                ? [themeAccentColor, deriveSecondaryColor(themeAccentColor)]
                : rule.accentColors;

              const savedRule = savedRules?.find((sr) => sr.id === rule.id);
              const isNewRule = Boolean(savedRules && !savedRule);
              const ruleDirty = Boolean(savedRules && savedRule && isRuleEdited(savedRule, rule));
              const authDirty = Boolean(savedRule && isRuleFieldEdited(savedRule, rule, 'auth'));
              const idleDirty = Boolean(savedRule && isRuleFieldEdited(savedRule, rule, 'idle'));
              const colorDirty = Boolean(savedRule && isRuleFieldEdited(savedRule, rule, 'color'));
              const stealthDirty = Boolean(savedRule && isRuleFieldEdited(savedRule, rule, 'stealth'));
              const tabSwitchDirty = Boolean(savedRule && isRuleFieldEdited(savedRule, rule, 'tabSwitch'));
              const mutePauseDirty = Boolean(savedRule && isRuleFieldEdited(savedRule, rule, 'mutePause'));
              const exceptionsDirty = Boolean(savedRule && isRuleFieldEdited(savedRule, rule, 'exceptions'));

              return (
                <div key={rule.id} className="transition-colors last:rounded-b-2xl">
                  <div className="px-5 py-3.5 flex items-center justify-between gap-4 hover:bg-[var(--latch-surface-2)]/35 transition-colors">
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className="w-3 h-3 rounded-full shrink-0"
                        style={{
                          background: `linear-gradient(135deg, ${dotPrimary}, ${dotSecondary})`,
                        }}
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-sm font-semibold truncate">{rule.pattern}</span>
                          {isNewRule && <EditedTag label="New" />}
                          {!isNewRule && ruleDirty && <EditedTag />}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 text-xs text-[var(--latch-muted)] mt-0.5">
                          <span>
                            {rule.authType === 'custom-pin'
                              ? rule.pinHash
                                ? 'Custom password'
                                : 'Custom password (not set)'
                              : 'Master'}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>
                            {rule.inactivityMinutes === 0
                              ? `Global (${formatIdleLabel(effectiveIdle)})`
                              : formatIdleLabel(rule.inactivityMinutes)}
                          </span>
                          {effectiveTabSwitch && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>Lock on tab switch</span>
                            </>
                          )}
                          {effectiveMutePause && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>Pause &amp; silence</span>
                            </>
                          )}
                          {effectiveStealth && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>Title &amp; domain hidden</span>
                            </>
                          )}
                          {(rule.exceptions?.length || 0) > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>
                                {rule.exceptions.length}{' '}
                                {rule.exceptions.length === 1 ? 'exception' : 'exceptions'}
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          onDeleteRule(rule.id);
                          if (isExpanded) {
                            setExpandedRuleId(null);
                            setRulePinError(null);
                          }
                        }}
                        aria-label={`Remove ${rule.pattern}`}
                        className="p-1.5 rounded-lg text-[var(--latch-muted)] hover:text-red-500 hover:bg-red-500/10 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setExpandedRuleId(isExpanded ? null : rule.id);
                          setNewPinValue('');
                          setRulePinError(null);
                          setExceptionInput('');
                        }}
                        aria-expanded={isExpanded}
                        style={
                          isExpanded
                            ? {
                                borderColor: 'var(--latch-accent)',
                                backgroundColor:
                                  'color-mix(in srgb, var(--latch-accent) 14%, transparent)',
                                boxShadow:
                                  '0 0 0 1px color-mix(in srgb, var(--latch-accent) 26%, transparent)',
                                color: 'var(--latch-text)',
                              }
                            : undefined
                        }
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs transition-colors cursor-pointer ${
                          isExpanded
                            ? 'font-semibold'
                            : 'font-medium border-[var(--latch-border)] text-[var(--latch-muted)] hover:text-[var(--latch-text)] hover:bg-[var(--latch-surface-2)]/60'
                        }`}
                      >
                        <SlidersHorizontal
                          className="w-3.5 h-3.5"
                          style={isExpanded ? { color: 'var(--latch-accent)' } : undefined}
                        />
                        <span>Configure</span>
                      </button>

                      <ToggleSwitch
                        checked={rule.enabled}
                        onChange={(enabled) => onUpdateRule(rule.id, { enabled })}
                        ariaLabel={`Toggle ${rule.pattern}`}
                      />
                    </div>
                  </div>

                  <AnimatedDrawer open={isExpanded}>
                    <div className="px-5 pb-4 pt-3.5 border-t border-[var(--latch-border)]/45 space-y-3.5 text-xs">
                      <div className="grid grid-cols-1 md:grid-cols-2">
                        {/* Row 1 Col 1: Unlock */}
                        <div className="pb-3 md:pt-0 md:pb-3 md:pr-5 border-b border-[var(--latch-border)]/75 md:border-r flex flex-col justify-center gap-1 min-w-0">
                          <div className="flex items-center justify-between gap-3 flex-nowrap min-w-0">
                            <div className="inline-flex items-center gap-1.5 text-[var(--latch-muted)] font-medium min-w-0">
                              <span>Unlock</span>
                              {authDirty && <EditedTag />}
                            </div>
                            <div className="flex items-center justify-end gap-1.5 flex-wrap min-w-0">
                              <LatchSelect<RuleAuthType>
                                value={rule.authType}
                                options={[
                                  { value: 'master', label: 'Master Password' },
                                  { value: 'custom-pin', label: 'Custom Password' },
                                ]}
                                onChange={(nextType) => {
                                  setRulePinError(null);
                                  if (nextType === 'master') {
                                    onUpdateRule(rule.id, {
                                      authType: 'master',
                                      pinHash: null,
                                      pinSalt: null,
                                    });
                                  } else {
                                    onUpdateRule(rule.id, { authType: 'custom-pin' });
                                  }
                                }}
                                ariaLabel={`Unlock method for ${rule.pattern}`}
                                menuAlign="right"
                                className={`h-[34px] py-0 shrink-0 ${
                                  rule.authType === 'custom-pin' ? 'w-[148px] px-2.5' : 'w-[212px] px-3'
                                }`}
                              />

                              {rule.authType === 'custom-pin' && (
                                <>
                                  <div className="w-28 h-[34px] shrink-0 rounded-xl border border-transparent bg-[var(--latch-surface-2)] flex items-center focus-within:border-[var(--latch-accent)]">
                                    <input
                                      type={showInlinePin ? 'text' : 'password'}
                                      value={newPinValue}
                                      onChange={(e) => {
                                        setNewPinValue(e.target.value);
                                        if (rulePinError) setRulePinError(null);
                                      }}
                                      onKeyDown={(e) => {
                                        if (e.key === 'Enter') {
                                          e.preventDefault();
                                          handleSaveInlinePin(rule.id);
                                        }
                                      }}
                                      placeholder={rule.pinHash ? 'New (4+)' : '4+ chars'}
                                      className="flex-1 min-w-0 bg-transparent pl-2.5 pr-0.5 py-1 text-xs outline-none"
                                    />
                                    <button
                                      type="button"
                                      onClick={() => setShowInlinePin((s) => !s)}
                                      aria-label={showInlinePin ? 'Hide password' : 'Show password'}
                                      className="px-1.5 py-1 text-[var(--latch-muted)] hover:text-[var(--latch-text)] cursor-pointer shrink-0"
                                    >
                                      {showInlinePin ? (
                                        <EyeOff className="w-3.5 h-3.5" />
                                      ) : (
                                        <Eye className="w-3.5 h-3.5" />
                                      )}
                                    </button>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => handleSaveInlinePin(rule.id)}
                                    style={{
                                      backgroundColor: 'var(--latch-accent)',
                                      color: 'var(--latch-accent-fg)',
                                    }}
                                    className={`h-[34px] shrink-0 px-3 rounded-xl text-xs font-semibold cursor-pointer transition-opacity ${
                                      newPinValue.trim().length < 4 ? 'opacity-65 hover:opacity-90' : ''
                                    }`}
                                  >
                                    {rule.pinHash ? 'Update' : 'Save'}
                                  </button>
                                </>
                              )}
                            </div>
                          </div>
                          {rule.authType === 'custom-pin' &&
                            newPinValue.trim().length > 0 &&
                            newPinValue.trim().length < 4 && (
                              <span className="text-right text-[11px] font-medium text-amber-500 whitespace-nowrap">
                                Min 4 chars ({newPinValue.trim().length}/4)
                              </span>
                            )}
                        </div>

                        {/* Row 1 Col 2: Auto-lock */}
                        <div className="py-3 md:pt-0 md:pb-3 md:pl-5 border-b border-[var(--latch-border)]/75 flex items-center justify-between gap-3 min-w-0">
                          <div className="inline-flex items-center gap-2 text-[var(--latch-muted)] font-medium min-w-0">
                            <span>Auto-lock</span>
                            {idleDirty && <EditedTag />}
                          </div>
                          <IdleMinutesSelector
                            allowGlobal
                            value={rule.inactivityMinutes}
                            onChange={(val) =>
                              onUpdateRule(rule.id, {
                                inactivityMinutes: val,
                              })
                            }
                            ariaLabel={`Auto-lock after inactivity for ${rule.pattern}`}
                            className="w-[212px] shrink-0"
                          />
                        </div>

                        {/* Row 2 Col 1: Color */}
                        <div className="py-3 md:pr-5 border-b border-[var(--latch-border)]/75 md:border-r flex items-center justify-between gap-3 min-w-0">
                          <div className="inline-flex items-center gap-2 text-[var(--latch-muted)] font-medium min-w-0">
                            <span>Color</span>
                            {colorDirty && <EditedTag />}
                          </div>
                          <ThematicColorPicker
                            color={rule.useThemeColor ? themeAccentColor : rule.accentColors[0]}
                            onChange={(hex) =>
                              onUpdateRule(rule.id, {
                                useThemeColor: false,
                                accentColors: [hex, deriveSecondaryColor(hex)],
                              })
                            }
                            variant="pill"
                            align="right"
                            themeColor={themeAccentColor}
                            isThemeSelected={Boolean(rule.useThemeColor)}
                            themeLabel="Use Theme Color"
                            onSelectThemeColor={() =>
                              onUpdateRule(rule.id, {
                                useThemeColor: true,
                                accentColors: [
                                  themeAccentColor,
                                  deriveSecondaryColor(themeAccentColor),
                                ],
                              })
                            }
                            ariaLabel={`Lock screen color for ${rule.pattern}`}
                            buttonClassName="w-[212px] justify-between shrink-0"
                          />
                        </div>

                        {/* Row 2 Col 2: Hide title & domain */}
                        <div className="py-3 md:pl-5 border-b border-[var(--latch-border)]/75 flex items-center justify-between gap-3 min-w-0">
                          <div className="inline-flex items-center gap-2 text-[var(--latch-muted)] font-medium min-w-0">
                            <span>Hide title &amp; domain</span>
                            {stealthDirty && <EditedTag />}
                          </div>
                          <LatchSelect<RuleStealthMode>
                            value={ruleStealthVal}
                            options={[
                              { value: 'default', label: `${globalStealthLabel} (Global)` },
                              { value: 'show', label: 'Off' },
                              { value: 'hide', label: 'Hidden' },
                            ]}
                            onChange={(mode) =>
                              onUpdateRule(rule.id, {
                                stealthMode: mode,
                                stealthCloak: mode === 'hide',
                              })
                            }
                            ariaLabel={`Hide tab title and domain for ${rule.pattern}`}
                            menuAlign="right"
                            className="w-[212px] h-[34px] py-0 px-3 shrink-0"
                          />
                        </div>

                        {/* Row 3 Col 1: Auto-lock on tab switch */}
                        <div className="py-3 md:pt-3 md:pb-0 md:pr-5 border-b md:border-b-0 border-[var(--latch-border)]/75 md:border-r flex items-center justify-between gap-3 min-w-0">
                          <div className="inline-flex items-center gap-2 text-[var(--latch-muted)] font-medium min-w-0">
                            <span>Auto-lock on tab switch</span>
                            {tabSwitchDirty && <EditedTag />}
                          </div>
                          <LatchSelect<RuleTabSwitchMode>
                            value={ruleTabSwitchVal}
                            options={[
                              { value: 'default', label: `${globalTabSwitchLabel} (Global)` },
                              { value: 'on', label: 'On' },
                              { value: 'off', label: 'Off' },
                            ]}
                            onChange={(mode) =>
                              onUpdateRule(rule.id, { lockOnTabSwitchMode: mode })
                            }
                            ariaLabel={`Auto-lock on tab switch for ${rule.pattern}`}
                            menuAlign="right"
                            className="w-[212px] h-[34px] py-0 px-3 shrink-0"
                          />
                        </div>

                        {/* Row 3 Col 2: Pause tab & audio */}
                        <div className="pt-3 md:pl-5 flex items-center justify-between gap-3 min-w-0">
                          <div className="inline-flex items-center gap-2 text-[var(--latch-muted)] font-medium min-w-0">
                            <span>Pause tab &amp; audio</span>
                            {mutePauseDirty && <EditedTag />}
                          </div>
                          <LatchSelect<RuleMutePauseMode>
                            value={ruleMutePauseVal}
                            options={[
                              { value: 'default', label: `${globalMutePauseLabel} (Global)` },
                              { value: 'on', label: 'On' },
                              { value: 'off', label: 'Off' },
                            ]}
                            onChange={(mode) =>
                              onUpdateRule(rule.id, { muteAndPauseMode: mode })
                            }
                            ariaLabel={`Pause tab activity and silence audio for ${rule.pattern}`}
                            menuAlign="right"
                            className="w-[212px] h-[34px] py-0 px-3 shrink-0"
                          />
                        </div>
                      </div>

                      {rulePinError && <p className="text-xs text-red-500">{rulePinError}</p>}

                      {/* Whitelist / Exact-Path Exceptions */}
                      <div className="pt-2.5 border-t border-[var(--latch-border)]/50 flex flex-wrap items-center justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-2 min-w-0 flex-1">
                          <span className="inline-flex items-center gap-1.5 text-[var(--latch-muted)] shrink-0">
                            <span>Exceptions (always open):</span>
                            {exceptionsDirty && <EditedTag />}
                          </span>
                          {(rule.exceptions || []).map((exc) => (
                            <span
                              key={exc}
                              className="inline-flex items-center gap-1 rounded-full border border-[var(--latch-border)] bg-[var(--latch-surface-2)] px-2.5 py-1 text-[11px] font-medium text-[var(--latch-text)]"
                            >
                              <span>{exc}</span>
                              <button
                                type="button"
                                onClick={() => handleRemoveException(rule, exc)}
                                aria-label={`Remove exception ${exc}`}
                                className="text-[var(--latch-muted)] hover:text-red-500 cursor-pointer"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            </span>
                          ))}
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <input
                            type="text"
                            value={exceptionInput}
                            onChange={(e) => setExceptionInput(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                handleAddException(rule);
                              }
                            }}
                            placeholder="e.g. /messages or sub.site.com"
                            className="w-52 rounded-lg border border-transparent bg-[var(--latch-surface-2)] px-2.5 py-1.5 text-xs text-[var(--latch-text)] outline-none focus:border-[var(--latch-accent)]"
                          />
                          <button
                            type="button"
                            onClick={() => handleAddException(rule)}
                            disabled={!normalizeExceptionPattern(exceptionInput)}
                            className="px-2.5 py-1.5 rounded-lg border border-[var(--latch-border)] bg-[var(--latch-surface-2)]/70 text-xs font-medium text-[var(--latch-text)] hover:bg-[var(--latch-surface-2)] disabled:opacity-40 cursor-pointer transition-colors"
                          >
                            Allow
                          </button>
                        </div>
                      </div>
                    </div>
                  </AnimatedDrawer>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
