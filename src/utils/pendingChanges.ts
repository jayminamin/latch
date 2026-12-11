import {
  AppearanceConfig,
  AuthConfig,
  LatchState,
  RuleMutePauseMode,
  RuleStealthMode,
  RuleTabSwitchMode,
  SecuritySettings,
  SiteRule,
} from '../types/latch';

export type LatchConfigSnapshot = Pick<
  LatchState,
  'auth' | 'appearance' | 'rules' | 'settings'
>;

export interface PendingChangeItem {
  id: string;
  section: string;
  label: string;
  detail?: string;
}

export type GuardId = 'profile' | 'settings' | 'extensions';
export type GuardField = 'enabled' | 'auth' | 'idle' | 'color' | 'stealth' | 'tabSwitch';
export type RuleField =
  | 'enabled'
  | 'auth'
  | 'idle'
  | 'color'
  | 'stealth'
  | 'tabSwitch'
  | 'mutePause'
  | 'exceptions';
export type AppearanceField =
  | 'theme'
  | 'darkBgColor'
  | 'lightBgColor'
  | 'accentColor'
  | 'useAccentOnly'
  | 'glowIntensity'
  | 'animateGlow'
  | 'bgPattern'
  | 'bgPatternOpacity'
  | 'lockLayout'
  | 'showLockClock'
  | 'lockScale';
export type SecurityField =
  | 'globalIdleMinutes'
  | 'lockNewTabsForRules'
  | 'lockOnTabSwitch'
  | 'lockOnScreenLock'
  | 'lockProfileOnStartup'
  | 'lockSettingsWithMaster'
  | 'guardExtensionsPage'
  | 'muteAndPauseOnLock'
  | 'stealthGlobal'
  | 'masterPassword'
  | 'securityQuestions';

export function normalizeStealthMode(
  mode?: RuleStealthMode,
  legacyCloak?: boolean
): RuleStealthMode {
  if (mode === 'default' || mode === 'hide' || mode === 'show') return mode;
  return legacyCloak ? 'hide' : 'default';
}

export function normalizeTabSwitchMode(mode?: RuleTabSwitchMode): RuleTabSwitchMode {
  if (mode === 'default' || mode === 'on' || mode === 'off') return mode;
  return 'default';
}

export function normalizeMutePauseMode(mode?: RuleMutePauseMode): RuleMutePauseMode {
  if (mode === 'default' || mode === 'on' || mode === 'off') return mode;
  return 'default';
}

function normHex(hex?: string | null): string {
  return (hex || '').trim().toUpperCase();
}

export function isRuleFieldEdited(
  saved: SiteRule | undefined,
  draft: SiteRule,
  field: RuleField
): boolean {
  if (!saved) return false;
  switch (field) {
    case 'enabled':
      return Boolean(saved.enabled) !== Boolean(draft.enabled);
    case 'auth':
      return (
        (saved.authType === 'custom-pin' ? 'custom-pin' : 'master') !==
          (draft.authType === 'custom-pin' ? 'custom-pin' : 'master') ||
        (saved.pinHash || null) !== (draft.pinHash || null) ||
        (saved.pinSalt || null) !== (draft.pinSalt || null)
      );
    case 'idle':
      return (saved.inactivityMinutes ?? 0) !== (draft.inactivityMinutes ?? 0);
    case 'color': {
      const savedTheme = Boolean(saved.useThemeColor);
      const draftTheme = Boolean(draft.useThemeColor);
      if (savedTheme !== draftTheme) return true;
      if (savedTheme && draftTheme) return false;
      return normHex(saved.accentColors?.[0]) !== normHex(draft.accentColors?.[0]);
    }
    case 'stealth':
      return (
        normalizeStealthMode(saved.stealthMode, saved.stealthCloak) !==
        normalizeStealthMode(draft.stealthMode, draft.stealthCloak)
      );
    case 'tabSwitch':
      return (
        normalizeTabSwitchMode(saved.lockOnTabSwitchMode) !==
        normalizeTabSwitchMode(draft.lockOnTabSwitchMode)
      );
    case 'mutePause':
      return (
        normalizeMutePauseMode(saved.muteAndPauseMode) !==
        normalizeMutePauseMode(draft.muteAndPauseMode)
      );
    case 'exceptions':
      return (
        JSON.stringify(saved.exceptions || []) !==
        JSON.stringify(draft.exceptions || [])
      );
  }
}

export function isRuleEdited(
  saved: SiteRule | undefined,
  draft: SiteRule
): boolean {
  if (!saved) return true;
  return (
    isRuleFieldEdited(saved, draft, 'enabled') ||
    isRuleFieldEdited(saved, draft, 'auth') ||
    isRuleFieldEdited(saved, draft, 'idle') ||
    isRuleFieldEdited(saved, draft, 'color') ||
    isRuleFieldEdited(saved, draft, 'stealth') ||
    isRuleFieldEdited(saved, draft, 'tabSwitch') ||
    isRuleFieldEdited(saved, draft, 'mutePause') ||
    isRuleFieldEdited(saved, draft, 'exceptions')
  );
}

export function isGuardFieldEdited(
  savedAuth: AuthConfig | undefined,
  savedSettings: SecuritySettings | undefined,
  draftAuth: AuthConfig,
  draftSettings: SecuritySettings,
  guardId: GuardId,
  field: GuardField
): boolean {
  if (!savedAuth || !savedSettings) return false;
  if (guardId === 'profile') {
    switch (field) {
      case 'enabled':
        return (
          Boolean(savedSettings.lockProfileOnStartup) !==
          Boolean(draftSettings.lockProfileOnStartup)
        );
      case 'auth':
        return (
          (savedAuth.profileLockAuthType === 'custom-pin'
            ? 'custom-pin'
            : 'master') !==
            (draftAuth.profileLockAuthType === 'custom-pin'
              ? 'custom-pin'
              : 'master') ||
          (savedAuth.profileLockPinHash || null) !==
            (draftAuth.profileLockPinHash || null) ||
          (savedAuth.profileLockPinSalt || null) !==
            (draftAuth.profileLockPinSalt || null)
        );
      case 'color':
        return (
          normHex(savedSettings.profileLockColor) !==
          normHex(draftSettings.profileLockColor)
        );
      default:
        return false;
    }
  }
  if (guardId === 'settings') {
    switch (field) {
      case 'enabled':
        return (
          Boolean(savedSettings.lockSettingsWithMaster) !==
          Boolean(draftSettings.lockSettingsWithMaster)
        );
      case 'auth':
        return (
          (savedAuth.settingsLockAuthType === 'custom-pin'
            ? 'custom-pin'
            : 'master') !==
            (draftAuth.settingsLockAuthType === 'custom-pin'
              ? 'custom-pin'
              : 'master') ||
          (savedAuth.settingsLockPinHash || null) !==
            (draftAuth.settingsLockPinHash || null) ||
          (savedAuth.settingsLockPinSalt || null) !==
            (draftAuth.settingsLockPinSalt || null)
        );
      case 'idle':
        return (
          (savedSettings.settingsLockIdleMinutes ?? 0) !==
          (draftSettings.settingsLockIdleMinutes ?? 0)
        );
      case 'color':
        return (
          normHex(savedSettings.settingsLockColor) !==
          normHex(draftSettings.settingsLockColor)
        );
      case 'stealth':
        return (
          normalizeStealthMode(savedSettings.settingsLockStealthMode) !==
          normalizeStealthMode(draftSettings.settingsLockStealthMode)
        );
      case 'tabSwitch':
        return (
          normalizeTabSwitchMode(savedSettings.settingsLockOnTabSwitchMode) !==
          normalizeTabSwitchMode(draftSettings.settingsLockOnTabSwitchMode)
        );
    }
  }
  switch (field) {
    case 'enabled':
      return (
        Boolean(savedSettings.guardExtensionsPage) !==
        Boolean(draftSettings.guardExtensionsPage)
      );
    case 'auth':
      return (
        (savedAuth.extensionsGuardAuthType === 'custom-pin'
          ? 'custom-pin'
          : 'master') !==
          (draftAuth.extensionsGuardAuthType === 'custom-pin'
            ? 'custom-pin'
            : 'master') ||
        (savedAuth.extensionsGuardPinHash || null) !==
          (draftAuth.extensionsGuardPinHash || null) ||
        (savedAuth.extensionsGuardPinSalt || null) !==
          (draftAuth.extensionsGuardPinSalt || null)
      );
    case 'idle':
      return (
        (savedSettings.extensionsGuardIdleMinutes ?? 0) !==
        (draftSettings.extensionsGuardIdleMinutes ?? 0)
      );
    case 'color':
      return (
        normHex(savedSettings.extensionsGuardColor) !==
        normHex(draftSettings.extensionsGuardColor)
      );
    case 'stealth':
      return (
        normalizeStealthMode(savedSettings.extensionsGuardStealthMode) !==
        normalizeStealthMode(draftSettings.extensionsGuardStealthMode)
      );
    case 'tabSwitch':
      return (
        normalizeTabSwitchMode(savedSettings.extensionsGuardOnTabSwitchMode) !==
        normalizeTabSwitchMode(draftSettings.extensionsGuardOnTabSwitchMode)
      );
  }
}

export function isGuardEdited(
  savedAuth: AuthConfig | undefined,
  savedSettings: SecuritySettings | undefined,
  draftAuth: AuthConfig,
  draftSettings: SecuritySettings,
  guardId: GuardId
): boolean {
  return (
    isGuardFieldEdited(savedAuth, savedSettings, draftAuth, draftSettings, guardId, 'enabled') ||
    isGuardFieldEdited(savedAuth, savedSettings, draftAuth, draftSettings, guardId, 'auth') ||
    isGuardFieldEdited(savedAuth, savedSettings, draftAuth, draftSettings, guardId, 'idle') ||
    isGuardFieldEdited(savedAuth, savedSettings, draftAuth, draftSettings, guardId, 'color') ||
    isGuardFieldEdited(savedAuth, savedSettings, draftAuth, draftSettings, guardId, 'stealth') ||
    isGuardFieldEdited(savedAuth, savedSettings, draftAuth, draftSettings, guardId, 'tabSwitch')
  );
}

export function isAppearanceFieldEdited(
  saved: AppearanceConfig | undefined,
  draft: AppearanceConfig,
  field: AppearanceField
): boolean {
  if (!saved) return false;
  switch (field) {
    case 'theme':
      return saved.theme !== draft.theme;
    case 'darkBgColor':
      return normHex(saved.darkBgColor || '#18191C') !== normHex(draft.darkBgColor || '#18191C');
    case 'lightBgColor':
      return normHex(saved.lightBgColor || '#F3F1EC') !== normHex(draft.lightBgColor || '#F3F1EC');
    case 'accentColor':
      return normHex(saved.accentColor) !== normHex(draft.accentColor);
    case 'useAccentOnly':
      return Boolean(saved.useAccentOnly) !== Boolean(draft.useAccentOnly);
    case 'glowIntensity':
      return (saved.glowIntensity || 'vivid') !== (draft.glowIntensity || 'vivid');
    case 'animateGlow':
      return (saved.animateGlow !== false) !== (draft.animateGlow !== false);
    case 'bgPattern':
      return (saved.bgPattern || 'none') !== (draft.bgPattern || 'none');
    case 'bgPatternOpacity':
      return Math.round(saved.bgPatternOpacity ?? 75) !== Math.round(draft.bgPatternOpacity ?? 75);
    case 'lockLayout':
      return (saved.lockLayout || 'glass-card') !== (draft.lockLayout || 'glass-card');
    case 'showLockClock':
      return Boolean(saved.showLockClock) !== Boolean(draft.showLockClock);
    case 'lockScale':
      return Math.round((saved.lockScale ?? 1) * 100) !== Math.round((draft.lockScale ?? 1) * 100);
  }
}

export function isSecurityFieldEdited(
  savedAuth: AuthConfig | undefined,
  savedSettings: SecuritySettings | undefined,
  draftAuth: AuthConfig,
  draftSettings: SecuritySettings,
  field: SecurityField
): boolean {
  if (!savedAuth || !savedSettings) return false;
  switch (field) {
    case 'globalIdleMinutes':
      return savedSettings.globalIdleMinutes !== draftSettings.globalIdleMinutes;
    case 'lockNewTabsForRules':
      return Boolean(savedSettings.lockNewTabsForRules) !== Boolean(draftSettings.lockNewTabsForRules);
    case 'lockOnTabSwitch':
      return Boolean(savedSettings.lockOnTabSwitch) !== Boolean(draftSettings.lockOnTabSwitch);
    case 'lockOnScreenLock':
      return (savedSettings.lockOnScreenLock !== false) !== (draftSettings.lockOnScreenLock !== false);
    case 'lockProfileOnStartup':
      return Boolean(savedSettings.lockProfileOnStartup) !== Boolean(draftSettings.lockProfileOnStartup);
    case 'lockSettingsWithMaster':
      return Boolean(savedSettings.lockSettingsWithMaster) !== Boolean(draftSettings.lockSettingsWithMaster);
    case 'guardExtensionsPage':
      return Boolean(savedSettings.guardExtensionsPage) !== Boolean(draftSettings.guardExtensionsPage);
    case 'muteAndPauseOnLock':
      return Boolean(savedSettings.muteAndPauseOnLock) !== Boolean(draftSettings.muteAndPauseOnLock);
    case 'stealthGlobal':
      return (
        Boolean(savedSettings.stealthCloakGlobal || savedSettings.stealthHideDomain) !==
        Boolean(draftSettings.stealthCloakGlobal || draftSettings.stealthHideDomain)
      );
    case 'masterPassword':
      return (
        (savedAuth.masterHash || null) !== (draftAuth.masterHash || null) ||
        (savedAuth.masterSalt || null) !== (draftAuth.masterSalt || null)
      );
    case 'securityQuestions':
      return (
        JSON.stringify(savedAuth.securityQuestions || []) !==
        JSON.stringify(draftAuth.securityQuestions || [])
      );
  }
}

function formatIdleShort(mins: number): string {
  if (mins === -1) return 'Never';
  if (mins === 0) return 'Off';
  return `${mins}m`;
}

export function summarizePendingChanges(
  saved: LatchConfigSnapshot,
  draft: LatchConfigSnapshot
): PendingChangeItem[] {
  const items: PendingChangeItem[] = [];

  const savedRulesById = new Map(saved.rules.map((r) => [r.id, r]));
  const draftRulesById = new Map(draft.rules.map((r) => [r.id, r]));

  for (const rule of draft.rules) {
    const prev = savedRulesById.get(rule.id);
    if (!prev) {
      items.push({
        id: `rule-add-${rule.id}`,
        section: 'Rules',
        label: `Add ${rule.pattern}`,
        detail: rule.authType === 'custom-pin' ? 'Custom password' : 'Master password',
      });
      continue;
    }
    const parts: string[] = [];
    if (isRuleFieldEdited(prev, rule, 'enabled')) {
      parts.push(rule.enabled ? 'Turned on' : 'Turned off');
    }
    if (isRuleFieldEdited(prev, rule, 'auth')) parts.push('Unlock');
    if (isRuleFieldEdited(prev, rule, 'idle')) parts.push('Auto-lock');
    if (isRuleFieldEdited(prev, rule, 'color')) parts.push('Color');
    if (isRuleFieldEdited(prev, rule, 'stealth')) parts.push('Hide title');
    if (isRuleFieldEdited(prev, rule, 'tabSwitch')) parts.push('Auto-lock on tab switch');
    if (isRuleFieldEdited(prev, rule, 'mutePause')) parts.push('Pause & silence');
    if (isRuleFieldEdited(prev, rule, 'exceptions')) parts.push('Exceptions');
    if (parts.length > 0) {
      items.push({
        id: `rule-edit-${rule.id}`,
        section: 'Rules',
        label: rule.pattern,
        detail: parts.join(', '),
      });
    }
  }

  for (const prev of saved.rules) {
    if (!draftRulesById.has(prev.id)) {
      items.push({
        id: `rule-del-${prev.id}`,
        section: 'Rules',
        label: `Remove ${prev.pattern}`,
      });
    }
  }

  const guardsMeta: { id: GuardId; title: string }[] = [
    { id: 'profile', title: 'Profile Lock' },
    { id: 'settings', title: 'Extension Settings Lock' },
    { id: 'extensions', title: 'Extensions Page Guard' },
  ];
  for (const g of guardsMeta) {
    const parts: string[] = [];
    if (isGuardFieldEdited(saved.auth, saved.settings, draft.auth, draft.settings, g.id, 'enabled')) {
      const nowOn =
        g.id === 'profile'
          ? Boolean(draft.settings.lockProfileOnStartup)
          : g.id === 'settings'
            ? Boolean(draft.settings.lockSettingsWithMaster)
            : Boolean(draft.settings.guardExtensionsPage);
      parts.push(nowOn ? 'Turned on' : 'Turned off');
    }
    if (isGuardFieldEdited(saved.auth, saved.settings, draft.auth, draft.settings, g.id, 'auth')) parts.push('Unlock');
    if (isGuardFieldEdited(saved.auth, saved.settings, draft.auth, draft.settings, g.id, 'idle')) parts.push('Auto-lock');
    if (isGuardFieldEdited(saved.auth, saved.settings, draft.auth, draft.settings, g.id, 'color')) parts.push('Color');
    if (isGuardFieldEdited(saved.auth, saved.settings, draft.auth, draft.settings, g.id, 'stealth')) parts.push('Hide title');
    if (isGuardFieldEdited(saved.auth, saved.settings, draft.auth, draft.settings, g.id, 'tabSwitch')) parts.push('Auto-lock on tab switch');
    if (parts.length > 0) {
      items.push({
        id: `guard-${g.id}`,
        section: 'Guards',
        label: g.title,
        detail: parts.join(', '),
      });
    }
  }

  if (isSecurityFieldEdited(saved.auth, saved.settings, draft.auth, draft.settings, 'globalIdleMinutes')) {
    items.push({
      id: 'sec-idle',
      section: 'Security',
      label: 'Auto-lock after inactivity',
      detail: formatIdleShort(draft.settings.globalIdleMinutes),
    });
  }
  if (isSecurityFieldEdited(saved.auth, saved.settings, draft.auth, draft.settings, 'lockNewTabsForRules')) {
    items.push({
      id: 'sec-new-tabs',
      section: 'Security',
      label: 'Lock newly opened tabs',
      detail: draft.settings.lockNewTabsForRules ? 'On' : 'Off',
    });
  }
  if (isSecurityFieldEdited(saved.auth, saved.settings, draft.auth, draft.settings, 'lockOnTabSwitch')) {
    items.push({
      id: 'sec-tab-switch',
      section: 'Security',
      label: 'Auto-lock tab when switching away',
      detail: draft.settings.lockOnTabSwitch ? 'On' : 'Off',
    });
  }
  if (isSecurityFieldEdited(saved.auth, saved.settings, draft.auth, draft.settings, 'lockOnScreenLock')) {
    items.push({
      id: 'sec-screen-lock',
      section: 'Security',
      label: 'Auto-lock on OS sleep',
      detail: draft.settings.lockOnScreenLock !== false ? 'On' : 'Off',
    });
  }
  if (isSecurityFieldEdited(saved.auth, saved.settings, draft.auth, draft.settings, 'muteAndPauseOnLock')) {
    items.push({
      id: 'sec-mute',
      section: 'Security',
      label: 'Pause tab & silence audio',
      detail: draft.settings.muteAndPauseOnLock ? 'On' : 'Off',
    });
  }
  if (isSecurityFieldEdited(saved.auth, saved.settings, draft.auth, draft.settings, 'stealthGlobal')) {
    const on = Boolean(draft.settings.stealthCloakGlobal || draft.settings.stealthHideDomain);
    items.push({
      id: 'sec-stealth',
      section: 'Security',
      label: 'Hide titles & domains',
      detail: on ? 'On' : 'Off',
    });
  }
  if (isSecurityFieldEdited(saved.auth, saved.settings, draft.auth, draft.settings, 'masterPassword')) {
    items.push({
      id: 'sec-master',
      section: 'Security',
      label: saved.auth.masterHash ? 'Master Password updated' : 'Master Password created',
    });
  }
  if (isSecurityFieldEdited(saved.auth, saved.settings, draft.auth, draft.settings, 'securityQuestions')) {
    items.push({
      id: 'sec-sq',
      section: 'Security',
      label: saved.auth.securityQuestions?.length ? 'Recovery Questions updated' : 'Recovery Questions set',
    });
  }

  if (isAppearanceFieldEdited(saved.appearance, draft.appearance, 'theme')) {
    items.push({
      id: 'app-theme',
      section: 'Theme',
      label: 'Theme',
      detail: draft.appearance.theme === 'dark' ? 'Dark' : 'Light',
    });
  }
  if (isAppearanceFieldEdited(saved.appearance, draft.appearance, 'darkBgColor')) {
    items.push({
      id: 'app-dark-bg',
      section: 'Theme',
      label: 'Background Color (Dark)',
      detail: (draft.appearance.darkBgColor || '#18191C').toUpperCase(),
    });
  }
  if (isAppearanceFieldEdited(saved.appearance, draft.appearance, 'lightBgColor')) {
    items.push({
      id: 'app-light-bg',
      section: 'Theme',
      label: 'Background Color (Light)',
      detail: (draft.appearance.lightBgColor || '#F3F1EC').toUpperCase(),
    });
  }
  if (isAppearanceFieldEdited(saved.appearance, draft.appearance, 'accentColor')) {
    items.push({
      id: 'app-accent',
      section: 'Theme',
      label: 'Accent Color',
      detail: draft.appearance.accentColor.toUpperCase(),
    });
  }
  if (isAppearanceFieldEdited(saved.appearance, draft.appearance, 'useAccentOnly')) {
    items.push({
      id: 'app-accent-only',
      section: 'Theme',
      label: 'Use accent color only',
      detail: draft.appearance.useAccentOnly ? 'On' : 'Off',
    });
  }
  if (isAppearanceFieldEdited(saved.appearance, draft.appearance, 'glowIntensity')) {
    items.push({
      id: 'app-glow',
      section: 'Theme',
      label: 'Gradient Glow',
      detail: draft.appearance.glowIntensity === 'soft' ? 'Soft' : 'Vivid',
    });
  }
  if (isAppearanceFieldEdited(saved.appearance, draft.appearance, 'animateGlow')) {
    items.push({
      id: 'app-anim',
      section: 'Theme',
      label: 'Animate background glow',
      detail: draft.appearance.animateGlow !== false ? 'On' : 'Off',
    });
  }
  if (isAppearanceFieldEdited(saved.appearance, draft.appearance, 'bgPattern')) {
    items.push({
      id: 'app-pat',
      section: 'Theme',
      label: 'Background Pattern',
      detail: draft.appearance.bgPattern || 'none',
    });
  }
  if (isAppearanceFieldEdited(saved.appearance, draft.appearance, 'bgPatternOpacity')) {
    items.push({
      id: 'app-pat-op',
      section: 'Theme',
      label: 'Pattern Opacity',
      detail: `${Math.round(draft.appearance.bgPatternOpacity ?? 75)}%`,
    });
  }
  if (isAppearanceFieldEdited(saved.appearance, draft.appearance, 'lockLayout')) {
    const layoutLabels: Record<string, string> = {
      'glass-card': 'Frosted Card',
      'editorial-split': 'Split Card',
      'minimal-spotlight': 'Minimal',
      'compact-bar': 'Bottom Bar',
      'side-sheet': 'Side Panel',
      'corner-dock': 'Corner Card',
      'top-ribbon': 'Top Bar',
      'inset-banner': 'Banner Card',
    };
    items.push({
      id: 'app-layout',
      section: 'Theme',
      label: 'Lock Screen Layout',
      detail: layoutLabels[draft.appearance.lockLayout] || draft.appearance.lockLayout,
    });
  }
  if (isAppearanceFieldEdited(saved.appearance, draft.appearance, 'showLockClock')) {
    items.push({
      id: 'app-clock',
      section: 'Theme',
      label: 'Large clock on lock screen',
      detail: draft.appearance.showLockClock ? 'On' : 'Off',
    });
  }
  if (isAppearanceFieldEdited(saved.appearance, draft.appearance, 'lockScale')) {
    items.push({
      id: 'app-scale',
      section: 'Theme',
      label: 'Lock Screen Scale',
      detail: `${Math.round((draft.appearance.lockScale ?? 1) * 100)}%`,
    });
  }

  return items;
}
