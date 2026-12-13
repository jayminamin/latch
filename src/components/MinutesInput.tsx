import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';

interface MinutesInputProps {
  value: number;
  onChange: (minutes: number) => void;
  min?: number;
  max?: number;
  ariaLabel?: string;
  themeMode?: 'auto' | 'light' | 'dark';
  stealthUntilHover?: boolean;
  className?: string;
}

export const MinutesInput: React.FC<MinutesInputProps> = ({
  value,
  onChange,
  min = 1,
  max = 1440,
  ariaLabel = 'Unlock duration minutes',
  themeMode = 'auto',
  stealthUntilHover = false,
  className = '',
}) => {
  const [draft, setDraft] = useState(String(value));
  const inputRef = useRef<HTMLInputElement | null>(null);
  const editedWhileFocusedRef = useRef(false);

  useEffect(() => {
    setDraft(String(value));
  }, [value]);

  const clampMinutes = (n: number) => Math.max(min, Math.min(max, Math.round(n)));

  const commitValue = (raw: string) => {
    const parsed = parseInt(raw, 10);
    if (Number.isNaN(parsed)) {
      setDraft(String(value));
      return;
    }
    const clamped = clampMinutes(parsed);
    setDraft(String(clamped));
    if (clamped !== value) {
      onChange(clamped);
    }
  };

  const handleStep = (delta: number) => {
    const base = parseInt(draft, 10);
    const current = Number.isNaN(base) ? value : base;
    const next = clampMinutes(current + delta);
    if (inputRef.current && document.activeElement === inputRef.current) {
      editedWhileFocusedRef.current = true;
    }
    setDraft(String(next));
    onChange(next);
  };

  const containerToneClass = stealthUntilHover
    ? themeMode === 'dark'
      ? 'h-[22px] box-border border-transparent bg-transparent text-inherit px-0 py-0 hover:px-1.5 hover:border-[#F2ECE4]/16 hover:bg-[#F2ECE4]/[0.09] hover:text-[#F2ECE4] focus-within:px-1.5 focus-within:border-[#F2ECE4]/32 focus-within:bg-[#F2ECE4]/[0.12] focus-within:text-[#F2ECE4]'
      : themeMode === 'light'
        ? 'h-[22px] box-border border-transparent bg-transparent text-inherit px-0 py-0 hover:px-1.5 hover:border-[#18191C]/14 hover:bg-[#18191C]/[0.06] hover:text-[#18191C] focus-within:px-1.5 focus-within:border-[#18191C]/32 focus-within:bg-[#18191C]/[0.08] focus-within:text-[#18191C]'
        : 'h-[22px] box-border border-transparent bg-transparent text-inherit px-0 py-0 hover:px-1.5 hover:border-[var(--latch-border)] hover:bg-[var(--latch-surface-2)] hover:text-[var(--latch-text)] focus-within:px-1.5 focus-within:border-[var(--latch-accent)] focus-within:bg-[var(--latch-surface-2)] focus-within:text-[var(--latch-text)]'
    : themeMode === 'dark'
      ? 'bg-[#F2ECE4]/[0.07] border-[#F2ECE4]/12 text-[#9397A1] hover:border-[#F2ECE4]/24 focus-within:border-[#F2ECE4]/34 focus-within:bg-[#F2ECE4]/[0.11] focus-within:text-[#F2ECE4]'
      : themeMode === 'light'
        ? 'bg-[#18191C]/[0.045] border-[#18191C]/12 text-[#6D7078] hover:border-[#18191C]/24 focus-within:border-[#18191C]/35 focus-within:bg-[#18191C]/[0.075] focus-within:text-[#18191C]'
        : 'bg-[var(--latch-surface-2)] border-[var(--latch-border)] text-[var(--latch-muted)] hover:border-[var(--latch-muted)]/45 focus-within:border-[var(--latch-accent)] focus-within:text-[var(--latch-text)]';

  const digitChars = Math.max(1, draft.length);

  return (
    <div
      onMouseLeave={() => {
        if (
          stealthUntilHover &&
          editedWhileFocusedRef.current &&
          inputRef.current &&
          document.activeElement === inputRef.current
        ) {
          inputRef.current.blur();
        }
      }}
      className={`group/min-inp inline-flex items-center rounded-lg border transition-all duration-150 overflow-hidden ${containerToneClass} ${className}`}
    >
      <input
        ref={inputRef}
        type="text"
        inputMode="numeric"
        value={draft}
        aria-label={ariaLabel}
        style={
          stealthUntilHover
            ? { width: `${Math.max(1.05, digitChars + 0.05)}ch` }
            : undefined
        }
        onFocus={() => {
          editedWhileFocusedRef.current = false;
        }}
        onChange={(e) => {
          editedWhileFocusedRef.current = true;
          const cleaned = e.target.value.replace(/[^\d]/g, '');
          setDraft(cleaned);
          const parsed = parseInt(cleaned, 10);
          if (!Number.isNaN(parsed) && parsed >= min) {
            onChange(clampMinutes(parsed));
          }
        }}
        onBlur={() => {
          editedWhileFocusedRef.current = false;
          commitValue(draft);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowUp') {
            e.preventDefault();
            handleStep(e.shiftKey ? 5 : 1);
          } else if (e.key === 'ArrowDown') {
            e.preventDefault();
            handleStep(e.shiftKey ? -5 : -1);
          } else if (e.key === 'Enter') {
            commitValue(draft);
            (e.currentTarget as HTMLInputElement).blur();
          }
        }}
        className={
          stealthUntilHover
            ? 'h-full min-w-0 bg-transparent py-0 leading-[20px] text-center text-xs font-medium group-hover/min-inp:font-semibold group-focus-within/min-inp:font-semibold tabular-nums text-inherit outline-none'
            : 'w-[34px] bg-transparent pl-1.5 pr-0.5 py-0.5 text-center text-xs font-medium tabular-nums text-inherit outline-none'
        }
      />
      <div
        className={
          stealthUntilHover
            ? 'flex flex-col justify-center h-5 shrink-0 w-0 opacity-0 overflow-hidden pointer-events-none transition-all duration-150 group-hover/min-inp:w-3.5 group-hover/min-inp:ml-0.5 group-hover/min-inp:opacity-100 group-hover/min-inp:pointer-events-auto group-focus-within/min-inp:w-3.5 group-focus-within/min-inp:ml-0.5 group-focus-within/min-inp:opacity-100 group-focus-within/min-inp:pointer-events-auto'
            : 'flex flex-col pr-1 shrink-0'
        }
      >
        <button
          type="button"
          tabIndex={-1}
          aria-label="Increase minutes"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => handleStep(1)}
          className="flex items-center justify-center w-3.5 h-2.5 text-inherit opacity-75 hover:opacity-100 transition-opacity cursor-pointer"
        >
          <ChevronUp className="w-2.5 h-2.5" />
        </button>
        <button
          type="button"
          tabIndex={-1}
          aria-label="Decrease minutes"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => handleStep(-1)}
          className="flex items-center justify-center w-3.5 h-2.5 text-inherit opacity-75 hover:opacity-100 transition-opacity cursor-pointer"
        >
          <ChevronDown className="w-2.5 h-2.5" />
        </button>
      </div>
    </div>
  );
};

interface IdleMinutesSelectorProps {
  value: number;
  onChange: (minutes: number) => void;
  allowGlobal?: boolean;
  disabled?: boolean;
  disabledLabel?: string;
  ariaLabel?: string;
  className?: string;
}

export const IdleMinutesSelector: React.FC<IdleMinutesSelectorProps> = ({
  value,
  onChange,
  allowGlobal = false,
  disabled = false,
  disabledLabel = 'Startup & manual only',
  ariaLabel = 'Auto-lock minutes',
  className = '',
}) => {
  const lastCustomRef = useRef<number>(value > 0 ? value : 15);
  const [draft, setDraft] = useState<string>(String(value > 0 ? value : lastCustomRef.current));

  useEffect(() => {
    if (value > 0) {
      lastCustomRef.current = value;
      setDraft(String(value));
    } else {
      setDraft(String(lastCustomRef.current));
    }
  }, [value]);

  if (disabled) {
    return (
      <span
        aria-disabled="true"
        className={`inline-flex items-center justify-center h-[34px] px-3 rounded-xl border border-[var(--latch-border)] bg-[var(--latch-surface-2)] text-xs font-medium text-[var(--latch-muted)] opacity-75 cursor-not-allowed ${className}`}
      >
        {disabledLabel}
      </span>
    );
  }

  const isGlobal = allowGlobal && value === 0;
  const isNever = allowGlobal ? value === -1 : value === 0;
  const isCustom = value > 0;

  const clampMinutes = (n: number) => Math.max(1, Math.min(1440, Math.round(n)));

  const commitCustom = (raw: string) => {
    const parsed = parseInt(raw, 10);
    if (Number.isNaN(parsed) || parsed < 1) {
      setDraft(String(lastCustomRef.current));
      return;
    }
    const clamped = clampMinutes(parsed);
    lastCustomRef.current = clamped;
    setDraft(String(clamped));
    if (clamped !== value) {
      onChange(clamped);
    }
  };

  const stepCustom = (delta: number) => {
    const base = isCustom ? value : lastCustomRef.current;
    const parsed = parseInt(draft, 10);
    const current = Number.isNaN(parsed) ? base : parsed;
    const next = clampMinutes(isCustom ? current + delta : current);
    lastCustomRef.current = next;
    setDraft(String(next));
    onChange(next);
  };

  return (
    <div
      className={`inline-flex items-center justify-between gap-1 p-1 h-[34px] rounded-xl border border-[var(--latch-border)] bg-[var(--latch-surface-2)] ${className}`}
    >
      {allowGlobal && (
        <button
          type="button"
          onClick={() => onChange(0)}
          className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
            isGlobal
              ? 'bg-[var(--latch-surface)] text-[var(--latch-text)] shadow-sm'
              : 'text-[var(--latch-muted)] hover:text-[var(--latch-text)]'
          }`}
        >
          Global
        </button>
      )}
      <button
        type="button"
        onClick={() => onChange(allowGlobal ? -1 : 0)}
        className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
          isNever
            ? 'bg-[var(--latch-surface)] text-[var(--latch-text)] shadow-sm'
            : 'text-[var(--latch-muted)] hover:text-[var(--latch-text)]'
        }`}
      >
        Never
      </button>
      <div
        onClick={() => {
          if (!isCustom) {
            onChange(lastCustomRef.current);
          }
        }}
        className={`inline-flex items-center rounded-lg px-1.5 py-0.5 transition-colors cursor-text ${
          isCustom
            ? 'bg-[var(--latch-surface)] text-[var(--latch-text)] shadow-sm'
            : 'text-[var(--latch-muted)] hover:text-[var(--latch-text)]'
        }`}
      >
        <input
          type="text"
          inputMode="numeric"
          value={draft}
          aria-label={ariaLabel}
          onFocus={() => {
            if (!isCustom) {
              onChange(lastCustomRef.current);
            }
          }}
          onChange={(e) => {
            const cleaned = e.target.value.replace(/[^\d]/g, '');
            setDraft(cleaned);
            const parsed = parseInt(cleaned, 10);
            if (!Number.isNaN(parsed) && parsed >= 1) {
              const clamped = clampMinutes(parsed);
              lastCustomRef.current = clamped;
              onChange(clamped);
            }
          }}
          onBlur={() => commitCustom(draft)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowUp') {
              e.preventDefault();
              stepCustom(e.shiftKey ? 5 : 1);
            } else if (e.key === 'ArrowDown') {
              e.preventDefault();
              stepCustom(e.shiftKey ? -5 : -1);
            } else if (e.key === 'Enter') {
              commitCustom(draft);
              (e.currentTarget as HTMLInputElement).blur();
            }
          }}
          className="w-[32px] bg-transparent text-center text-xs font-medium tabular-nums text-inherit outline-none"
        />
        <span className="text-[11px] opacity-75 pr-1 select-none">min</span>
        <div className="flex flex-col shrink-0">
          <button
            type="button"
            tabIndex={-1}
            aria-label="Increase minutes"
            onClick={(e) => {
              e.stopPropagation();
              stepCustom(1);
            }}
            className="flex items-center justify-center w-3.5 h-2.5 text-inherit opacity-70 hover:opacity-100 transition-opacity cursor-pointer"
          >
            <ChevronUp className="w-2.5 h-2.5" />
          </button>
          <button
            type="button"
            tabIndex={-1}
            aria-label="Decrease minutes"
            onClick={(e) => {
              e.stopPropagation();
              stepCustom(-1);
            }}
            className="flex items-center justify-center w-3.5 h-2.5 text-inherit opacity-70 hover:opacity-100 transition-opacity cursor-pointer"
          >
            <ChevronDown className="w-2.5 h-2.5" />
          </button>
        </div>
      </div>
    </div>
  );
};
