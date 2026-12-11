import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Moon, Sun } from 'lucide-react';
import {
  AppearanceConfig,
  LockBackgroundPattern,
  LockScreenLayout,
  ThemeMode,
} from '../types/latch';
import {
  DARK_BG_PRESETS,
  LIGHT_BG_PRESETS,
  deriveSiteColors,
  isLightHexColor,
  resolveDarkBgPalette,
  resolveLightBgPalette,
} from '../utils/crypto';
import { isAppearanceFieldEdited } from '../utils/pendingChanges';
import { LiquidGlassGate } from './LiquidGlassGate';
import { HoverTip } from './HoverTip';
import { ToggleSwitch } from './ToggleSwitch';
import { ThematicColorPicker } from './ThematicColorPicker';

const EditedTag: React.FC = () => (
  <span className="inline-flex items-center rounded-md border border-emerald-500/25 bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-emerald-600 dark:text-emerald-400 shrink-0">
    Edited
  </span>
);

interface AppearancePanelProps {
  appearance: AppearanceConfig;
  savedAppearance?: AppearanceConfig;
  masterHash: string | null;
  masterSalt: string | null;
  onUpdateAppearance: (patch: Partial<AppearanceConfig>) => void;
}

const ACCENT_PRESETS = [
  { hex: '#E07A4B', name: 'Terracotta' },
  { hex: '#D6B899', name: 'Warm Sand' },
  { hex: '#7A9E7E', name: 'Sage' },
  { hex: '#D9534F', name: 'Crimson' },
  { hex: '#6B8CAE', name: 'Slate' },
  { hex: '#9B7EDE', name: 'Iris' },
];

const PATTERN_OPTIONS: {
  id: LockBackgroundPattern;
  label: string;
  previewStyle?: React.CSSProperties;
}[] = [
  {
    id: 'none',
    label: 'None',
  },
  {
    id: 'grain',
    label: 'Film Grain',
    previewStyle: {
      backgroundImage: `url("data:image/svg+xml,${encodeURIComponent(
        `<svg viewBox="0 0 120 120" xmlns="http://www.w3.org/2000/svg"><filter id="n"><feTurbulence type="fractalNoise" baseFrequency="0.95" numOctaves="3" stitchTiles="stitch"/></filter><rect width="100%" height="100%" filter="url(%23n)" opacity="0.55"/></svg>`
      )}")`,
      backgroundSize: '60px 60px',
    },
  },
  {
    id: 'grid',
    label: 'Architectural Grid',
    previewStyle: {
      backgroundImage:
        'linear-gradient(to right, rgba(147,151,161,0.38) 1px, transparent 1px), linear-gradient(to bottom, rgba(147,151,161,0.38) 1px, transparent 1px)',
      backgroundSize: '7px 7px',
    },
  },
  {
    id: 'dots',
    label: 'Dot Matrix',
    previewStyle: {
      backgroundImage: 'radial-gradient(rgba(147,151,161,0.6) 1px, transparent 1px)',
      backgroundSize: '5px 5px',
    },
  },
  {
    id: 'diagonal',
    label: 'Diagonal Lines',
    previewStyle: {
      backgroundImage:
        'repeating-linear-gradient(135deg, rgba(147,151,161,0.42) 0px, rgba(147,151,161,0.42) 1px, transparent 1px, transparent 5px)',
    },
  },
  {
    id: 'crosshatch',
    label: 'Crosshatch',
    previewStyle: {
      backgroundImage:
        'repeating-linear-gradient(45deg, rgba(147,151,161,0.34) 0px, rgba(147,151,161,0.34) 1px, transparent 1px, transparent 6px), repeating-linear-gradient(-45deg, rgba(147,151,161,0.34) 0px, rgba(147,151,161,0.34) 1px, transparent 1px, transparent 6px)',
    },
  },
  {
    id: 'rings',
    label: 'Concentric Rings',
    previewStyle: {
      backgroundImage:
        'repeating-radial-gradient(circle at 50% 50%, transparent 0px, transparent 4px, rgba(147,151,161,0.45) 5px, transparent 6px)',
    },
  },
  {
    id: 'plus',
    label: 'Plus Grid',
    previewStyle: {
      backgroundImage: `url("data:image/svg+xml,${encodeURIComponent(
        '<svg width="10" height="10" viewBox="0 0 10 10" xmlns="http://www.w3.org/2000/svg"><path d="M5 3v4M3 5h4" stroke="rgba(147,151,161,0.65)" stroke-width="1"/></svg>'
      )}")`,
      backgroundSize: '10px 10px',
    },
  },
  {
    id: 'waves',
    label: 'Topographic Waves',
    previewStyle: {
      backgroundImage: `url("data:image/svg+xml,${encodeURIComponent(
        '<svg width="20" height="8" viewBox="0 0 20 8" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M0 4 Q 5 0 10 4 T 20 4" stroke="rgba(147,151,161,0.55)" stroke-width="1"/></svg>'
      )}")`,
      backgroundSize: '20px 8px',
    },
  },
];

const LAYOUT_OPTIONS: {
  id: LockScreenLayout;
  label: string;
  tip: string;
}[] = [
  {
    id: 'glass-card',
    label: 'Frosted Card',
    tip: 'Centered frosted-glass card over the gradient.',
  },
  {
    id: 'editorial-split',
    label: 'Split Card',
    tip: 'Two-column card pairing a gradient domain panel with unlock controls.',
  },
  {
    id: 'minimal-spotlight',
    label: 'Minimal',
    tip: 'Frameless floating domain, input, and button over the gradient.',
  },
  {
    id: 'compact-bar',
    label: 'Bottom Bar',
    tip: 'Centered domain above a horizontal unlock bar along the bottom.',
  },
  {
    id: 'side-sheet',
    label: 'Side Panel',
    tip: 'Full-height frosted panel docked cleanly on the right edge.',
  },
  {
    id: 'corner-dock',
    label: 'Corner Card',
    tip: 'Upper-left domain paired with a bottom-right unlock card.',
  },
  {
    id: 'top-ribbon',
    label: 'Top Bar',
    tip: 'Slim frosted unlock bar anchored across the top.',
  },
  {
    id: 'inset-banner',
    label: 'Banner Card',
    tip: 'Card featuring a top gradient banner with domain and unlock controls below.',
  },
];

const SAMPLE_LOGO_DOMAINS = [
  'youtube.com',
  'mail.google.com',
  'chase.com',
  'spotify.com',
  'discord.com',
  'figma.com',
  'twitch.tv',
];

const LayoutMiniPreview: React.FC<{ id: LockScreenLayout; accent: string }> = ({
  id,
  accent,
}) => {
  const glowBg = {
    background: `radial-gradient(circle at 75% 20%, ${accent}44 0%, transparent 62%), radial-gradient(circle at 20% 85%, ${accent}2a 0%, transparent 55%)`,
  };

  return (
    <div
      className="w-full aspect-[16/9] rounded-lg bg-[var(--latch-bg)] border border-[var(--latch-border)] overflow-hidden relative"
      style={id === 'inset-banner' ? undefined : glowBg}
    >
      {id === 'glass-card' && (
        <div className="w-full h-full flex items-center justify-center p-2">
          <div className="w-[46%] rounded-md border border-[var(--latch-border)] bg-[var(--latch-surface)]/92 p-2 flex flex-col items-center gap-2 shadow-sm">
            <div className="h-[5px] w-[58%] rounded-full bg-[var(--latch-text)]/55" />
            <div className="w-full flex flex-col gap-1.5">
              <div className="h-[6px] w-full rounded-full bg-[var(--latch-muted)]/28 border border-[var(--latch-border)]/70" />
              <div
                className="h-[6px] w-full rounded-full"
                style={{ backgroundColor: accent, opacity: 0.9 }}
              />
            </div>
          </div>
        </div>
      )}

      {id === 'editorial-split' && (
        <div className="w-full h-full flex items-center justify-center p-2">
          <div className="w-[74%] h-[62%] rounded-md border border-[var(--latch-border)] bg-[var(--latch-surface)] p-1 flex items-stretch gap-1.5 shadow-sm">
            <div
              className="w-[44%] h-full rounded-sm p-1.5 flex items-end"
              style={{
                background: `linear-gradient(145deg, ${accent}cc 0%, ${accent}77 100%)`,
              }}
            >
              <div className="h-[5px] w-[72%] rounded-full bg-white/88" />
            </div>
            <div className="flex-1 flex flex-col justify-center gap-1.5 px-1">
              <div className="h-[6px] w-full rounded-full bg-[var(--latch-muted)]/28 border border-[var(--latch-border)]/70" />
              <div
                className="h-[6px] w-full rounded-full"
                style={{ backgroundColor: accent, opacity: 0.9 }}
              />
            </div>
          </div>
        </div>
      )}

      {id === 'minimal-spotlight' && (
        <div className="w-full h-full flex items-center justify-center p-2">
          <div className="w-[46%] flex flex-col items-center gap-1.5">
            <div className="h-[5px] w-[58%] rounded-full bg-[var(--latch-text)]/60 mb-0.5" />
            <div className="h-[6px] w-full rounded-full bg-[var(--latch-surface)]/92 border border-[var(--latch-border)]" />
            <div
              className="h-[6px] w-full rounded-full"
              style={{ backgroundColor: accent, opacity: 0.9 }}
            />
          </div>
        </div>
      )}

      {id === 'compact-bar' && (
        <div className="w-full h-full flex flex-col items-center justify-between py-2.5 px-3">
          <div className="h-[5px] w-[34%] rounded-full bg-[var(--latch-text)]/60 my-auto" />
          <div className="w-[78%] rounded-full border border-[var(--latch-border)] bg-[var(--latch-surface)]/92 p-1 flex items-center gap-1.5">
            <div className="h-[6px] flex-1 rounded-full bg-[var(--latch-muted)]/28 border border-[var(--latch-border)]/70" />
            <div
              className="h-[6px] w-[28%] rounded-full shrink-0"
              style={{ backgroundColor: accent, opacity: 0.9 }}
            />
          </div>
        </div>
      )}

      {id === 'side-sheet' && (
        <div className="w-full h-full flex items-stretch justify-between">
          <div className="flex-1 flex items-center px-3">
            <div className="h-[5px] w-[64%] rounded-full bg-[var(--latch-text)]/60" />
          </div>
          <div className="w-[42%] h-full bg-[var(--latch-surface)]/92 border-l border-[var(--latch-border)] px-2 flex flex-col justify-center gap-1.5">
            <div className="h-[6px] w-full rounded-full bg-[var(--latch-muted)]/28 border border-[var(--latch-border)]/70" />
            <div
              className="h-[6px] w-full rounded-full"
              style={{ backgroundColor: accent, opacity: 0.9 }}
            />
          </div>
        </div>
      )}

      {id === 'corner-dock' && (
        <div className="w-full h-full flex flex-col justify-between p-2.5">
          <div className="h-[5px] w-[32%] rounded-full bg-[var(--latch-text)]/60" />
          <div className="self-end w-[46%] rounded-md border border-[var(--latch-border)] bg-[var(--latch-surface)]/92 p-2 flex flex-col gap-1.5 shadow-sm">
            <div className="h-[6px] w-full rounded-full bg-[var(--latch-muted)]/28 border border-[var(--latch-border)]/70" />
            <div
              className="h-[6px] w-full rounded-full"
              style={{ backgroundColor: accent, opacity: 0.9 }}
            />
          </div>
        </div>
      )}

      {id === 'top-ribbon' && (
        <div className="w-full h-full p-2.5 flex items-start justify-center">
          <div className="w-[92%] rounded-full border border-[var(--latch-border)] bg-[var(--latch-surface)]/92 px-2 py-1 flex items-center justify-between gap-2">
            <div className="h-[5px] w-[28%] rounded-full bg-[var(--latch-text)]/60" />
            <div className="flex items-center gap-1 w-[46%]">
              <div className="h-[6px] flex-1 rounded-full bg-[var(--latch-muted)]/28 border border-[var(--latch-border)]/70" />
              <div
                className="h-[6px] w-[38%] rounded-full shrink-0"
                style={{ backgroundColor: accent, opacity: 0.9 }}
              />
            </div>
          </div>
        </div>
      )}

      {id === 'inset-banner' && (
        <div className="w-full h-full flex items-center justify-center p-2">
          <div className="w-[46%] rounded-md border border-[var(--latch-border)] bg-[var(--latch-surface)] p-1 flex flex-col gap-1.5 shadow-sm">
            <div
              className="h-[22px] w-full rounded-sm flex items-center justify-center px-1.5"
              style={{
                background: `linear-gradient(135deg, ${accent}cc 0%, ${accent}77 100%)`,
              }}
            >
              <div className="h-[5px] w-[58%] rounded-full bg-white/88" />
            </div>
            <div className="flex flex-col gap-1.5 px-1 pb-1">
              <div className="h-[6px] w-full rounded-full bg-[var(--latch-muted)]/28 border border-[var(--latch-border)]/70" />
              <div
                className="h-[6px] w-full rounded-full"
                style={{ backgroundColor: accent, opacity: 0.9 }}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export const AppearancePanel: React.FC<AppearancePanelProps> = ({
  appearance,
  savedAppearance,
  masterHash,
  masterSalt,
  onUpdateAppearance,
}) => {
  const [previewDomain, setPreviewDomain] = useState('youtube.com');
  const [patternMenuOpen, setPatternMenuOpen] = useState(false);
  const patternDropdownRef = useRef<HTMLDivElement | null>(null);
  const previewStageRef = useRef<HTMLDivElement | null>(null);
  const [previewScale, setPreviewScale] = useState(720 / 1280);

  useEffect(() => {
    const el = previewStageRef.current;
    if (!el) return;
    const update = () => {
      const w = el.clientWidth;
      if (w > 0) setPreviewScale(w / 1280);
    };
    update();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(update) : null;
    ro?.observe(el);
    window.addEventListener('resize', update);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', update);
    };
  }, []);

  useEffect(() => {
    if (!patternMenuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (
        patternDropdownRef.current &&
        !patternDropdownRef.current.contains(e.target as Node)
      ) {
        setPatternMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPatternMenuOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [patternMenuOpen]);

  const activePattern =
    PATTERN_OPTIONS.find((p) => p.id === (appearance.bgPattern || 'none')) ||
    PATTERN_OPTIONS[0];

  const isPatternNone = (appearance.bgPattern || 'none') === 'none';
  const opacityPct = Math.max(0, Math.min(100, Math.round(appearance.bgPatternOpacity ?? 75)));
  const scalePct = Math.max(50, Math.min(250, Math.round((appearance.lockScale ?? 1) * 100)));

  const [opacityDraft, setOpacityDraft] = useState(String(opacityPct));
  const [scaleDraft, setScaleDraft] = useState(String(scalePct));

  useEffect(() => {
    setOpacityDraft(String(opacityPct));
  }, [opacityPct]);

  useEffect(() => {
    setScaleDraft(String(scalePct));
  }, [scalePct]);

  const commitOpacityDraft = (raw: string) => {
    const parsed = parseInt(raw, 10);
    if (Number.isNaN(parsed)) {
      setOpacityDraft(String(opacityPct));
      return;
    }
    const clamped = Math.max(0, Math.min(100, parsed));
    setOpacityDraft(String(clamped));
    onUpdateAppearance({ bgPatternOpacity: clamped });
  };

  const commitScaleDraft = (raw: string) => {
    const parsed = parseInt(raw, 10);
    if (Number.isNaN(parsed)) {
      setScaleDraft(String(scalePct));
      return;
    }
    const clamped = Math.max(50, Math.min(250, parsed));
    setScaleDraft(String(clamped));
    onUpdateAppearance({ lockScale: clamped / 100 });
  };

  const scaleFillPct = ((scalePct - 50) / 200) * 100;

  const previewColors = deriveSiteColors(previewDomain);
  const previewRule = {
    id: 'preview-rule',
    pattern: previewDomain,
    label: previewDomain,
    enabled: true,
    authType: 'master' as const,
    pinHash: null,
    pinSalt: null,
    inactivityMinutes: 0,
    accentColors: previewColors,
    stealthCloak: false,
    stealthMode: 'default' as const,
    exceptions: [],
    createdAt: Date.now(),
  };

  return (
    <div className="space-y-6">
      {/* Customization Options */}
      <div className="rounded-2xl border border-[var(--latch-border)] bg-[var(--latch-surface)]/90 backdrop-blur-xl divide-y divide-[var(--latch-border)]">
        {/* 1. Theme (Light / Dark) */}
        <div className="px-5 py-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-sm font-medium">Theme</span>
            {isAppearanceFieldEdited(savedAppearance, appearance, 'theme') && <EditedTag />}
          </div>
          <HoverTip
            tip="Switch the studio and lock screen between light and dark."
            align="right"
          >
            <div className="flex items-center gap-1 p-1 rounded-xl bg-[var(--latch-surface-2)]">
              {(
                [
                  { id: 'light', label: 'Light', icon: Sun },
                  { id: 'dark', label: 'Dark', icon: Moon },
                ] as { id: ThemeMode; label: string; icon: typeof Sun }[]
              ).map((opt) => {
                const Icon = opt.icon;
                const active = appearance.theme === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdateAppearance({ theme: opt.id })}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                      active
                        ? 'bg-[var(--latch-surface)] text-[var(--latch-text)] shadow-sm'
                        : 'text-[var(--latch-muted)] hover:text-[var(--latch-text)]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </HoverTip>
        </div>

        {/* 1b. Background Color (Theme-aware Presets + Auto-Switching Custom Picker) */}
        <div className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-sm font-medium">Background Color</span>
            {(isAppearanceFieldEdited(savedAppearance, appearance, 'darkBgColor') ||
              isAppearanceFieldEdited(savedAppearance, appearance, 'lightBgColor')) && <EditedTag />}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {(() => {
              const isDarkActive = appearance.theme === 'dark';
              const activePalette = isDarkActive
                ? resolveDarkBgPalette(appearance.darkBgColor)
                : resolveLightBgPalette(appearance.lightBgColor);
              const presets = isDarkActive ? DARK_BG_PRESETS : LIGHT_BG_PRESETS;
              return (
                <>
                  <span className="text-[11px] uppercase tabular-nums text-[var(--latch-muted)] mr-1">
                    {activePalette.bg}
                  </span>
                  {presets.map((preset) => {
                    const active = activePalette.bg.toUpperCase() === preset.bg.toUpperCase();
                    return (
                      <HoverTip key={preset.id} tip={`${preset.name} · ${preset.bg}`} align="right">
                        <button
                          type="button"
                          aria-label={`Select ${preset.name} (${preset.bg}) background`}
                          onClick={() =>
                            isDarkActive
                              ? onUpdateAppearance({ theme: 'dark', darkBgColor: preset.bg })
                              : onUpdateAppearance({ theme: 'light', lightBgColor: preset.bg })
                          }
                          className={`w-7 h-7 rounded-full border transition-transform cursor-pointer ${
                            active
                              ? isDarkActive
                                ? 'scale-110 border-white/40 ring-2 ring-offset-2 ring-[var(--latch-text)] ring-offset-[var(--latch-surface)]'
                                : 'scale-110 border-[#18191C]/40 ring-2 ring-offset-2 ring-[var(--latch-text)] ring-offset-[var(--latch-surface)]'
                              : isDarkActive
                                ? 'border-white/20 hover:scale-105'
                                : 'border-[#18191C]/20 hover:scale-105'
                          }`}
                          style={{ backgroundColor: preset.bg }}
                        />
                      </HoverTip>
                    );
                  })}

                  <ThematicColorPicker
                    color={activePalette.bg}
                    onChange={(hex) =>
                      isLightHexColor(hex)
                        ? onUpdateAppearance({ theme: 'light', lightBgColor: hex })
                        : onUpdateAppearance({ theme: 'dark', darkBgColor: hex })
                    }
                    ariaLabel="Open custom background color picker"
                  />
                </>
              );
            })()}
          </div>
        </div>

        {/* 2. Accent Color */}
        <div className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-sm font-medium">Accent Color</span>
            {isAppearanceFieldEdited(savedAppearance, appearance, 'accentColor') && <EditedTag />}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <span className="text-[11px] uppercase text-[var(--latch-muted)] mr-1">
              {appearance.accentColor}
            </span>
            {ACCENT_PRESETS.map((swatch) => {
              const active =
                appearance.accentColor.toLowerCase() === swatch.hex.toLowerCase();
              return (
                <button
                  key={swatch.hex}
                  type="button"
                  aria-label={`Select ${swatch.name} accent`}
                  onClick={() => onUpdateAppearance({ accentColor: swatch.hex })}
                  className={`w-7 h-7 rounded-full transition-transform cursor-pointer ${
                    active
                      ? 'scale-110 ring-2 ring-offset-2 ring-[var(--latch-text)] ring-offset-[var(--latch-surface)]'
                      : 'hover:scale-105'
                  }`}
                  style={{ backgroundColor: swatch.hex }}
                />
              );
            })}

            <ThematicColorPicker
              color={appearance.accentColor}
              onChange={(hex) => onUpdateAppearance({ accentColor: hex })}
            />
          </div>
        </div>

        {/* 3. Use Accent Color Only on Locked Pages */}
        <div className="px-5 py-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-sm font-medium">
              Use accent color only on locked pages
            </span>
            {isAppearanceFieldEdited(savedAppearance, appearance, 'useAccentOnly') && <EditedTag />}
          </div>
          <HoverTip
            tip="Apply your selected Accent Color to all locked pages instead of auto-matching each website's logo colors."
            align="right"
          >
            <ToggleSwitch
              checked={Boolean(appearance.useAccentOnly)}
              onChange={(v) => onUpdateAppearance({ useAccentOnly: v })}
              ariaLabel="Use accent color only on locked pages"
            />
          </HoverTip>
        </div>

        {/* 4. Gradient Glow */}
        <div className="px-5 py-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-sm font-medium">Gradient Glow</span>
            {isAppearanceFieldEdited(savedAppearance, appearance, 'glowIntensity') && <EditedTag />}
          </div>
          <HoverTip
            tip="Adjust how vibrant the gradient orbs glow behind lock screens and settings."
            align="right"
          >
            <div className="flex items-center gap-1 p-1 rounded-xl bg-[var(--latch-surface-2)]">
              {(['soft', 'vivid'] as const).map((level) => (
                <button
                  key={level}
                  type="button"
                  onClick={() => onUpdateAppearance({ glowIntensity: level })}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium capitalize cursor-pointer transition-colors ${
                    appearance.glowIntensity === level
                      ? 'bg-[var(--latch-surface)] text-[var(--latch-text)] shadow-sm'
                      : 'text-[var(--latch-muted)] hover:text-[var(--latch-text)]'
                  }`}
                >
                  {level}
                </button>
              ))}
            </div>
          </HoverTip>
        </div>

        {/* 5. Animate Background Glow */}
        <div className="px-5 py-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-sm font-medium">Animate background glow</span>
            {isAppearanceFieldEdited(savedAppearance, appearance, 'animateGlow') && <EditedTag />}
          </div>
          <HoverTip
            tip="Gently drift the ambient gradient orbs across lock screens and settings."
            align="right"
          >
            <ToggleSwitch
              checked={appearance.animateGlow !== false}
              onChange={(v) => onUpdateAppearance({ animateGlow: v })}
              ariaLabel="Animate background glow"
            />
          </HoverTip>
        </div>

        {/* 6. Background Pattern Dropdown */}
        <div className="px-5 py-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-sm font-medium">Background Pattern</span>
            {isAppearanceFieldEdited(savedAppearance, appearance, 'bgPattern') && <EditedTag />}
          </div>

          <HoverTip
            tip="Choose None, Film Grain, or one of 7 geometric textures across lock screens and settings."
            align="right"
            disabled={patternMenuOpen}
          >
            <div ref={patternDropdownRef} className="relative">
              <button
                type="button"
                onClick={() => setPatternMenuOpen((o) => !o)}
                aria-haspopup="listbox"
                aria-expanded={patternMenuOpen}
                className="inline-flex items-center gap-2.5 rounded-xl border border-[var(--latch-border)] bg-[var(--latch-surface-2)] pl-3 pr-4 py-1.5 text-xs font-medium hover:bg-[var(--latch-surface-2)]/80 transition-colors cursor-pointer min-w-[216px] justify-between"
              >
              <span className="inline-flex items-center gap-2 min-w-0">
                <span
                  className="w-5 h-5 rounded-md bg-[var(--latch-bg)] border border-[var(--latch-border)] shrink-0"
                  style={activePattern.previewStyle}
                />
                <span className="truncate">{activePattern.label}</span>
              </span>
              <ChevronDown
                className={`w-3.5 h-3.5 text-[var(--latch-muted)] transition-transform ${
                  patternMenuOpen ? 'rotate-180' : ''
                }`}
              />
            </button>

            {patternMenuOpen && (
              <div
                role="listbox"
                className="animate-section-enter absolute right-0 top-full mt-2 z-50 w-full rounded-2xl border border-[var(--latch-border)] bg-[var(--latch-surface)] p-1.5 shadow-[0_24px_60px_rgba(0,0,0,0.42)] space-y-0.5"
              >
                {PATTERN_OPTIONS.map((pat) => {
                  const selected = pat.id === activePattern.id;
                  return (
                    <button
                      key={pat.id}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      onClick={() => {
                        onUpdateAppearance({ bgPattern: pat.id });
                        setPatternMenuOpen(false);
                      }}
                      className={`w-full flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-xl text-xs font-medium transition-colors cursor-pointer ${
                        selected
                          ? 'bg-[var(--latch-surface-2)] text-[var(--latch-text)]'
                          : 'text-[var(--latch-muted)] hover:bg-[var(--latch-surface-2)]/60 hover:text-[var(--latch-text)]'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <span
                          className="w-6 h-5 rounded-md bg-[var(--latch-bg)] border border-[var(--latch-border)] shrink-0"
                          style={pat.previewStyle}
                        />
                        <span className="truncate">{pat.label}</span>
                      </span>
                      {selected && (
                        <Check
                          className="w-3.5 h-3.5 shrink-0"
                          style={{ color: 'var(--latch-accent)' }}
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            )}
            </div>
          </HoverTip>
        </div>

        {/* 7. Pattern Opacity */}
        <div
          className={`px-5 py-4 flex items-center justify-between gap-4 transition-opacity ${
            isPatternNone ? 'opacity-45' : ''
          }`}
        >
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-sm font-medium">Pattern Opacity</span>
            {isAppearanceFieldEdited(savedAppearance, appearance, 'bgPatternOpacity') && <EditedTag />}
          </div>
          <HoverTip
            tip="Control how visible the selected pattern or film grain appears."
            align="right"
            disabled={isPatternNone}
          >
            <div className="flex items-center gap-3">
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                disabled={isPatternNone}
                value={opacityPct}
                onChange={(e) =>
                  onUpdateAppearance({ bgPatternOpacity: Number(e.target.value) })
                }
                aria-label="Background pattern opacity"
                style={{
                  background: `linear-gradient(to right, var(--latch-accent) 0%, var(--latch-accent) ${opacityPct}%, var(--latch-surface-2) ${opacityPct}%, var(--latch-surface-2) 100%)`,
                }}
                className="latch-slider w-32 sm:w-44"
              />
              <div className="inline-flex items-center rounded-xl bg-[var(--latch-surface-2)] border border-transparent focus-within:border-[var(--latch-accent)] px-2.5 py-1.5 w-[72px] transition-colors">
                <input
                  type="number"
                  min={0}
                  max={100}
                  step={1}
                  disabled={isPatternNone}
                  value={opacityDraft}
                  onChange={(e) => {
                    const val = e.target.value;
                    setOpacityDraft(val);
                    const n = parseInt(val, 10);
                    if (!Number.isNaN(n) && n >= 0 && n <= 100) {
                      onUpdateAppearance({ bgPatternOpacity: n });
                    }
                  }}
                  onBlur={() => commitOpacityDraft(opacityDraft)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      commitOpacityDraft(opacityDraft);
                      (e.currentTarget as HTMLInputElement).blur();
                    }
                  }}
                  aria-label="Pattern opacity percentage"
                  className="no-spinners w-full bg-transparent text-xs font-medium tabular-nums text-right text-[var(--latch-text)] outline-none disabled:cursor-not-allowed"
                />
                <span className="text-xs text-[var(--latch-muted)] ml-0.5 select-none">%</span>
              </div>
            </div>
          </HoverTip>
        </div>

        {/* 8. Lock Screen Layout (8 Styles) */}
        <div className="p-5 space-y-3">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-sm font-medium">Lock Screen Layout</span>
            {isAppearanceFieldEdited(savedAppearance, appearance, 'lockLayout') && <EditedTag />}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {LAYOUT_OPTIONS.map((opt) => {
              const active = (appearance.lockLayout || 'glass-card') === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onUpdateAppearance({ lockLayout: opt.id })}
                  style={
                    active
                      ? {
                          borderColor: 'var(--latch-accent)',
                          backgroundColor: 'var(--latch-surface-2)',
                        }
                      : undefined
                  }
                  className={`w-full rounded-xl border p-2.5 flex flex-col items-center gap-2 transition-all cursor-pointer ${
                    active
                      ? 'text-[var(--latch-text)] shadow-sm'
                      : 'border-[var(--latch-border)] text-[var(--latch-muted)] hover:bg-[var(--latch-surface-2)]/60 hover:text-[var(--latch-text)]'
                  }`}
                >
                  <LayoutMiniPreview id={opt.id} accent={appearance.accentColor} />
                  <span className="text-xs font-medium whitespace-nowrap">{opt.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* 9. Large Clock on Lock Screen */}
        <div className="px-5 py-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-sm font-medium">
              Large clock on lock screen
            </span>
            {isAppearanceFieldEdited(savedAppearance, appearance, 'showLockClock') && <EditedTag />}
          </div>
          <HoverTip
            tip="Displays the current time and date in large typography on the lock screen, like a phone lock screen."
            align="right"
          >
            <ToggleSwitch
              checked={Boolean(appearance.showLockClock)}
              onChange={(v) => onUpdateAppearance({ showLockClock: v })}
              ariaLabel="Large clock on lock screen"
            />
          </HoverTip>
        </div>

        {/* 10. Lock Screen Scale Slider + Manual % Input (50% – 250%) */}
        <div className="px-5 py-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-sm font-medium">Lock Screen Scale</span>
            {isAppearanceFieldEdited(savedAppearance, appearance, 'lockScale') && <EditedTag />}
          </div>
          <HoverTip
            tip="Resize lock screen cards, headings, and password inputs from 50% to 250% to fit your display comfortably."
            align="right"
          >
            <div className="flex items-center gap-3">
              <input
                type="range"
                min={50}
                max={250}
                step={5}
                value={scalePct}
                onChange={(e) =>
                  onUpdateAppearance({ lockScale: Number(e.target.value) / 100 })
                }
                aria-label="Lock Screen Scale"
                style={{
                  background: `linear-gradient(to right, var(--latch-accent) 0%, var(--latch-accent) ${scaleFillPct}%, var(--latch-surface-2) ${scaleFillPct}%, var(--latch-surface-2) 100%)`,
                }}
                className="latch-slider w-32 sm:w-44"
              />
              <div className="inline-flex items-center rounded-xl bg-[var(--latch-surface-2)] border border-transparent focus-within:border-[var(--latch-accent)] px-2.5 py-1.5 w-[72px] transition-colors">
                <input
                  type="number"
                  min={50}
                  max={250}
                  step={1}
                  value={scaleDraft}
                  onChange={(e) => {
                    const val = e.target.value;
                    setScaleDraft(val);
                    const n = parseInt(val, 10);
                    if (!Number.isNaN(n) && n >= 50 && n <= 250) {
                      onUpdateAppearance({ lockScale: n / 100 });
                    }
                  }}
                  onBlur={() => commitScaleDraft(scaleDraft)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      commitScaleDraft(scaleDraft);
                      (e.currentTarget as HTMLInputElement).blur();
                    }
                  }}
                  aria-label="Lock screen scale percentage"
                  className="no-spinners w-full bg-transparent text-xs font-medium tabular-nums text-right text-[var(--latch-text)] outline-none"
                />
                <span className="text-xs text-[var(--latch-muted)] ml-0.5 select-none">%</span>
              </div>
            </div>
          </HoverTip>
        </div>
      </div>

      {/* Separate Scaled-Down Live Preview Panel */}
      <div className="rounded-2xl border border-[var(--latch-border)] bg-[var(--latch-surface)]/90 backdrop-blur-xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <h3 className="font-display font-semibold text-sm">Preview</h3>
            <span className="text-[11px] text-[var(--latch-muted)]">
              {appearance.useAccentOnly ? appearance.accentColor : previewColors[0]}
            </span>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {SAMPLE_LOGO_DOMAINS.map((dom) => {
              const [c1, c2] = appearance.useAccentOnly
                ? [appearance.accentColor, appearance.accentColor]
                : deriveSiteColors(dom);
              const selected = previewDomain === dom;
              return (
                <button
                  key={dom}
                  type="button"
                  onClick={() => setPreviewDomain(dom)}
                  style={
                    selected
                      ? {
                          backgroundColor: 'var(--latch-accent)',
                          color: 'var(--latch-accent-fg)',
                          borderColor: 'var(--latch-accent)',
                        }
                      : undefined
                  }
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-medium cursor-pointer transition-colors ${
                    selected
                      ? ''
                      : 'border-[var(--latch-border)] hover:bg-[var(--latch-surface-2)]'
                  }`}
                >
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ background: `linear-gradient(135deg, ${c1}, ${c2})` }}
                  />
                  <span>{dom}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div
          ref={previewStageRef}
          className="w-full max-w-[720px] mx-auto aspect-video rounded-xl border border-[var(--latch-border)] overflow-hidden shadow-sm relative bg-[var(--latch-bg)]"
        >
          <div
            className="absolute top-0 left-0 w-[1280px] h-[720px] origin-top-left select-none"
            style={{ transform: `scale(${previewScale})` }}
          >
            <LiquidGlassGate
              targetLabel={previewDomain}
              domain={previewDomain}
              mode="site"
              appearance={appearance}
              matchedRule={previewRule}
              masterHash={masterHash}
              masterSalt={masterSalt}
              onToggleStealthHide={() => {}}
              onUnlockSuccess={() => {}}
              desktopLayout
              previewOnly
            />
          </div>
        </div>
      </div>
    </div>
  );
};
