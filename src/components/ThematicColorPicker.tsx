import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Pipette } from 'lucide-react';

interface ThematicColorPickerProps {
  color: string;
  onChange: (hex: string) => void;
  variant?: 'pipette' | 'pill' | 'inline-swatch';
  align?: 'left' | 'right';
  ariaLabel?: string;
  isAuto?: boolean;
  autoLabel?: string;
  onResetAuto?: () => void;
  resetLabel?: string;
  themeColor?: string;
  isThemeSelected?: boolean;
  themeLabel?: string;
  onSelectThemeColor?: () => void;
  buttonClassName?: string;
}

function hexToHsv(hex: string): { h: number; s: number; v: number } {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return { h: 19, s: 66, v: 88 };
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d !== 0) {
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
    else if (max === g) h = ((b - r) / d + 2) * 60;
    else h = ((r - g) / d + 4) * 60;
  }
  const s = max === 0 ? 0 : (d / max) * 100;
  const v = max * 100;
  return { h: Math.round(h), s: Math.round(s), v: Math.round(v) };
}

function hsvToHex(h: number, s: number, v: number): string {
  const sNorm = Math.max(0, Math.min(100, s)) / 100;
  const vNorm = Math.max(0, Math.min(100, v)) / 100;
  const c = vNorm * sNorm;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = vNorm - c;
  let r = 0,
    g = 0,
    b = 0;
  if (h >= 0 && h < 60) {
    r = c;
    g = x;
  } else if (h < 120) {
    r = x;
    g = c;
  } else if (h < 180) {
    g = c;
    b = x;
  } else if (h < 240) {
    g = x;
    b = c;
  } else if (h < 300) {
    r = x;
    b = c;
  } else {
    r = c;
    b = x;
  }
  const toHex = (n: number) =>
    Math.round((n + m) * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`.toUpperCase();
}

export const ThematicColorPicker: React.FC<ThematicColorPickerProps> = ({
  color,
  onChange,
  variant = 'pipette',
  align = 'right',
  ariaLabel,
  isAuto = false,
  autoLabel = 'Auto',
  onResetAuto,
  resetLabel = 'Reset to auto',
  themeColor,
  isThemeSelected = false,
  themeLabel = 'Use Theme Color',
  onSelectThemeColor,
  buttonClassName = '',
}) => {
  const [open, setOpen] = useState(false);
  const [hsv, setHsv] = useState(() => hexToHsv(color));
  const [hexDraft, setHexDraft] = useState(color.toUpperCase());
  const [popoverPos, setPopoverPos] = useState<{
    top: number;
    left: number;
    openAbove: boolean;
  }>({ top: 0, left: 0, openAbove: false });
  const hsvRef = useRef(hsv);
  const lastEmittedHexRef = useRef<string | null>(null);
  const openAboveRef = useRef<boolean | null>(null);
  const isDraggingPadRef = useRef(false);
  const alignRef = useRef(align);
  const isAutoRef = useRef(isAuto);
  const hasExtraButtonsRef = useRef({
    theme: Boolean(onSelectThemeColor),
    reset: Boolean(onResetAuto),
  });
  alignRef.current = align;
  isAutoRef.current = isAuto;
  hasExtraButtonsRef.current = {
    theme: Boolean(onSelectThemeColor),
    reset: Boolean(onResetAuto),
  };

  const containerRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const padRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const upper = color.toUpperCase();
    setHexDraft(upper);
    if (lastEmittedHexRef.current === upper) {
      lastEmittedHexRef.current = null;
      return;
    }
    lastEmittedHexRef.current = null;
    const parsed = hexToHsv(upper);
    const nextHsv = parsed.s === 0 ? { ...parsed, h: hsvRef.current.h } : parsed;
    hsvRef.current = nextHsv;
    setHsv(nextHsv);
  }, [color]);

  const updatePopoverPosition = useCallback((lockDirection = false) => {
    if (!triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const popWidth = 240;
    const extraButtons =
      (hasExtraButtonsRef.current.theme ? 1 : 0) +
      (hasExtraButtonsRef.current.reset && !isAutoRef.current ? 1 : 0);
    const estHeight = 264 + extraButtons * 40;
    const rawLeft = alignRef.current === 'left' ? rect.left : rect.right - popWidth;
    const left = Math.max(12, Math.min(window.innerWidth - popWidth - 12, rawLeft));
    const spaceBelow = window.innerHeight - rect.bottom - 12;
    const spaceAbove = rect.top - 12;
    const computedOpenAbove = spaceBelow < estHeight && spaceAbove > spaceBelow;
    const openAbove =
      lockDirection && openAboveRef.current !== null ? openAboveRef.current : computedOpenAbove;
    if (!lockDirection || openAboveRef.current === null) {
      openAboveRef.current = openAbove;
    }
    const top = openAbove
      ? Math.max(12, rect.top - 10)
      : Math.min(window.innerHeight - 24, rect.bottom + 10);
    setPopoverPos({ top, left, openAbove });
  }, []);

  useEffect(() => {
    if (!open) {
      openAboveRef.current = null;
      isDraggingPadRef.current = false;
      return;
    }
    updatePopoverPosition(true);
    const onDocClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        containerRef.current &&
        !containerRef.current.contains(target) &&
        (!popoverRef.current || !popoverRef.current.contains(target))
      ) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onReposition = () => updatePopoverPosition(true);
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onReposition, true);
    window.addEventListener('resize', onReposition);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onReposition, true);
      window.removeEventListener('resize', onReposition);
    };
  }, [open, updatePopoverPosition]);

  const handleToggle = () => {
    if (!open) {
      openAboveRef.current = null;
      updatePopoverPosition(false);
    }
    setOpen((o) => !o);
  };

  const updateFromPad = (clientX: number, clientY: number) => {
    if (!padRef.current) return;
    const rect = padRef.current.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const s = Math.max(0, Math.min(100, ((clientX - rect.left) / rect.width) * 100));
    const v = Math.max(0, Math.min(100, (1 - (clientY - rect.top) / rect.height) * 100));
    const nextHsv = { h: hsvRef.current.h, s: Math.round(s), v: Math.round(v) };
    hsvRef.current = nextHsv;
    setHsv(nextHsv);
    const nextHex = hsvToHex(nextHsv.h, nextHsv.s, nextHsv.v);
    lastEmittedHexRef.current = nextHex;
    setHexDraft(nextHex);
    onChange(nextHex);
  };

  const handlePadPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    isDraggingPadRef.current = true;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore capture errors on synthetic events
    }
    updateFromPad(e.clientX, e.clientY);
  };

  const handlePadPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingPadRef.current && (e.buttons & 1) !== 1) return;
    updateFromPad(e.clientX, e.clientY);
  };

  const handlePadPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    isDraggingPadRef.current = false;
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore release errors
    }
  };

  const handleHueChange = (nextHue: number) => {
    const nextHsv = { ...hsvRef.current, h: nextHue };
    hsvRef.current = nextHsv;
    setHsv(nextHsv);
    const nextHex = hsvToHex(nextHsv.h, nextHsv.s, nextHsv.v);
    lastEmittedHexRef.current = nextHex;
    setHexDraft(nextHex);
    onChange(nextHex);
  };

  const handleHexInput = (val: string) => {
    const upper = val.toUpperCase();
    setHexDraft(upper);
    if (/^#[0-9A-F]{6}$/.test(upper)) {
      const parsed = hexToHsv(upper);
      const nextHsv = parsed.s === 0 ? { ...parsed, h: hsvRef.current.h } : parsed;
      hsvRef.current = nextHsv;
      setHsv(nextHsv);
      lastEmittedHexRef.current = upper;
      onChange(upper);
    }
  };

  const huePureHex = hsvToHex(hsv.h, 100, 100);
  const resolvedAriaLabel = ariaLabel || 'Open custom color picker';

  return (
    <div ref={containerRef} className="relative inline-flex items-center">
      {variant === 'inline-swatch' ? (
        <button
          ref={triggerRef}
          type="button"
          onClick={handleToggle}
          aria-label={resolvedAriaLabel}
          aria-expanded={open}
          className={`inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-medium cursor-pointer transition-colors ${
            open
              ? 'bg-[var(--latch-surface)] text-[var(--latch-text)]'
              : 'text-[var(--latch-muted)] hover:text-[var(--latch-text)] hover:bg-[var(--latch-surface)]/70'
          }`}
        >
          <span
            className="w-3.5 h-3.5 rounded-full border border-[var(--latch-border)] shrink-0"
            style={
              isAuto
                ? { background: `conic-gradient(from 45deg, ${color}, #F59E0B, #10B981, #3B82F6, ${color})` }
                : { backgroundColor: isThemeSelected && themeColor ? themeColor : color }
            }
          />
          <span className="tabular-nums">
            {isAuto ? autoLabel : isThemeSelected ? 'Theme' : color.toUpperCase()}
          </span>
        </button>
      ) : variant === 'pill' ? (
        <button
          ref={triggerRef}
          type="button"
          onClick={handleToggle}
          aria-label={resolvedAriaLabel}
          aria-expanded={open}
          className={`inline-flex items-center gap-2 rounded-xl border px-3 h-[34px] text-xs font-medium cursor-pointer transition-colors ${
            open
              ? 'border-[var(--latch-accent)] bg-[var(--latch-surface)]'
              : 'border-[var(--latch-border)]/70 bg-[var(--latch-surface)] hover:bg-[var(--latch-surface)]/80'
          } ${buttonClassName}`}
        >
          <span className="text-[var(--latch-muted)]">Color</span>
          <span className="inline-flex items-center gap-2">
            <span
              className="w-3.5 h-3.5 rounded-full border border-[var(--latch-border)] shrink-0"
              style={{ backgroundColor: isThemeSelected && themeColor ? themeColor : color }}
            />
            <span className="tabular-nums text-[var(--latch-text)]">
              {isAuto ? autoLabel : isThemeSelected ? 'Theme' : color.toUpperCase()}
            </span>
          </span>
        </button>
      ) : (
        <button
          ref={triggerRef}
          type="button"
          onClick={handleToggle}
          aria-label={resolvedAriaLabel}
          className={`w-7 h-7 rounded-full border flex items-center justify-center cursor-pointer transition-transform hover:scale-105 ${
            open
              ? 'border-[var(--latch-text)] bg-[var(--latch-surface-2)]'
              : 'border-[var(--latch-border)] bg-[var(--latch-surface-2)]'
          }`}
        >
          <Pipette className="w-3.5 h-3.5 text-[var(--latch-muted)]" />
        </button>
      )}

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={popoverRef}
            onMouseDown={(e) => e.stopPropagation()}
            style={{
              position: 'fixed',
              top: popoverPos.top,
              left: popoverPos.left,
              transform: popoverPos.openAbove ? 'translateY(-100%)' : undefined,
            }}
            className="z-[9999] w-60 rounded-2xl border border-[var(--latch-border)] bg-[var(--latch-surface)] p-3.5 shadow-[0_24px_60px_rgba(0,0,0,0.42)] space-y-3 text-[var(--latch-text)]"
          >
            {/* 2D Saturation / Brightness Canvas */}
            <div
              ref={padRef}
              onPointerDown={handlePadPointerDown}
              onPointerMove={handlePadPointerMove}
              onPointerUp={handlePadPointerUp}
              onPointerCancel={handlePadPointerUp}
              className="relative w-full h-32 rounded-xl overflow-hidden cursor-crosshair select-none touch-none border border-[var(--latch-border)]"
              style={{ backgroundColor: huePureHex }}
            >
              <div
                className="absolute inset-0"
                style={{ background: 'linear-gradient(to right, #FFFFFF, transparent)' }}
              />
              <div
                className="absolute inset-0"
                style={{ background: 'linear-gradient(to top, #000000, transparent)' }}
              />
              <div
                className="absolute w-3.5 h-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.45)] pointer-events-none"
                style={{
                  left: `${hsv.s}%`,
                  top: `${100 - hsv.v}%`,
                  backgroundColor: color,
                }}
              />
            </div>

            {/* Hue Spectrum Slider */}
            <div className="space-y-1">
              <input
                type="range"
                min={0}
                max={359}
                value={hsv.h}
                onChange={(e) => handleHueChange(Number(e.target.value))}
                aria-label="Hue"
                className="w-full h-2.5 rounded-full appearance-none cursor-pointer"
                style={{
                  background:
                    'linear-gradient(to right, #FF0000 0%, #FFFF00 17%, #00FF00 33%, #00FFFF 50%, #0000FF 67%, #FF00FF 83%, #FF0000 100%)',
                }}
              />
            </div>

            {/* Live Swatch + Hex Input */}
            <div className="flex items-center gap-2">
              <span
                className="w-7 h-7 rounded-lg shrink-0 border border-[var(--latch-border)]"
                style={{ backgroundColor: color }}
              />
              <input
                type="text"
                value={hexDraft}
                onChange={(e) => handleHexInput(e.target.value)}
                maxLength={7}
                aria-label="Hex color code"
                className="flex-1 min-w-0 rounded-lg border border-[var(--latch-border)] bg-[var(--latch-surface-2)] px-2.5 py-1.5 text-xs uppercase outline-none focus:border-[var(--latch-accent)]"
              />
            </div>

            {(onSelectThemeColor || (onResetAuto && !isAuto)) && (
              <div className="space-y-1.5">
                {onSelectThemeColor && (
                  <button
                    type="button"
                    onClick={() => {
                      onSelectThemeColor();
                      setOpen(false);
                    }}
                    className={`w-full rounded-lg border py-1.5 px-2.5 text-[11px] font-medium inline-flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                      isThemeSelected
                        ? 'border-[var(--latch-accent)] bg-[var(--latch-surface-2)] text-[var(--latch-text)]'
                        : 'border-[var(--latch-border)] text-[var(--latch-muted)] hover:text-[var(--latch-text)] hover:bg-[var(--latch-surface-2)]'
                    }`}
                  >
                    <span
                      className="w-2.5 h-2.5 rounded-full border border-[var(--latch-border)] shrink-0"
                      style={{ backgroundColor: themeColor || 'var(--latch-accent)' }}
                    />
                    <span>{themeLabel}</span>
                  </button>
                )}

                {onResetAuto && !isAuto && (
                  <button
                    type="button"
                    onClick={() => {
                      onResetAuto();
                      setOpen(false);
                    }}
                    className="w-full rounded-lg border border-[var(--latch-border)] py-1.5 px-2.5 text-[11px] font-medium text-[var(--latch-muted)] hover:text-[var(--latch-text)] hover:bg-[var(--latch-surface-2)] transition-colors cursor-pointer"
                  >
                    {resetLabel}
                  </button>
                )}
              </div>
            )}
          </div>,
          document.body
        )}
    </div>
  );
};
