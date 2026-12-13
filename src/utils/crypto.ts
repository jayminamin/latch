export function generateSalt(bytes = 12): string {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function hashSecret(secret: string, salt: string): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(`${salt}:${secret}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function verifySecret(
  input: string,
  expectedHash: string | null,
  salt: string | null
): Promise<boolean> {
  if (!expectedHash || !salt || !input) return false;
  const candidate = await hashSecret(input, salt);
  if (candidate.length !== expectedHash.length) return false;
  let diff = 0;
  for (let i = 0; i < candidate.length; i++) {
    diff |= candidate.charCodeAt(i) ^ expectedHash.charCodeAt(i);
  }
  return diff === 0;
}

export function extractDomain(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  if (
    !trimmed.startsWith('http://') &&
    !trimmed.startsWith('https://') &&
    /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)
  ) {
    return trimmed.replace(/^[a-z0-9+.-]+:\/\//i, '').split('/')[0] || 'browser';
  }
  try {
    const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    return new URL(withProtocol).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return trimmed.toLowerCase().replace(/^www\./, '').split('/')[0];
  }
}

export function formatDisplayUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  return trimmed.replace(/^https?:\/\//i, '').replace(/\/+$/, '');
}

export function normalizeRulePattern(rawPattern: string): string {
  let cleaned = rawPattern.trim().toLowerCase();
  if (!cleaned) return '';
  cleaned = cleaned.replace(/^https?:\/\//i, '').replace(/^www\./i, '');
  const slashIdx = cleaned.indexOf('/');
  if (slashIdx === -1) {
    return cleaned.replace(/[?#].*$/, '');
  }
  const host = cleaned.slice(0, slashIdx);
  let path = cleaned.slice(slashIdx);
  if (path.length > 1 && path.endsWith('/') && !path.endsWith('/*')) {
    path = path.slice(0, -1);
  }
  if (!host) return '';
  return path === '/' ? host : `${host}${path}`;
}

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function matchesDomainPattern(urlOrDomain: string, pattern: string): boolean {
  const host = extractDomain(urlOrDomain);
  const cleanPattern = normalizeRulePattern(pattern);
  if (!host || !cleanPattern) return false;

  const slashIdx = cleanPattern.indexOf('/');
  const patternHost = slashIdx === -1 ? cleanPattern : cleanPattern.slice(0, slashIdx);
  const patternPath = slashIdx === -1 ? '' : cleanPattern.slice(slashIdx);

  let hostMatches = false;
  if (patternHost.startsWith('*.')) {
    const suffix = patternHost.slice(2);
    hostMatches = host === suffix || host.endsWith(`.${suffix}`);
  } else if (patternHost.includes('*')) {
    const regex = new RegExp(`^${escapeRegex(patternHost).replace(/\\\*/g, '.*')}$`);
    hostMatches = regex.test(host);
  } else {
    hostMatches = host === patternHost || host.endsWith(`.${patternHost}`);
  }

  if (!hostMatches) return false;
  if (!patternPath || patternPath === '/') return true;

  let targetPath = '/';
  try {
    const trimmed = urlOrDomain.trim();
    const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const parsed = new URL(withProtocol);
    targetPath = `${parsed.pathname}${parsed.search}`.toLowerCase() || '/';
  } catch {
    const idx = urlOrDomain.indexOf('/');
    targetPath = idx === -1 ? '/' : urlOrDomain.slice(idx).toLowerCase();
  }

  if (patternPath.includes('*')) {
    const regex = new RegExp(`^${escapeRegex(patternPath).replace(/\\\*/g, '.*')}$`);
    return regex.test(targetPath);
  }

  return (
    targetPath === patternPath ||
    targetPath.startsWith(patternPath.endsWith('/') ? patternPath : `${patternPath}/`) ||
    targetPath.startsWith(`${patternPath}?`)
  );
}

export function normalizeExceptionPattern(rawException: string): string {
  const trimmed = rawException.trim().toLowerCase();
  if (!trimmed) return '';
  if (trimmed.startsWith('/')) {
    if (trimmed.length > 1 && trimmed.endsWith('/') && !trimmed.endsWith('/*')) {
      return trimmed.slice(0, -1);
    }
    return trimmed;
  }
  return normalizeRulePattern(trimmed);
}

export function matchesRuleException(
  urlOrDomain: string,
  exceptionPattern: string,
  rulePattern: string
): boolean {
  const cleanExc = normalizeExceptionPattern(exceptionPattern);
  if (!cleanExc) return false;
  if (cleanExc.startsWith('/')) {
    const cleanRule = normalizeRulePattern(rulePattern);
    if (!cleanRule) return false;
    const ruleHost = cleanRule.includes('/') ? cleanRule.slice(0, cleanRule.indexOf('/')) : cleanRule;
    return matchesDomainPattern(urlOrDomain, `${ruleHost}${cleanExc}`);
  }
  return matchesDomainPattern(urlOrDomain, cleanExc);
}

export function doesRuleMatchUrl(
  urlOrDomain: string,
  rule: { pattern: string; exceptions?: string[] }
): boolean {
  if (!matchesDomainPattern(urlOrDomain, rule.pattern)) return false;
  const exceptions = rule.exceptions || [];
  return !exceptions.some((exc) => matchesRuleException(urlOrDomain, exc, rule.pattern));
}

const KNOWN_SITE_PALETTES: Record<string, [string, string]> = {
  'youtube.com': ['#EF4444', '#FB7185'],
  'mail.google.com': ['#EA4335', '#4285F4'],
  'gmail.com': ['#EA4335', '#4285F4'],
  'google.com': ['#4285F4', '#34A853'],
  'chase.com': ['#2563EB', '#60A5FA'],
  'spotify.com': ['#16A34A', '#4ADE80'],
  'discord.com': ['#5865F2', '#A5B4FC'],
  'x.com': ['#38BDF8', '#818CF8'],
  'twitter.com': ['#0EA5E9', '#7DD3FC'],
  'github.com': ['#6366F1', '#A78BFA'],
  'reddit.com': ['#F97316', '#FB923C'],
  'instagram.com': ['#EC4899', '#F59E0B'],
  'whatsapp.com': ['#22C55E', '#4ADE80'],
  'netflix.com': ['#DC2626', '#F87171'],
  'notion.so': ['#64748B', '#94A3B8'],
  'slack.com': ['#8B5CF6', '#EC4899'],
  'figma.com': ['#F43F5E', '#8B5CF6'],
  'linkedin.com': ['#0284C7', '#60A5FA'],
  'twitch.tv': ['#9333EA', '#C084FC'],
  'amazon.com': ['#F59E0B', '#FBBF24'],
  'openai.com': ['#10B981', '#34D399'],
  'claude.ai': ['#D97757', '#E89B7E'],
};

const FALLBACK_PALETTES: [string, string][] = [
  ['#E07A4B', '#F0A07B'],
  ['#D6B899', '#E9D6C0'],
  ['#10B981', '#34D399'],
  ['#F43F5E', '#FB7185'],
  ['#8B5CF6', '#C084FC'],
  ['#F59E0B', '#FBBF24'],
];

export function deriveSecondaryColor(hex: string): string {
  const clean = (hex || '').replace('#', '');
  if (clean.length !== 6) return hex;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.7 ? mixHex(hex, '#18191C', 0.24) : mixHex(hex, '#FFFFFF', 0.28);
}

function hslToHex(h: number, s: number, l: number): string {
  const sN = s / 100;
  const lN = l / 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = sN * Math.min(lN, 1 - lN);
  const f = (n: number) =>
    lN - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  const toHex = (x: number) =>
    Math.round(255 * x)
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(f(0))}${toHex(f(8))}${toHex(f(4))}`.toUpperCase();
}

export function generateRandomSiteColors(): [string, string] {
  const hue = Math.floor(Math.random() * 360);
  const sat = 60 + Math.floor(Math.random() * 24);
  const light = 48 + Math.floor(Math.random() * 14);
  const primary = hslToHex(hue, sat, light);
  return [primary, deriveSecondaryColor(primary)];
}

export function deriveSiteColors(domainOrUrl: string): [string, string] {
  const host = extractDomain(domainOrUrl);
  for (const [known, palette] of Object.entries(KNOWN_SITE_PALETTES)) {
    if (host === known || host.endsWith(`.${known}`)) {
      return palette;
    }
  }
  let hash = 0;
  for (let i = 0; i < host.length; i++) {
    hash = (hash * 31 + host.charCodeAt(i)) >>> 0;
  }
  return FALLBACK_PALETTES[hash % FALLBACK_PALETTES.length];
}

function extractDominantColorFromImage(img: HTMLImageElement): string | null {
  try {
    const size = 24;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, size, size);
    const { data } = ctx.getImageData(0, 0, size, size);

    const bins: Record<number, { r: number; g: number; b: number; weight: number }> = {};
    for (let i = 0; i < data.length; i += 4) {
      const a = data[i + 3];
      if (a < 100) continue;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      const spread = max - min;
      if (max < 24 || (min > 234 && spread < 20) || spread < 22) continue;
      const sat = spread / Math.max(1, max);
      const weight = (a / 255) * (0.4 + sat * 1.6);
      const bucket =
        (Math.floor(r / 32) << 6) | (Math.floor(g / 32) << 3) | Math.floor(b / 32);
      if (!bins[bucket]) {
        bins[bucket] = { r: 0, g: 0, b: 0, weight: 0 };
      }
      bins[bucket].r += r * weight;
      bins[bucket].g += g * weight;
      bins[bucket].b += b * weight;
      bins[bucket].weight += weight;
    }

    let best: { r: number; g: number; b: number; weight: number } | null = null;
    for (const entry of Object.values(bins)) {
      if (!best || entry.weight > best.weight) {
        best = entry;
      }
    }
    if (!best || best.weight <= 0) return null;

    const toHex = (n: number) =>
      Math.max(0, Math.min(255, Math.round(n)))
        .toString(16)
        .padStart(2, '0');
    return `#${toHex(best.r / best.weight)}${toHex(best.g / best.weight)}${toHex(best.b / best.weight)}`.toUpperCase();
  } catch {
    return null;
  }
}

function probeImageColor(url: string, timeoutMs = 800): Promise<string | null> {
  return new Promise((resolve) => {
    if (typeof Image === 'undefined') {
      resolve(null);
      return;
    }
    let settled = false;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timer = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(null);
      }
    }, timeoutMs);
    img.onload = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve(extractDominantColorFromImage(img));
    };
    img.onerror = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve(null);
    };
    img.src = url;
  });
}

export async function resolveAutoSiteColors(domainOrUrl: string): Promise<[string, string]> {
  const host = extractDomain(domainOrUrl);
  for (const [known, palette] of Object.entries(KNOWN_SITE_PALETTES)) {
    if (host === known || host.endsWith(`.${known}`)) {
      return palette;
    }
  }
  if (host) {
    const candidates = [
      `https://${host}/favicon.ico`,
      `https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=64`,
    ];
    for (const src of candidates) {
      const extracted = await probeImageColor(src, 750);
      if (extracted) {
        return [extracted, deriveSecondaryColor(extracted)];
      }
    }
  }
  return generateRandomSiteColors();
}

export function getContrastText(hex: string): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return '#18191C';
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.6 ? '#18191C' : '#FAF8F5';
}

export function mixHex(hexA: string, hexB: string, weightB: number): string {
  const cleanA = hexA.replace('#', '');
  const cleanB = hexB.replace('#', '');
  if (cleanA.length !== 6 || cleanB.length !== 6) return hexA;
  const w = Math.max(0, Math.min(1, weightB));
  const rA = parseInt(cleanA.slice(0, 2), 16);
  const gA = parseInt(cleanA.slice(2, 4), 16);
  const bA = parseInt(cleanA.slice(4, 6), 16);
  const rB = parseInt(cleanB.slice(0, 2), 16);
  const gB = parseInt(cleanB.slice(2, 4), 16);
  const bB = parseInt(cleanB.slice(4, 6), 16);
  const toHex = (n: number) => Math.round(n).toString(16).padStart(2, '0');
  return `#${toHex(rA + (rB - rA) * w)}${toHex(gA + (gB - gA) * w)}${toHex(bA + (bB - bA) * w)}`;
}

export function getWashedLogoColors(accentHex = '#E07A4B'): { bg: string; fg: string } {
  const bg = mixHex(accentHex, '#FFFFFF', 0.65);
  return { bg, fg: getContrastText(bg) };
}

export interface DarkBgPreset {
  id: string;
  name: string;
  bg: string;
  surface: string;
  surface2: string;
}

export const DARK_BG_PRESETS: DarkBgPreset[] = [
  { id: 'charcoal', name: 'Charcoal', bg: '#18191C', surface: '#222429', surface2: '#2B2D33' },
  { id: 'obsidian', name: 'Obsidian', bg: '#0D0E10', surface: '#16181C', surface2: '#1F2228' },
  { id: 'midnight', name: 'Midnight', bg: '#0F1520', surface: '#17202F', surface2: '#202C3F' },
  { id: 'espresso', name: 'Espresso', bg: '#1A1614', surface: '#25201D', surface2: '#312B27' },
  { id: 'pine', name: 'Deep Pine', bg: '#121A17', surface: '#1B2621', surface2: '#25332D' },
  { id: 'plum', name: 'Plum Slate', bg: '#18141F', surface: '#231E2D', surface2: '#2E283B' },
];

export const LIGHT_BG_PRESETS: DarkBgPreset[] = [
  { id: 'paper', name: 'Warm Paper', bg: '#F3F1EC', surface: '#FFFFFF', surface2: '#ECE9E2' },
  { id: 'snow', name: 'Crisp Snow', bg: '#F8F9FB', surface: '#FFFFFF', surface2: '#EEF0F4' },
  { id: 'mist', name: 'Cool Mist', bg: '#EDF2F7', surface: '#F9FBFD', surface2: '#E3EAF2' },
  { id: 'sage', name: 'Sage Paper', bg: '#EFF4EF', surface: '#FAFDF9', surface2: '#E3EBE3' },
  { id: 'linen', name: 'Sand Linen', bg: '#F6EFE6', surface: '#FFFBF5', surface2: '#EBE1D4' },
  { id: 'lavender', name: 'Lavender Fog', bg: '#F2EFF7', surface: '#FCF9FF', surface2: '#E6E1F0' },
];

export function isLightHexColor(hex?: string | null): boolean {
  const raw = (hex || '').trim().toUpperCase();
  const normalized = raw.startsWith('#') ? raw : /^[0-9A-F]{6}$/.test(raw) ? `#${raw}` : '';
  if (!/^#[0-9A-F]{6}$/.test(normalized)) return false;
  const clean = normalized.slice(1);
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.52;
}

export function resolveLightBgPalette(hex?: string | null): DarkBgPreset {
  const raw = (hex || '').trim().toUpperCase();
  const normalized = raw.startsWith('#') ? raw : /^[0-9A-F]{6}$/.test(raw) ? `#${raw}` : '';
  if (!/^#[0-9A-F]{6}$/.test(normalized) || !isLightHexColor(normalized)) {
    return LIGHT_BG_PRESETS[0];
  }
  const preset = LIGHT_BG_PRESETS.find((p) => p.bg.toUpperCase() === normalized);
  if (preset) return preset;

  const clean = normalized.slice(1);
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;

  const surface = (
    luminance > 0.94 ? '#FFFFFF' : mixHex(normalized, '#FFFFFF', 0.58)
  ).toUpperCase();
  const surface2 = mixHex(normalized, '#000000', 0.055).toUpperCase();

  return {
    id: 'custom',
    name: normalized,
    bg: normalized,
    surface,
    surface2,
  };
}

export function resolveDarkBgPalette(hex?: string | null): DarkBgPreset {
  const raw = (hex || '').trim().toUpperCase();
  const normalized = raw.startsWith('#') ? raw : /^[0-9A-F]{6}$/.test(raw) ? `#${raw}` : '';
  if (!/^#[0-9A-F]{6}$/.test(normalized)) {
    return DARK_BG_PRESETS[0];
  }
  const preset = DARK_BG_PRESETS.find((p) => p.bg.toUpperCase() === normalized);
  if (preset) return preset;

  const clean = normalized.slice(1);
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;

  const surface = (
    luminance > 0.55
      ? mixHex(normalized, '#000000', 0.06)
      : mixHex(normalized, '#FFFFFF', 0.055)
  ).toUpperCase();
  const surface2 = (
    luminance > 0.55
      ? mixHex(normalized, '#000000', 0.12)
      : mixHex(normalized, '#FFFFFF', 0.105)
  ).toUpperCase();

  return {
    id: 'custom',
    name: normalized,
    bg: normalized,
    surface,
    surface2,
  };
}

export function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return `rgba(34, 36, 41, ${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function formatDurationCompact(ms: number): string {
  if (ms <= 0) return '00:00';
  const totalSec = Math.ceil(ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/**
 * Resolves the effective auto-lock inactivity timeout in minutes.
 * ruleInactivityMinutes:
 *   0  -> inherit globalIdleMinutes
 *  -1  -> Never auto-lock (explicit override, returns 0)
 *  >0  -> explicit per-site override in minutes
 */
export function resolveEffectiveIdleMinutes(
  ruleInactivityMinutes: number | undefined,
  globalIdleMinutes: number
): number {
  if (ruleInactivityMinutes === -1) return 0;
  if (ruleInactivityMinutes && ruleInactivityMinutes > 0) return ruleInactivityMinutes;
  return globalIdleMinutes > 0 ? globalIdleMinutes : 0;
}

export function formatIdleLabel(minutes: number): string {
  if (minutes === -1 || minutes === 0) return 'Never';
  return `${minutes} min`;
}

export function getGrantExpirationMs(
  grant: { grantedAt: number; lastActivityAt: number; overrideMinutes?: number | null } | undefined,
  ruleInactivityMinutes: number | undefined,
  globalIdleMinutes: number
): number | null {
  if (!grant) return null;
  if (grant.overrideMinutes === -1) return null;
  if (grant.overrideMinutes && grant.overrideMinutes > 0) {
    return grant.grantedAt + grant.overrideMinutes * 60000;
  }
  const idleLimit = resolveEffectiveIdleMinutes(ruleInactivityMinutes, globalIdleMinutes);
  return idleLimit > 0 ? grant.lastActivityAt + idleLimit * 60000 : null;
}

export function isUnlockGrantValid(
  grant: { grantedAt: number; lastActivityAt: number; overrideMinutes?: number | null } | undefined,
  ruleInactivityMinutes: number | undefined,
  globalIdleMinutes: number,
  now = Date.now()
): boolean {
  if (!grant) return false;
  const expiresAt = getGrantExpirationMs(grant, ruleInactivityMinutes, globalIdleMinutes);
  if (expiresAt === null) return true;
  return now <= expiresAt;
}

export function resolveRuleStealth(
  rule: { stealthMode?: 'default' | 'hide' | 'show'; stealthCloak?: boolean } | null | undefined,
  settings: { stealthCloakGlobal?: boolean; stealthHideDomain?: boolean } | null | undefined
): boolean {
  const globalHidden = Boolean(settings?.stealthCloakGlobal || settings?.stealthHideDomain);
  if (!rule) return globalHidden;
  if (rule.stealthMode === 'hide') return true;
  if (rule.stealthMode === 'show') return false;
  if (rule.stealthMode === 'default') return globalHidden;
  return Boolean(rule.stealthCloak || globalHidden);
}

export function resolveRuleTabSwitch(
  ruleOrMode:
    | { lockOnTabSwitchMode?: 'default' | 'on' | 'off' }
    | 'default'
    | 'on'
    | 'off'
    | null
    | undefined,
  settings: { lockOnTabSwitch?: boolean } | null | undefined
): boolean {
  const mode =
    typeof ruleOrMode === 'string'
      ? ruleOrMode
      : ruleOrMode?.lockOnTabSwitchMode;
  if (mode === 'on') return true;
  if (mode === 'off') return false;
  return Boolean(settings?.lockOnTabSwitch);
}

export function resolveRuleMutePause(
  ruleOrMode:
    | { muteAndPauseMode?: 'default' | 'on' | 'off' }
    | 'default'
    | 'on'
    | 'off'
    | null
    | undefined,
  settings: { muteAndPauseOnLock?: boolean } | null | undefined
): boolean {
  const mode =
    typeof ruleOrMode === 'string'
      ? ruleOrMode
      : ruleOrMode?.muteAndPauseMode;
  if (mode === 'on') return true;
  if (mode === 'off') return false;
  return Boolean(settings?.muteAndPauseOnLock);
}

export function getEffectiveRuleGrantKey(
  ruleId: string,
  tabId: string | number | undefined,
  lockNewTabsForRules?: boolean
): string {
  if (lockNewTabsForRules && tabId !== undefined && tabId !== null && tabId !== '') {
    return `${ruleId}::tab:${tabId}`;
  }
  return ruleId;
}

export function isSetupComplete(
  auth: { masterHash?: string | null; securityQuestions?: unknown[] } | null | undefined
): boolean {
  return Boolean(
    auth?.masterHash &&
      Array.isArray(auth.securityQuestions) &&
      auth.securityQuestions.length >= 2
  );
}


