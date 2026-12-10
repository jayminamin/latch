import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';

export interface LatchSelectOption<T extends string | number = string> {
  value: T;
  label: string;
}

interface LatchSelectProps<T extends string | number = string> {
  value: T;
  options: LatchSelectOption<T>[];
  onChange: (value: T) => void;
  ariaLabel?: string;
  id?: string;
  disabled?: boolean;
  variant?: 'default' | 'grouped' | 'inline';
  themeMode?: 'auto' | 'light' | 'dark';
  menuAlign?: 'left' | 'right' | 'center';
  preferredSide?: 'bottom' | 'top';
  minMenuWidth?: number;
  accentColor?: string;
  className?: string;
  labelClassName?: string;
}

export function LatchSelect<T extends string | number = string>({
  value,
  options,
  onChange,
  ariaLabel,
  id,
  disabled = false,
  variant = 'default',
  themeMode = 'auto',
  menuAlign = 'left',
  preferredSide = 'bottom',
  minMenuWidth,
  accentColor,
  className = '',
  labelClassName = '',
}: LatchSelectProps<T>) {
  const [open, setOpen] = useState(false);
  const [menuPos, setMenuPos] = useState<{
    top: number;
    left: number;
    width: number;
    maxHeight: number;
    placement: 'bottom' | 'top';
  } | null>(null);

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const activeOption = options.find((opt) => opt.value === value) || options[0];

  const computePosition = () => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const gap = 6;
    const estMenuHeight = Math.min(260, options.length * 36 + 14);
    const spaceBelow = vh - rect.bottom - 12;
    const spaceAbove = rect.top - 12;

    let placement: 'bottom' | 'top' = preferredSide;
    if (preferredSide === 'bottom' && spaceBelow < estMenuHeight && spaceAbove > spaceBelow) {
      placement = 'top';
    } else if (preferredSide === 'top' && spaceAbove < estMenuHeight && spaceBelow > spaceAbove) {
      placement = 'bottom';
    }

    const availableHeight = placement === 'bottom' ? spaceBelow : spaceAbove;
    const maxHeight = Math.max(120, Math.min(268, availableHeight));
    const menuWidth =
      variant === 'inline'
        ? Math.max(rect.width, minMenuWidth ?? 78)
        : rect.width;

    let left = rect.left;
    if (menuAlign === 'right') {
      left = rect.right - menuWidth;
    } else if (menuAlign === 'center') {
      left = rect.left + rect.width / 2 - menuWidth / 2;
    }
    left = Math.max(8, Math.min(left, vw - menuWidth - 8));

    const actualHeight = menuRef.current
      ? Math.min(menuRef.current.scrollHeight, maxHeight)
      : Math.min(estMenuHeight, maxHeight);
    const top =
      placement === 'bottom'
        ? Math.min(vh - actualHeight - 8, rect.bottom + gap)
        : Math.max(8, rect.top - actualHeight - gap);

    setMenuPos({
      top,
      left,
      width: menuWidth,
      maxHeight,
      placement,
    });
  };

  useLayoutEffect(() => {
    if (!open) {
      setMenuPos(null);
      return;
    }
    computePosition();
    const raf = requestAnimationFrame(computePosition);
    return () => cancelAnimationFrame(raf);
  }, [open, options.length, variant, menuAlign, preferredSide, minMenuWidth]);

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    const handleViewportChange = () => computePosition();

    window.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleViewportChange);
    window.addEventListener('scroll', handleViewportChange, true);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleViewportChange);
      window.removeEventListener('scroll', handleViewportChange, true);
    };
  }, [open]);

  const handleToggle = () => {
    if (disabled) return;
    setOpen((prev) => !prev);
  };

  const handleKeyDownTrigger = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) {
        setOpen(true);
        return;
      }
      const currentIdx = options.findIndex((o) => o.value === value);
      const nextIdx =
        e.key === 'ArrowDown'
          ? (currentIdx + 1) % options.length
          : (currentIdx - 1 + options.length) % options.length;
      if (options[nextIdx]) onChange(options[nextIdx].value);
    }
  };

  const resolvedAccent = accentColor || 'var(--latch-accent)';

  const menuThemeClasses =
    themeMode === 'dark'
      ? 'bg-[#222429]/95 border-[#F2ECE4]/14 text-[#F2ECE4]'
      : themeMode === 'light'
        ? 'bg-white/95 border-[#E0DDD4] text-[#18191C]'
        : 'bg-[var(--latch-surface)]/96 border-[var(--latch-border)] text-[var(--latch-text)]';

  const getOptionClass = (selected: boolean) => {
    if (themeMode === 'dark') {
      return selected
        ? 'bg-[#F2ECE4]/[0.11] text-[#F2ECE4] font-semibold'
        : 'text-[#9397A1] hover:bg-[#F2ECE4]/[0.07] hover:text-[#F2ECE4]';
    }
    if (themeMode === 'light') {
      return selected
        ? 'bg-[#18191C]/[0.07] text-[#18191C] font-semibold'
        : 'text-[#6D7078] hover:bg-[#18191C]/[0.045] hover:text-[#18191C]';
    }
    return selected
      ? 'bg-[var(--latch-surface-2)] text-[var(--latch-text)] font-semibold'
      : 'text-[var(--latch-muted)] hover:bg-[var(--latch-surface-2)]/65 hover:text-[var(--latch-text)]';
  };

  const triggerClass =
    variant === 'inline'
      ? `group/dur-btn inline-flex items-center justify-center rounded-lg border-0 outline-none cursor-pointer transition-all duration-150 tabular-nums ${
          open
            ? themeMode === 'dark'
              ? 'px-1.5 py-0.5 bg-[#F2ECE4]/[0.16] text-[#F2ECE4] font-semibold'
              : themeMode === 'light'
                ? 'px-1.5 py-0.5 bg-[#18191C]/[0.1] text-[#18191C] font-semibold'
                : 'px-1.5 py-0.5 bg-[var(--latch-surface-2)] text-[var(--latch-text)] font-semibold'
            : themeMode === 'dark'
              ? 'px-0 py-0 bg-transparent text-inherit font-medium hover:px-1.5 hover:py-0.5 hover:bg-[#F2ECE4]/[0.14] hover:text-[#F2ECE4] hover:font-semibold focus-visible:px-1.5 focus-visible:py-0.5 focus-visible:bg-[#F2ECE4]/[0.14] focus-visible:text-[#F2ECE4] focus-visible:font-semibold'
              : themeMode === 'light'
                ? 'px-0 py-0 bg-transparent text-inherit font-medium hover:px-1.5 hover:py-0.5 hover:bg-[#18191C]/[0.08] hover:text-[#18191C] hover:font-semibold focus-visible:px-1.5 focus-visible:py-0.5 focus-visible:bg-[#18191C]/[0.08] focus-visible:text-[#18191C] focus-visible:font-semibold'
                : 'px-0 py-0 bg-transparent text-inherit font-medium hover:px-1.5 hover:py-0.5 hover:bg-[var(--latch-surface-2)] hover:text-[var(--latch-text)] hover:font-semibold focus-visible:px-1.5 focus-visible:py-0.5 focus-visible:bg-[var(--latch-surface-2)] focus-visible:text-[var(--latch-text)] focus-visible:font-semibold'
        } ${className}`
      : variant === 'grouped'
        ? `w-full flex items-center justify-between gap-2.5 bg-transparent px-3.5 py-2.5 text-sm font-medium text-[var(--latch-text)] text-left outline-none transition-colors ${
            disabled ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'
          } ${className}`
        : `inline-flex items-center justify-between gap-2 rounded-xl border bg-[var(--latch-surface-2)] px-3 py-1.5 text-xs font-medium text-[var(--latch-text)] outline-none transition-colors ${
            open
              ? 'border-[var(--latch-accent)]'
              : 'border-[var(--latch-border)] hover:border-[var(--latch-muted)]/45 focus-visible:border-[var(--latch-accent)]'
          } ${disabled ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'} ${className}`;

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={handleToggle}
        onKeyDown={handleKeyDownTrigger}
        className={triggerClass}
      >
        <span className={`truncate ${labelClassName}`}>{activeOption?.label ?? value}</span>
        {variant === 'inline' ? (
          <ChevronDown
            className={`shrink-0 transition-all duration-150 ${
              open
                ? 'w-3 h-3 ml-0.5 opacity-90 rotate-180'
                : 'w-0 h-3 ml-0 opacity-0 overflow-hidden group-hover/dur-btn:w-3 group-hover/dur-btn:ml-0.5 group-hover/dur-btn:opacity-85 group-focus-visible/dur-btn:w-3 group-focus-visible/dur-btn:ml-0.5 group-focus-visible/dur-btn:opacity-85'
            }`}
          />
        ) : (
          <ChevronDown
            className={`shrink-0 text-[var(--latch-muted)] transition-transform duration-150 ${
              variant === 'grouped' ? 'w-4 h-4' : 'w-3.5 h-3.5'
            } ${open ? 'rotate-180' : ''}`}
          />
        )}
      </button>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            role="listbox"
            aria-label={ariaLabel}
            onClick={(e) => e.stopPropagation()}
            style={{
              position: 'fixed',
              top: menuPos?.top ?? -9999,
              left: menuPos?.left ?? -9999,
              width: menuPos?.width ?? undefined,
              maxHeight: menuPos?.maxHeight ?? 260,
              visibility: menuPos ? 'visible' : 'hidden',
            }}
            className={`z-[9999] overflow-y-auto no-scrollbar rounded-2xl border backdrop-blur-2xl shadow-[0_20px_50px_rgba(0,0,0,0.34)] space-y-0.5 animate-section-enter ${
              variant === 'inline' ? 'p-1' : 'p-1.5'
            } ${menuThemeClasses}`}
          >
            {options.map((opt) => {
              const selected = opt.value === value;
              return (
                <button
                  key={String(opt.value)}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onClick={() => {
                    onChange(opt.value);
                    setOpen(false);
                  }}
                  className={`w-full flex items-center justify-between rounded-xl text-xs transition-colors cursor-pointer text-left ${
                    variant === 'inline'
                      ? 'gap-1 px-2 py-1.5 tabular-nums'
                      : 'gap-1.5 px-2 py-1.5'
                  } ${getOptionClass(selected)}`}
                >
                  <span className="truncate">{opt.label}</span>
                  {selected && (
                    <Check
                      className="w-3.5 h-3.5 shrink-0"
                      style={{ color: resolvedAccent }}
                    />
                  )}
                </button>
              );
            })}
          </div>,
          document.body
        )}
    </>
  );
}
