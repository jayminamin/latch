import React, { useEffect, useRef, useState } from 'react';
import { Eye, EyeOff, Lock, LockOpen } from 'lucide-react';
import {
  AppearanceConfig,
  LockBackgroundPattern,
  RuleAuthType,
  SecurityQuestionItem,
  SiteRule,
} from '../types/latch';
import {
  deriveSecondaryColor,
  deriveSiteColors,
  extractDomain,
  getContrastText,
  hexToRgba,
  resolveDarkBgPalette,
  resolveLightBgPalette,
  verifySecret,
} from '../utils/crypto';
import { MinutesInput } from './MinutesInput';
import { HoverTip } from './HoverTip';

interface LiquidGlassGateProps {
  targetLabel: string;
  domain: string;
  mode: 'site' | 'tab' | 'extensions' | 'session' | 'settings' | 'profile';
  appearance: AppearanceConfig;
  matchedRule: SiteRule | null;
  masterHash: string | null;
  masterSalt: string | null;
  customAuthType?: RuleAuthType;
  customPinHash?: string | null;
  customPinSalt?: string | null;
  customAccentColor?: string | null;
  profileLockAuthType?: RuleAuthType;
  profileLockPinHash?: string | null;
  profileLockPinSalt?: string | null;
  securityQuestions?: SecurityQuestionItem[];
  stealthHideDomain?: boolean;
  onUnlockSuccess: (overrideMinutes?: number | null) => void;
  onToggleStealthHide?: (enableHide: boolean) => void;
  onSetMasterQuick?: (password: string) => Promise<void>;
  onResetRulePin?: (ruleId: string, newPin: string) => Promise<void>;
  onResetCustomPin?: (newPin: string) => Promise<void>;
  onResetProfilePin?: (newPin: string) => Promise<void>;
  compact?: boolean;
  desktopLayout?: boolean;
  coverOnly?: boolean;
  previewOnly?: boolean;
}

function getPatternOverlayStyle(
  pattern: LockBackgroundPattern,
  isDark: boolean,
  opacityPercent = 75
): React.CSSProperties | null {
  const line = isDark ? 'rgba(242, 236, 228, 0.12)' : 'rgba(24, 25, 28, 0.11)';
  const strong = isDark ? 'rgba(242, 236, 228, 0.2)' : 'rgba(24, 25, 28, 0.17)';
  const opacity = Math.max(0, Math.min(100, opacityPercent)) / 100;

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
      const stroke = isDark ? 'rgba(242,236,228,0.22)' : 'rgba(24,25,28,0.19)';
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
      const stroke = isDark ? 'rgba(242,236,228,0.16)' : 'rgba(24,25,28,0.14)';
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

export const LiquidGlassGate: React.FC<LiquidGlassGateProps> = ({
  targetLabel,
  domain,
  mode,
  appearance,
  matchedRule,
  masterHash,
  masterSalt,
  customAuthType,
  customPinHash,
  customPinSalt,
  customAccentColor = null,
  profileLockAuthType = 'master',
  profileLockPinHash = null,
  profileLockPinSalt = null,
  securityQuestions = [],
  stealthHideDomain = false,
  onUnlockSuccess,
  onToggleStealthHide,
  onSetMasterQuick,
  onResetRulePin,
  onResetCustomPin,
  onResetProfilePin,
  compact = false,
  desktopLayout = false,
  coverOnly = false,
  previewOnly = false,
}) => {
  const [secret, setSecret] = useState('');
  const [showSecret, setShowSecret] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [errorGlow, setErrorGlow] = useState(false);
  const errorGlowTimerRef = useRef<number | null>(null);
  const [shaking, setShaking] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const [isUnlocking, setIsUnlocking] = useState(false);
  const [unlockTimed, setUnlockTimed] = useState(false);
  const [unlockMinutes, setUnlockMinutes] = useState<number>(15);
  const [newMaster, setNewMaster] = useState('');
  const [nowClock, setNowClock] = useState<Date>(() => new Date());

  // Recovery flow state
  const [recoveryMode, setRecoveryMode] = useState<'none' | 'questions' | 'reset' | 'unavailable'>('none');
  const [answers, setAnswers] = useState<string[]>([]);
  const [recoverySecret, setRecoverySecret] = useState('');
  const [recoveryConfirm, setRecoveryConfirm] = useState('');
  const [showRecoverySecret, setShowRecoverySecret] = useState(false);

  const showClock = (mode !== 'profile' || coverOnly) && Boolean(appearance.showLockClock);

  useEffect(() => {
    return () => {
      if (errorGlowTimerRef.current !== null) {
        window.clearTimeout(errorGlowTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!showClock) return;
    setNowClock(new Date());
    const id = window.setInterval(() => setNowClock(new Date()), 1000);
    return () => window.clearInterval(id);
  }, [showClock]);

  const isDark = appearance.theme === 'dark';
  const darkPalette = resolveDarkBgPalette(appearance.darkBgColor);
  const lightPalette = resolveLightBgPalette(appearance.lightBgColor);
  const surfacePalette = isDark ? darkPalette : lightPalette;
  const gateRootStyle: React.CSSProperties = {
    backgroundColor: surfacePalette.bg,
  };
  const rawLayout = appearance.lockLayout || 'glass-card';
  const layout =
    mode === 'profile'
      ? rawLayout === 'inset-banner'
        ? 'inset-banner'
        : 'glass-card'
      : rawLayout;
  const bgPattern = appearance.bgPattern || 'none';
  const resolvedCustomType: RuleAuthType =
    customAuthType ?? (mode === 'profile' ? profileLockAuthType : 'master');
  const resolvedCustomHash =
    customPinHash !== undefined ? customPinHash : mode === 'profile' ? profileLockPinHash : null;
  const resolvedCustomSalt =
    customPinSalt !== undefined ? customPinSalt : mode === 'profile' ? profileLockPinSalt : null;
  const isGuardMode = mode === 'profile' || mode === 'settings' || mode === 'extensions';
  const usesGuardCustomPin = Boolean(
    isGuardMode && resolvedCustomType === 'custom-pin' && resolvedCustomHash && resolvedCustomSalt
  );
  const usesCustomPass = Boolean(
    usesGuardCustomPin || (matchedRule?.authType === 'custom-pin' && matchedRule.pinHash)
  );
  const isSiteSpecific =
    (mode === 'site' || mode === 'tab' || mode === 'session') &&
    !/^(chrome|edge|brave|opera|vivaldi|arc|chromium|comet|thorium|sidekick|whale|browser|devtools):/i.test(
      domain
    );
  const accent = appearance.accentColor || '#E07A4B';
  const [primaryColor, secondaryColor] = appearance.useAccentOnly
    ? [accent, accent]
    : isGuardMode && customAccentColor
      ? [customAccentColor, deriveSecondaryColor(customAccentColor)]
      : isSiteSpecific
        ? matchedRule?.useThemeColor
          ? [accent, deriveSecondaryColor(accent)]
          : matchedRule?.accentColors || deriveSiteColors(domain)
        : [accent, accent];

  const needsInitialMaster = !previewOnly && !usesCustomPass && !masterHash;
  const authModeBadge = usesCustomPass ? 'Custom' : 'Master';
  const patternOpacity = appearance.bgPatternOpacity ?? 75;
  const lockScale = Math.max(0.5, Math.min(2.5, appearance.lockScale ?? 1));
  const scaleStyle: React.CSSProperties = lockScale !== 1 ? { zoom: lockScale } : {};
  const patternStyle = getPatternOverlayStyle(bgPattern, isDark, patternOpacity);
  const grainOpacity = (Math.max(0, Math.min(100, patternOpacity)) / 100) * (isDark ? 0.65 : 0.26);

  const clearErrorState = () => {
    if (errorGlowTimerRef.current !== null) {
      window.clearTimeout(errorGlowTimerRef.current);
      errorGlowTimerRef.current = null;
    }
    setErrorGlow(false);
    setErrorMsg(null);
  };

  const triggerShake = (msg: string) => {
    if (errorGlowTimerRef.current !== null) {
      window.clearTimeout(errorGlowTimerRef.current);
    }
    setErrorMsg(msg);
    setErrorGlow(true);
    errorGlowTimerRef.current = window.setTimeout(() => {
      setErrorGlow(false);
      errorGlowTimerRef.current = null;
    }, 2000);
    setShaking(false);
    requestAnimationFrame(() => setShaking(true));
  };

  const resetRecoveryState = () => {
    setRecoveryMode('none');
    setAnswers([]);
    setRecoverySecret('');
    setRecoveryConfirm('');
    clearErrorState();
  };

  const handleOpenRecovery = () => {
    if (previewOnly) return;
    clearErrorState();
    if (securityQuestions.length > 0) {
      setAnswers(securityQuestions.map(() => ''));
      setRecoveryMode('questions');
    } else {
      setRecoveryMode('unavailable');
    }
  };

  const handleVerifyQuestions = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsVerifying(true);
    let allValid = securityQuestions.length > 0;
    for (let i = 0; i < securityQuestions.length; i++) {
      const normalized = (answers[i] || '').trim().toLowerCase();
      const ok = await verifySecret(
        normalized,
        securityQuestions[i].answerHash,
        securityQuestions[i].answerSalt
      );
      if (!ok) {
        allValid = false;
        break;
      }
    }
    setIsVerifying(false);

    if (!allValid) {
      triggerShake('One or more answers do not match.');
      return;
    }

    clearErrorState();
    setRecoverySecret('');
    setRecoveryConfirm('');
    setRecoveryMode('reset');
  };

  const showDurationPicker =
    !needsInitialMaster &&
    (mode === 'site' || mode === 'session' || mode === 'extensions' || mode === 'settings');
  const showHideButton =
    !needsInitialMaster &&
    Boolean(onToggleStealthHide) &&
    (mode === 'site' ||
      mode === 'tab' ||
      mode === 'session' ||
      mode === 'extensions' ||
      mode === 'settings');

  const triggerReleaseAndUnlock = (overrideMinutes?: number | null, callback?: () => void) => {
    clearErrorState();
    setShaking(false);
    setIsUnlocking(true);
    window.setTimeout(() => {
      if (callback) {
        callback();
      } else {
        onUnlockSuccess(overrideMinutes);
      }
    }, 200);
  };

  const handleSaveRecoveredCredential = async (e: React.FormEvent) => {
    e.preventDefault();
    if (recoverySecret.trim().length < 4) {
      triggerShake('Password must be 4+ characters.');
      return;
    }
    if (recoverySecret !== recoveryConfirm) {
      triggerShake('Entries do not match.');
      return;
    }

    setIsVerifying(true);
    const guardResetHandler = onResetCustomPin || (mode === 'profile' ? onResetProfilePin : undefined);
    if (usesGuardCustomPin && guardResetHandler) {
      await guardResetHandler(recoverySecret.trim());
    } else if (usesCustomPass && matchedRule && onResetRulePin) {
      await onResetRulePin(matchedRule.id, recoverySecret.trim());
    } else if (onSetMasterQuick) {
      await onSetMasterQuick(recoverySecret.trim());
    }
    setIsVerifying(false);
    resetRecoveryState();
    triggerReleaseAndUnlock(showDurationPicker ? (unlockTimed ? unlockMinutes : null) : undefined);
  };

  const verifyCurrentCredential = async (): Promise<boolean> => {
    let ok = false;
    if (usesGuardCustomPin && resolvedCustomHash && resolvedCustomSalt) {
      ok = await verifySecret(secret, resolvedCustomHash, resolvedCustomSalt);
    } else if (usesCustomPass && matchedRule) {
      ok = await verifySecret(secret, matchedRule.pinHash, matchedRule.pinSalt);
    }
    if (!ok && masterHash) {
      ok = await verifySecret(secret, masterHash, masterSalt);
    }
    return ok;
  };

  const handleHideTitleClick = () => {
    if (previewOnly || isUnlocking || isVerifying || !onToggleStealthHide || stealthHideDomain) return;
    clearErrorState();
    setShaking(false);
    onToggleStealthHide(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (previewOnly || isUnlocking || isVerifying) return;
    if (needsInitialMaster && onSetMasterQuick) {
      if (newMaster.trim().length < 4) {
        setNewMaster('');
        triggerShake('Minimum 4 characters.');
        return;
      }
      setIsVerifying(true);
      await onSetMasterQuick(newMaster.trim());
      setIsVerifying(false);
      setNewMaster('');
      triggerReleaseAndUnlock(undefined);
      return;
    }

    if (!secret.trim()) {
      triggerShake('Enter password.');
      return;
    }

    setIsVerifying(true);
    const ok = await verifyCurrentCredential();
    setIsVerifying(false);

    if (!ok) {
      setSecret('');
      triggerShake('Incorrect password.');
      return;
    }

    setSecret('');
    triggerReleaseAndUnlock(showDurationPicker ? (unlockTimed ? unlockMinutes : null) : undefined);
  };

  const cleanDomain = extractDomain(targetLabel || domain) || domain;
  const headingText =
    mode === 'profile'
      ? 'Profile Locked'
      : mode === 'extensions'
        ? stealthHideDomain
          ? 'Protected Tab'
          : 'Admin Guard'
        : mode === 'settings'
          ? stealthHideDomain
            ? 'Protected Tab'
            : 'Latch Settings'
          : stealthHideDomain
            ? 'Protected Tab'
            : cleanDomain ||
              (mode === 'session'
                ? 'Session Locked'
                : mode === 'tab'
                  ? 'Tab Locked'
                  : domain);

  const isStealthSitePrompt =
    stealthHideDomain &&
    (mode === 'site' ||
      mode === 'tab' ||
      mode === 'session' ||
      mode === 'extensions' ||
      mode === 'settings');

  const bloomOpacityPrimary =
    appearance.glowIntensity === 'vivid'
      ? isDark
        ? 0.72
        : 0.44
      : isDark
        ? 0.44
        : 0.24;

  const bloomOpacitySecondary =
    appearance.glowIntensity === 'vivid'
      ? isDark
        ? 0.56
        : 0.34
      : isDark
        ? 0.32
        : 0.18;

  const buttonTextColor = getContrastText(primaryColor);

  const renderPatternLayer = (insetScale = 1) => {
    if (bgPattern === 'none') return null;
    if (bgPattern === 'grain') {
      return (
        <div
          className={`gradient-noise absolute inset-0 ${
            isDark ? 'mix-blend-soft-light' : 'mix-blend-multiply'
          }`}
          style={{ opacity: grainOpacity * insetScale }}
        />
      );
    }
    if (!patternStyle) return null;
    return (
      <div
        className="absolute inset-0"
        style={{
          ...patternStyle,
          opacity: ((patternStyle.opacity as number) ?? 0.75) * insetScale,
        }}
      />
    );
  };

  const animateGlow = appearance.animateGlow !== false;

  const renderGradientBackdrop = () => (
    <div className="absolute inset-0 pointer-events-none overflow-hidden">
      {isDark ? (
        <>
          <div
            className={`${animateGlow ? 'animate-orb-a ' : ''}absolute -top-36 -right-12 w-[560px] h-[520px] rounded-full blur-[108px] transition-colors duration-500`}
            style={{
              background: `radial-gradient(circle, rgba(242,236,228,0.62) 0%, ${secondaryColor} 38%, ${primaryColor} 78%, transparent 100%)`,
              opacity: bloomOpacityPrimary,
            }}
          />
          <div
            className={`${animateGlow ? 'animate-orb-b ' : ''}absolute -bottom-28 -left-24 w-[480px] h-[440px] rounded-full blur-[120px] transition-colors duration-500`}
            style={{
              background: primaryColor,
              opacity: bloomOpacitySecondary,
            }}
          />
          <div
            className="absolute inset-x-0 bottom-0 h-[50%]"
            style={{
              background: `linear-gradient(to top, ${darkPalette.bg} 22%, transparent 100%)`,
            }}
          />
        </>
      ) : (
        <>
          <div
            className={`${animateGlow ? 'animate-orb-a ' : ''}absolute -top-28 left-[12%] w-[540px] h-[470px] rounded-full blur-[100px] transition-colors duration-500`}
            style={{
              background: secondaryColor,
              opacity: bloomOpacityPrimary,
            }}
          />
          <div
            className={`${animateGlow ? 'animate-orb-b ' : ''}absolute -bottom-28 right-[8%] w-[520px] h-[450px] rounded-full blur-[110px] transition-colors duration-500`}
            style={{
              background: primaryColor,
              opacity: bloomOpacitySecondary,
            }}
          />
        </>
      )}

      {renderPatternLayer(1)}
    </div>
  );

  const formatClockParts = () => {
    const timeStr = nowClock.toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    });
    const weekdayStr = nowClock.toLocaleDateString([], { weekday: 'long' });
    const monthDayStr = nowClock.toLocaleDateString([], { month: 'short', day: 'numeric' });
    const fullDateStr = `${weekdayStr}, ${monthDayStr}`;
    return { timeStr, weekdayStr, monthDayStr, fullDateStr };
  };

  const renderLockClock = (
    align: 'center' | 'left' | 'right' = 'center',
    largeHero = false
  ) => {
    if (!showClock) return null;
    const { timeStr, fullDateStr } = formatClockParts();
    return (
      <div
        className={`select-none ${
          align === 'center'
            ? 'text-center'
            : align === 'right'
              ? 'text-right'
              : 'text-left'
        }`}
      >
        <div
          className={`font-display font-bold tracking-[-0.04em] tabular-nums whitespace-nowrap leading-[0.94] ${
            desktopLayout
              ? largeHero
                ? 'text-[88px]'
                : 'text-[74px]'
              : compact
                ? largeHero
                  ? 'text-[56px] sm:text-[66px]'
                  : 'text-[48px] sm:text-[58px]'
                : largeHero
                  ? 'text-[64px] sm:text-[78px] md:text-[88px]'
                  : 'text-[56px] sm:text-[68px] md:text-[74px]'
          }`}
        >
          {timeStr}
        </div>
        <div
          className={`font-medium tracking-[0.01em] mt-2.5 ${
            desktopLayout ? 'text-[15px]' : compact ? 'text-xs' : 'text-sm sm:text-[15px]'
          } ${
            isDark ? 'text-[#F2ECE4]/70' : 'text-[#18191C]/65'
          }`}
        >
          {fullDateStr}
        </div>
      </div>
    );
  };

  if (coverOnly) {
    return (
      <div
        style={gateRootStyle}
        className={`relative w-full h-full flex flex-col items-center justify-center overflow-hidden select-none transition-colors duration-300 ${
          compact ? 'min-h-[340px] p-5' : 'min-h-[500px] p-8'
        } ${isDark ? 'text-[#F2ECE4]' : 'text-[#18191C]'}`}
      >
        {renderGradientBackdrop()}
        <div
          style={scaleStyle}
          className="relative z-10 flex flex-col items-center justify-center gap-4 text-center"
        >
          {renderLockClock('center')}
          <h1
            className={`font-display font-semibold tracking-tight ${
              showClock
                ? compact
                  ? 'text-xl sm:text-2xl'
                  : 'text-[26px] sm:text-[32px]'
                : compact
                  ? 'text-2xl sm:text-[28px]'
                  : 'text-[32px] sm:text-[38px]'
            }`}
          >
            Profile Locked
          </h1>
        </div>
      </div>
    );
  }

  // Clean inline recovery overlay used across layouts when triggered
  if (recoveryMode !== 'none') {
    const fieldClass = `w-full rounded-full px-4 py-3 text-sm outline-none transition-colors ${
      isDark
        ? 'bg-[#F2ECE4]/[0.08] text-[#F2ECE4] placeholder:text-[#9397A1] focus:bg-[#F2ECE4]/[0.13]'
        : 'bg-[#18191C]/[0.05] text-[#18191C] placeholder:text-[#6D7078] focus:bg-[#18191C]/[0.08]'
    }`;

    return (
      <div
        style={gateRootStyle}
        className={`relative w-full h-full flex items-center justify-center overflow-hidden select-none transition-colors duration-300 ${
          compact ? 'min-h-[340px] p-5' : 'min-h-[500px] p-8'
        } ${isDark ? 'text-[#F2ECE4]' : 'text-[#18191C]'}`}
      >
        {renderGradientBackdrop()}
        <div
          style={{
            ...scaleStyle,
            backgroundColor: hexToRgba(surfacePalette.surface, isDark ? 0.85 : 0.84),
          }}
          className={`relative z-10 w-full max-w-[380px] rounded-[28px] px-7 py-7 border backdrop-blur-2xl ${
            isDark
              ? 'border-[#F2ECE4]/12 shadow-[0_24px_64px_rgba(0,0,0,0.48)]'
              : 'border-white/80 shadow-[0_24px_70px_rgba(24,25,28,0.08)]'
          } ${shaking ? 'animate-latch-shake' : ''}`}
        >
          <div className="flex items-center justify-between gap-2 mb-4">
            <h2 className="font-display text-lg font-semibold tracking-tight">
              {recoveryMode === 'questions'
                ? 'Recovery Questions'
                : recoveryMode === 'reset'
                  ? usesGuardCustomPin
                    ? mode === 'profile'
                      ? 'Reset Profile Password'
                      : mode === 'settings'
                        ? 'Reset Settings Password'
                        : 'Reset Extensions Password'
                    : usesCustomPass
                      ? 'Reset Site Password'
                      : 'Reset Master Password'
                  : 'Recovery'}
            </h2>
            <button
              type="button"
              onClick={resetRecoveryState}
              className={`text-xs font-medium cursor-pointer ${
                isDark ? 'text-[#9397A1] hover:text-[#F2ECE4]' : 'text-[#6D7078] hover:text-[#18191C]'
              }`}
            >
              Back
            </button>
          </div>

          {errorMsg && (
            <p className={`mb-3 text-xs font-medium ${isDark ? 'text-red-300' : 'text-red-600'}`}>
              {errorMsg}
            </p>
          )}

          {recoveryMode === 'unavailable' && (
            <div className="space-y-4">
              <p className={`text-xs leading-relaxed ${isDark ? 'text-[#9397A1]' : 'text-[#6D7078]'}`}>
                {usesCustomPass && masterHash
                  ? 'No Recovery Questions configured yet. Enter your Master Password on the previous screen to unlock this site, or set Recovery Questions in Security.'
                  : 'No Recovery Questions configured yet. Set up Recovery Questions in Security to recover forgotten passwords.'}
              </p>
              <button
                type="button"
                onClick={resetRecoveryState}
                className="w-full rounded-full py-3 px-5 text-sm font-semibold cursor-pointer hover:brightness-110 transition-all"
                style={{
                  background: `linear-gradient(135deg, ${primaryColor} 0%, ${secondaryColor} 100%)`,
                  color: buttonTextColor,
                }}
              >
                Return to Unlock
              </button>
            </div>
          )}

          {recoveryMode === 'questions' && (
            <form onSubmit={handleVerifyQuestions} className="space-y-3">
              {securityQuestions.map((item, idx) => (
                <div key={idx} className="space-y-1.5">
                  <label className="block text-xs font-medium opacity-80">{item.question}</label>
                  <input
                    type="text"
                    value={answers[idx] || ''}
                    onChange={(e) => {
                      const next = [...answers];
                      next[idx] = e.target.value;
                      setAnswers(next);
                      if (errorMsg) setErrorMsg(null);
                    }}
                    placeholder="Answer"
                    className={fieldClass}
                  />
                </div>
              ))}
              <button
                type="submit"
                disabled={isVerifying}
                className="w-full rounded-full py-3 px-5 text-sm font-semibold cursor-pointer hover:brightness-110 transition-all mt-1"
                style={{
                  background: `linear-gradient(135deg, ${primaryColor} 0%, ${secondaryColor} 100%)`,
                  color: buttonTextColor,
                }}
              >
                Verify Answers
              </button>
            </form>
          )}

          {recoveryMode === 'reset' && (
            <form onSubmit={handleSaveRecoveredCredential} className="space-y-3">
              <div
                className={`w-full rounded-full flex items-center transition-colors ${
                  isDark
                    ? 'bg-[#F2ECE4]/[0.08] focus-within:bg-[#F2ECE4]/[0.13]'
                    : 'bg-[#18191C]/[0.05] focus-within:bg-[#18191C]/[0.08]'
                }`}
              >
                <input
                  type={showRecoverySecret ? 'text' : 'password'}
                  value={recoverySecret}
                  onChange={(e) => {
                    setRecoverySecret(e.target.value);
                    if (errorMsg) setErrorMsg(null);
                  }}
                  placeholder={
                    usesGuardCustomPin
                      ? mode === 'profile'
                        ? 'New Profile Password (4+ chars)'
                        : mode === 'settings'
                          ? 'New Settings Password (4+ chars)'
                          : 'New Extensions Password (4+ chars)'
                      : usesCustomPass
                        ? 'New Site Password (4+ chars)'
                        : 'New Master Password (4+ chars)'
                  }
                  className={`flex-1 min-w-0 bg-transparent pl-4 pr-2 py-3 text-sm outline-none ${
                    isDark
                      ? 'text-[#F2ECE4] placeholder:text-[#9397A1]'
                      : 'text-[#18191C] placeholder:text-[#6D7078]'
                  }`}
                />
                <button
                  type="button"
                  onClick={() => setShowRecoverySecret((s) => !s)}
                  aria-label={showRecoverySecret ? 'Hide password' : 'Show password'}
                  className={`px-3.5 py-2.5 cursor-pointer shrink-0 ${
                    isDark ? 'text-[#9397A1] hover:text-[#F2ECE4]' : 'text-[#6D7078] hover:text-[#18191C]'
                  }`}
                >
                  {showRecoverySecret ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              <div
                className={`w-full rounded-full flex items-center transition-colors ${
                  isDark
                    ? 'bg-[#F2ECE4]/[0.08] focus-within:bg-[#F2ECE4]/[0.13]'
                    : 'bg-[#18191C]/[0.05] focus-within:bg-[#18191C]/[0.08]'
                }`}
              >
                <input
                  type={showRecoverySecret ? 'text' : 'password'}
                  value={recoveryConfirm}
                  onChange={(e) => {
                    setRecoveryConfirm(e.target.value);
                    if (errorMsg) setErrorMsg(null);
                  }}
                  placeholder={
                    usesGuardCustomPin
                      ? mode === 'profile'
                        ? 'Confirm Profile Password'
                        : mode === 'settings'
                          ? 'Confirm Settings Password'
                          : 'Confirm Extensions Password'
                      : usesCustomPass
                        ? 'Confirm Site Password'
                        : 'Confirm Master Password'
                  }
                  className={`flex-1 min-w-0 bg-transparent pl-4 pr-2 py-3 text-sm outline-none ${
                    isDark
                      ? 'text-[#F2ECE4] placeholder:text-[#9397A1]'
                      : 'text-[#18191C] placeholder:text-[#6D7078]'
                  }`}
                />
                <button
                  type="button"
                  onClick={() => setShowRecoverySecret((s) => !s)}
                  aria-label={showRecoverySecret ? 'Hide password' : 'Show password'}
                  className={`px-3.5 py-2.5 cursor-pointer shrink-0 ${
                    isDark ? 'text-[#9397A1] hover:text-[#F2ECE4]' : 'text-[#6D7078] hover:text-[#18191C]'
                  }`}
                >
                  {showRecoverySecret ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              <button
                type="submit"
                disabled={isVerifying}
                className="w-full rounded-full py-3 px-5 text-sm font-semibold cursor-pointer hover:brightness-110 transition-all"
                style={{
                  background: `linear-gradient(135deg, ${primaryColor} 0%, ${secondaryColor} 100%)`,
                  color: buttonTextColor,
                }}
              >
                Save &amp; Unlock
              </button>
            </form>
          )}
        </div>
      </div>
    );
  }

  const renderCredentialInput = (extraClass = '') => {
    const toneClass = errorGlow
      ? isDark
        ? 'text-[#F2ECE4] placeholder:text-red-300'
        : 'text-[#18191C] placeholder:text-red-600'
      : isDark
        ? 'text-[#F2ECE4] placeholder:text-[#9397A1]'
        : 'text-[#18191C] placeholder:text-[#6D7078]';

    return needsInitialMaster ? (
      <input
        type={showSecret ? 'text' : 'password'}
        value={newMaster}
        onChange={(e) => {
          setNewMaster(e.target.value);
          if (errorMsg || errorGlow) clearErrorState();
        }}
        placeholder={errorMsg || 'Create password'}
        aria-label="Create Master Password"
        className={`${extraClass} ${toneClass} transition-colors duration-300`}
      />
    ) : (
      <input
        type={showSecret ? 'text' : 'password'}
        value={secret}
        onChange={(e) => {
          setSecret(e.target.value);
          if (errorMsg || errorGlow) clearErrorState();
        }}
        placeholder={errorMsg || 'Enter Password'}
        aria-label="Password"
        className={`${extraClass} ${toneClass} transition-colors duration-300`}
      />
    );
  };

  const renderModePill = () =>
    needsInitialMaster ? null : (
      <span
        className={`shrink-0 mr-1 px-2 py-0.5 rounded-full text-[10px] font-medium uppercase tracking-wider ${
          isDark
            ? 'bg-[#F2ECE4]/[0.08] text-[#9397A1]'
            : 'bg-[#18191C]/[0.06] text-[#6D7078]'
        }`}
      >
        {authModeBadge}
      </span>
    );

  const renderDurationSelector = (compactInline = false) => {
    if (!showDurationPicker) return null;
    const durationTip = `Unlocks this page for a fixed ${unlockMinutes} minutes regardless of activity, then re-locks automatically—even while you're active.`;
    return (
      <div className={`flex justify-center ${compactInline ? '' : 'pt-0.5'}`}>
        <div className="inline-flex items-center justify-center gap-2.5 px-2 py-0.5 select-none">
          <span
            className={`inline-flex items-center gap-[2px] text-xs font-medium ${
              isDark ? 'text-[#9397A1]' : 'text-[#6D7078]'
            }`}
          >
            <span
              onClick={() => setUnlockTimed((v) => !v)}
              className="cursor-pointer"
            >
              Unlock for
            </span>
            <HoverTip
              tip={durationTip}
              themeMode={isDark ? 'dark' : 'light'}
            >
              <MinutesInput
                value={unlockMinutes}
                onChange={(mins) => {
                  setUnlockMinutes(mins);
                  setUnlockTimed(true);
                }}
                ariaLabel="Unlock duration minutes"
                themeMode={isDark ? 'dark' : 'light'}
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
            tip={durationTip}
            themeMode={isDark ? 'dark' : 'light'}
          >
            <button
              type="button"
              role="switch"
              aria-checked={unlockTimed}
              aria-label={`Unlock for ${unlockMinutes} min`}
              onClick={() => setUnlockTimed((v) => !v)}
              style={unlockTimed ? { backgroundColor: primaryColor } : undefined}
              className={`relative inline-flex h-[22px] w-[38px] shrink-0 items-center rounded-full border transition-colors duration-200 cursor-pointer focus:outline-none ${
                unlockTimed
                  ? 'border-transparent'
                  : isDark
                    ? 'bg-[#F2ECE4]/12 border-[#F2ECE4]/15'
                    : 'bg-[#18191C]/12 border-[#18191C]/12'
              }`}
            >
              <span
                className={`pointer-events-none inline-block h-4 w-4 rounded-full bg-white shadow-sm transform transition-transform duration-200 ${
                  unlockTimed ? 'translate-x-[18px]' : 'translate-x-[2px]'
                }`}
              />
            </button>
          </HoverTip>
        </div>
      </div>
    );
  };

  const renderUtilityFooter = (align: 'center' | 'left' = 'center', inlineCompact = false) =>
    !needsInitialMaster ? (
      <div
        className={`${inlineCompact ? '' : 'pt-1 '}flex items-center gap-3 flex-wrap ${
          align === 'center' ? 'justify-center' : 'justify-start'
        }`}
      >
        <button
          type="button"
          onClick={handleOpenRecovery}
          className={`text-[11px] font-medium cursor-pointer transition-colors ${
            isDark ? 'text-[#9397A1] hover:text-[#F2ECE4]' : 'text-[#6D7078] hover:text-[#18191C]'
          }`}
        >
          Forgot password?
        </button>
        {showHideButton && (
          <>
            <span
              className={`h-3 w-px ${isDark ? 'bg-[#F2ECE4]/15' : 'bg-[#18191C]/15'}`}
              aria-hidden="true"
            />
            {stealthHideDomain ? (
              <span
                aria-disabled="true"
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-medium cursor-default select-none ${
                  isDark
                    ? 'border-[#F2ECE4]/14 bg-[#F2ECE4]/[0.06] text-[#B6BAC4]'
                    : 'border-[#18191C]/16 bg-[#18191C]/[0.06] text-[#4E5159]'
                }`}
              >
                <EyeOff className="w-3 h-3" />
                <span>Title hidden</span>
              </span>
            ) : (
              <button
                type="button"
                onClick={handleHideTitleClick}
                disabled={isVerifying || isUnlocking}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-medium cursor-pointer transition-all disabled:opacity-60 ${
                  isDark
                    ? 'border-[#F2ECE4]/14 text-[#9397A1] hover:text-[#F2ECE4] hover:border-[#F2ECE4]/30'
                    : 'border-[#18191C]/14 text-[#6D7078] hover:text-[#18191C] hover:border-[#18191C]/30'
                }`}
              >
                <EyeOff className="w-3 h-3" />
                <span>Hide title</span>
              </button>
            )}
          </>
        )}
      </div>
    ) : null;

  const renderStealthNote = (_className = '') => null;

  const renderSplitPasswordField = (
    shellClass?: string,
    large = false,
    shellStyle?: React.CSSProperties
  ) => (
    <div
      style={shellStyle}
      className={
        shellClass ||
        `w-full flex items-center rounded-full transition-all duration-300 ${
          errorGlow ? 'ring-1 ring-inset ring-red-500/65 shadow-[0_0_16px_rgba(239,68,68,0.22)] ' : ''
        }${
          isDark
            ? 'bg-[#F2ECE4]/[0.08] focus-within:bg-[#F2ECE4]/[0.13]'
            : 'bg-[#18191C]/[0.045] focus-within:bg-[#18191C]/[0.075]'
        }`
      }
    >
      {renderCredentialInput(
        `flex-1 min-w-0 bg-transparent pl-5 pr-2 ${
          large ? 'py-4 text-[15px]' : 'py-3.5 text-sm'
        } outline-none`
      )}
      {renderModePill()}
      <button
        type="button"
        onClick={() => setShowSecret((s) => !s)}
        aria-label={showSecret ? 'Hide password' : 'Show password'}
        className={`pl-2 pr-4 ${
          large ? 'py-4' : 'py-3.5'
        } shrink-0 rounded-r-full flex items-center justify-center transition-colors cursor-pointer ${
          isDark
            ? 'text-[#9397A1] hover:text-[#F2ECE4]'
            : 'text-[#6D7078] hover:text-[#18191C]'
        }`}
      >
        {showSecret ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
      </button>
    </div>
  );

  const renderUnlockButton = (large = false) => (
    <button
      type="submit"
      disabled={isVerifying || isUnlocking}
      className={`w-full inline-flex items-center justify-center gap-2 rounded-full ${
        large ? 'py-4 px-7 text-[15px]' : 'py-3.5 px-6 text-sm'
      } font-semibold tracking-tight transition-all duration-150 cursor-pointer hover:brightness-110 active:scale-[0.99] disabled:opacity-80`}
      style={{
        background: `radial-gradient(circle at 50% 50%, rgba(255,255,255,0.28) 0%, transparent 66%), linear-gradient(135deg, ${primaryColor} 0%, ${secondaryColor} 100%)`,
        color: buttonTextColor,
        boxShadow: `0 12px 28px -8px ${primaryColor}77`,
      }}
    >
      {isUnlocking ? (
        <>
          <LockOpen className="w-4 h-4 animate-check-pop" />
          <span>Unlocked</span>
        </>
      ) : (
        <>
          <Lock className="w-3.5 h-3.5 opacity-90" />
          <span>{needsInitialMaster ? 'Save & Unlock' : 'Unlock'}</span>
        </>
      )}
    </button>
  );

  // 2. Editorial Split Card Layout (Two-column gradient showcase + matte unlock controls)
  if (layout === 'editorial-split') {
    const {
      timeStr: splitTime,
      weekdayStr: splitWeekday,
      monthDayStr: splitMonthDay,
    } = formatClockParts();
    return (
      <div
        style={gateRootStyle}
        className={`relative w-full h-full flex items-center justify-center overflow-hidden select-none transition-colors duration-300 ${
          compact ? 'min-h-[340px] p-4 sm:p-5' : 'min-h-[500px] p-6 sm:p-8'
        } ${isDark ? 'text-[#F2ECE4]' : 'text-[#18191C]'}`}
      >
        {renderGradientBackdrop()}

        <div
          style={scaleStyle}
          className={`${isUnlocking ? 'animate-latch-release' : 'animate-lock-enter'} relative z-10 w-full ${
            compact ? 'max-w-[660px]' : 'max-w-[740px]'
          } flex flex-col items-center`}
        >
          <div
            style={{ backgroundColor: surfacePalette.surface }}
            className={`w-full rounded-[28px] p-2.5 border flex ${
              desktopLayout ? 'flex-row' : 'flex-col sm:flex-row'
            } items-stretch gap-2.5 transition-all ${
              isDark
                ? 'border-[#F2ECE4]/12 shadow-[0_28px_72px_rgba(0,0,0,0.48)]'
                : 'border-[#E0DDD4]/90 shadow-[0_24px_70px_rgba(24,25,28,0.08)]'
            } ${shaking ? 'animate-latch-shake' : ''}`}
          >
            <div
              className={`relative rounded-[18px] overflow-hidden shrink-0 flex flex-col ${
                showClock ? 'justify-between' : 'justify-end'
              } ${
                desktopLayout
                  ? 'w-[308px] min-h-[320px] p-7'
                  : compact
                    ? 'w-full sm:w-[235px] min-h-[150px] sm:min-h-[268px] p-5'
                    : 'w-full sm:w-[280px] md:w-[308px] min-h-[168px] sm:min-h-[320px] p-6 sm:p-7'
              }`}
              style={{
                background: `radial-gradient(circle at 88% 12%, rgba(255,255,255,0.24) 0%, transparent 56%), linear-gradient(145deg, ${primaryColor} 0%, ${secondaryColor} 100%)`,
                color: buttonTextColor,
                boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.22)',
              }}
            >
              {renderPatternLayer(0.65)}
              {showClock && (
                <div className="relative z-10">
                  <div
                    className={`font-display font-bold tracking-[-0.04em] tabular-nums whitespace-nowrap leading-[0.94] ${
                      desktopLayout
                        ? 'text-[58px]'
                        : compact
                          ? 'text-[40px] sm:text-[46px]'
                          : 'text-[46px] sm:text-[54px]'
                    }`}
                  >
                    {splitTime}
                  </div>
                  <div className="text-xs sm:text-[13px] font-medium opacity-80 mt-2">
                    {splitWeekday}, {splitMonthDay}
                  </div>
                </div>
              )}

              <div className="relative z-10 pt-5">
                <h2
                  className={`font-display leading-[1.1] font-semibold tracking-tight text-balance break-words max-w-full ${
                    !showClock
                      ? desktopLayout
                        ? 'text-[32px]'
                        : compact
                          ? 'text-2xl sm:text-[26px]'
                          : 'text-[26px] sm:text-[32px]'
                      : desktopLayout
                        ? 'text-[23px] opacity-95'
                        : 'text-lg sm:text-[22px] opacity-95'
                  }`}
                >
                  {headingText}
                </h2>
              </div>
            </div>

            <div
              className={`flex-1 min-w-0 flex flex-col justify-center ${
                desktopLayout
                  ? 'px-7 py-6'
                  : compact
                    ? 'px-4 py-4 sm:px-5 sm:py-5'
                    : 'px-4 py-4 sm:px-7 sm:py-6'
              }`}
            >
              <form onSubmit={handleSubmit} className="w-full max-w-[336px] mx-auto">
                <div className="space-y-1 mb-5">
                  <p className="font-display text-[22px] font-semibold tracking-tight leading-tight">
                    {needsInitialMaster ? 'Create Master Password' : 'Unlock'}
                  </p>
                  <p className={`text-xs ${isDark ? 'text-[#9397A1]' : 'text-[#6D7078]'}`}>
                    {needsInitialMaster
                      ? 'Set a master password to secure protected tabs'
                      : 'Enter your password to continue'}
                  </p>
                </div>
                <div className="space-y-3">
                  {renderSplitPasswordField()}
                  {renderUnlockButton()}
                  {renderDurationSelector(true)}
                  {renderUtilityFooter('center', true)}
                </div>
              </form>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // 3. Minimal Floating Spotlight Layout (No Card Container)
  if (layout === 'minimal-spotlight') {
    return (
      <div
        style={gateRootStyle}
        className={`relative w-full h-full flex flex-col items-center justify-center overflow-hidden select-none transition-colors duration-300 ${
          compact ? 'min-h-[340px] p-5' : 'min-h-[500px] p-8'
        } ${isDark ? 'text-[#F2ECE4]' : 'text-[#18191C]'}`}
      >
        {renderGradientBackdrop()}

        <div
          style={scaleStyle}
          className={`${isUnlocking ? 'animate-latch-release' : 'animate-lock-enter'} relative z-10 w-full flex flex-col items-center text-center`}
        >
          {showClock && (
            <div className="mb-3">
              {renderLockClock('center', true)}
            </div>
          )}

          <form
            onSubmit={handleSubmit}
            className={`w-full max-w-[356px] flex flex-col items-center text-center ${
              shaking ? 'animate-latch-shake' : ''
            }`}
          >
            {showClock && (
              <div
                className={`w-8 h-px mx-auto mb-3 ${
                  isDark ? 'bg-[#F2ECE4]/20' : 'bg-[#18191C]/20'
                }`}
              />
            )}

            <h2
              className={`font-display font-semibold tracking-tight text-balance break-words max-w-full leading-[1.12] mb-5 ${
                !showClock
                  ? desktopLayout
                    ? 'text-[34px]'
                    : compact
                      ? 'text-2xl sm:text-[28px]'
                      : 'text-3xl sm:text-[34px]'
                  : desktopLayout
                    ? 'text-[23px]'
                    : 'text-xl sm:text-[23px]'
              }`}
            >
              {headingText}
            </h2>

            <div className="w-full space-y-3">
              {renderSplitPasswordField(
                `w-full flex items-center rounded-full backdrop-blur-2xl border transition-all duration-300 ${
                  errorGlow
                    ? 'border-red-500/70 shadow-[0_0_16px_rgba(239,68,68,0.22)] '
                    : isDark
                      ? 'border-[#F2ECE4]/14 focus-within:border-[#F2ECE4]/32 '
                      : 'border-white/80 '
                }`,
                false,
                { backgroundColor: hexToRgba(surfacePalette.surface, isDark ? 0.68 : 0.78) }
              )}
              {renderUnlockButton()}
              {renderDurationSelector()}
              {renderUtilityFooter('center')}
            </div>
          </form>
        </div>
      </div>
    );
  }

  // 4. Bottom Bar Layout ('compact-bar')
  if (layout === 'compact-bar') {
    return (
      <div
        style={gateRootStyle}
        className={`relative w-full h-full flex flex-col items-center justify-between overflow-hidden select-none transition-colors duration-300 ${
          compact ? 'min-h-[340px] px-5 py-8' : 'min-h-[500px] px-8 py-14'
        } ${isDark ? 'text-[#F2ECE4]' : 'text-[#18191C]'}`}
      >
        {renderGradientBackdrop()}

        <div
          className={`relative z-10 flex-1 flex flex-col items-center justify-center text-center max-w-2xl px-4 space-y-3 ${
            isUnlocking ? 'animate-latch-release' : ''
          }`}
          style={scaleStyle}
        >
          {renderLockClock('center', true)}
          <h2
            className={`font-display font-semibold tracking-tight text-balance break-words max-w-full leading-[1.12] ${
              !showClock
                ? desktopLayout
                  ? 'text-[40px]'
                  : compact
                    ? 'text-2xl sm:text-3xl'
                    : 'text-3xl sm:text-[36px] md:text-[40px]'
                : desktopLayout
                  ? 'text-3xl'
                  : 'text-2xl sm:text-3xl'
            }`}
          >
            {headingText}
          </h2>
          {renderStealthNote()}
        </div>

        <div
          className={`${isUnlocking ? 'animate-latch-release' : 'animate-lock-enter'} relative z-10 w-full max-w-[520px] flex flex-col items-center gap-2.5`}
          style={scaleStyle}
        >
          <form
            onSubmit={handleSubmit}
            style={{ backgroundColor: hexToRgba(surfacePalette.surface, 0.82) }}
            className={`w-full ${desktopLayout ? 'rounded-full' : 'rounded-3xl sm:rounded-full'} p-1.5 backdrop-blur-2xl border transition-all duration-300 ${
              errorGlow
                ? 'border-red-500/70 shadow-[0_0_18px_rgba(239,68,68,0.24)] '
                : isDark
                  ? 'border-[#F2ECE4]/14 shadow-[0_24px_64px_rgba(0,0,0,0.48)] '
                  : 'border-white/80 shadow-[0_20px_60px_rgba(24,25,28,0.1)] '
            } ${shaking ? 'animate-latch-shake' : ''}`}
          >
            <div className={`flex ${desktopLayout ? 'flex-row' : 'flex-col sm:flex-row'} items-stretch gap-1.5`}>
              <div className="flex-1 flex items-center min-w-0">
                {renderCredentialInput(
                  'flex-1 min-w-0 bg-transparent pl-5 pr-2 py-3 text-sm outline-none'
                )}
                {renderModePill()}
                <button
                  type="button"
                  onClick={() => setShowSecret((s) => !s)}
                  aria-label={showSecret ? 'Hide password' : 'Show password'}
                  className={`p-2.5 rounded-full transition-colors cursor-pointer shrink-0 ${
                    isDark
                      ? 'text-[#9397A1] hover:text-[#F2ECE4]'
                      : 'text-[#6D7078] hover:text-[#18191C]'
                  }`}
                >
                  {showSecret ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>

              <button
                type="submit"
                disabled={isVerifying || isUnlocking}
                className="inline-flex items-center justify-center gap-1.5 rounded-full py-3 px-7 text-sm font-semibold tracking-tight transition-all duration-150 cursor-pointer hover:brightness-110 active:scale-[0.99] disabled:opacity-80 shrink-0 whitespace-nowrap"
                style={{
                  background: `linear-gradient(135deg, ${primaryColor} 0%, ${secondaryColor} 100%)`,
                  color: buttonTextColor,
                }}
              >
                {isUnlocking ? (
                  <>
                    <LockOpen className="w-3.5 h-3.5 animate-check-pop" />
                    <span>Unlocked</span>
                  </>
                ) : (
                  <>
                    <Lock className="w-3.5 h-3.5 opacity-90" />
                    <span>{needsInitialMaster ? 'Save & Unlock' : 'Unlock'}</span>
                  </>
                )}
              </button>
            </div>
          </form>
          <div className="flex flex-col items-center gap-2">
            {renderDurationSelector(true)}
            {renderUtilityFooter('center', true)}
          </div>
        </div>
      </div>
    );
  }

  // 5. Docked Side Panel Layout ('side-sheet')
  if (layout === 'side-sheet') {
    return (
      <div
        style={gateRootStyle}
        className={`relative w-full h-full flex ${
          desktopLayout ? 'flex-row' : 'flex-col sm:flex-row'
        } items-stretch justify-between overflow-hidden select-none transition-colors duration-300 ${
          compact ? 'min-h-[340px]' : 'min-h-[500px]'
        } ${isDark ? 'text-[#F2ECE4]' : 'text-[#18191C]'}`}
      >
        {renderGradientBackdrop()}

        <div
          className={`relative z-10 flex-1 flex flex-col justify-center ${
            desktopLayout ? 'px-14 py-12' : 'p-8 sm:px-14 sm:py-12'
          } min-w-0`}
        >
          <div
            className={`space-y-6 ${isUnlocking ? 'animate-latch-release' : ''}`}
            style={scaleStyle}
          >
            {showClock && (
              <div>
                {renderLockClock('left', true)}
              </div>
            )}

            <div>
              <h2
                className={`font-display leading-[1.08] font-semibold tracking-tight text-balance break-words max-w-full ${
                  !showClock
                    ? desktopLayout
                      ? 'text-[44px]'
                      : compact
                        ? 'text-2xl sm:text-3xl'
                        : 'text-3xl sm:text-[38px] md:text-[44px]'
                    : desktopLayout
                      ? 'text-[30px]'
                      : 'text-2xl sm:text-[28px] md:text-[30px]'
                }`}
              >
                {headingText}
              </h2>
            </div>
          </div>
        </div>

        <aside
          style={{ backgroundColor: hexToRgba(surfacePalette.surface, isDark ? 0.76 : 0.80) }}
          className={`relative z-10 ${
            desktopLayout
              ? 'w-[460px] p-10 border-l'
              : 'w-full sm:w-[400px] md:w-[440px] lg:w-[460px] p-8 sm:p-10 border-t sm:border-t-0 sm:border-l'
          } shrink-0 flex flex-col justify-center backdrop-blur-2xl ${
            isDark
              ? 'border-[#F2ECE4]/12'
              : 'border-white/80'
          }`}
        >
          <form
            onSubmit={handleSubmit}
            style={scaleStyle}
            className={`${isUnlocking ? 'animate-latch-release' : 'animate-lock-enter'} w-full max-w-[320px] mx-auto ${
              shaking ? 'animate-latch-shake' : ''
            }`}
          >
            <div className="space-y-1 mb-5">
              <p className="font-display text-2xl font-semibold tracking-tight">
                {needsInitialMaster ? 'Create Master Password' : 'Unlock'}
              </p>
              <p className={`text-xs ${isDark ? 'text-[#9397A1]' : 'text-[#6D7078]'}`}>
                {needsInitialMaster
                  ? 'Set a master password to secure protected tabs'
                  : 'Password required to access this page'}
              </p>
            </div>
            <div className="space-y-3">
              {renderSplitPasswordField(undefined, true)}
              {renderUnlockButton(true)}
              {renderDurationSelector()}
              {renderUtilityFooter('center')}
            </div>
          </form>
        </aside>
      </div>
    );
  }

  // 6. Corner Card Layout ('corner-dock')
  if (layout === 'corner-dock') {
    return (
      <div
        style={gateRootStyle}
        className={`relative w-full h-full flex flex-col justify-between overflow-hidden select-none transition-colors duration-300 ${
          desktopLayout ? 'min-h-[500px] p-12' : compact ? 'min-h-[340px] p-5 sm:p-7' : 'min-h-[500px] p-8 sm:p-12'
        } ${isDark ? 'text-[#F2ECE4]' : 'text-[#18191C]'}`}
      >
        {renderGradientBackdrop()}

        <div
          className={`relative z-10 min-w-0 ${isUnlocking ? 'animate-latch-release' : ''}`}
          style={scaleStyle}
        >
          {showClock ? (
            renderLockClock('left', true)
          ) : (
            <div>
              <h2
                className={`font-display font-semibold tracking-tight text-balance break-words max-w-md leading-[1.1] ${
                  desktopLayout
                    ? 'text-[40px]'
                    : compact
                      ? 'text-2xl sm:text-3xl'
                      : 'text-3xl sm:text-[36px] md:text-[40px]'
                }`}
              >
                {headingText}
              </h2>
            </div>
          )}
        </div>

        <div
          className={`${isUnlocking ? 'animate-latch-release' : 'animate-lock-enter'} relative z-10 self-end w-full max-w-[356px] pt-4`}
          style={scaleStyle}
        >
          <form
            onSubmit={handleSubmit}
            style={{ backgroundColor: hexToRgba(surfacePalette.surface, isDark ? 0.82 : 0.84) }}
            className={`rounded-[26px] ${desktopLayout ? 'p-6' : 'p-5 sm:p-6'} backdrop-blur-2xl border ${
              isDark
                ? 'border-[#F2ECE4]/12 shadow-[0_24px_64px_rgba(0,0,0,0.45)]'
                : 'border-white/80 shadow-[0_20px_60px_rgba(24,25,28,0.1)]'
            } ${shaking ? 'animate-latch-shake' : ''}`}
          >
            <h3 className="font-display font-semibold tracking-tight text-lg truncate mb-4">
              {showClock ? headingText : needsInitialMaster ? 'Create Master Password' : 'Unlock'}
            </h3>
            <div className="space-y-3">
              {renderSplitPasswordField()}
              {renderUnlockButton()}
              {renderDurationSelector()}
              {renderUtilityFooter('center')}
            </div>
          </form>
        </div>
      </div>
    );
  }

  // 7. Frosted Top Ribbon Layout
  if (layout === 'top-ribbon') {
    return (
      <div
        style={gateRootStyle}
        className={`relative w-full h-full flex flex-col overflow-hidden select-none transition-colors duration-300 ${
          desktopLayout ? 'min-h-[500px] p-9' : compact ? 'min-h-[340px] p-5' : 'min-h-[500px] p-6 sm:p-9'
        } ${isDark ? 'text-[#F2ECE4]' : 'text-[#18191C]'}`}
      >
        {renderGradientBackdrop()}

        <div
          className={`${isUnlocking ? 'animate-latch-release' : 'animate-lock-enter'} relative z-10 w-full max-w-[760px] mx-auto space-y-2.5`}
          style={scaleStyle}
        >
          <form
            onSubmit={handleSubmit}
            style={{ backgroundColor: hexToRgba(surfacePalette.surface, isDark ? 0.82 : 0.84) }}
            className={`w-full ${
              desktopLayout ? 'rounded-full flex-row items-center' : 'rounded-2xl sm:rounded-full flex-col sm:flex-row sm:items-center'
            } px-5 py-3 backdrop-blur-2xl border flex justify-between gap-3 ${
              isDark
                ? 'border-[#F2ECE4]/14 shadow-[0_20px_50px_rgba(0,0,0,0.4)]'
                : 'border-white/80 shadow-[0_18px_48px_rgba(24,25,28,0.08)]'
            } ${shaking ? 'animate-latch-shake' : ''}`}
          >
            <div className="min-w-0 px-1">
              <h2
                className={`font-display font-semibold tracking-tight truncate ${
                  !showClock
                    ? desktopLayout
                      ? 'text-[20px] leading-tight'
                      : 'text-lg sm:text-[20px] leading-tight'
                    : desktopLayout
                      ? 'text-lg'
                      : 'text-base sm:text-lg'
                }`}
              >
                {headingText}
              </h2>
              {renderStealthNote('text-[11px]')}
            </div>

            <div
              className={`flex ${
                desktopLayout ? 'flex-row items-center w-[348px]' : 'flex-col sm:flex-row items-stretch sm:items-center sm:w-[348px]'
              } gap-2 shrink-0`}
            >
              <div
                className={`flex-1 min-w-0 flex items-center rounded-full transition-all duration-300 ${
                  errorGlow ? 'ring-1 ring-inset ring-red-500/65 shadow-[0_0_14px_rgba(239,68,68,0.22)] ' : ''
                }${
                  isDark ? 'bg-[#F2ECE4]/[0.08]' : 'bg-[#18191C]/[0.05]'
                }`}
              >
                {renderCredentialInput(
                  'flex-1 min-w-0 bg-transparent pl-4 pr-1 py-2 text-xs outline-none'
                )}
                {renderModePill()}
                <button
                  type="button"
                  onClick={() => setShowSecret((s) => !s)}
                  aria-label={showSecret ? 'Hide password' : 'Show password'}
                  className={`p-2 rounded-full cursor-pointer ${
                    isDark ? 'text-[#9397A1]' : 'text-[#6D7078]'
                  }`}
                >
                  {showSecret ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
              <button
                type="submit"
                disabled={isVerifying || isUnlocking}
                className="inline-flex items-center justify-center gap-1.5 rounded-full py-2 px-5 text-xs font-semibold cursor-pointer hover:brightness-110 transition-all whitespace-nowrap shrink-0 disabled:opacity-80"
                style={{
                  background: `linear-gradient(135deg, ${primaryColor} 0%, ${secondaryColor} 100%)`,
                  color: buttonTextColor,
                }}
              >
                {isUnlocking ? (
                  <>
                    <LockOpen className="w-3.5 h-3.5 animate-check-pop" />
                    <span>Unlocked</span>
                  </>
                ) : (
                  <>
                    <Lock className="w-3 h-3 opacity-90" />
                    <span>{needsInitialMaster ? 'Save & Unlock' : 'Unlock'}</span>
                  </>
                )}
              </button>
            </div>
          </form>
          <div className="flex flex-col items-center gap-2">
            {renderDurationSelector(true)}
            {renderUtilityFooter('center', true)}
          </div>
        </div>

        {showClock && (
          <div
            className={`relative z-10 flex-1 flex items-center justify-center ${
              isUnlocking ? 'animate-latch-release' : ''
            }`}
            style={scaleStyle}
          >
            {renderLockClock('center', true)}
          </div>
        )}
      </div>
    );
  }

  // 8. Inset Gradient Header Card Layout ('inset-banner')
  if (layout === 'inset-banner') {
    const {
      timeStr: insetTime,
      weekdayStr: insetWeekday,
      monthDayStr: insetMonthDay,
    } = formatClockParts();
    return (
      <div
        style={gateRootStyle}
        className={`relative w-full h-full flex items-center justify-center overflow-hidden select-none transition-colors duration-300 ${
          compact ? 'min-h-[340px] p-5' : 'min-h-[500px] p-8'
        } ${isDark ? 'text-[#F2ECE4]' : 'text-[#18191C]'}`}
      >
        <div className="absolute inset-0 pointer-events-none">{renderPatternLayer(1)}</div>

        <div
          style={scaleStyle}
          className={`${isUnlocking ? 'animate-latch-release' : 'animate-lock-enter'} relative z-10 w-full max-w-[388px] flex flex-col items-center`}
        >
          <div
            style={{ backgroundColor: surfacePalette.surface }}
            className={`w-full rounded-[28px] p-2.5 border transition-all ${
              isDark
                ? 'border-[#F2ECE4]/12 shadow-[0_24px_64px_rgba(0,0,0,0.48)]'
                : 'border-[#E0DDD4]/90 shadow-[0_24px_64px_rgba(24,25,28,0.08)]'
            } ${shaking ? 'animate-latch-shake' : ''}`}
          >
            <div
              className={`relative rounded-[20px] overflow-hidden flex flex-col items-center text-center justify-center px-5 ${
                showClock ? 'min-h-[168px] py-5' : 'min-h-[112px] py-5'
              }`}
              style={{
                background: `radial-gradient(circle at 92% 8%, rgba(255,255,255,0.22) 0%, transparent 56%), linear-gradient(135deg, ${primaryColor} 0%, ${secondaryColor} 100%)`,
                color: buttonTextColor,
                boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.22)',
              }}
            >
              {renderPatternLayer(0.65)}
              {showClock && (
                <div className="relative z-10 flex flex-col items-center text-center mb-2.5">
                  <span className="font-display text-[44px] sm:text-[50px] font-bold tracking-[-0.04em] leading-[0.94] tabular-nums whitespace-nowrap">
                    {insetTime}
                  </span>
                  <div className="text-xs font-medium opacity-82 mt-1.5">
                    {insetWeekday}, {insetMonthDay}
                  </div>
                </div>
              )}
              <h2
                className={`relative z-10 font-display font-semibold tracking-tight text-balance break-words max-w-full ${
                  !showClock
                    ? desktopLayout
                      ? 'text-[27px] leading-[1.15]'
                      : 'text-2xl sm:text-[27px] leading-[1.15]'
                    : 'text-[21px] sm:text-[22px] leading-[1.15]'
                }`}
              >
                {headingText}
              </h2>
            </div>

            <form onSubmit={handleSubmit} className="p-4 pt-4 space-y-3">
              {renderSplitPasswordField()}
              {renderUnlockButton()}
              {renderDurationSelector()}
              {renderUtilityFooter('center')}
            </form>
          </div>
        </div>
      </div>
    );
  }

  // 1. Default: Frosted Card Centered Card ('glass-card')
  return (
    <div
      style={gateRootStyle}
      className={`relative w-full h-full flex items-center justify-center overflow-hidden select-none transition-colors duration-300 ${
        compact ? 'min-h-[340px] p-5' : 'min-h-[500px] p-8'
      } ${isDark ? 'text-[#F2ECE4]' : 'text-[#18191C]'}`}
    >
      {renderGradientBackdrop()}

      <div
        style={scaleStyle}
        className={`${isUnlocking ? 'animate-latch-release' : 'animate-lock-enter'} relative z-10 flex flex-col items-center gap-5`}
      >
        {showClock && renderLockClock('center')}

        <div
          className={`rounded-[34px] p-1.5 transition-all duration-300 ${
            isDark
              ? 'bg-gradient-to-b from-[#F2ECE4]/14 to-[#F2ECE4]/[0.02] shadow-[0_28px_72px_rgba(0,0,0,0.48)]'
              : 'bg-gradient-to-b from-white/95 to-white/45 shadow-[0_24px_70px_rgba(24,25,28,0.08)]'
          }`}
        >
          <div
            style={{ backgroundColor: hexToRgba(surfacePalette.surface, isDark ? 0.84 : 0.82) }}
            className={`w-full max-w-[384px] min-w-[310px] rounded-[28px] px-7 py-7 text-center transition-all duration-200 ${
              isDark
                ? 'border border-[#F2ECE4]/12 backdrop-blur-2xl'
                : 'border border-white/80 backdrop-blur-2xl'
            } ${shaking ? 'animate-latch-shake' : ''}`}
          >
            <h2
              className={`font-display font-semibold tracking-tight text-balance break-words text-center mx-auto mb-5 ${
                desktopLayout
                  ? 'text-[28px] leading-[1.15]'
                  : 'text-[26px] sm:text-[28px] leading-[1.15]'
              }`}
            >
              {headingText}
            </h2>

            <form onSubmit={handleSubmit} className="space-y-3">
              {renderSplitPasswordField()}
              {renderUnlockButton()}
              {renderDurationSelector()}
              {renderUtilityFooter('center')}
            </form>
          </div>
        </div>
      </div>
    </div>
  );
};
