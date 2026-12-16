import React from 'react';
import { getContrastText } from '../utils/crypto';

interface LatchLogoProps {
  size?: number;
  accentColor?: string;
  surfaceColor?: string;
  color?: string;
  className?: string;
}

export const LATCH_LOCK_PATHS = {
  body: 'M19,8.424V7A7,7,0,0,0,5,7V8.424A5,5,0,0,0,2,13v6a5.006,5.006,0,0,0,5,5H17a5.006,5.006,0,0,0,5-5V13A5,5,0,0,0,19,8.424ZM7,7A5,5,0,0,1,17,7V8H7ZM20,19a3,3,0,0,1-3,3H7a3,3,0,0,1-3-3V13a3,3,0,0,1,3-3H17a3,3,0,0,1,3,3Z',
  keyhole: 'M12,14a1,1,0,0,0-1,1v2a1,1,0,0,0,2,0V15A1,1,0,0,0,12,14Z',
};

export const LATCH_OUTLINE_LOCK_PATH =
  'M5 11H19A2 2 0 0 1 21 13V20A2 2 0 0 1 19 22H5A2 2 0 0 1 3 20V13A2 2 0 0 1 5 11ZM7 11V7A5 5 0 0 1 17 7V11';

export function buildAutoContrastSvgFaviconUri(isDark?: boolean): string {
  const svg =
    typeof isDark === 'boolean'
      ? `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><g transform="translate(3 3.7) scale(0.75)"><path d="${LATCH_OUTLINE_LOCK_PATH}" fill="none" stroke="${
          isDark ? 'rgba(15,17,21,0.28)' : 'rgba(255,255,255,0.42)'
        }" stroke-width="2.38" stroke-linecap="round" stroke-linejoin="round"/><path d="${LATCH_OUTLINE_LOCK_PATH}" fill="none" stroke="${
          isDark ? '#E6E8EC' : '#484C54'
        }" stroke-width="2.05" stroke-linecap="round" stroke-linejoin="round"/></g></svg>`
      : `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><style>.lo{fill:none;stroke:rgba(255,255,255,0.42);stroke-width:2.38;stroke-linecap:round;stroke-linejoin:round}.lf{fill:none;stroke:#484C54;stroke-width:2.05;stroke-linecap:round;stroke-linejoin:round}@media(prefers-color-scheme:dark){.lo{stroke:rgba(15,17,21,0.28)}.lf{stroke:#E6E8EC}}</style><g transform="translate(3 3.7) scale(0.75)"><path class="lo" d="${LATCH_OUTLINE_LOCK_PATH}"/><path class="lf" d="${LATCH_OUTLINE_LOCK_PATH}"/></g></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

export const LatchLogo: React.FC<LatchLogoProps> = ({
  size = 28,
  surfaceColor,
  color,
  className = '',
}) => {
  const iconSize = Math.max(13, Math.round(size * 0.84));
  const inkColor =
    color ??
    (surfaceColor ? getContrastText(surfaceColor) : 'var(--latch-logo-ink, #484C54)');

  return (
    <span
      role="img"
      aria-hidden="true"
      className={`inline-flex items-center justify-center shrink-0 ${className}`}
      style={{
        width: size,
        height: size,
        color: inkColor,
      }}
    >
      <svg
        viewBox="0 0 24 24"
        width={iconSize}
        height={iconSize}
        fill="none"
        stroke="currentColor"
        strokeWidth={1.6}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d={LATCH_OUTLINE_LOCK_PATH} />
      </svg>
    </span>
  );
};

interface LatchToolbarIconProps {
  size?: number;
  accentColor?: string;
  lockColor?: string;
  className?: string;
}

export const LatchToolbarIcon: React.FC<LatchToolbarIconProps> = ({
  size = 22,
  accentColor = 'var(--latch-accent, #E07A4B)',
  lockColor,
  className = '',
}) => {
  const iconSize = Math.max(10, Math.round(size * 0.56));
  const resolvedLockColor =
    lockColor ??
    (accentColor.startsWith('#')
      ? getContrastText(accentColor)
      : 'var(--latch-accent-fg, #FAF8F5)');
  return (
    <span
      role="img"
      aria-hidden="true"
      className={`inline-flex items-center justify-center rounded-full shrink-0 ${className}`}
      style={{
        width: size,
        height: size,
        backgroundColor: accentColor,
        color: resolvedLockColor,
      }}
    >
      <svg
        viewBox="0 0 24 24"
        width={iconSize}
        height={iconSize}
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d={LATCH_OUTLINE_LOCK_PATH} />
      </svg>
    </span>
  );
};

