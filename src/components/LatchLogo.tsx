import React from 'react';
import { getContrastText } from '../utils/crypto';

interface LatchLogoProps {
  size?: number;
  accentColor?: string;
  surfaceColor?: string;
  className?: string;
}

export const LATCH_LOCK_PATHS = {
  body: 'M19,8.424V7A7,7,0,0,0,5,7V8.424A5,5,0,0,0,2,13v6a5.006,5.006,0,0,0,5,5H17a5.006,5.006,0,0,0,5-5V13A5,5,0,0,0,19,8.424ZM7,7A5,5,0,0,1,17,7V8H7ZM20,19a3,3,0,0,1-3,3H7a3,3,0,0,1-3-3V13a3,3,0,0,1,3-3H17a3,3,0,0,1,3,3Z',
  keyhole: 'M12,14a1,1,0,0,0-1,1v2a1,1,0,0,0,2,0V15A1,1,0,0,0,12,14Z',
};

export const LATCH_OUTLINE_LOCK_PATH =
  'M6.7 10.9H17.3A2.2 2.2 0 0 1 19.5 13.1V17.7A2.2 2.2 0 0 1 17.3 19.9H6.7A2.2 2.2 0 0 1 4.5 17.7V13.1A2.2 2.2 0 0 1 6.7 10.9ZM8.25 10.9V7.85A3.75 3.75 0 0 1 15.75 7.85V10.9';

export function buildAutoContrastSvgFaviconUri(isDark?: boolean): string {
  const svg =
    typeof isDark === 'boolean'
      ? `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><g transform="translate(1.92 3.37) scale(0.84)"><path d="${LATCH_OUTLINE_LOCK_PATH}" fill="none" stroke="${
          isDark ? 'rgba(16,17,20,0.58)' : 'rgba(255,255,255,0.65)'
        }" stroke-width="2.9" stroke-linecap="round" stroke-linejoin="round"/><path d="${LATCH_OUTLINE_LOCK_PATH}" fill="none" stroke="${
          isDark ? '#F2ECE4' : '#484C54'
        }" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"/></g></svg>`
      : `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><style>.lo{fill:none;stroke:rgba(255,255,255,0.65);stroke-width:2.9;stroke-linecap:round;stroke-linejoin:round}.lf{fill:none;stroke:#484C54;stroke-width:1.65;stroke-linecap:round;stroke-linejoin:round}@media(prefers-color-scheme:dark){.lo{stroke:rgba(16,17,20,0.58)}.lf{stroke:#F2ECE4}}</style><g transform="translate(1.92 3.37) scale(0.84)"><path class="lo" d="${LATCH_OUTLINE_LOCK_PATH}"/><path class="lf" d="${LATCH_OUTLINE_LOCK_PATH}"/></g></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

export const LatchLogo: React.FC<LatchLogoProps> = ({
  size = 28,
  surfaceColor,
  className = '',
}) => {
  const iconSize = Math.max(13, Math.round(size * 0.86));
  const inkColor = surfaceColor
    ? getContrastText(surfaceColor)
    : 'var(--latch-logo-ink, #484C54)';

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
        strokeWidth={1.45}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d={LATCH_OUTLINE_LOCK_PATH} />
      </svg>
    </span>
  );
};
