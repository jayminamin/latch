import React from 'react';

interface ToggleSwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  ariaLabel?: string;
}

export const ToggleSwitch: React.FC<ToggleSwitchProps> = ({
  checked,
  onChange,
  ariaLabel,
}) => {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      onClick={() => onChange(!checked)}
      style={checked ? { backgroundColor: 'var(--latch-accent)' } : undefined}
      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full p-0.5 transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--latch-accent)] ${
        checked ? '' : 'bg-[#D6D3CB] dark:bg-[#32353C]'
      }`}
    >
      <span
        style={checked ? { backgroundColor: 'var(--latch-accent-fg)' } : undefined}
        className={`pointer-events-none inline-block h-5 w-5 rounded-full shadow-sm transition-transform duration-200 ${
          checked
            ? 'translate-x-5'
            : 'translate-x-0 bg-white dark:bg-[#9397A1]'
        }`}
      />
    </button>
  );
};
