import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

interface HoverTipProps {
  tip: string;
  children: React.ReactNode;
  position?: 'top' | 'bottom';
  align?: 'left' | 'center' | 'right';
  themeMode?: 'auto' | 'light' | 'dark';
  disabled?: boolean;
  className?: string;
}

const SHOW_DELAY_MS = 800;
const AUTO_HIDE_MS = 8000;

export const HoverTip: React.FC<HoverTipProps> = ({
  tip,
  children,
  position = 'top',
  align = 'center',
  themeMode = 'auto',
  disabled = false,
  className = '',
}) => {
  const wrapRef = useRef<HTMLSpanElement | null>(null);
  const tipRef = useRef<HTMLDivElement | null>(null);
  const showTimerRef = useRef<number | null>(null);
  const hideTimerRef = useRef<number | null>(null);
  const suppressedUntilLeaveRef = useRef(false);

  const [visible, setVisible] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number } | null>(null);

  const clearTimers = () => {
    if (showTimerRef.current !== null) {
      window.clearTimeout(showTimerRef.current);
      showTimerRef.current = null;
    }
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  };

  const hideImmediately = () => {
    clearTimers();
    setVisible(false);
    setCoords(null);
  };

  const dismissFromClick = () => {
    suppressedUntilLeaveRef.current = true;
    hideImmediately();
  };

  const scheduleShow = () => {
    if (disabled || !tip || suppressedUntilLeaveRef.current) return;
    if (wrapRef.current?.querySelector('[aria-expanded="true"]')) return;
    clearTimers();
    showTimerRef.current = window.setTimeout(() => {
      showTimerRef.current = null;
      if (wrapRef.current?.querySelector('[aria-expanded="true"]')) return;
      setVisible(true);
      hideTimerRef.current = window.setTimeout(() => {
        hideTimerRef.current = null;
        setVisible(false);
        setCoords(null);
      }, AUTO_HIDE_MS);
    }, SHOW_DELAY_MS);
  };

  useEffect(() => {
    return () => clearTimers();
  }, []);

  useEffect(() => {
    if (disabled || !tip) {
      hideImmediately();
    }
  }, [disabled, tip]);

  const updatePosition = () => {
    const wrap = wrapRef.current;
    const tipEl = tipRef.current;
    if (!wrap || !tipEl) return;

    const rect = wrap.getBoundingClientRect();
    const tipRect = tipEl.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const pad = 8;
    const gap = 8;

    let left = rect.left + rect.width / 2 - tipRect.width / 2;
    if (align === 'left') {
      left = rect.left;
    } else if (align === 'right') {
      left = rect.right - tipRect.width;
    }
    left = Math.max(pad, Math.min(left, vw - tipRect.width - pad));

    const spaceAbove = rect.top - pad;
    const spaceBelow = vh - rect.bottom - pad;
    let placeTop = position === 'top';
    if (placeTop && spaceAbove < tipRect.height + gap && spaceBelow > spaceAbove) {
      placeTop = false;
    } else if (!placeTop && spaceBelow < tipRect.height + gap && spaceAbove > spaceBelow) {
      placeTop = true;
    }

    let top = placeTop ? rect.top - tipRect.height - gap : rect.bottom + gap;
    top = Math.max(pad, Math.min(top, vh - tipRect.height - pad));

    setCoords({ top, left });
  };

  useLayoutEffect(() => {
    if (!visible) return;
    updatePosition();
    const raf = requestAnimationFrame(updatePosition);
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [visible, tip, position, align]);

  const toneClass =
    themeMode === 'dark'
      ? 'bg-zinc-100 text-zinc-950'
      : themeMode === 'light'
        ? 'bg-zinc-900 text-zinc-100'
        : 'bg-zinc-900 text-zinc-100 dark:bg-zinc-100 dark:text-zinc-950';

  return (
    <span
      ref={wrapRef}
      onMouseEnter={scheduleShow}
      onMouseLeave={() => {
        suppressedUntilLeaveRef.current = false;
        hideImmediately();
      }}
      onMouseDownCapture={dismissFromClick}
      onClickCapture={dismissFromClick}
      onFocus={(e) => {
        if (suppressedUntilLeaveRef.current) return;
        const target = e.target;
        if (target instanceof Element && target.matches(':focus-visible')) {
          scheduleShow();
        }
      }}
      onBlur={(e) => {
        if (!wrapRef.current?.contains(e.relatedTarget as Node)) {
          hideImmediately();
        }
      }}
      className={`relative inline-flex items-center ${className}`}
    >
      {children}
      {visible &&
        !disabled &&
        tip &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={tipRef}
            role="tooltip"
            style={{
              position: 'fixed',
              top: coords?.top ?? -9999,
              left: coords?.left ?? -9999,
              visibility: coords ? 'visible' : 'hidden',
            }}
            className={`pointer-events-none z-[9998] w-max max-w-[min(240px,calc(100vw-16px))] rounded-xl px-3 py-2 text-[11px] leading-snug font-normal text-left shadow-lg animate-section-enter ${toneClass}`}
          >
            {tip}
          </div>,
          document.body
        )}
    </span>
  );
};
