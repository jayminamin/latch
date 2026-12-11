export type ThemeMode = 'light' | 'dark';

export type LockScreenLayout =
  | 'glass-card'
  | 'editorial-split'
  | 'minimal-spotlight'
  | 'compact-bar'
  | 'side-sheet'
  | 'corner-dock'
  | 'top-ribbon'
  | 'inset-banner';

export type LockBackgroundPattern =
  | 'none'
  | 'grain'
  | 'grid'
  | 'dots'
  | 'diagonal'
  | 'crosshatch'
  | 'rings'
  | 'plus'
  | 'waves';

export type RuleAuthType = 'master' | 'custom-pin';

export type ConsoleSection =
  | 'simulator'
  | 'rules'
  | 'security'
  | 'appearance'
  | 'how-it-works'
  | 'export';

export interface SecurityQuestionItem {
  question: string;
  answerHash: string;
  answerSalt: string;
}

export interface AuthConfig {
  masterHash: string | null;
  masterSalt: string | null;
  securityQuestions: SecurityQuestionItem[];
  profileLockAuthType?: RuleAuthType;
  profileLockPinHash?: string | null;
  profileLockPinSalt?: string | null;
  settingsLockAuthType?: RuleAuthType;
  settingsLockPinHash?: string | null;
  settingsLockPinSalt?: string | null;
  extensionsGuardAuthType?: RuleAuthType;
  extensionsGuardPinHash?: string | null;
  extensionsGuardPinSalt?: string | null;
}

export type RuleStealthMode = 'default' | 'hide' | 'show';

export type RuleTabSwitchMode = 'default' | 'on' | 'off';

export type RuleMutePauseMode = 'default' | 'on' | 'off';

export interface AppearanceConfig {
  theme: ThemeMode;
  darkBgColor?: string;
  lightBgColor?: string;
  glowIntensity: 'soft' | 'vivid';
  animateGlow: boolean;
  accentColor: string;
  useAccentOnly: boolean;
  lockLayout: LockScreenLayout;
  bgPattern: LockBackgroundPattern;
  bgPatternOpacity: number;
  lockScale: number;
  showLockClock?: boolean;
}

export interface SiteRule {
  id: string;
  pattern: string;
  label: string;
  enabled: boolean;
  authType: RuleAuthType;
  pinHash: string | null;
  pinSalt: string | null;
  inactivityMinutes: number;
  accentColors: [string, string];
  useThemeColor?: boolean;
  stealthCloak: boolean;
  stealthMode?: RuleStealthMode;
  lockOnTabSwitchMode?: RuleTabSwitchMode;
  muteAndPauseMode?: RuleMutePauseMode;
  exceptions: string[];
  createdAt: number;
}

export interface SecuritySettings {
  globalIdleMinutes: number;
  lockNewTabsForRules?: boolean;
  lockOnTabSwitch?: boolean;
  lockProfileOnStartup: boolean;
  lockOnStartup: boolean;
  lockOnScreenLock: boolean;
  guardExtensionsPage: boolean;
  lockSettingsWithMaster: boolean;
  profileLockColor?: string | null;
  settingsLockColor?: string | null;
  settingsLockIdleMinutes?: number;
  settingsLockStealthMode?: RuleStealthMode;
  settingsLockOnTabSwitchMode?: RuleTabSwitchMode;
  extensionsGuardColor?: string | null;
  extensionsGuardIdleMinutes?: number;
  extensionsGuardStealthMode?: RuleStealthMode;
  extensionsGuardOnTabSwitchMode?: RuleTabSwitchMode;
  muteAndPauseOnLock: boolean;
  stealthCloakGlobal: boolean;
  stealthHideDomain: boolean;
  panicShortcut: string;
}

export interface UnlockGrant {
  key: string;
  grantedAt: number;
  lastActivityAt: number;
  overrideMinutes?: number | null;
}

export interface SimTab {
  id: string;
  title: string;
  url: string;
  domain: string;
  kind: 'media' | 'mail' | 'bank' | 'social' | 'extensions' | 'docs';
  isManuallyLocked: boolean;
  isMutedByLatch: boolean;
  isPlayingMedia: boolean;
  accentColors: [string, string];
}

export interface LatchState {
  auth: AuthConfig;
  appearance: AppearanceConfig;
  rules: SiteRule[];
  settings: SecuritySettings;
  unlockGrants: Record<string, UnlockGrant>;
  sessionLocked: boolean;
  profileLocked: boolean;
}
