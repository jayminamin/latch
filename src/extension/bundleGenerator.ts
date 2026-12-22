import { LatchState } from '../types/latch';
import {
  buildAutoContrastSvgFaviconUri,
  LATCH_OUTLINE_LOCK_PATH,
} from '../components/LatchLogo';
import { getContrastText } from '../utils/crypto';
import {
  createExtensionIconPng,
  createPopupActionIconPng,
  createZipBlob,
  ZipFileEntry,
} from '../utils/zipBuilder';

export interface GeneratedExtensionFile {
  path: string;
  description: string;
  content: string;
}

const EXTENSION_SVG_LOGO = `<span class="latch-logo-badge" aria-hidden="true"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" xmlns="http://www.w3.org/2000/svg"><path d="${LATCH_OUTLINE_LOCK_PATH}"/></svg></span>`;

export const DEFAULT_RELEASE_NOTES: string[] = [
  'OS-Level Removal Lock now detects your 32-character Store Extension ID and update URL automatically.',
  'Redesigned OS lock setup & verification guide in Help with an OS selector dropdown.',
  'Updated default dark background to #0A0A0A and refined dock tooltips.',
  'Seamless in-place updates preserve all saved passwords, rules, and theme settings.',
];

export function buildExtensionTextFiles(
  state: LatchState,
  manifestVersion = '1.1.0',
  releaseNotes: string[] = DEFAULT_RELEASE_NOTES
): GeneratedExtensionFile[] {
  const cleanVersion = manifestVersion.trim();
  const resolvedManifestVersion = /^\d+(\.\d+){0,3}$/.test(cleanVersion) ? cleanVersion : '1.1.0';
  const cleanedNotes = releaseNotes.map((n) => n.trim()).filter(Boolean);
  const resolvedReleaseNotes = cleanedNotes.length > 0 ? cleanedNotes : DEFAULT_RELEASE_NOTES;

  const exportedConfig = {
    auth: state.auth,
    appearance: state.appearance,
    rules: state.rules,
    settings: state.settings,
  };

  const manifestJson = JSON.stringify(
    {
      manifest_version: 3,
      name: 'Latch — Tab, Site & Profile Lock',
      version: resolvedManifestVersion,
      description:
        'Client-side lock for browser tabs, sites, and profiles with custom passwords, inactivity timers, and tab suspension.',
      permissions: ['tabs', 'storage', 'idle', 'scripting', 'alarms'],
      host_permissions: ['<all_urls>'],
      background: {
        service_worker: 'background.js',
      },
      content_scripts: [
        {
          matches: ['<all_urls>'],
          js: ['activity.js'],
          run_at: 'document_idle',
          all_frames: true,
        },
      ],
      action: {
        default_popup: 'popup.html',
        default_title: 'Latch',
        default_icon: {
          '16': 'icons/action16.png',
          '32': 'icons/action32.png',
          '48': 'icons/action48.png',
        },
      },
      options_page: 'options.html',
      icons: {
        '16': 'icons/icon16.png',
        '32': 'icons/icon32.png',
        '48': 'icons/icon48.png',
        '128': 'icons/icon128.png',
      },
      commands: {
        'panic-lock': {
          suggested_key: {
            default: 'Alt+Shift+L',
            mac: 'Alt+Shift+L',
          },
          description: 'Lock all protected tabs',
        },
      },
    },
    null,
    2
  );

  const cryptoJs = `const LatchCrypto = {
  EXTENSION_VERSION: ${JSON.stringify(resolvedManifestVersion)},
  RELEASE_NOTES: ${JSON.stringify(resolvedReleaseNotes)},
  DEFAULT_CONFIG: ${JSON.stringify(exportedConfig, null, 2)},

  generateSalt(bytes = 12) {
    const arr = new Uint8Array(bytes);
    crypto.getRandomValues(arr);
    return Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
  },

  async hashSecret(secret, salt) {
    const data = new TextEncoder().encode(salt + ':' + secret);
    const digest = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
  },

  async verifySecret(input, expectedHash, salt) {
    if (!expectedHash || !salt || !input) return false;
    const candidate = await this.hashSecret(input, salt);
    if (candidate.length !== expectedHash.length) return false;
    let diff = 0;
    for (let i = 0; i < candidate.length; i++) {
      diff |= candidate.charCodeAt(i) ^ expectedHash.charCodeAt(i);
    }
    return diff === 0;
  },

  extractDomain(rawUrl) {
    const trimmed = (rawUrl || '').trim();
    if (!trimmed) return '';
    if (/^(about|view-source):/i.test(trimmed)) {
      return trimmed.split(/[?#]/)[0].toLowerCase();
    }
    if (!/^https?:\\/\\//i.test(trimmed) && /^[a-z][a-z0-9+.-]*:\\/\\//i.test(trimmed)) {
      const scheme = trimmed.split('://')[0].toLowerCase();
      return trimmed.replace(/^[a-z0-9+.-]+:\\/\\//i, '').split(/[/?#]/)[0] || scheme;
    }
    try {
      const withProto = /^https?:\\/\\//i.test(trimmed) ? trimmed : 'https://' + trimmed;
      return new URL(withProto).hostname.toLowerCase().replace(/^www\\./, '');
    } catch {
      return trimmed.toLowerCase().replace(/^www\\./, '').split('/')[0];
    }
  },

  formatDisplayUrl(rawUrl) {
    const trimmed = (rawUrl || '').trim();
    if (!trimmed) return '';
    return trimmed.replace(/^https?:\\/\\//i, '').replace(/\\/+$/, '');
  },

  normalizeRulePattern(rawPattern) {
    let cleaned = (rawPattern || '').trim().toLowerCase();
    if (!cleaned) return '';
    cleaned = cleaned.replace(/^https?:\\/\\//i, '').replace(/^www\\./i, '');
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
    return path === '/' ? host : host + path;
  },

  escapeRegex(str) {
    return str.replace(/[.*+?^$()|[\\]\\\\]/g, '\\\\$&').replace(/\\{/g, '\\\\{').replace(/\\}/g, '\\\\}');
  },

  matchesPattern(urlOrDomain, pattern) {
    const host = this.extractDomain(urlOrDomain);
    const cleanPattern = this.normalizeRulePattern(pattern);
    if (!host || !cleanPattern) return false;

    const slashIdx = cleanPattern.indexOf('/');
    const patternHost = slashIdx === -1 ? cleanPattern : cleanPattern.slice(0, slashIdx);
    const patternPath = slashIdx === -1 ? '' : cleanPattern.slice(slashIdx);

    let hostMatches = false;
    if (patternHost.startsWith('*.')) {
      const suffix = patternHost.slice(2);
      hostMatches = host === suffix || host.endsWith('.' + suffix);
    } else if (patternHost.includes('*')) {
      const regex = new RegExp('^' + this.escapeRegex(patternHost).replace(/\\\\\\*/g, '.*') + '$');
      hostMatches = regex.test(host);
    } else {
      hostMatches = host === patternHost || host.endsWith('.' + patternHost);
    }

    if (!hostMatches) return false;
    if (!patternPath || patternPath === '/') return true;

    let targetPath = '/';
    try {
      const trimmed = (urlOrDomain || '').trim();
      const withProto = /^https?:\\/\\//i.test(trimmed) ? trimmed : 'https://' + trimmed;
      const parsed = new URL(withProto);
      targetPath = (parsed.pathname + parsed.search).toLowerCase() || '/';
    } catch {
      const idx = (urlOrDomain || '').indexOf('/');
      targetPath = idx === -1 ? '/' : urlOrDomain.slice(idx).toLowerCase();
    }

    if (patternPath.includes('*')) {
      const regex = new RegExp('^' + this.escapeRegex(patternPath).replace(/\\\\\\*/g, '.*') + '$');
      return regex.test(targetPath);
    }

    return (
      targetPath === patternPath ||
      targetPath.startsWith(patternPath.endsWith('/') ? patternPath : patternPath + '/') ||
      targetPath.startsWith(patternPath + '?')
    );
  },

  normalizeExceptionPattern(rawException) {
    const trimmed = (rawException || '').trim();
    if (!trimmed) return '';
    if (trimmed.startsWith('/')) {
      let cleanPath = trimmed.toLowerCase();
      if (cleanPath.length > 1 && cleanPath.endsWith('/') && !cleanPath.endsWith('/*')) {
        cleanPath = cleanPath.slice(0, -1);
      }
      return cleanPath;
    }
    return this.normalizeRulePattern(trimmed);
  },

  matchesRuleException(urlOrDomain, exceptionPattern, rulePattern) {
    const cleanExc = this.normalizeExceptionPattern(exceptionPattern);
    if (!cleanExc) return false;
    if (cleanExc.startsWith('/')) {
      const normalizedRule = this.normalizeRulePattern(rulePattern);
      const slashIdx = normalizedRule.indexOf('/');
      const ruleHost = slashIdx === -1 ? normalizedRule : normalizedRule.slice(0, slashIdx);
      if (!ruleHost) return false;
      return this.matchesPattern(urlOrDomain, ruleHost + cleanExc);
    }
    return this.matchesPattern(urlOrDomain, cleanExc);
  },

  doesRuleMatchUrl(urlOrDomain, rule) {
    if (!rule || !this.matchesPattern(urlOrDomain, rule.pattern)) return false;
    if (!Array.isArray(rule.exceptions) || rule.exceptions.length === 0) return true;
    return !rule.exceptions.some((exc) =>
      this.matchesRuleException(urlOrDomain, exc, rule.pattern)
    );
  },

  resolveIdleLimit(ruleInactivityMinutes, globalIdleMinutes) {
    if (ruleInactivityMinutes === -1) return 0;
    if (ruleInactivityMinutes && ruleInactivityMinutes > 0) return ruleInactivityMinutes;
    return globalIdleMinutes > 0 ? globalIdleMinutes : 0;
  },

  getGrantExpirationMs(grant, ruleInactivityMinutes, globalIdleMinutes) {
    if (!grant) return null;
    if (grant.overrideMinutes === -1) return null;
    if (typeof grant.overrideMinutes === 'number' && grant.overrideMinutes > 0) {
      return grant.grantedAt + grant.overrideMinutes * 60000;
    }
    const idleLimit = this.resolveIdleLimit(ruleInactivityMinutes, globalIdleMinutes);
    return idleLimit > 0 ? grant.lastActivityAt + idleLimit * 60000 : null;
  },

  isGrantValid(grant, ruleInactivityMinutes, globalIdleMinutes, now = Date.now()) {
    if (!grant) return false;
    const expMs = this.getGrantExpirationMs(grant, ruleInactivityMinutes, globalIdleMinutes);
    return expMs === null || now <= expMs;
  },

  resolveRuleStealth(rule, settings) {
    const globalStealth = Boolean(settings && (settings.stealthCloakGlobal || settings.stealthHideDomain));
    if (!rule) return globalStealth;
    if (rule.stealthMode === 'hide') return true;
    if (rule.stealthMode === 'show') return false;
    if (rule.stealthMode === 'default') return globalStealth;
    return Boolean(rule.stealthCloak || globalStealth);
  },

  resolveRuleTabSwitch(ruleOrMode, settings) {
    const globalTabSwitch = Boolean(settings && settings.lockOnTabSwitch);
    if (!ruleOrMode) return globalTabSwitch;
    if (typeof ruleOrMode === 'string') {
      if (ruleOrMode === 'on') return true;
      if (ruleOrMode === 'off') return false;
      return globalTabSwitch;
    }
    if (ruleOrMode.lockOnTabSwitchMode === 'on') return true;
    if (ruleOrMode.lockOnTabSwitchMode === 'off') return false;
    return globalTabSwitch;
  },

  resolveRuleMutePause(ruleOrMode, settings) {
    const globalMutePause = Boolean(settings && settings.muteAndPauseOnLock);
    if (!ruleOrMode) return globalMutePause;
    if (typeof ruleOrMode === 'string') {
      if (ruleOrMode === 'on') return true;
      if (ruleOrMode === 'off') return false;
      return globalMutePause;
    }
    if (ruleOrMode.muteAndPauseMode === 'on') return true;
    if (ruleOrMode.muteAndPauseMode === 'off') return false;
    return globalMutePause;
  },

  getEffectiveRuleGrantKey(ruleId, tabId, lockNewTabsForRules) {
    if (lockNewTabsForRules && tabId != null && tabId !== '') {
      return ruleId + '::tab:' + tabId;
    }
    return ruleId;
  },

  isSetupComplete(config) {
    const auth = config && config.auth;
    return Boolean(
      auth &&
      auth.masterHash &&
      Array.isArray(auth.securityQuestions) &&
      auth.securityQuestions.length >= 2
    );
  },

  getContrastText(hex) {
    const clean = (hex || '').replace('#', '');
    if (clean.length !== 6) return '#18191C';
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    return lum > 0.6 ? '#18191C' : '#FAF8F5';
  },

  mixHex(hexA, hexB, weightB) {
    const cleanA = (hexA || '').replace('#', '');
    const cleanB = (hexB || '').replace('#', '');
    if (cleanA.length !== 6 || cleanB.length !== 6) return hexA;
    const w = Math.max(0, Math.min(1, weightB));
    const rA = parseInt(cleanA.slice(0, 2), 16);
    const gA = parseInt(cleanA.slice(2, 4), 16);
    const bA = parseInt(cleanA.slice(4, 6), 16);
    const rB = parseInt(cleanB.slice(0, 2), 16);
    const gB = parseInt(cleanB.slice(2, 4), 16);
    const bB = parseInt(cleanB.slice(4, 6), 16);
    const toHex = (n) => Math.round(n).toString(16).padStart(2, '0');
    return '#' + toHex(rA + (rB - rA) * w) + toHex(gA + (gB - gA) * w) + toHex(bA + (bB - bA) * w);
  },

  getWashedLogoColors(accentHex = '#E07A4B') {
    const bg = this.mixHex(accentHex, '#FFFFFF', 0.65);
    return { bg, fg: this.getContrastText(bg) };
  },

  DARK_BG_PRESETS: [
    { id: 'pitch', name: 'Pitch Black', bg: '#0A0A0A', surface: '#141416', surface2: '#1E1E22' },
    { id: 'charcoal', name: 'Charcoal', bg: '#18191C', surface: '#222429', surface2: '#2B2D33' },
    { id: 'midnight', name: 'Midnight', bg: '#0F1520', surface: '#17202F', surface2: '#202C3F' },
    { id: 'espresso', name: 'Espresso', bg: '#1A1614', surface: '#25201D', surface2: '#312B27' },
    { id: 'pine', name: 'Deep Pine', bg: '#121A17', surface: '#1B2621', surface2: '#25332D' },
    { id: 'plum', name: 'Plum Slate', bg: '#18141F', surface: '#231E2D', surface2: '#2E283B' },
  ],

  LIGHT_BG_PRESETS: [
    { id: 'paper', name: 'Warm Paper', bg: '#F3F1EC', surface: '#FFFFFF', surface2: '#ECE9E2' },
    { id: 'snow', name: 'Crisp Snow', bg: '#F8F9FB', surface: '#FFFFFF', surface2: '#EEF0F4' },
    { id: 'mist', name: 'Cool Mist', bg: '#EDF2F7', surface: '#F9FBFD', surface2: '#E3EAF2' },
    { id: 'sage', name: 'Sage Paper', bg: '#EFF4EF', surface: '#FAFDF9', surface2: '#E3EBE3' },
    { id: 'linen', name: 'Sand Linen', bg: '#F6EFE6', surface: '#FFFBF5', surface2: '#EBE1D4' },
    { id: 'lavender', name: 'Lavender Fog', bg: '#F2EFF7', surface: '#FCF9FF', surface2: '#E6E1F0' },
  ],

  isLightHexColor(hex) {
    const raw = String(hex || '').trim().toUpperCase();
    const normalized = raw.startsWith('#') ? raw : /^[0-9A-F]{6}$/.test(raw) ? '#' + raw : '';
    if (!/^#[0-9A-F]{6}$/.test(normalized)) return false;
    const clean = normalized.slice(1);
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    return lum > 0.52;
  },

  resolveLightBgPalette(hex) {
    const raw = String(hex || '').trim().toUpperCase();
    const normalized = raw.startsWith('#') ? raw : /^[0-9A-F]{6}$/.test(raw) ? '#' + raw : '';
    if (!/^#[0-9A-F]{6}$/.test(normalized) || !this.isLightHexColor(normalized)) {
      return this.LIGHT_BG_PRESETS[0];
    }
    const preset = this.LIGHT_BG_PRESETS.find((p) => p.bg.toUpperCase() === normalized);
    if (preset) return preset;

    const clean = normalized.slice(1);
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    const surface = (lum > 0.94 ? '#FFFFFF' : this.mixHex(normalized, '#FFFFFF', 0.58)).toUpperCase();
    const surface2 = this.mixHex(normalized, '#000000', 0.055).toUpperCase();
    return { id: 'custom', name: normalized, bg: normalized, surface, surface2 };
  },

  resolveDarkBgPalette(hex) {
    const raw = String(hex || '').trim().toUpperCase();
    const normalized = raw.startsWith('#') ? raw : /^[0-9A-F]{6}$/.test(raw) ? '#' + raw : '';
    if (!/^#[0-9A-F]{6}$/.test(normalized)) {
      return this.DARK_BG_PRESETS[0];
    }
    const preset = this.DARK_BG_PRESETS.find((p) => p.bg.toUpperCase() === normalized);
    if (preset) return preset;

    const clean = normalized.slice(1);
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    const surface = (lum > 0.55 ? this.mixHex(normalized, '#000000', 0.06) : this.mixHex(normalized, '#FFFFFF', 0.055)).toUpperCase();
    const surface2 = (lum > 0.55 ? this.mixHex(normalized, '#000000', 0.12) : this.mixHex(normalized, '#FFFFFF', 0.105)).toUpperCase();
    return { id: 'custom', name: normalized, bg: normalized, surface, surface2 };
  },

  hexToRgba(hex, alpha) {
    const clean = String(hex || '').replace('#', '');
    if (clean.length !== 6) return 'rgba(20, 20, 22, ' + alpha + ')';
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return 'rgba(' + r + ', ' + g + ', ' + b + ', ' + alpha + ')';
  },

  applyDarkThemeVars(appearance) {
    if (typeof document === 'undefined') return;
    const root = document.documentElement.style;
    const pal = appearance && appearance.theme === 'dark'
      ? this.resolveDarkBgPalette(appearance.darkBgColor)
      : this.resolveLightBgPalette(appearance && appearance.lightBgColor);
    root.setProperty('--bg', pal.bg);
    root.setProperty('--surface', pal.surface);
    root.setProperty('--surface-2', pal.surface2);
    root.setProperty('--surface-68', this.hexToRgba(pal.surface, 0.68));
    root.setProperty('--surface-72', this.hexToRgba(pal.surface, 0.72));
    root.setProperty('--surface-76', this.hexToRgba(pal.surface, 0.76));
    root.setProperty('--surface-78', this.hexToRgba(pal.surface, 0.78));
    root.setProperty('--surface-82', this.hexToRgba(pal.surface, 0.82));
    root.setProperty('--surface-86', this.hexToRgba(pal.surface, 0.86));
    root.setProperty('--surface-88', this.hexToRgba(pal.surface, 0.88));
    root.setProperty('--surface-90', this.hexToRgba(pal.surface, 0.90));
    root.setProperty('--surface-92', this.hexToRgba(pal.surface, 0.92));
    root.setProperty('--surface-94', this.hexToRgba(pal.surface, 0.94));
    root.setProperty('--surface-96', this.hexToRgba(pal.surface, 0.96));
  },

  deriveSecondaryColor(hex) {
    const clean = (hex || '').replace('#', '');
    if (clean.length !== 6) return hex;
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    return lum > 0.7 ? this.mixHex(hex, '#18191C', 0.24) : this.mixHex(hex, '#FFFFFF', 0.28);
  },

  hslToHex(h, s, l) {
    const sN = s / 100;
    const lN = l / 100;
    const k = (n) => (n + h / 30) % 12;
    const a = sN * Math.min(lN, 1 - lN);
    const f = (n) => lN - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
    const toHex = (x) => Math.round(255 * x).toString(16).padStart(2, '0');
    return ('#' + toHex(f(0)) + toHex(f(8)) + toHex(f(4))).toUpperCase();
  },

  generateRandomSiteColors() {
    const hue = Math.floor(Math.random() * 360);
    const sat = 60 + Math.floor(Math.random() * 24);
    const light = 48 + Math.floor(Math.random() * 14);
    const primary = this.hslToHex(hue, sat, light);
    return [primary, this.deriveSecondaryColor(primary)];
  },

  getKnownPalette(host) {
    const known = {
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
    for (const key of Object.keys(known)) {
      if (host === key || host.endsWith('.' + key)) return known[key];
    }
    return null;
  },

  deriveSiteColors(domain) {
    const host = this.extractDomain(domain);
    const known = this.getKnownPalette(host);
    if (known) return known;
    const palette = [
      ['#E07A4B', '#F0A07B'],
      ['#D6B899', '#E9D6C0'],
      ['#10B981', '#34D399'],
      ['#F43F5E', '#FB7185'],
      ['#8B5CF6', '#C084FC'],
      ['#F59E0B', '#FBBF24'],
    ];
    let hash = 0;
    for (let i = 0; i < host.length; i++) {
      hash = (hash * 31 + host.charCodeAt(i)) >>> 0;
    }
    return palette[hash % palette.length];
  },

  extractDominantColorFromBitmap(bitmap) {
    try {
      const size = 24;
      let ctx = null;
      if (typeof OffscreenCanvas !== 'undefined') {
        const c = new OffscreenCanvas(size, size);
        ctx = c.getContext('2d');
      } else if (typeof document !== 'undefined') {
        const c = document.createElement('canvas');
        c.width = size;
        c.height = size;
        ctx = c.getContext('2d');
      }
      if (!ctx) return null;
      ctx.drawImage(bitmap, 0, 0, size, size);
      const data = ctx.getImageData(0, 0, size, size).data;
      const bins = {};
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
        const bucket = (Math.floor(r / 32) << 6) | (Math.floor(g / 32) << 3) | Math.floor(b / 32);
        if (!bins[bucket]) bins[bucket] = { r: 0, g: 0, b: 0, weight: 0 };
        bins[bucket].r += r * weight;
        bins[bucket].g += g * weight;
        bins[bucket].b += b * weight;
        bins[bucket].weight += weight;
      }
      let best = null;
      for (const entry of Object.values(bins)) {
        if (!best || entry.weight > best.weight) best = entry;
      }
      if (!best || best.weight <= 0) return null;
      const toHex = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
      return ('#' + toHex(best.r / best.weight) + toHex(best.g / best.weight) + toHex(best.b / best.weight)).toUpperCase();
    } catch {
      return null;
    }
  },

  async probeFaviconColor(url, timeoutMs = 900) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      const res = await fetch(url, { signal: controller.signal });
      clearTimeout(timer);
      if (!res.ok) return null;
      const blob = await res.blob();
      if (!blob || blob.size === 0 || typeof createImageBitmap !== 'function') return null;
      const bitmap = await createImageBitmap(blob);
      const hex = this.extractDominantColorFromBitmap(bitmap);
      if (bitmap.close) bitmap.close();
      return hex;
    } catch {
      return null;
    }
  },

  async resolveAutoSiteColors(domain) {
    const host = this.extractDomain(domain);
    const known = this.getKnownPalette(host);
    if (known) return known;
    if (host) {
      const candidates = [
        'https://' + host + '/favicon.ico',
        'https://www.google.com/s2/favicons?domain=' + encodeURIComponent(host) + '&sz=64',
      ];
      for (const src of candidates) {
        const extracted = await this.probeFaviconColor(src, 850);
        if (extracted) return [extracted, this.deriveSecondaryColor(extracted)];
      }
    }
    return this.generateRandomSiteColors();
  },

  async loadState() {
    const stored = await chrome.storage.local.get(['latchConfig']);
    if (stored && stored.latchConfig) {
      const cfg = stored.latchConfig;
      cfg.auth = Object.assign(
        {
          masterHash: null,
          masterSalt: null,
          securityQuestions: [],
          profileLockAuthType: 'master',
          profileLockPinHash: null,
          profileLockPinSalt: null,
          settingsLockAuthType: 'master',
          settingsLockPinHash: null,
          settingsLockPinSalt: null,
          extensionsGuardAuthType: 'master',
          extensionsGuardPinHash: null,
          extensionsGuardPinSalt: null,
        },
        cfg.auth || {}
      );
      delete cfg.auth.requireMasterForPopupEdits;
      cfg.auth.securityQuestions = Array.isArray(cfg.auth.securityQuestions) ? cfg.auth.securityQuestions : [];
      cfg.auth.profileLockAuthType = cfg.auth.profileLockAuthType === 'custom-pin' ? 'custom-pin' : 'master';
      cfg.auth.profileLockPinHash = typeof cfg.auth.profileLockPinHash === 'string' ? cfg.auth.profileLockPinHash : null;
      cfg.auth.profileLockPinSalt = typeof cfg.auth.profileLockPinSalt === 'string' ? cfg.auth.profileLockPinSalt : null;
      cfg.auth.settingsLockAuthType = cfg.auth.settingsLockAuthType === 'custom-pin' ? 'custom-pin' : 'master';
      cfg.auth.settingsLockPinHash = typeof cfg.auth.settingsLockPinHash === 'string' ? cfg.auth.settingsLockPinHash : null;
      cfg.auth.settingsLockPinSalt = typeof cfg.auth.settingsLockPinSalt === 'string' ? cfg.auth.settingsLockPinSalt : null;
      cfg.auth.extensionsGuardAuthType = cfg.auth.extensionsGuardAuthType === 'custom-pin' ? 'custom-pin' : 'master';
      cfg.auth.extensionsGuardPinHash = typeof cfg.auth.extensionsGuardPinHash === 'string' ? cfg.auth.extensionsGuardPinHash : null;
      cfg.auth.extensionsGuardPinSalt = typeof cfg.auth.extensionsGuardPinSalt === 'string' ? cfg.auth.extensionsGuardPinSalt : null;
      cfg.appearance = Object.assign(
        {
          theme: 'dark',
          darkBgColor: '#0A0A0A',
          lightBgColor: '#F3F1EC',
          accentColor: '#E07A4B',
          glowIntensity: 'vivid',
          animateGlow: true,
          lockLayout: 'compact-bar',
          bgPattern: 'dots',
          bgPatternOpacity: 40,
          lockScale: 1,
          useAccentOnly: false,
          showLockClock: true,
        },
        cfg.appearance || {}
      );
      cfg.appearance.darkBgColor = this.resolveDarkBgPalette(cfg.appearance.darkBgColor).bg;
      cfg.appearance.lightBgColor = this.resolveLightBgPalette(cfg.appearance.lightBgColor).bg;
      cfg.appearance.animateGlow = cfg.appearance.animateGlow !== false;
      cfg.appearance.showLockClock = cfg.appearance.showLockClock !== undefined ? Boolean(cfg.appearance.showLockClock) : true;
      cfg.rules = Array.isArray(cfg.rules)
        ? cfg.rules.map((r) => {
            const stealthMode =
              r.stealthMode === 'hide' || r.stealthMode === 'show' || r.stealthMode === 'default'
                ? r.stealthMode
                : r.stealthCloak
                  ? 'hide'
                  : 'default';
            const lockOnTabSwitchMode =
              r.lockOnTabSwitchMode === 'on' || r.lockOnTabSwitchMode === 'off' || r.lockOnTabSwitchMode === 'default'
                ? r.lockOnTabSwitchMode
                : 'default';
            const muteAndPauseMode =
              r.muteAndPauseMode === 'on' || r.muteAndPauseMode === 'off' || r.muteAndPauseMode === 'default'
                ? r.muteAndPauseMode
                : 'default';
            return Object.assign({}, r, {
              useThemeColor: Boolean(r.useThemeColor),
              exceptions: Array.isArray(r.exceptions) ? r.exceptions : [],
              stealthMode,
              stealthCloak: stealthMode === 'hide',
              lockOnTabSwitchMode,
              muteAndPauseMode,
            });
          })
        : [];
      cfg.settings = Object.assign(
        {
          globalIdleMinutes: 0,
          lockNewTabsForRules: false,
          lockOnTabSwitch: false,
          lockProfileOnStartup: false,
          profileLockColor: null,
          lockOnStartup: true,
          lockOnScreenLock: true,
          lockSettingsWithMaster: true,
          settingsLockColor: null,
          settingsLockIdleMinutes: 0,
          settingsLockStealthMode: 'default',
          settingsLockOnTabSwitchMode: 'default',
          guardExtensionsPage: false,
          extensionsGuardColor: null,
          extensionsGuardIdleMinutes: 0,
          extensionsGuardStealthMode: 'default',
          extensionsGuardOnTabSwitchMode: 'default',
          muteAndPauseOnLock: false,
          stealthCloakGlobal: false,
          stealthHideDomain: false,
          panicShortcut: 'Alt+Shift+L',
        },
        cfg.settings || {}
      );
      cfg.settings.lockNewTabsForRules = Boolean(cfg.settings.lockNewTabsForRules);
      cfg.settings.lockOnTabSwitch = Boolean(cfg.settings.lockOnTabSwitch);
      cfg.settings.lockProfileOnStartup = Boolean(cfg.settings.lockProfileOnStartup);
      cfg.settings.lockOnStartup = true;
      cfg.settings.profileLockColor =
        typeof cfg.settings.profileLockColor === 'string' && cfg.settings.profileLockColor.startsWith('#')
          ? cfg.settings.profileLockColor
          : null;
      cfg.settings.lockOnScreenLock = cfg.settings.lockOnScreenLock !== false;
      cfg.settings.lockSettingsWithMaster = cfg.settings.lockSettingsWithMaster !== false;
      cfg.settings.settingsLockColor =
        typeof cfg.settings.settingsLockColor === 'string' && cfg.settings.settingsLockColor.startsWith('#')
          ? cfg.settings.settingsLockColor
          : null;
      cfg.settings.settingsLockIdleMinutes =
        typeof cfg.settings.settingsLockIdleMinutes === 'number' ? cfg.settings.settingsLockIdleMinutes : 0;
      cfg.settings.settingsLockStealthMode =
        cfg.settings.settingsLockStealthMode === 'hide' ||
        cfg.settings.settingsLockStealthMode === 'show' ||
        cfg.settings.settingsLockStealthMode === 'default'
          ? cfg.settings.settingsLockStealthMode
          : 'default';
      cfg.settings.settingsLockOnTabSwitchMode =
        cfg.settings.settingsLockOnTabSwitchMode === 'on' ||
        cfg.settings.settingsLockOnTabSwitchMode === 'off' ||
        cfg.settings.settingsLockOnTabSwitchMode === 'default'
          ? cfg.settings.settingsLockOnTabSwitchMode
          : 'default';
      cfg.settings.extensionsGuardColor =
        typeof cfg.settings.extensionsGuardColor === 'string' && cfg.settings.extensionsGuardColor.startsWith('#')
          ? cfg.settings.extensionsGuardColor
          : null;
      cfg.settings.extensionsGuardIdleMinutes =
        typeof cfg.settings.extensionsGuardIdleMinutes === 'number' ? cfg.settings.extensionsGuardIdleMinutes : 0;
      cfg.settings.extensionsGuardStealthMode =
        cfg.settings.extensionsGuardStealthMode === 'hide' ||
        cfg.settings.extensionsGuardStealthMode === 'show' ||
        cfg.settings.extensionsGuardStealthMode === 'default'
          ? cfg.settings.extensionsGuardStealthMode
          : 'default';
      cfg.settings.extensionsGuardOnTabSwitchMode =
        cfg.settings.extensionsGuardOnTabSwitchMode === 'on' ||
        cfg.settings.extensionsGuardOnTabSwitchMode === 'off' ||
        cfg.settings.extensionsGuardOnTabSwitchMode === 'default'
          ? cfg.settings.extensionsGuardOnTabSwitchMode
          : 'default';
      const discreet = Boolean(cfg.settings.stealthCloakGlobal || cfg.settings.stealthHideDomain);
      cfg.settings.stealthCloakGlobal = discreet;
      cfg.settings.stealthHideDomain = discreet;
      return cfg;
    }
    await chrome.storage.local.set({ latchConfig: this.DEFAULT_CONFIG });
    return this.DEFAULT_CONFIG;
  },

  async saveState(config) {
    await chrome.storage.local.set({ latchConfig: config });
  },
};

if (typeof document !== 'undefined') {
  window.LatchDropdown = (() => {
    const CHEV_SVG = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>';
    const CHEV_SM_SVG = '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>';
    const CHECK_SVG = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>';

    let activeCloseFn = null;

    function enhance(selectEl, opts) {
      if (!selectEl) return null;
      const options = Object.assign({
        variant: 'default',
        menuAlign: 'left',
        preferredSide: 'bottom',
        minMenuWidth: 0,
        maxMenuWidth: 320,
      }, opts || {});

      if (selectEl._latchDropdownCtrl) {
        selectEl._latchDropdownCtrl.sync();
        return selectEl._latchDropdownCtrl;
      }

      selectEl.style.display = 'none';

      const trigger = document.createElement('button');
      trigger.type = 'button';
      trigger.className = 'latch-dd-trigger latch-dd-' + options.variant;
      trigger.setAttribute('aria-haspopup', 'listbox');
      trigger.setAttribute('aria-expanded', 'false');
      if (selectEl.getAttribute('aria-label')) {
        trigger.setAttribute('aria-label', selectEl.getAttribute('aria-label'));
      }
      if (selectEl.style.maxWidth) {
        trigger.style.maxWidth = selectEl.style.maxWidth;
      }

      const labelSpan = document.createElement('span');
      labelSpan.className = 'latch-dd-label';
      const chevSpan = document.createElement('span');
      chevSpan.className = 'latch-dd-chev';
      chevSpan.setAttribute('aria-hidden', 'true');
      chevSpan.innerHTML = options.variant === 'inline' ? CHEV_SM_SVG : CHEV_SVG;

      trigger.appendChild(labelSpan);
      trigger.appendChild(chevSpan);
      selectEl.parentNode.insertBefore(trigger, selectEl.nextSibling);

      let menuEl = null;
      let isOpen = false;

      const sync = () => {
        const selectedOpt = Array.from(selectEl.options).find((o) => o.value === selectEl.value) || selectEl.options[0];
        labelSpan.textContent = selectedOpt ? selectedOpt.textContent : '';
        trigger.disabled = Boolean(selectEl.disabled);
        trigger.classList.toggle('is-disabled', Boolean(selectEl.disabled));
        if (selectEl.style.maxWidth) {
          trigger.style.maxWidth = selectEl.style.maxWidth;
        }
      };

      const protoDesc = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');
      if (protoDesc && protoDesc.get && protoDesc.set) {
        Object.defineProperty(selectEl, 'value', {
          configurable: true,
          get() {
            return protoDesc.get.call(this);
          },
          set(v) {
            protoDesc.set.call(this, v);
            sync();
          },
        });
      }

      const observer = new MutationObserver(() => sync());
      observer.observe(selectEl, {
        childList: true,
        subtree: true,
        characterData: true,
        attributes: true,
        attributeFilter: ['disabled', 'style'],
      });

      const positionMenu = () => {
        if (!menuEl) return;
        const rect = trigger.getBoundingClientRect();
        const pad = 8;
        const gap = 6;
        const menuW = options.variant === 'inline'
          ? Math.min(Math.max(rect.width, options.minMenuWidth || 78), window.innerWidth - pad * 2)
          : Math.min(rect.width, window.innerWidth - pad * 2);
        menuEl.style.width = Math.round(menuW) + 'px';
        const actualW = menuW;
        const menuH = menuEl.offsetHeight || 180;

        let left = rect.left;
        if (options.menuAlign === 'right') {
          left = rect.right - actualW;
        } else if (options.menuAlign === 'center') {
          left = rect.left + rect.width / 2 - actualW / 2;
        }
        left = Math.max(pad, Math.min(left, window.innerWidth - actualW - pad));

        const spaceBelow = window.innerHeight - rect.bottom - gap - pad;
        const spaceAbove = rect.top - gap - pad;
        const placeAbove = options.preferredSide === 'top'
          ? (spaceAbove >= Math.min(menuH, 110) || spaceAbove >= spaceBelow)
          : (spaceBelow < Math.min(menuH, 160) && spaceAbove > spaceBelow);

        const maxAvail = Math.max(88, placeAbove ? spaceAbove : spaceBelow);
        menuEl.style.maxHeight = Math.min(260, maxAvail) + 'px';
        const finalH = Math.min(menuH, Math.min(260, maxAvail));

        let top = placeAbove ? rect.top - gap - finalH : rect.bottom + gap;
        top = Math.max(pad, Math.min(top, window.innerHeight - finalH - pad));

        menuEl.style.left = Math.round(left) + 'px';
        menuEl.style.top = Math.round(top) + 'px';
        menuEl.dataset.side = placeAbove ? 'top' : 'bottom';
      };

      const onDocDown = (e) => {
        if (trigger.contains(e.target)) return;
        if (menuEl && menuEl.contains(e.target)) return;
        close();
      };

      const onKeyDown = (e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          close();
          trigger.focus();
        }
      };

      const close = () => {
        if (!isOpen) return;
        isOpen = false;
        trigger.setAttribute('aria-expanded', 'false');
        trigger.classList.remove('open');
        if (menuEl) {
          menuEl.classList.remove('open');
          const dying = menuEl;
          menuEl = null;
          setTimeout(() => dying.remove(), 160);
        }
        if (activeCloseFn === close) activeCloseFn = null;
        window.removeEventListener('resize', positionMenu);
        window.removeEventListener('scroll', positionMenu, true);
        document.removeEventListener('mousedown', onDocDown);
        document.removeEventListener('keydown', onKeyDown);
      };

      const open = () => {
        if (selectEl.disabled) return;
        if (activeCloseFn && activeCloseFn !== close) activeCloseFn();
        isOpen = true;
        activeCloseFn = close;
        trigger.setAttribute('aria-expanded', 'true');
        trigger.classList.add('open');

        menuEl = document.createElement('div');
        menuEl.className = 'latch-dd-menu' + (options.variant === 'inline' ? ' latch-dd-inline-menu' : '');
        menuEl.setAttribute('role', 'listbox');

        Array.from(selectEl.options).forEach((opt) => {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'latch-dd-opt' + (opt.value === selectEl.value ? ' selected' : '');
          btn.setAttribute('role', 'option');
          btn.setAttribute('aria-selected', String(opt.value === selectEl.value));
          if (opt.disabled) btn.disabled = true;

          const txt = document.createElement('span');
          txt.className = 'latch-dd-opt-txt';
          txt.textContent = opt.textContent;
          const chk = document.createElement('span');
          chk.className = 'latch-dd-opt-chk';
          chk.setAttribute('aria-hidden', 'true');
          chk.innerHTML = CHECK_SVG;

          btn.appendChild(txt);
          btn.appendChild(chk);

          btn.addEventListener('click', (e) => {
            e.stopPropagation();
            if (opt.disabled) return;
            const changed = selectEl.value !== opt.value;
            selectEl.value = opt.value;
            sync();
            close();
            if (changed) {
              selectEl.dispatchEvent(new Event('change', { bubbles: true }));
            }
          });
          menuEl.appendChild(btn);
        });

        document.body.appendChild(menuEl);
        positionMenu();
        requestAnimationFrame(() => {
          if (menuEl) menuEl.classList.add('open');
        });

        window.addEventListener('resize', positionMenu);
        window.addEventListener('scroll', positionMenu, true);
        setTimeout(() => {
          document.addEventListener('mousedown', onDocDown);
          document.addEventListener('keydown', onKeyDown);
        }, 0);
      };

      trigger.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (isOpen) close();
        else open();
      });

      sync();
      const ctrl = { sync, open, close, trigger };
      selectEl._latchDropdownCtrl = ctrl;
      return ctrl;
    }

    return { enhance };
  })();

  if (typeof document !== 'undefined') {
    (() => {
      const SHOW_DELAY_MS = 800;
      const AUTO_HIDE_MS = 8000;
      let activeEl = null;
      let showTimer = null;
      let hideTimer = null;

      const clearTimers = () => {
        if (showTimer !== null) {
          clearTimeout(showTimer);
          showTimer = null;
        }
        if (hideTimer !== null) {
          clearTimeout(hideTimer);
          hideTimer = null;
        }
      };

      const hideNow = () => {
        clearTimers();
        if (activeEl) {
          activeEl.classList.remove('tip-visible');
          activeEl = null;
        }
      };

      let dismissedTipEl = null;

      const isTipBlocked = (tipEl) =>
        !tipEl ||
        tipEl === dismissedTipEl ||
        tipEl.dataset.tipDisabled === 'true' ||
        Boolean(tipEl.querySelector('[aria-expanded="true"], .latch-dd-trigger.open'));

      const scheduleShow = (tipEl) => {
        if (isTipBlocked(tipEl)) return;
        if (activeEl === tipEl && (showTimer !== null || tipEl.classList.contains('tip-visible'))) return;
        hideNow();
        activeEl = tipEl;
        showTimer = setTimeout(() => {
          showTimer = null;
          if (activeEl === tipEl && !isTipBlocked(tipEl)) {
            tipEl.classList.add('tip-visible');
            hideTimer = setTimeout(() => {
              hideTimer = null;
              if (activeEl === tipEl) {
                tipEl.classList.remove('tip-visible');
              }
            }, AUTO_HIDE_MS);
          }
        }, SHOW_DELAY_MS);
      };

      const dismissFromClick = (e) => {
        const tipEl = e.target && e.target.closest ? e.target.closest('.hover-tip') : null;
        if (tipEl) {
          dismissedTipEl = tipEl;
        }
        if (activeEl || showTimer !== null) {
          hideNow();
        }
      };

      document.addEventListener('mouseover', (e) => {
        const tipEl = e.target && e.target.closest ? e.target.closest('.hover-tip') : null;
        if (dismissedTipEl && (!tipEl || tipEl !== dismissedTipEl)) {
          dismissedTipEl = null;
        }
        if (tipEl) {
          scheduleShow(tipEl);
        } else if (activeEl) {
          hideNow();
        }
      });

      document.addEventListener('mouseout', (e) => {
        const related = e.relatedTarget;
        if (dismissedTipEl && (!related || !dismissedTipEl.contains(related))) {
          dismissedTipEl = null;
        }
        if (!activeEl) return;
        if (!related || !activeEl.contains(related)) {
          hideNow();
        }
      });

      document.addEventListener('mousedown', dismissFromClick, true);
      document.addEventListener('click', dismissFromClick, true);

      document.addEventListener('focusin', (e) => {
        const tipEl = e.target && e.target.closest ? e.target.closest('.hover-tip') : null;
        if (!tipEl) return;
        const target = e.target;
        if (target && target.matches && target.matches(':focus-visible')) {
          scheduleShow(tipEl);
        }
      });

      document.addEventListener('focusout', (e) => {
        if (!activeEl) return;
        const related = e.relatedTarget;
        if (!related || !activeEl.contains(related)) {
          hideNow();
        }
      });
    })();
  }
}
`;

  const backgroundJs = `importScripts('crypto.js');

const LOCK_PAGE_PREFIX = chrome.runtime.getURL('lock.html');
const PROFILE_COVER_URL = LOCK_PAGE_PREFIX + '?mode=profile&cover=1';
const OPTIONS_PAGE_URL = chrome.runtime.getURL('options.html');

async function getSessionData() {
  const res = await chrome.storage.session.get([
    'unlockGrants',
    'manualTabLocks',
    'mutedByLatchTabs',
    'sessionLocked',
    'lastHeartbeatAt',
    'profileLocked',
    'profileUnlockedThisRun',
    'profileLockWindowId',
    'suspendedWindows',
    'mutedByProfileTabs',
    'profileCoverTabs',
    'activeTabByWindow',
    'browserPrefersDark',
  ]);
  return {
    unlockGrants: res.unlockGrants || {},
    manualTabLocks: res.manualTabLocks || {},
    mutedByLatchTabs: res.mutedByLatchTabs || {},
    sessionLocked: Boolean(res.sessionLocked),
    lastHeartbeatAt: Number(res.lastHeartbeatAt || 0),
    profileLocked: Boolean(res.profileLocked),
    profileUnlockedThisRun: Boolean(res.profileUnlockedThisRun),
    profileLockWindowId: res.profileLockWindowId != null ? Number(res.profileLockWindowId) : null,
    suspendedWindows: res.suspendedWindows || {},
    mutedByProfileTabs: res.mutedByProfileTabs || {},
    profileCoverTabs: res.profileCoverTabs || {},
    activeTabByWindow: res.activeTabByWindow || {},
    browserPrefersDark: res.browserPrefersDark !== undefined ? Boolean(res.browserPrefersDark) : null,
  };
}

async function setSessionData(patch) {
  await chrome.storage.session.set(patch);
}

async function waitForTabsPaint(tabIds, timeoutMs = 850) {
  const ids = (Array.isArray(tabIds) ? tabIds : []).filter((id) => id != null);
  if (ids.length === 0) return;
  await Promise.race([
    Promise.all(
      ids.map(
        (id) =>
          new Promise((resolve) => {
            let done = false;
            const finish = () => {
              if (done) return;
              done = true;
              chrome.tabs.onUpdated.removeListener(onUpdated);
              setTimeout(resolve, 180);
            };
            const onUpdated = (updatedId, changeInfo) => {
              if (updatedId === id && changeInfo.status === 'complete') {
                finish();
              }
            };
            chrome.tabs.onUpdated.addListener(onUpdated);
            chrome.tabs
              .get(id)
              .then((t) => {
                if (t && t.status === 'complete') finish();
              })
              .catch(finish);
          })
      )
    ),
    new Promise((resolve) => setTimeout(resolve, timeoutMs)),
  ]);
}

let profileLockEngagePromise = null;

async function engageProfileLock() {
  if (profileLockEngagePromise) return profileLockEngagePromise;
  profileLockEngagePromise = (async () => {
    try {
      const config = await LatchCrypto.loadState();
      if (!LatchCrypto.isSetupComplete(config)) return;
      const session = await getSessionData();

      let lockWinId = session.profileLockWindowId;
      if (lockWinId != null) {
        try {
          await chrome.windows.get(lockWinId);
        } catch {
          lockWinId = null;
        }
      }

      const nextSuspended = Object.assign({}, session.suspendedWindows || {});
      const nextMuted = Object.assign({}, session.mutedByProfileTabs || {});
      const nextCoverTabs = Object.assign({}, session.profileCoverTabs || {});
      const createdCoverTabIds = [];
      const allWins = await chrome.windows.getAll({ populate: true }).catch(() => []);

      for (const w of allWins) {
        if (!w || w.id == null || w.id === lockWinId) continue;
        const widKey = String(w.id);
        if (!nextSuspended[widKey]) {
          nextSuspended[widKey] = w.state && w.state !== 'minimized' ? w.state : 'normal';
        }
        const wTabs = Array.isArray(w.tabs) ? w.tabs : [];
        for (const t of wTabs) {
          if (!t || !t.id) continue;
          if (t.url && t.url.startsWith(PROFILE_COVER_URL)) continue;
          if (!t.mutedInfo || !t.mutedInfo.muted) {
            try {
              await chrome.tabs.update(t.id, { muted: true });
              nextMuted[String(t.id)] = true;
            } catch {}
          }
          try {
            await chrome.scripting.executeScript({
              target: { tabId: t.id, allFrames: true },
              func: () => {
                document.querySelectorAll('video, audio').forEach((media) => {
                  try { media.pause(); } catch {}
                });
              },
            });
          } catch {}
        }

        if (w.type === 'normal') {
          const activeTab = wTabs.find((t) => t && t.active) || wTabs[0] || null;
          const existingTracked = nextCoverTabs[widKey];
          const trackedTab = existingTracked && existingTracked.lockTabId != null
            ? wTabs.find((t) => t && t.id === existingTracked.lockTabId && t.url && t.url.startsWith(PROFILE_COVER_URL))
            : null;
          const existingCoverTab = trackedTab || wTabs.find((t) => t && t.url && t.url.startsWith(PROFILE_COVER_URL)) || null;
          if (existingCoverTab && existingCoverTab.id != null) {
            const prevActiveTabId =
              existingTracked && existingTracked.prevActiveTabId != null && existingTracked.prevActiveTabId !== existingCoverTab.id
                ? existingTracked.prevActiveTabId
                : activeTab && activeTab.id != null && activeTab.id !== existingCoverTab.id
                  ? activeTab.id
                  : null;
            nextCoverTabs[widKey] = {
              lockTabId: existingCoverTab.id,
              prevActiveTabId,
            };
            if (!existingCoverTab.active) {
              await chrome.tabs.update(existingCoverTab.id, { active: true }).catch(() => {});
            }
          } else {
            const prevActiveTabId = activeTab && activeTab.id != null ? activeTab.id : null;
            try {
              const createdCover = await chrome.tabs.create({
                windowId: w.id,
                url: PROFILE_COVER_URL,
                active: true,
              });
              if (createdCover && createdCover.id != null) {
                nextCoverTabs[widKey] = {
                  lockTabId: createdCover.id,
                  prevActiveTabId,
                };
                createdCoverTabIds.push(createdCover.id);
              }
            } catch {}
          }
        }
      }

      if (lockWinId == null) {
        let lockWin = null;
        try {
          lockWin = await chrome.windows.create({
            url: LOCK_PAGE_PREFIX + '?mode=profile',
            type: 'popup',
            width: 520,
            height: 650,
            focused: true,
          });
        } catch {
          lockWin = await chrome.windows.create({
            url: LOCK_PAGE_PREFIX + '?mode=profile',
            focused: true,
          }).catch(() => null);
        }
        lockWinId = lockWin && lockWin.id != null ? lockWin.id : null;
      }

      await setSessionData({
        profileLocked: true,
        profileUnlockedThisRun: false,
        profileLockWindowId: lockWinId,
        suspendedWindows: nextSuspended,
        mutedByProfileTabs: nextMuted,
        profileCoverTabs: nextCoverTabs,
      });

      await waitForTabsPaint(createdCoverTabIds);

      for (const w of allWins) {
        if (!w || w.id == null || w.id === lockWinId) continue;
        if (w.state !== 'minimized') {
          await chrome.windows.update(w.id, { state: 'minimized' }).catch(() => {});
        }
      }
      if (lockWinId != null) {
        await chrome.windows.update(lockWinId, { focused: true, drawAttention: true }).catch(() => {});
      }
    } finally {
      profileLockEngagePromise = null;
    }
  })();
  return profileLockEngagePromise;
}

async function unlockProfile() {
  const session = await getSessionData();
  const lockWinId = session.profileLockWindowId;
  const suspended = Object.assign({}, session.suspendedWindows || {});
  const mutedProfile = Object.assign({}, session.mutedByProfileTabs || {});
  const mutedByLatch = session.mutedByLatchTabs || {};
  const coverTabs = Object.assign({}, session.profileCoverTabs || {});

  await setSessionData({
    profileLocked: false,
    profileUnlockedThisRun: true,
    profileLockWindowId: null,
    suspendedWindows: {},
    mutedByProfileTabs: {},
    profileCoverTabs: {},
  });

  for (const tidStr of Object.keys(mutedProfile)) {
    if (!mutedByLatch[tidStr]) {
      try {
        await chrome.tabs.update(Number(tidStr), { muted: false });
      } catch {}
    }
  }

  let focusTargetId = null;
  for (const [widStr, prevState] of Object.entries(suspended)) {
    const wid = Number(widStr);
    const targetState =
      prevState === 'fullscreen' || prevState === 'maximized' || prevState === 'normal'
        ? prevState
        : 'normal';
    try {
      await chrome.windows.update(wid, { state: targetState, focused: true });
      focusTargetId = wid;
    } catch {}
  }

  for (const info of Object.values(coverTabs)) {
    if (info && info.prevActiveTabId != null) {
      await chrome.tabs.update(Number(info.prevActiveTabId), { active: true }).catch(() => {});
    }
    if (info && info.lockTabId != null) {
      await chrome.tabs.remove(Number(info.lockTabId)).catch(() => {});
    }
  }

  try {
    const allTabs = await chrome.tabs.query({});
    for (const t of allTabs) {
      if (t.id && t.url && t.url.startsWith(PROFILE_COVER_URL)) {
        await chrome.tabs.remove(t.id).catch(() => {});
      }
    }
  } catch {}

  if (lockWinId != null) {
    await chrome.windows.remove(lockWinId).catch(() => {});
  }
  if (focusTargetId != null) {
    await chrome.windows.update(focusTargetId, { focused: true }).catch(() => {});
  }

  try {
    const openTabs = await chrome.tabs.query({});
    for (const t of openTabs) {
      if (t.id && t.url) {
        await evaluateTabLock(t.id, t.url, false);
      }
    }
  } catch {}
  try {
    const latestCfg = await LatchCrypto.loadState();
    await maybeOpenUpdatePopupWindow(latestCfg);
  } catch {}
}

async function suspendTabOnLock(tabId, config, matchedRule) {
  if (!LatchCrypto.resolveRuleMutePause(matchedRule, config.settings)) return;
  try {
    await chrome.tabs.update(tabId, { muted: true });
    const session = await getSessionData();
    session.mutedByLatchTabs[String(tabId)] = true;
    await setSessionData({ mutedByLatchTabs: session.mutedByLatchTabs });
  } catch {}
  try {
    await chrome.scripting.executeScript({
      target: { tabId, allFrames: true },
      func: () => {
        try { window.stop(); } catch {}
        try {
          if (window.speechSynthesis && typeof window.speechSynthesis.cancel === 'function') {
            window.speechSynthesis.cancel();
          }
        } catch {}
        document.querySelectorAll('video, audio').forEach((media) => {
          try {
            media.pause();
            media.muted = true;
            if (media.srcObject && typeof media.srcObject.getTracks === 'function') {
              media.srcObject.getTracks().forEach((t) => { try { t.stop(); } catch {} });
            }
          } catch {}
        });
      },
    });
  } catch {}
}

function isGrantValid(grant, ruleInactivityMinutes, globalIdleMinutes) {
  return LatchCrypto.isGrantValid(grant, ruleInactivityMinutes, globalIdleMinutes, Date.now());
}

function isExtensionsPageUrl(url) {
  if (!url || /^(https?|ftp|file|chrome-extension|extension):/i.test(url)) return false;
  return (
    /^[a-z][a-z0-9+.-]*:\\/\\/extensions(\\/|\\?|#|$)/i.test(url) ||
    /^opera:\\/\\/settings\\/extensions(\\/|\\?|#|$)/i.test(url)
  );
}

function isInternalBrowserUrl(url) {
  if (!url) return false;
  if (/^(about:|view-source:|chrome-untrusted:|chrome-search:|chrome-devtools:)/i.test(url)) return true;
  return (
    /^[a-z][a-z0-9+.-]*:\\/\\//i.test(url) &&
    !/^(https?|ftp|file|chrome-extension|extension):\\/\\//i.test(url)
  );
}

async function evaluateTabLock(tabId, url, refreshActivity = false) {
  if (!url || url.startsWith(LOCK_PAGE_PREFIX)) return;
  if ((url.startsWith('chrome-extension://') || url.startsWith('extension://')) && !url.startsWith(OPTIONS_PAGE_URL)) return;

  const config = await LatchCrypto.loadState();
  const setupComplete = LatchCrypto.isSetupComplete(config);
  const session = await getSessionData();
  if (session.profileLocked) return;

  if (setupComplete && session.manualTabLocks[String(tabId)]) {
    const manualMatchedRule =
      isInternalBrowserUrl(url) || url.startsWith(OPTIONS_PAGE_URL)
        ? null
        : (config.rules || []).find((r) => r.enabled && LatchCrypto.doesRuleMatchUrl(url, r));
    if (manualMatchedRule) {
      await suspendTabOnLock(tabId, config, manualMatchedRule);
    }
    const target = encodeURIComponent(url);
    const manualRuleParam = manualMatchedRule ? '&ruleId=' + encodeURIComponent(manualMatchedRule.id) : '';
    await chrome.tabs.update(tabId, {
      url: LOCK_PAGE_PREFIX + '?mode=tab&tabId=' + tabId + '&target=' + target + manualRuleParam,
    });
    return;
  }

  if (url.startsWith(OPTIONS_PAGE_URL)) {
    if (setupComplete && config.settings && config.settings.lockSettingsWithMaster) {
      const settingsGrant = session.unlockGrants['settings-console'];
      const settingsIdle = (config.settings && config.settings.settingsLockIdleMinutes) || 0;
      if (!isGrantValid(settingsGrant, settingsIdle, config.settings.globalIdleMinutes)) {
        if (settingsGrant) {
          delete session.unlockGrants['settings-console'];
          await setSessionData({ unlockGrants: session.unlockGrants });
        }
        const target = encodeURIComponent(url);
        await chrome.tabs.update(tabId, {
          url: LOCK_PAGE_PREFIX + '?mode=settings&tabId=' + tabId + '&target=' + target,
        });
        return;
      }
      const isFixedSettingsOverride =
        typeof settingsGrant.overrideMinutes === 'number' && settingsGrant.overrideMinutes > 0;
      if (refreshActivity && settingsGrant && !isFixedSettingsOverride) {
        settingsGrant.lastActivityAt = Date.now();
        session.unlockGrants['settings-console'] = settingsGrant;
        await setSessionData({ unlockGrants: session.unlockGrants });
      }
    }
    return;
  }

  const isGuardedSystem = isExtensionsPageUrl(url);
  if (setupComplete && config.settings.guardExtensionsPage && isGuardedSystem) {
    const guardGrant = session.unlockGrants['extensions-guard'];
    const guardIdle = (config.settings && config.settings.extensionsGuardIdleMinutes) || 0;
    if (!isGrantValid(guardGrant, guardIdle, config.settings.globalIdleMinutes)) {
      if (guardGrant) {
        delete session.unlockGrants['extensions-guard'];
        await setSessionData({ unlockGrants: session.unlockGrants });
      }
      const target = encodeURIComponent(url);
      await chrome.tabs.update(tabId, {
        url: LOCK_PAGE_PREFIX + '?mode=extensions&tabId=' + tabId + '&target=' + target,
      });
      return;
    }
    const isFixedExtOverride =
      typeof guardGrant.overrideMinutes === 'number' && guardGrant.overrideMinutes > 0;
    if (refreshActivity && guardGrant && !isFixedExtOverride) {
      guardGrant.lastActivityAt = Date.now();
      session.unlockGrants['extensions-guard'] = guardGrant;
      await setSessionData({ unlockGrants: session.unlockGrants });
    }
  }

  if (isInternalBrowserUrl(url)) return;
  if (!setupComplete) return;

  const matchedRule = (config.rules || []).find(
    (r) => r.enabled && LatchCrypto.doesRuleMatchUrl(url, r)
  );

  const mustLock = Boolean(
    session.sessionLocked || (matchedRule && matchedRule.enabled)
  );

  if (!mustLock) return;

  const ruleHasCredential = Boolean(
    (matchedRule && matchedRule.authType === 'custom-pin' && matchedRule.pinHash) ||
    setupComplete
  );
  if (!ruleHasCredential) return;

  const grantKey = matchedRule
    ? LatchCrypto.getEffectiveRuleGrantKey(
        matchedRule.id,
        tabId,
        Boolean(config.settings && config.settings.lockNewTabsForRules)
      )
    : 'session-global';
  const ruleIdle = matchedRule ? matchedRule.inactivityMinutes : 0;

  const grant = session.unlockGrants[grantKey];
  if (isGrantValid(grant, ruleIdle, config.settings.globalIdleMinutes)) {
    const isFixedOverride = typeof grant.overrideMinutes === 'number' && grant.overrideMinutes > 0;
    if (refreshActivity && !isFixedOverride) {
      grant.lastActivityAt = Date.now();
      session.unlockGrants[grantKey] = grant;
      await setSessionData({ unlockGrants: session.unlockGrants });
    }
    return;
  }

  if (grant) {
    delete session.unlockGrants[grantKey];
    await setSessionData({ unlockGrants: session.unlockGrants });
  }

  await suspendTabOnLock(tabId, config, matchedRule);
  const target = encodeURIComponent(url);
  const ruleParam = matchedRule ? '&ruleId=' + encodeURIComponent(matchedRule.id) : '';
  const lockMode = session.sessionLocked && !matchedRule ? 'session' : 'site';
  await chrome.tabs.update(tabId, {
    url: LOCK_PAGE_PREFIX + '?mode=' + lockMode + '&tabId=' + tabId + '&target=' + target + ruleParam,
  });
}

const ICON_OUTLINE_LOCK_PATH = '${LATCH_OUTLINE_LOCK_PATH}';

function resolveToolbarIconColors(config) {
  const app = (config && config.appearance) || {};
  const accent = app.accentColor || '#E07A4B';
  return { accent, lockColor: LatchCrypto.getContrastText(accent) };
}

function makeExtensionIconImageData(size, accentColor, lockColor) {
  const canvas = new OffscreenCanvas(size, size);
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, size, size);

  const center = size / 2;
  const radius = size * 0.49;
  ctx.beginPath();
  ctx.arc(center, center, radius, 0, Math.PI * 2);
  ctx.closePath();
  ctx.fillStyle = accentColor || '#E07A4B';
  ctx.fill();

  const iconBox = size * 0.5;
  const offset = (size - iconBox) / 2;
  const scale = iconBox / 24;
  const path = new Path2D(ICON_OUTLINE_LOCK_PATH);
  ctx.save();
  ctx.translate(offset, offset);
  ctx.scale(scale, scale);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = lockColor || '#0A0A0A';
  ctx.lineWidth = size <= 16 ? 2.35 : 2.15;
  ctx.stroke(path);
  ctx.restore();
  return ctx.getImageData(0, 0, size, size);
}

async function applyIncognitoTabIcon(tabId, config) {
  if (tabId == null || typeof OffscreenCanvas === 'undefined' || typeof Path2D === 'undefined') return;
  try {
    const cfg = config || (await LatchCrypto.loadState());
    const colors = resolveToolbarIconColors(cfg);
    await chrome.action.setIcon({
      tabId,
      imageData: {
        16: makeExtensionIconImageData(16, colors.accent, colors.lockColor),
        32: makeExtensionIconImageData(32, colors.accent, colors.lockColor),
      },
    });
  } catch {}
}

async function updateExtensionIcon(config) {
  if (typeof OffscreenCanvas === 'undefined' || typeof Path2D === 'undefined') return;
  try {
    const cfg = config || (await LatchCrypto.loadState());
    const colors = resolveToolbarIconColors(cfg);
    const defaultImageData = {
      16: makeExtensionIconImageData(16, colors.accent, colors.lockColor),
      32: makeExtensionIconImageData(32, colors.accent, colors.lockColor),
    };
    await chrome.action.setIcon({ imageData: defaultImageData });
    const allTabs = await chrome.tabs.query({}).catch(() => []);
    for (const t of allTabs) {
      if (t && t.incognito && t.id != null) {
        await applyIncognitoTabIcon(t.id, cfg);
      }
    }
  } catch {}
}

async function maybeOpenUpdatePopupWindow(config) {
  try {
    if (!LatchCrypto.isSetupComplete(config)) return false;
    const session = await getSessionData();
    if (session && session.profileLocked) return false;
    const res = await chrome.storage.local.get(['latchPendingUpdateNotice']);
    const notice = res && res.latchPendingUpdateNotice;
    if (!notice || !notice.version || notice.popupShownAt) return false;

    const updateUrl = chrome.runtime.getURL('popup.html?updated=1');
    const existingTabs = await chrome.tabs.query({}).catch(() => []);
    for (const t of existingTabs) {
      const candidate = (t && (t.url || t.pendingUrl)) || '';
      if (candidate.startsWith(updateUrl)) {
        if (t.windowId != null) {
          await chrome.windows.update(t.windowId, { focused: true }).catch(() => {});
        }
        await chrome.storage.local.set({
          latchPendingUpdateNotice: Object.assign({}, notice, { popupShownAt: Date.now() }),
        }).catch(() => {});
        return true;
      }
    }

    let opened = false;
    try {
      const win = await chrome.windows.create({
        url: updateUrl,
        type: 'popup',
        width: 392,
        height: 410,
        focused: true,
      });
      opened = Boolean(win && win.id != null);
    } catch {}
    if (!opened) {
      const tab = await chrome.tabs.create({ url: updateUrl, active: true }).catch(() => null);
      opened = Boolean(tab && tab.id != null);
    }
    if (opened) {
      await chrome.storage.local.set({
        latchPendingUpdateNotice: Object.assign({}, notice, { popupShownAt: Date.now() }),
      }).catch(() => {});
    }
    return opened;
  } catch {
    return false;
  }
}

chrome.runtime.onInstalled.addListener(async (details) => {
  const config = await LatchCrypto.loadState();
  if (details && details.reason === 'update') {
    await LatchCrypto.saveState(config);
    const mf = chrome.runtime.getManifest ? chrome.runtime.getManifest() : null;
    const nextVer = (mf && mf.version) || LatchCrypto.EXTENSION_VERSION || '1.1.0';
    const prevVer = (details && details.previousVersion) || '';
    const notes = Array.isArray(LatchCrypto.RELEASE_NOTES) ? LatchCrypto.RELEASE_NOTES : [];
    await chrome.storage.local.set({
      latchPendingUpdateNotice: {
        version: nextVer,
        previousVersion: prevVer,
        notes,
        updatedAt: Date.now(),
      },
    });
    try {
      const badgeBg = (config.appearance && config.appearance.accentColor) || '#E07A4B';
      await chrome.action.setBadgeText({ text: 'NEW' });
      await chrome.action.setBadgeBackgroundColor({ color: badgeBg });
      if (typeof chrome.action.setBadgeTextColor === 'function') {
        await chrome.action.setBadgeTextColor({ color: LatchCrypto.getContrastText(badgeBg) });
      }
    } catch {}
  } else if (details && details.reason === 'install') {
    await chrome.storage.local.remove('latchPendingUpdateNotice').catch(() => {});
    chrome.action.setBadgeText({ text: '' }).catch(() => {});
  }
  await updateExtensionIcon(config);
  await setSessionData({ lastHeartbeatAt: Date.now() });
  chrome.idle.setDetectionInterval(60);
  chrome.alarms.create('latch-inactivity-check', { periodInMinutes: 0.5 });
  try {
    const openTabs = await chrome.tabs.query({ url: ['http://*/*', 'https://*/*'] });
    for (const t of openTabs) {
      if (t.id) {
        chrome.scripting.executeScript({
          target: { tabId: t.id, allFrames: true },
          files: ['activity.js'],
        }).catch(() => {});
      }
    }
  } catch {}
  if (details && details.reason === 'install' && !LatchCrypto.isSetupComplete(config)) {
    chrome.tabs.create({ url: OPTIONS_PAGE_URL + '?welcome=1' }).catch(() => {});
  } else if (LatchCrypto.isSetupComplete(config)) {
    try {
      const openWebTabs = await chrome.tabs.query({ url: ['http://*/*', 'https://*/*'] });
      for (const t of openWebTabs) {
        if (t.id && t.url) {
          await evaluateTabLock(t.id, t.url, false);
        }
      }
    } catch {}
    if (details && details.reason === 'update') {
      await maybeOpenUpdatePopupWindow(config);
    }
  }
});

chrome.runtime.onStartup.addListener(async () => {
  const config = await LatchCrypto.loadState();
  await updateExtensionIcon(config);
  const sessionReset = {
    lastHeartbeatAt: Date.now(),
    unlockGrants: {},
    manualTabLocks: {},
    sessionLocked: false,
    profileLocked: false,
    profileUnlockedThisRun: false,
    profileLockWindowId: null,
    suspendedWindows: {},
    mutedByProfileTabs: {},
    profileCoverTabs: {},
    activeTabByWindow: {},
  };
  await setSessionData(sessionReset);
  try {
    const staleTabs = await chrome.tabs.query({});
    for (const t of staleTabs) {
      const candidate = t.url || t.pendingUrl || '';
      if (t.id && candidate.startsWith(PROFILE_COVER_URL)) {
        await chrome.tabs.remove(t.id).catch(() => {});
      }
    }
  } catch {}
  chrome.idle.setDetectionInterval(60);
  chrome.alarms.create('latch-inactivity-check', { periodInMinutes: 0.5 });
  if (LatchCrypto.isSetupComplete(config) && config.settings.lockProfileOnStartup) {
    await engageProfileLock();
  } else {
    await maybeOpenUpdatePopupWindow(config);
  }
});

chrome.storage.onChanged.addListener((changes, namespace) => {
  if (namespace === 'local' && changes.latchConfig && changes.latchConfig.newValue) {
    updateExtensionIcon(changes.latchConfig.newValue);
  }
});

chrome.windows.onCreated.addListener(async (win) => {
  if (profileLockEngagePromise) return;
  try {
    const session = await getSessionData();
    if (session.profileLocked) {
      if (win && win.id != null && win.id !== session.profileLockWindowId) {
        const widKey = String(win.id);
        const nextSuspended = Object.assign({}, session.suspendedWindows || {});
        const nextCoverTabs = Object.assign({}, session.profileCoverTabs || {});
        if (!nextSuspended[widKey]) {
          nextSuspended[widKey] = win.state && win.state !== 'minimized' ? win.state : 'normal';
        }
        let createdCoverId = null;
        if (win.type === 'normal') {
          try {
            const winTabs = await chrome.tabs.query({ windowId: win.id }).catch(() => []);
            const activeTab = winTabs.find((t) => t && t.active) || winTabs[0] || null;
            const existingCover = winTabs.find((t) => t && ((t.url && t.url.startsWith(PROFILE_COVER_URL)) || (t.pendingUrl && t.pendingUrl.startsWith(PROFILE_COVER_URL))));
            if (existingCover && existingCover.id != null) {
              nextCoverTabs[widKey] = {
                lockTabId: existingCover.id,
                prevActiveTabId: activeTab && activeTab.id !== existingCover.id ? activeTab.id : null,
              };
            } else {
              const createdCover = await chrome.tabs.create({
                windowId: win.id,
                url: PROFILE_COVER_URL,
                active: true,
              });
              if (createdCover && createdCover.id != null) {
                nextCoverTabs[widKey] = {
                  lockTabId: createdCover.id,
                  prevActiveTabId: activeTab && activeTab.id != null ? activeTab.id : null,
                };
                createdCoverId = createdCover.id;
              }
            }
          } catch {}
        }
        await setSessionData({
          suspendedWindows: nextSuspended,
          profileCoverTabs: nextCoverTabs,
        });
        if (createdCoverId != null) {
          await waitForTabsPaint([createdCoverId]);
        }
        await chrome.windows.update(win.id, { state: 'minimized' }).catch(() => {});
        if (session.profileLockWindowId != null) {
          await chrome.windows.update(session.profileLockWindowId, { focused: true, drawAttention: true }).catch(() => {});
        }
      }
      return;
    }
    if (!session.profileUnlockedThisRun && win && win.type === 'normal') {
      const config = await LatchCrypto.loadState();
      if (LatchCrypto.isSetupComplete(config) && config.settings.lockProfileOnStartup) {
        await engageProfileLock();
      }
    }
  } catch {}
});

chrome.windows.onFocusChanged.addListener(async (windowId) => {
  if (windowId === chrome.windows.WINDOW_ID_NONE || profileLockEngagePromise) return;
  try {
    const session = await getSessionData();
    if (session.profileLocked && session.profileLockWindowId != null && windowId !== session.profileLockWindowId) {
      const coverInfo = session.profileCoverTabs && session.profileCoverTabs[String(windowId)];
      if (coverInfo && coverInfo.lockTabId != null) {
        await chrome.tabs.update(coverInfo.lockTabId, { active: true }).catch(() => {});
      }
      await chrome.windows.update(windowId, { state: 'minimized' }).catch(() => {});
      await chrome.windows.update(session.profileLockWindowId, { focused: true, drawAttention: true }).catch(() => {});
    }
  } catch {}
});

chrome.windows.onRemoved.addListener(async (windowId) => {
  try {
    const session = await getSessionData();
    if (session.profileLocked && session.profileLockWindowId === windowId) {
      await setSessionData({ profileLockWindowId: null });
      await engageProfileLock();
      return;
    }
    if (!session.profileLocked && session.profileUnlockedThisRun) {
      const remainingNormal = await chrome.windows.getAll({ windowTypes: ['normal'] }).catch(() => []);
      if (remainingNormal.length === 0) {
        await setSessionData({ profileUnlockedThisRun: false });
      }
    }
  } catch {}
});

chrome.tabs.onCreated.addListener(async (tab) => {
  if (tab && tab.incognito && tab.id != null) {
    applyIncognitoTabIcon(tab.id);
  }
  if (profileLockEngagePromise) return;
  try {
    const session = await getSessionData();
    if (session.profileLocked) {
      const pendingOrUrl = tab.pendingUrl || tab.url || '';
      if (pendingOrUrl.startsWith(PROFILE_COVER_URL)) return;
      if (tab && tab.windowId != null && tab.windowId !== session.profileLockWindowId) {
        const coverInfo = session.profileCoverTabs && session.profileCoverTabs[String(tab.windowId)];
        if (coverInfo && coverInfo.lockTabId != null) {
          await chrome.tabs.update(coverInfo.lockTabId, { active: true }).catch(() => {});
        }
        await chrome.windows.update(tab.windowId, { state: 'minimized' }).catch(() => {});
        if (session.profileLockWindowId != null) {
          await chrome.windows.update(session.profileLockWindowId, { focused: true }).catch(() => {});
        }
      }
      return;
    }
  } catch {}
  const candidateUrl = tab.pendingUrl || tab.url;
  if (tab.id && candidateUrl) {
    evaluateTabLock(tab.id, candidateUrl, true);
  }
});

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (tab && tab.incognito) {
    applyIncognitoTabIcon(tabId);
  }
  const candidateUrl = changeInfo.url || (tab && (tab.url || tab.pendingUrl));
  if (tab && tab.active && tab.windowId != null && candidateUrl && !candidateUrl.startsWith(LOCK_PAGE_PREFIX)) {
    try {
      const session = await getSessionData();
      const map = Object.assign({}, session.activeTabByWindow || {});
      map[String(tab.windowId)] = { tabId, url: candidateUrl };
      await setSessionData({ activeTabByWindow: map });
    } catch {}
  }
  if (candidateUrl && (changeInfo.url || changeInfo.status === 'loading')) {
    evaluateTabLock(tabId, candidateUrl, true);
  }
});

chrome.tabs.onActivated.addListener(async ({ tabId, windowId }) => {
  if (profileLockEngagePromise) return;
  try {
    const session = await getSessionData();
    if (session.profileLocked) {
      if (windowId != null && windowId !== session.profileLockWindowId) {
        const coverInfo = session.profileCoverTabs && session.profileCoverTabs[String(windowId)];
        if (coverInfo && coverInfo.lockTabId != null && tabId !== coverInfo.lockTabId) {
          await chrome.tabs.update(coverInfo.lockTabId, { active: true }).catch(() => {});
        }
        await chrome.windows.update(windowId, { state: 'minimized' }).catch(() => {});
        if (session.profileLockWindowId != null) {
          await chrome.windows.update(session.profileLockWindowId, { focused: true }).catch(() => {});
        }
      }
      return;
    }

    const widKey = String(windowId);
    const prev = session.activeTabByWindow && session.activeTabByWindow[widKey];
    const tab = await chrome.tabs.get(tabId);
    const nextUrl = (tab && (tab.url || tab.pendingUrl)) || '';
    const nextMap = Object.assign({}, session.activeTabByWindow || {});
    nextMap[widKey] = { tabId, url: nextUrl };
    await setSessionData({ activeTabByWindow: nextMap });

    if (prev && prev.tabId != null && prev.tabId !== tabId && prev.url && !prev.url.startsWith(LOCK_PAGE_PREFIX)) {
      const prevTab = await chrome.tabs.get(prev.tabId).catch(() => null);
      if (prevTab && prevTab.id != null) {
        const config = await LatchCrypto.loadState();
        if (LatchCrypto.isSetupComplete(config)) {
          const prevUrl = prevTab.url || prev.url;
          if (prevUrl.startsWith(OPTIONS_PAGE_URL)) {
            if (
              config.settings &&
              config.settings.lockSettingsWithMaster &&
              session.unlockGrants['settings-console'] &&
              LatchCrypto.resolveRuleTabSwitch(config.settings.settingsLockOnTabSwitchMode, config.settings)
            ) {
              delete session.unlockGrants['settings-console'];
              chrome.alarms.clear('latch-expire::settings-console').catch(() => {});
              await setSessionData({ unlockGrants: session.unlockGrants });
              await chrome.tabs.update(prevTab.id, {
                url: LOCK_PAGE_PREFIX + '?mode=settings&tabId=' + prevTab.id + '&target=' + encodeURIComponent(prevUrl),
              }).catch(() => {});
            }
          } else if (isExtensionsPageUrl(prevUrl)) {
            if (
              config.settings &&
              config.settings.guardExtensionsPage &&
              session.unlockGrants['extensions-guard'] &&
              LatchCrypto.resolveRuleTabSwitch(config.settings.extensionsGuardOnTabSwitchMode, config.settings)
            ) {
              delete session.unlockGrants['extensions-guard'];
              chrome.alarms.clear('latch-expire::extensions-guard').catch(() => {});
              await setSessionData({ unlockGrants: session.unlockGrants });
              await chrome.tabs.update(prevTab.id, {
                url: LOCK_PAGE_PREFIX + '?mode=extensions&tabId=' + prevTab.id + '&target=' + encodeURIComponent(prevUrl),
              }).catch(() => {});
            }
          } else if (!isInternalBrowserUrl(prevUrl) && !prevUrl.startsWith('chrome-extension://') && !prevUrl.startsWith('extension://')) {
            const prevRule = (config.rules || []).find((r) => r.enabled && LatchCrypto.doesRuleMatchUrl(prevUrl, r));
            if (prevRule && LatchCrypto.resolveRuleTabSwitch(prevRule, config.settings)) {
              const lockNewTabs = Boolean(config.settings && config.settings.lockNewTabsForRules);
              const prevKey = LatchCrypto.getEffectiveRuleGrantKey(prevRule.id, prevTab.id, lockNewTabs);
              const switchingWithinSameSharedRule = Boolean(
                !lockNewTabs &&
                nextUrl &&
                !nextUrl.startsWith(LOCK_PAGE_PREFIX) &&
                LatchCrypto.doesRuleMatchUrl(nextUrl, prevRule)
              );
              if (!switchingWithinSameSharedRule) {
                if (session.unlockGrants[prevKey]) {
                  delete session.unlockGrants[prevKey];
                  chrome.alarms.clear('latch-expire::' + prevKey).catch(() => {});
                  await setSessionData({ unlockGrants: session.unlockGrants });
                }
                await suspendTabOnLock(prevTab.id, config, prevRule);
                await chrome.tabs.update(prevTab.id, {
                  url:
                    LOCK_PAGE_PREFIX +
                    '?mode=site&tabId=' +
                    prevTab.id +
                    '&target=' +
                    encodeURIComponent(prevUrl) +
                    '&ruleId=' +
                    encodeURIComponent(prevRule.id),
                }).catch(() => {});
              }
            }
          }
        }
      }
    }

    if (tab && tab.url) await evaluateTabLock(tabId, tab.url, true);
  } catch {}
});

chrome.tabs.onRemoved.addListener(async (closedTabId) => {
  try {
    const session = await getSessionData();
    let changed = false;
    let coverChanged = false;
    let activeMapChanged = false;
    const tabKey = String(closedTabId);
    if (session.activeTabByWindow) {
      for (const [widKey, info] of Object.entries(session.activeTabByWindow)) {
        if (info && info.tabId === closedTabId) {
          delete session.activeTabByWindow[widKey];
          activeMapChanged = true;
        }
      }
    }
    if (session.manualTabLocks && session.manualTabLocks[tabKey]) {
      delete session.manualTabLocks[tabKey];
      changed = true;
    }
    const suffix = '::tab:' + tabKey;
    if (session.unlockGrants) {
      for (const k of Object.keys(session.unlockGrants)) {
        if (k.endsWith(suffix)) {
          delete session.unlockGrants[k];
          changed = true;
          chrome.alarms.clear('latch-expire::' + k).catch(() => {});
        }
      }
    }
    const config = await LatchCrypto.loadState();
    const remaining = await chrome.tabs.query({}).catch(() => []);
    const activeRemaining = remaining.filter((t) => t && t.id !== closedTabId);

    if (session.profileLocked && !profileLockEngagePromise && session.profileCoverTabs) {
      let needsCoverRestore = false;
      for (const [widKey, info] of Object.entries(session.profileCoverTabs)) {
        if (!info) continue;
        if (info.prevActiveTabId === closedTabId) {
          info.prevActiveTabId = null;
          coverChanged = true;
        }
        if (info.lockTabId === closedTabId) {
          delete session.profileCoverTabs[widKey];
          coverChanged = true;
          const widNum = Number(widKey);
          if (activeRemaining.some((t) => t.windowId === widNum)) {
            needsCoverRestore = true;
          }
        }
      }
      if (coverChanged) {
        await setSessionData({ profileCoverTabs: session.profileCoverTabs });
      }
      if (needsCoverRestore) {
        await engageProfileLock();
      }
    }

    if (session.unlockGrants) {
      for (const rule of config.rules || []) {
        if (!rule || !rule.id || !session.unlockGrants[rule.id]) continue;
        const hasOpenSession = activeRemaining.some((t) => {
          const tabUrl = t.url || t.pendingUrl || '';
          if (!tabUrl || tabUrl.startsWith(LOCK_PAGE_PREFIX)) return false;
          return LatchCrypto.doesRuleMatchUrl(tabUrl, rule);
        });
        if (!hasOpenSession) {
          delete session.unlockGrants[rule.id];
          changed = true;
          chrome.alarms.clear('latch-expire::' + rule.id).catch(() => {});
        }
      }

      if (session.unlockGrants['extensions-guard']) {
        const hasExtensionsOpen = activeRemaining.some((t) => {
          const tabUrl = t.url || t.pendingUrl || '';
          return isExtensionsPageUrl(tabUrl);
        });
        if (!hasExtensionsOpen) {
          delete session.unlockGrants['extensions-guard'];
          changed = true;
          chrome.alarms.clear('latch-expire::extensions-guard').catch(() => {});
        }
      }

      if (config.settings && config.settings.lockSettingsWithMaster && session.unlockGrants['settings-console']) {
        const hasOptionsOpen = activeRemaining.some((t) => {
          const tabUrl = t.url || t.pendingUrl || '';
          return tabUrl.startsWith(OPTIONS_PAGE_URL);
        });
        if (!hasOptionsOpen) {
          delete session.unlockGrants['settings-console'];
          changed = true;
          chrome.alarms.clear('latch-expire::settings-console').catch(() => {});
        }
      }
    }

    if (changed || activeMapChanged) {
      await setSessionData({
        unlockGrants: session.unlockGrants,
        manualTabLocks: session.manualTabLocks,
        activeTabByWindow: session.activeTabByWindow,
      });
    }
  } catch {}
});

async function lockProtectedTabsOnSystemLock() {
  await setSessionData({ unlockGrants: {}, lastHeartbeatAt: Date.now() });
  const tabs = await chrome.tabs.query({});
  for (const tab of tabs) {
    if (tab.id && tab.url) {
      await evaluateTabLock(tab.id, tab.url, false);
    }
  }
}

chrome.idle.onStateChanged.addListener(async (newState) => {
  if (newState !== 'locked') return;
  const config = await LatchCrypto.loadState();
  if (config.settings.lockOnScreenLock !== false) {
    await lockProtectedTabsOnSystemLock();
  }
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  const isCheck = alarm.name === 'latch-inactivity-check';
  const isExpire = alarm.name.startsWith('latch-expire::');
  if (!isCheck && !isExpire) return;
  const now = Date.now();
  const session = await getSessionData();
  const config = await LatchCrypto.loadState();
  if (
    isCheck &&
    session.lastHeartbeatAt > 0 &&
    now - session.lastHeartbeatAt > 90000 &&
    config.settings.lockOnScreenLock !== false
  ) {
    await lockProtectedTabsOnSystemLock();
    return;
  }
  await setSessionData({ lastHeartbeatAt: now });
  const tabs = await chrome.tabs.query({});
  for (const tab of tabs) {
    if (tab.id && tab.url) {
      await evaluateTabLock(tab.id, tab.url, false);
    }
  }
});

async function lockAllProtectedTabs() {
  const config = await LatchCrypto.loadState();
  if (!LatchCrypto.isSetupComplete(config)) return;
  const session = await getSessionData();
  const nextManualLocks = Object.assign({}, session.manualTabLocks || {});
  const tabs = await chrome.tabs.query({});
  for (const tab of tabs) {
    if (!tab.id || !tab.url) continue;
    if (
      tab.url.startsWith(LOCK_PAGE_PREFIX) ||
      tab.url.startsWith('chrome-extension://') ||
      tab.url.startsWith('extension://') ||
      isInternalBrowserUrl(tab.url)
    ) {
      continue;
    }
    const hasRule = (config.rules || []).some(
      (r) => r.enabled && LatchCrypto.doesRuleMatchUrl(tab.url, r)
    );
    if (!hasRule) {
      nextManualLocks[String(tab.id)] = true;
    }
  }
  await setSessionData({
    unlockGrants: {},
    manualTabLocks: nextManualLocks,
    sessionLocked: false,
    lastHeartbeatAt: Date.now(),
  });
  for (const tab of tabs) {
    if (tab.id && tab.url) {
      await evaluateTabLock(tab.id, tab.url, false);
    }
  }
}

chrome.commands.onCommand.addListener(async (command) => {
  if (command === 'panic-lock') {
    await lockAllProtectedTabs();
  }
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    if (msg.type === 'LOCK_NOW') {
      const { tabId, url, mode } = msg;
      const config = await LatchCrypto.loadState();
      if (!LatchCrypto.isSetupComplete(config)) {
        sendResponse({ ok: false, reason: 'setup_incomplete' });
        return;
      }
      const session = await getSessionData();
      if (mode === 'tab') {
        session.manualTabLocks[String(tabId)] = true;
        await setSessionData({ manualTabLocks: session.manualTabLocks });
      } else if (mode === 'site') {
        const domain = LatchCrypto.extractDomain(url);
        const existing = config.rules.find((r) => LatchCrypto.doesRuleMatchUrl(domain, r));
        if (existing) {
          existing.enabled = true;
          delete session.unlockGrants[existing.id];
          for (const k of Object.keys(session.unlockGrants)) {
            if (k.startsWith(existing.id + '::tab:')) {
              delete session.unlockGrants[k];
            }
          }
        } else {
          const resolvedColors = await LatchCrypto.resolveAutoSiteColors(domain);
          config.rules.unshift({
            id: 'rule-' + Date.now(),
            pattern: domain,
            label: domain,
            enabled: true,
            authType: 'master',
            pinHash: null,
            pinSalt: null,
            inactivityMinutes: 0,
            exceptions: [],
            accentColors: resolvedColors,
            stealthCloak: false,
            stealthMode: 'default',
            lockOnTabSwitchMode: 'default',
            muteAndPauseMode: 'default',
            createdAt: Date.now(),
          });
        }
        await LatchCrypto.saveState(config);
        await setSessionData({ unlockGrants: session.unlockGrants });
      } else if (mode === 'all') {
        await lockAllProtectedTabs();
      }
      if (tabId && url) await evaluateTabLock(tabId, url, false);
      sendResponse({ ok: true });
    } else if (msg.type === 'GRANT_UNLOCK') {
      const { grantKey, tabId, overrideMinutes } = msg;
      const session = await getSessionData();
      if (tabId) {
        delete session.manualTabLocks[String(tabId)];
      }
      if (!grantKey.startsWith('tab:')) {
        session.unlockGrants[grantKey] = {
          key: grantKey,
          grantedAt: Date.now(),
          lastActivityAt: Date.now(),
          overrideMinutes: overrideMinutes !== undefined ? overrideMinutes : null,
        };
        if (typeof overrideMinutes === 'number' && overrideMinutes > 0) {
          chrome.alarms.create('latch-expire::' + grantKey, { delayInMinutes: overrideMinutes });
        }
      }
      session.sessionLocked = false;
      if (tabId && session.mutedByLatchTabs[String(tabId)]) {
        try {
          await chrome.tabs.update(Number(tabId), { muted: false });
        } catch {}
        delete session.mutedByLatchTabs[String(tabId)];
      }
      await setSessionData(session);
      sendResponse({ ok: true });
    } else if (msg.type === 'TOUCH_SETTINGS_GRANT') {
      const session = await getSessionData();
      const existing = session.unlockGrants['settings-console'];
      const isFixedOverride = Boolean(
        existing && typeof existing.overrideMinutes === 'number' && existing.overrideMinutes > 0
      );
      if (existing && !isFixedOverride) {
        existing.lastActivityAt = Date.now();
        session.unlockGrants['settings-console'] = existing;
        await setSessionData({ unlockGrants: session.unlockGrants });
      }
      sendResponse({ ok: true });
    } else if (msg.type === 'LOCK_PROFILE') {
      const config = await LatchCrypto.loadState();
      if (!LatchCrypto.isSetupComplete(config)) {
        sendResponse({ ok: false, reason: 'setup_incomplete' });
        return;
      }
      await engageProfileLock();
      sendResponse({ ok: true });
    } else if (msg.type === 'UNLOCK_PROFILE') {
      await unlockProfile();
      sendResponse({ ok: true });
    } else if (msg.type === 'GET_PROFILE_LOCK_STATUS') {
      const session = await getSessionData();
      sendResponse({ profileLocked: Boolean(session.profileLocked || profileLockEngagePromise) });
    } else if (msg.type === 'LOCK_SETTINGS') {
      const session = await getSessionData();
      delete session.unlockGrants['settings-console'];
      await setSessionData({ unlockGrants: session.unlockGrants });
      sendResponse({ ok: true });
    } else if (msg.type === 'ACTIVITY_PING') {
      const tabId = sender && sender.tab && sender.tab.id;
      const tabUrl = (sender && sender.tab && sender.tab.url) || msg.url || '';
      if (!tabId || !tabUrl) {
        sendResponse({ ok: false });
        return;
      }
      if (
        tabUrl.startsWith(LOCK_PAGE_PREFIX) ||
        tabUrl.startsWith('chrome-extension://') ||
        tabUrl.startsWith('extension://') ||
        isInternalBrowserUrl(tabUrl)
      ) {
        sendResponse({ ok: false });
        return;
      }
      const config = await LatchCrypto.loadState();
      if (!LatchCrypto.isSetupComplete(config)) {
        sendResponse({ ok: false });
        return;
      }
      const session = await getSessionData();
      if (session.manualTabLocks[String(tabId)] || session.sessionLocked) {
        sendResponse({ ok: false });
        return;
      }
      const matchedRule = (config.rules || []).find(
        (r) => r.enabled && LatchCrypto.doesRuleMatchUrl(tabUrl, r)
      );
      const grantKey = matchedRule
        ? LatchCrypto.getEffectiveRuleGrantKey(
            matchedRule.id,
            tabId,
            Boolean(config.settings && config.settings.lockNewTabsForRules)
          )
        : 'session-global';
      const grant = session.unlockGrants[grantKey];
      const ruleIdle = matchedRule ? matchedRule.inactivityMinutes : 0;
      const isFixedOverride = Boolean(
        grant && typeof grant.overrideMinutes === 'number' && grant.overrideMinutes > 0
      );
      const now = Date.now();
      if (
        grant &&
        !isFixedOverride &&
        isGrantValid(grant, ruleIdle, config.settings.globalIdleMinutes)
      ) {
        if (now - Number(grant.lastActivityAt || 0) >= 10000) {
          grant.lastActivityAt = now;
          session.unlockGrants[grantKey] = grant;
          await setSessionData({
            unlockGrants: session.unlockGrants,
            lastHeartbeatAt: now,
          });
        }
      } else if (now - Number(session.lastHeartbeatAt || 0) >= 20000) {
        await setSessionData({ lastHeartbeatAt: now });
      }
      sendResponse({ ok: true });
    } else if (msg.type === 'SET_BROWSER_THEME') {
      const nextIsDark = Boolean(msg.isDark);
      await setSessionData({ browserPrefersDark: nextIsDark });
      await chrome.storage.local.set({ latchBrowserPrefersDark: nextIsDark }).catch(() => {});
      const config = await LatchCrypto.loadState();
      await updateExtensionIcon(config, nextIsDark);
      sendResponse({ ok: true });
    } else if (msg.type === 'SET_BROWSER_THEME_HINT') {
      const nextIsDark = Boolean(msg.isDark);
      const session = await getSessionData();
      if (session.browserPrefersDark !== nextIsDark) {
        await setSessionData({ browserPrefersDark: nextIsDark });
        await chrome.storage.local.set({ latchBrowserPrefersDark: nextIsDark }).catch(() => {});
        const config = await LatchCrypto.loadState();
        await updateExtensionIcon(config, nextIsDark);
      }
      sendResponse({ ok: true });
    }
  })();
  return true;
});
`;

  const activityJs = `(() => {
  if (window.__latchActivityBound) return;
  window.__latchActivityBound = true;

  const THROTTLE_MS = 15000;
  let lastPingAt = 0;

  function sendActivityPing() {
    const now = Date.now();
    if (now - lastPingAt < THROTTLE_MS) return;
    lastPingAt = now;
    try {
      const maybePromise = chrome.runtime.sendMessage({
        type: 'ACTIVITY_PING',
        url: window.location.href,
      });
      if (maybePromise && typeof maybePromise.catch === 'function') {
        maybePromise.catch(() => {});
      }
    } catch {}
  }

  ['pointermove', 'mousedown', 'keydown', 'scroll', 'wheel', 'touchstart'].forEach((evt) => {
    window.addEventListener(evt, sendActivityPing, { capture: true, passive: true });
  });

  function isMediaPlaying() {
    try {
      const mediaEls = document.querySelectorAll('video, audio');
      for (let i = 0; i < mediaEls.length; i++) {
        const m = mediaEls[i];
        if (!m.paused && !m.ended && m.readyState > 2) return true;
      }
    } catch {}
    return false;
  }

  ['play', 'playing', 'timeupdate'].forEach((evt) => {
    document.addEventListener(
      evt,
      (e) => {
        const target = e && e.target;
        if (target && (target.tagName === 'VIDEO' || target.tagName === 'AUDIO')) {
          if (!target.paused && !target.ended) {
            sendActivityPing();
          }
        }
      },
      { capture: true, passive: true }
    );
  });

  setInterval(() => {
    if (isMediaPlaying()) {
      sendActivityPing();
    }
  }, 20000);

  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const reportBrowserTheme = (matches) => {
      try {
        const p = chrome.runtime.sendMessage({
          type: 'SET_BROWSER_THEME_HINT',
          isDark: Boolean(matches),
        });
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } catch {}
    };
    reportBrowserTheme(mq.matches);
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', (e) => reportBrowserTheme(e.matches));
    }
  }
})();
`;

  const accentHex = state.appearance.accentColor || '#E07A4B';
  const accentTextHex = getContrastText(accentHex);
  const stylesCss = `:root {
  --bg: #f3f1ec;
  --surface: #ffffff;
  --surface-2: #ece9e2;
  --surface-68: rgba(255, 255, 255, 0.68);
  --surface-72: rgba(255, 255, 255, 0.72);
  --surface-76: rgba(255, 255, 255, 0.76);
  --surface-78: rgba(255, 255, 255, 0.78);
  --surface-82: rgba(255, 255, 255, 0.82);
  --surface-86: rgba(255, 255, 255, 0.86);
  --surface-88: rgba(255, 255, 255, 0.88);
  --surface-90: rgba(255, 255, 255, 0.90);
  --surface-92: rgba(255, 255, 255, 0.92);
  --surface-94: rgba(255, 255, 255, 0.94);
  --surface-96: rgba(255, 255, 255, 0.96);
  --border: #e0ddd4;
  --text: #18191c;
  --muted: #6d7078;
  --accent: ${accentHex};
  --accent-text: ${accentTextHex};
  --pill: rgba(24, 25, 28, 0.055);
}
html.dark {
  --bg: #0a0a0a;
  --surface: #141416;
  --surface-2: #1e1e22;
  --surface-68: rgba(20, 20, 22, 0.68);
  --surface-72: rgba(20, 20, 22, 0.72);
  --surface-76: rgba(20, 20, 22, 0.76);
  --surface-78: rgba(20, 20, 22, 0.78);
  --surface-82: rgba(20, 20, 22, 0.82);
  --surface-86: rgba(20, 20, 22, 0.86);
  --surface-88: rgba(20, 20, 22, 0.88);
  --surface-90: rgba(20, 20, 22, 0.90);
  --surface-92: rgba(20, 20, 22, 0.92);
  --surface-94: rgba(20, 20, 22, 0.94);
  --surface-96: rgba(20, 20, 22, 0.96);
  --border: rgba(242, 236, 228, 0.09);
  --text: #f2ece4;
  --muted: #9397a1;
  --accent: ${accentHex};
  --accent-text: ${accentTextHex};
  --pill: rgba(242, 236, 228, 0.08);
}
* { box-sizing: border-box; }
body {
  margin: 0;
  font-family: "Plus Jakarta Sans", "Inter", -apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", sans-serif;
  background: var(--bg);
  color: var(--text);
  -webkit-font-smoothing: antialiased;
}
@supports selector(::-webkit-scrollbar) {
  *::-webkit-scrollbar {
    width: 10px;
    height: 10px;
  }
  *::-webkit-scrollbar-track,
  *::-webkit-scrollbar-corner {
    background: transparent;
  }
  *::-webkit-scrollbar-button {
    display: none;
    width: 0;
    height: 0;
  }
  *::-webkit-scrollbar-thumb {
    background-color: color-mix(in srgb, var(--muted) 32%, transparent);
    border-radius: 999px;
    border: 2.5px solid transparent;
    background-clip: padding-box;
    min-height: 36px;
    min-width: 36px;
  }
  *::-webkit-scrollbar-thumb:hover {
    background-color: color-mix(in srgb, var(--muted) 56%, transparent);
  }
  *::-webkit-scrollbar-thumb:active {
    background-color: var(--accent);
  }
}
@supports not selector(::-webkit-scrollbar) {
  * {
    scrollbar-width: thin;
    scrollbar-color: color-mix(in srgb, var(--muted) 38%, transparent) transparent;
  }
}
.latch-logo-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  flex-shrink: 0;
  background: transparent;
  color: #484C54;
}
html.dark .latch-logo-badge {
  color: #F2ECE4;
}
.latch-toggle {
  appearance: none;
  -webkit-appearance: none;
  position: relative;
  margin: 0;
  width: 44px;
  height: 24px;
  border-radius: 999px;
  background: #D6D3CB;
  border: none;
  cursor: pointer;
  transition: background-color 0.2s ease, box-shadow 0.2s ease;
  flex-shrink: 0;
  outline: none;
}
html.dark .latch-toggle:not(:checked) {
  background: #32353C;
}
.latch-toggle:focus-visible {
  box-shadow: 0 0 0 2px var(--accent);
}
.latch-toggle::after {
  content: "";
  position: absolute;
  top: 2px;
  left: 2px;
  width: 20px;
  height: 20px;
  border-radius: 999px;
  background: #ffffff;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.22);
  transition: transform 0.2s cubic-bezier(0.16, 1, 0.3, 1), background-color 0.2s ease;
}
html.dark .latch-toggle:not(:checked)::after {
  background: #9397A1;
}
.latch-toggle:checked {
  background: var(--accent);
}
.latch-toggle:checked::after {
  background: var(--accent-text);
  transform: translateX(20px);
}
@keyframes orb-drift-a {
  0%, 100% { transform: translate3d(0, 0, 0) scale(1); }
  25% { transform: translate3d(-150px, 85px, 0) scale(1.09); }
  50% { transform: translate3d(-70px, 155px, 0) scale(0.95); }
  75% { transform: translate3d(95px, 65px, 0) scale(1.06); }
}
@keyframes orb-drift-b {
  0%, 100% { transform: translate3d(0, 0, 0) scale(1); }
  25% { transform: translate3d(155px, -80px, 0) scale(1.08); }
  50% { transform: translate3d(65px, -150px, 0) scale(0.94); }
  75% { transform: translate3d(-90px, -55px, 0) scale(1.05); }
}
@keyframes lock-card-enter {
  0% { opacity: 0; transform: translate3d(0, 12px, 0) scale(0.982); }
  100% { opacity: 1; transform: translate3d(0, 0, 0) scale(1); }
}
@keyframes section-enter {
  0% { opacity: 0; transform: translate3d(0, 8px, 0) scale(0.994); }
  100% { opacity: 1; transform: translate3d(0, 0, 0) scale(1); }
}
@keyframes latch-shake {
  0%, 100% { transform: translateX(0); }
  20% { transform: translateX(-7px); }
  40% { transform: translateX(6px); }
  60% { transform: translateX(-4px); }
  80% { transform: translateX(3px); }
}
@keyframes latch-release {
  0% { opacity: 1; transform: scale(1); filter: blur(0px); }
  100% { opacity: 0; transform: scale(0.955); filter: blur(3px); }
}
@keyframes check-pop {
  0% { opacity: 0; transform: scale(0.6) rotate(-10deg); }
  65% { opacity: 1; transform: scale(1.14) rotate(2deg); }
  100% { opacity: 1; transform: scale(1) rotate(0deg); }
}
.animate-orb-a {
  animation: orb-drift-a 14s ease-in-out infinite;
  will-change: transform;
}
.animate-orb-b {
  animation: orb-drift-b 17s ease-in-out infinite;
  will-change: transform;
}
.animate-lock-enter {
  animation: lock-card-enter 0.36s cubic-bezier(0.16, 1, 0.3, 1) both;
}
.animate-latch-shake {
  animation: latch-shake 0.34s cubic-bezier(0.36, 0.07, 0.19, 0.97) both;
}
.animate-latch-release {
  animation: latch-release 0.19s cubic-bezier(0.16, 1, 0.3, 1) forwards;
  pointer-events: none;
}
.animate-check-pop {
  animation: check-pop 0.3s cubic-bezier(0.16, 1, 0.3, 1) both;
}
@media (prefers-reduced-motion: reduce) {
  .animate-orb-a,
  .animate-orb-b,
  .animate-lock-enter,
  .animate-latch-shake,
  .animate-latch-release,
  .animate-check-pop {
    animation: none !important;
  }
}
.bg-pattern {
  position: absolute;
  inset: 0;
  pointer-events: none;
}
.bg-pattern.pattern-grain {
  background-image: url("data:image/svg+xml,%3Csvg viewBox='0 0 200 200' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.82' numOctaves='4' stitchTiles='stitch'/%3E%3CfeColorMatrix type='saturate' values='0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)' opacity='0.85'/%3E%3C/svg%3E");
  background-size: 160px 160px;
  mix-blend-mode: multiply;
}
html.dark .bg-pattern.pattern-grain {
  mix-blend-mode: soft-light;
}
.bg-pattern.pattern-grid {
  background-image: linear-gradient(to right, rgba(24, 25, 28, 0.11) 1px, transparent 1px),
    linear-gradient(to bottom, rgba(24, 25, 28, 0.11) 1px, transparent 1px);
  background-size: 28px 28px;
}
html.dark .bg-pattern.pattern-grid {
  background-image: linear-gradient(to right, rgba(242, 236, 228, 0.12) 1px, transparent 1px),
    linear-gradient(to bottom, rgba(242, 236, 228, 0.12) 1px, transparent 1px);
}
.bg-pattern.pattern-dots {
  background-image: radial-gradient(rgba(24, 25, 28, 0.17) 1.25px, transparent 1.25px);
  background-size: 18px 18px;
}
html.dark .bg-pattern.pattern-dots {
  background-image: radial-gradient(rgba(242, 236, 228, 0.2) 1.25px, transparent 1.25px);
}
.bg-pattern.pattern-diagonal {
  background-image: repeating-linear-gradient(135deg, rgba(24, 25, 28, 0.11) 0px, rgba(24, 25, 28, 0.11) 1px, transparent 1px, transparent 14px);
}
html.dark .bg-pattern.pattern-diagonal {
  background-image: repeating-linear-gradient(135deg, rgba(242, 236, 228, 0.12) 0px, rgba(242, 236, 228, 0.12) 1px, transparent 1px, transparent 14px);
}
.bg-pattern.pattern-crosshatch {
  background-image: repeating-linear-gradient(45deg, rgba(24, 25, 28, 0.11) 0px, rgba(24, 25, 28, 0.11) 1px, transparent 1px, transparent 16px),
    repeating-linear-gradient(-45deg, rgba(24, 25, 28, 0.11) 0px, rgba(24, 25, 28, 0.11) 1px, transparent 1px, transparent 16px);
}
html.dark .bg-pattern.pattern-crosshatch {
  background-image: repeating-linear-gradient(45deg, rgba(242, 236, 228, 0.12) 0px, rgba(242, 236, 228, 0.12) 1px, transparent 1px, transparent 16px),
    repeating-linear-gradient(-45deg, rgba(242, 236, 228, 0.12) 0px, rgba(242, 236, 228, 0.12) 1px, transparent 1px, transparent 16px);
}
.bg-pattern.pattern-rings {
  background-image: repeating-radial-gradient(circle at 50% 50%, transparent 0px, transparent 22px, rgba(24, 25, 28, 0.11) 23px, transparent 24px);
}
html.dark .bg-pattern.pattern-rings {
  background-image: repeating-radial-gradient(circle at 50% 50%, transparent 0px, transparent 22px, rgba(242, 236, 228, 0.12) 23px, transparent 24px);
}
.bg-pattern.pattern-plus {
  background-image: url("data:image/svg+xml,%3Csvg width='24' height='24' viewBox='0 0 24 24' xmlns='http://www.w3.org/2000/svg'%3E%3Cpath d='M12 8v8M8 12h8' stroke='rgba(24,25,28,0.19)' stroke-width='1.15' stroke-linecap='round'/%3E%3C/svg%3E");
  background-size: 24px 24px;
}
html.dark .bg-pattern.pattern-plus {
  background-image: url("data:image/svg+xml,%3Csvg width='24' height='24' viewBox='0 0 24 24' xmlns='http://www.w3.org/2000/svg'%3E%3Cpath d='M12 8v8M8 12h8' stroke='rgba(242,236,228,0.22)' stroke-width='1.15' stroke-linecap='round'/%3E%3C/svg%3E");
}
.bg-pattern.pattern-waves {
  background-image: url("data:image/svg+xml,%3Csvg width='64' height='24' viewBox='0 0 64 24' fill='none' xmlns='http://www.w3.org/2000/svg'%3E%3Cpath d='M0 12 Q 16 2 32 12 T 64 12' stroke='rgba(24,25,28,0.14)' stroke-width='1.2'/%3E%3C/svg%3E");
  background-size: 64px 24px;
}
html.dark .bg-pattern.pattern-waves {
  background-image: url("data:image/svg+xml,%3Csvg width='64' height='24' viewBox='0 0 64 24' fill='none' xmlns='http://www.w3.org/2000/svg'%3E%3Cpath d='M0 12 Q 16 2 32 12 T 64 12' stroke='rgba(242,236,228,0.16)' stroke-width='1.2'/%3E%3C/svg%3E");
}
.card-halo {
  padding: 6px;
  border-radius: 34px;
  background: linear-gradient(180deg, rgba(255,255,255,0.92), rgba(255,255,255,0.45));
  box-shadow: 0 24px 70px rgba(24, 25, 28, 0.08);
}
html.dark .card-halo {
  background: linear-gradient(180deg, rgba(242,236,228,0.14), rgba(242,236,228,0.02));
  box-shadow: 0 24px 64px rgba(0, 0, 0, 0.48);
}
.panel-card {
  width: 368px;
  max-width: calc(100vw - 32px);
  padding: 32px 28px;
  border-radius: 28px;
  border: 1px solid rgba(255, 255, 255, 0.8);
  background: var(--surface-78);
  backdrop-filter: blur(26px);
  -webkit-backdrop-filter: blur(26px);
}
html.dark .panel-card {
  border-color: rgba(242, 236, 228, 0.1);
  background: var(--surface-82);
}
.pill-field {
  width: 100%;
  border-radius: 999px;
  background: var(--pill);
  padding: 14px 20px;
  font-size: 14px;
  font-weight: 500;
  color: var(--text);
  border: none;
  outline: none;
}
.split-row {
  display: flex;
  align-items: stretch;
  margin-bottom: 14px;
}
.input-shell {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  border-radius: 999px;
  background: var(--pill);
  transition: box-shadow 0.3s ease, border-color 0.3s ease, background-color 0.2s ease;
}
.input-shell:focus-within {
  background: rgba(24, 25, 28, 0.075);
}
html.dark .input-shell:focus-within {
  background: rgba(242, 236, 228, 0.13);
}
.input-shell.is-error {
  box-shadow: inset 0 0 0 1px rgba(239, 68, 68, 0.65), 0 0 16px rgba(239, 68, 68, 0.22);
}
.split-input {
  flex: 1;
  min-width: 0;
  background: transparent;
  padding: 14px 8px 14px 20px;
  font-size: 14px;
  color: var(--text);
  border: none;
  outline: none;
}
.split-input::placeholder {
  transition: color 0.3s ease;
}
.split-input.is-error::placeholder {
  color: #dc2626;
  opacity: 1;
}
html.dark .split-input.is-error::placeholder {
  color: #fca5a5;
  opacity: 1;
}
.mode-badge {
  flex-shrink: 0;
  margin-right: 4px;
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--pill);
  color: var(--muted);
  font-size: 10px;
  font-weight: 500;
  text-transform: uppercase;
  letter-spacing: 0.05em;
}
.split-eye {
  flex-shrink: 0;
  padding: 0 16px 0 8px;
  border-radius: 0 999px 999px 0;
  background: transparent;
  border: none;
  color: var(--muted);
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: color 0.15s ease;
}
.split-eye:hover {
  background: transparent;
  color: var(--text);
}
html.dark .split-eye:hover {
  background: transparent;
  color: #F2ECE4;
}
.bloom-btn {
  width: 100%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 14px 20px;
  border-radius: 999px;
  border: none;
  font-weight: 600;
  font-size: 14px;
  cursor: pointer;
  font-family: inherit;
  transition: filter 0.15s, transform 0.12s, opacity 0.15s;
}
.bloom-btn:hover:not(:disabled) { filter: brightness(1.1); }
.bloom-btn:active:not(:disabled) { transform: scale(0.99); }
.dur-toggle-wrap {
  display: flex;
  justify-content: center;
  width: 100%;
}
.dur-toggle-row {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 2px 4px;
  font-size: 12px;
  font-weight: 500;
  color: var(--muted);
  user-select: none;
}
.dur-text-group {
  display: inline-flex;
  align-items: center;
  gap: 2px;
}
.dur-text-label {
  cursor: pointer;
}
.latch-dd-trigger.latch-dd-inline {
  display: inline-flex;
  align-items: center;
  gap: 0;
  padding: 2px 0;
  border: none !important;
  border-radius: 8px;
  background: transparent;
  color: inherit;
  font-family: inherit;
  font-size: 12px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  line-height: 1.25;
  cursor: pointer;
  outline: none;
  transition: background-color 0.15s ease, color 0.15s ease, padding 0.15s ease;
}
.latch-dd-trigger.latch-dd-inline .latch-dd-chev {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 0;
  margin-left: 0;
  overflow: hidden;
  opacity: 0;
  color: inherit;
  transition: width 0.15s ease, margin-left 0.15s ease, opacity 0.15s ease, transform 0.15s ease;
}
.latch-dd-trigger.latch-dd-inline:hover,
.latch-dd-trigger.latch-dd-inline:focus-visible,
.latch-dd-trigger.latch-dd-inline.open {
  border: none !important;
  background: rgba(24, 25, 28, 0.08);
  color: var(--text);
  font-weight: 600;
  padding: 2px 6px;
}
html.dark .latch-dd-trigger.latch-dd-inline:hover,
html.dark .latch-dd-trigger.latch-dd-inline:focus-visible,
html.dark .latch-dd-trigger.latch-dd-inline.open {
  background: rgba(242, 236, 228, 0.14);
  color: #F2ECE4;
}
.latch-dd-trigger.latch-dd-inline:hover .latch-dd-chev,
.latch-dd-trigger.latch-dd-inline:focus-visible .latch-dd-chev,
.latch-dd-trigger.latch-dd-inline.open .latch-dd-chev {
  width: 11px;
  margin-left: 3px;
  opacity: 0.9;
}
.latch-dd-trigger.latch-dd-default {
  display: inline-flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 7px 12px;
  border-radius: 12px;
  border: 1px solid var(--border);
  background: var(--surface-2);
  color: var(--text);
  font-family: inherit;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  outline: none;
  min-width: 152px;
  transition: border-color 0.15s ease, background-color 0.15s ease, box-shadow 0.15s ease;
}
.latch-dd-trigger.latch-dd-default:hover:not(:disabled) {
  border-color: color-mix(in srgb, var(--muted) 45%, var(--border));
}
.latch-dd-trigger.latch-dd-default.open,
.latch-dd-trigger.latch-dd-default:focus-visible {
  border-color: var(--accent);
}
.latch-dd-trigger.latch-dd-default.is-disabled {
  opacity: 0.65;
  cursor: not-allowed;
}
.latch-dd-trigger.latch-dd-grouped {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 14px;
  border-radius: 0;
  border: none;
  background: transparent;
  color: var(--text);
  font-family: inherit;
  font-size: 14px;
  font-weight: 400;
  cursor: pointer;
  outline: none;
  text-align: left;
  min-width: 0;
}
.latch-dd-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
}
.latch-dd-chev {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--muted);
  flex-shrink: 0;
  transition: transform 0.15s ease;
}
.latch-dd-trigger.open .latch-dd-chev {
  transform: rotate(180deg);
}
.latch-dd-menu {
  position: fixed;
  z-index: 9999;
  border-radius: 16px;
  border: 1px solid var(--border);
  background: var(--surface-96);
  backdrop-filter: blur(24px);
  -webkit-backdrop-filter: blur(24px);
  padding: 6px;
  box-shadow: 0 20px 50px rgba(0, 0, 0, 0.34);
  display: flex;
  flex-direction: column;
  gap: 2px;
  overflow-y: auto;
  opacity: 0;
  transform: translateY(-4px) scale(0.97);
  pointer-events: none;
  transition: opacity 0.16s ease, transform 0.16s cubic-bezier(0.16, 1, 0.3, 1);
}
.latch-dd-menu[data-side="top"] {
  transform: translateY(4px) scale(0.97);
}
html.dark .latch-dd-menu {
  background: var(--surface-96);
}
.latch-dd-menu.open {
  opacity: 1;
  transform: translateY(0) scale(1);
  pointer-events: auto;
}
.latch-dd-menu.latch-dd-inline-menu {
  padding: 4px;
}
.latch-dd-opt {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 6px 8px;
  border-radius: 12px;
  border: none;
  background: transparent;
  color: var(--muted);
  font-size: 12px;
  font-weight: 500;
  font-family: inherit;
  text-align: left;
  cursor: pointer;
  transition: background-color 0.12s ease, color 0.12s ease;
}
.latch-dd-opt:hover {
  background: var(--surface-2);
  color: var(--text);
}
.latch-dd-opt.selected {
  background: var(--surface-2);
  color: var(--text);
  font-weight: 600;
}
.latch-dd-opt-txt {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
}
.latch-dd-opt-chk {
  display: none;
  color: var(--accent);
  flex-shrink: 0;
}
.latch-dd-opt.selected .latch-dd-opt-chk {
  display: inline-flex;
  align-items: center;
}
.default-pill {
  display: inline-flex;
  align-items: center;
  padding: 2px 8px;
  border-radius: 999px;
  border: 1px solid var(--border);
  background: var(--surface-2);
  color: var(--muted);
  font-size: 10px;
  font-weight: 600;
  flex-shrink: 0;
}
.default-pill.on-surface {
  background: var(--surface);
}
.dur-toggle-row .latch-toggle {
  width: 38px;
  height: 22px;
}
.dur-toggle-row .latch-toggle::after {
  width: 18px;
  height: 18px;
}
.dur-toggle-row .latch-toggle:checked::after {
  transform: translateX(16px);
}
.bar-utility-row {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
}
body.profile-cover .bar-utility-row {
  display: none !important;
}
.seg-group {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px;
  border-radius: 12px;
  background: var(--surface-2);
}
.seg-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 12px;
  border-radius: 8px;
  border: none;
  background: transparent;
  color: var(--muted);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  font-family: inherit;
  white-space: nowrap;
  transition: color 0.15s, background-color 0.15s, box-shadow 0.15s;
}
.seg-btn:hover { color: var(--text); }
.seg-btn.active {
  background: var(--surface);
  color: var(--text);
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.14);
}
.hover-tip {
  position: relative;
  display: inline-flex;
  align-items: center;
}
.tip-box {
  pointer-events: none;
  position: absolute;
  bottom: 100%;
  margin-bottom: 8px;
  left: 50%;
  transform: translateX(-50%) scale(0.95);
  z-index: 60;
  width: max-content;
  max-width: min(240px, calc(100vw - 24px));
  border-radius: 12px;
  padding: 8px 12px;
  font-size: 11px;
  line-height: 1.38;
  font-weight: 400;
  text-align: left;
  white-space: normal;
  box-shadow: 0 10px 25px rgba(0, 0, 0, 0.24);
  opacity: 0;
  transition: opacity 0.15s ease, transform 0.15s ease;
  background: #18181b;
  color: #f4f4f5;
}
html.dark .tip-box {
  background: #f4f4f5;
  color: #09090b;
}
.popup-shell .tip-box {
  max-width: min(210px, calc(100vw - 24px));
}
body.is-preview .tip-box {
  font-size: 16px;
  max-width: 340px;
  padding: 11px 16px;
  border-radius: 16px;
}
body.layout-top-ribbon .unlock15-tip {
  bottom: auto;
  top: 100%;
  margin-bottom: 0;
  margin-top: 8px;
}
.tip-box.tip-bottom {
  bottom: auto;
  top: 100%;
  margin-bottom: 0;
  margin-top: 8px;
}
.tip-box.tip-left {
  left: 0;
  transform: scale(0.95);
}
.tip-box.tip-right {
  left: auto;
  right: 0;
  transform: scale(0.95);
}
.hover-tip.tip-visible > .tip-box {
  opacity: 1;
  transform: translateX(-50%) scale(1);
}
.hover-tip.tip-visible > .tip-box.tip-left,
.hover-tip.tip-visible > .tip-box.tip-right {
  opacity: 1;
  transform: scale(1);
}
.latch-slider {
  -webkit-appearance: none;
  appearance: none;
  height: 6px;
  border-radius: 999px;
  outline: none;
  cursor: pointer;
}
.latch-slider:disabled {
  cursor: not-allowed;
  opacity: 0.5;
}
.latch-slider::-webkit-slider-thumb {
  -webkit-appearance: none;
  appearance: none;
  width: 16px;
  height: 16px;
  border-radius: 999px;
  background: #ffffff;
  border: 2.5px solid var(--accent);
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.28);
  cursor: pointer;
  transition: transform 0.15s cubic-bezier(0.16, 1, 0.3, 1), box-shadow 0.15s ease;
}
.latch-slider:hover:not(:disabled)::-webkit-slider-thumb {
  transform: scale(1.14);
}
.latch-slider:focus-visible::-webkit-slider-thumb,
.latch-slider:active:not(:disabled)::-webkit-slider-thumb {
  transform: scale(1.16);
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.32), 0 0 0 4px rgba(147, 151, 161, 0.24);
}
.latch-slider::-moz-range-thumb {
  width: 16px;
  height: 16px;
  border-radius: 999px;
  background: #ffffff;
  border: 2.5px solid var(--accent);
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.28);
  cursor: pointer;
  transition: transform 0.15s cubic-bezier(0.16, 1, 0.3, 1), box-shadow 0.15s ease;
}
.no-spinners::-webkit-inner-spin-button,
.no-spinners::-webkit-outer-spin-button {
  -webkit-appearance: none;
  margin: 0;
}
.no-spinners {
  -moz-appearance: textfield;
}
.dur-num-wrap {
  display: inline-flex;
  align-items: center;
  height: 22px;
  box-sizing: border-box;
  border-radius: 8px;
  border: 1px solid transparent;
  background: transparent;
  color: inherit;
  padding: 0;
  overflow: hidden;
  transition: border-color 0.15s ease, background-color 0.15s ease, color 0.15s ease, padding 0.15s ease;
}
.dur-num-wrap:hover {
  padding: 0 4px 0 6px;
  border-color: rgba(24, 25, 28, 0.14);
  background: rgba(24, 25, 28, 0.06);
  color: var(--text);
}
html.dark .dur-num-wrap:hover {
  border-color: rgba(242, 236, 228, 0.16);
  background: rgba(242, 236, 228, 0.09);
  color: #F2ECE4;
}
.dur-num-wrap:focus-within {
  padding: 0 4px 0 6px;
  border-color: rgba(24, 25, 28, 0.32);
  background: rgba(24, 25, 28, 0.08);
  color: var(--text);
}
html.dark .dur-num-wrap:focus-within {
  border-color: rgba(242, 236, 228, 0.32);
  background: rgba(242, 236, 228, 0.12);
  color: #F2ECE4;
}
.dur-num-input {
  min-width: 0;
  width: 2.05ch;
  height: 20px;
  border: none !important;
  border-radius: 0 !important;
  background: transparent !important;
  padding: 0 !important;
  text-align: center;
  font-size: 12px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  line-height: 20px;
  color: inherit !important;
  outline: none;
  font-family: inherit;
}
.dur-num-wrap:hover .dur-num-input,
.dur-num-wrap:focus-within .dur-num-input {
  font-weight: 600;
}
.dur-step-col {
  display: inline-flex;
  flex-direction: column;
  justify-content: center;
  height: 20px;
  flex-shrink: 0;
  width: 0;
  opacity: 0;
  overflow: hidden;
  pointer-events: none;
  transition: width 0.15s ease, margin-left 0.15s ease, opacity 0.15s ease;
}
.dur-num-wrap:hover .dur-step-col,
.dur-num-wrap:focus-within .dur-step-col {
  width: 14px;
  margin-left: 2px;
  opacity: 1;
  pointer-events: auto;
}
.dur-step-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 14px;
  height: 10px;
  padding: 0;
  border: none;
  background: transparent;
  color: inherit;
  opacity: 0.75;
  cursor: pointer;
  transition: opacity 0.12s ease;
}
.dur-step-btn:hover {
  opacity: 1;
}
.forgot-trigger {
  background: none;
  border: none;
  color: var(--muted);
  font-size: 11px;
  font-weight: 500;
  cursor: pointer;
  padding: 2px 6px;
  font-family: inherit;
  transition: color 0.15s ease;
}
.forgot-trigger:hover {
  color: var(--text);
}
.rec-close-btn {
  background: none;
  border: none;
  color: var(--muted);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  padding: 4px 8px;
  border-radius: 999px;
  font-family: inherit;
  transition: color 0.15s ease;
}
.rec-close-btn:hover {
  color: var(--text);
}
.rec-eye-btn {
  background: none;
  border: none;
  color: var(--muted);
  padding: 10px 14px;
  cursor: pointer;
  display: flex;
  align-items: center;
  transition: color 0.15s ease;
}
.rec-eye-btn:hover {
  color: var(--text);
}
`;

  const EYE_OPEN_SVG = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>';
  const EYE_OFF_SVG = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"/><path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68"/><path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61"/><line x1="2" x2="22" y1="2" y2="22"/></svg>';
  const LOCK_OUTLINE_14 = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>';
  const LOCK_OPEN_14 = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 9.9-1"/></svg>';
  const STEP_UP_10 = '<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m18 15-6-6-6 6"/></svg>';
  const STEP_DOWN_10 = '<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>';

  const lockHtml = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="color-scheme" content="light dark" />
    <title>Locked Tab — Latch</title>
    <link id="latch-favicon" rel="icon" type="image/svg+xml" href="${buildAutoContrastSvgFaviconUri()}" />
    <link rel="stylesheet" href="styles.css" />
    <style>
      body { min-height: 100vh; display: flex; align-items: center; justify-content: center; overflow: hidden; position: relative; }
      .glow-layer { position: fixed; inset: 0; pointer-events: none; overflow: hidden; z-index: 0; }
      .glow-a, .glow-b { position: absolute; border-radius: 999px; filter: blur(110px); }
      .glow-a { width: 560px; height: 520px; top: -120px; right: -60px; }
      .glow-b { width: 480px; height: 440px; bottom: -120px; left: -60px; }
      .card-wrap { position: relative; z-index: 2; width: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 20px; }
      h1 { margin: 0; font-size: 24px; font-weight: 600; letter-spacing: -0.025em; overflow-wrap: break-word; }
      .err { color: #ef4444; font-size: 12px; margin-bottom: 12px; display: none; }
      .stealth-note { margin: 0 0 14px; font-size: 12px; font-weight: 500; color: var(--muted); display: none; }
      .lock-clock { display: none; user-select: none; flex-direction: column; }
      .lock-clock-time { font-size: clamp(56px, 6.2vw, 76px); font-weight: 700; letter-spacing: -0.04em; line-height: 0.94; font-variant-numeric: tabular-nums; white-space: nowrap; }
      .lock-clock-date { font-size: clamp(13px, 1.3vw, 15px); font-weight: 500; letter-spacing: 0.01em; margin-top: 10px; color: rgba(24, 25, 28, 0.65); }
      html.dark .lock-clock-date { color: rgba(242, 236, 228, 0.7); }
      body.layout-side-sheet .lock-clock-time,
      body.layout-corner-dock .lock-clock-time,
      body.layout-compact-bar .lock-clock-time,
      body.layout-top-ribbon .lock-clock-time,
      body.layout-minimal-spotlight .lock-clock-time { font-size: clamp(64px, 7.6vw, 94px); }

      .card-subtitle { display: none; margin: 4px 0 0; font-size: 12px; color: var(--muted); line-height: 1.4; }
      .split-head { margin-bottom: 0; }
      body.layout-glass-card .split-head { margin-bottom: 20px; text-align: center; }

      /* 1. Frosted Halo Centered Card (standalone clock outside halo) */
      .card-clock-bar { display: none; flex-direction: column; align-items: center; text-align: center; gap: 8px; padding-bottom: 16px; margin-bottom: 16px; border-bottom: 1px solid var(--border); }
      .card-clock-time { font-size: clamp(46px, 4.6vw, 54px); font-weight: 700; letter-spacing: -0.04em; line-height: 0.94; font-variant-numeric: tabular-nums; white-space: nowrap; }
      .card-clock-date { display: block; font-size: 13px; font-weight: 500; color: var(--muted); line-height: 1.3; }
      body.layout-glass-card .panel-card { width: 384px; padding: 28px; text-align: center; }
      body.layout-glass-card #cardTitle { text-align: center; }

      /* 2. Split Card layout (Two-column gradient showcase + matte unlock controls) */
      .panel-main { display: contents; }
      .split-hero { display: none; width: 308px; min-height: 320px; flex-shrink: 0; border-radius: 18px; position: relative; overflow: hidden; padding: 28px; flex-direction: column; justify-content: space-between; box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.22); }
      .split-hero-top, .split-hero-bottom { position: relative; z-index: 1; }
      .split-hero-bottom { padding-top: 20px; }
      body.layout-editorial-split .split-hero { display: flex; }
      body.layout-editorial-split:not(.has-clock) .split-hero { justify-content: flex-end; }
      body.layout-editorial-split:not(.profile-cover) #mainLockClock { display: none !important; }
      body.layout-editorial-split #splitClock { text-align: left; }
      body.layout-editorial-split #splitClock .lock-clock-time { font-size: clamp(46px, 4.6vw, 58px); }
      body.layout-editorial-split #splitClock .lock-clock-date { color: inherit; opacity: 0.8; margin-top: 8px; font-size: 13px; }
      body.layout-editorial-split .card-halo { background: none; box-shadow: none; padding: 0; width: 100%; max-width: 740px; }
      body.layout-editorial-split .panel-card { width: 100%; max-width: 740px; padding: 10px; border-radius: 28px; background: var(--surface); border: 1px solid var(--border); box-shadow: 0 24px 70px rgba(24, 25, 28, 0.08); backdrop-filter: none; display: flex; flex-direction: row; align-items: stretch; gap: 10px; }
      html.dark body.layout-editorial-split .panel-card { border-color: rgba(242, 236, 228, 0.12); box-shadow: 0 28px 72px rgba(0, 0, 0, 0.48); }
      body.layout-editorial-split .panel-main { display: flex; flex-direction: column; justify-content: center; flex: 1; min-width: 0; padding: 24px 28px; }
      body.layout-editorial-split .split-head { display: block; margin-bottom: 20px; }
      body.layout-editorial-split #cardTitle { font-size: 22px; margin-bottom: 0; }
      body.layout-editorial-split .card-subtitle { display: block; }
      body.layout-editorial-split .split-row { margin-bottom: 12px; }
      .side-domain-group { display: flex; flex-direction: column; align-items: flex-start; gap: 12px; max-width: 100%; }

      /* 3. Spotlight frameless layout */
      body.layout-minimal-spotlight .card-wrap { gap: 12px; }
      body.layout-minimal-spotlight .card-halo { background: none; box-shadow: none; padding: 0; }
      body.layout-minimal-spotlight .panel-card { background: transparent; border: none; backdrop-filter: none; padding: 0; width: 356px; text-align: center; }
      .spotlight-rule { display: none; width: 32px; height: 1px; margin: 0 auto 12px; background: rgba(24, 25, 28, 0.2); }
      html.dark .spotlight-rule { background: rgba(242, 236, 228, 0.2); }
      body.layout-minimal-spotlight.has-clock .spotlight-rule { display: block; }
      body.layout-minimal-spotlight .split-head { margin-bottom: 18px; }
      body.layout-minimal-spotlight h1 { font-size: 23px; margin-bottom: 0; }
      body.layout-minimal-spotlight .input-shell {
        background: var(--surface-72);
        border: 1px solid rgba(255, 255, 255, 0.8);
        backdrop-filter: blur(24px);
        -webkit-backdrop-filter: blur(24px);
      }
      body.layout-minimal-spotlight .input-shell:focus-within {
        background: var(--surface-90);
      }
      html.dark body.layout-minimal-spotlight .input-shell {
        background: var(--surface-68);
        border: 1px solid rgba(242, 236, 228, 0.15);
      }
      html.dark body.layout-minimal-spotlight .input-shell:focus-within {
        background: var(--surface-78);
        border-color: rgba(242, 236, 228, 0.35);
      }
      body.layout-minimal-spotlight .input-shell.is-error {
        border-color: rgba(239, 68, 68, 0.7);
        box-shadow: 0 0 16px rgba(239, 68, 68, 0.22);
      }

      /* 4. Command bar layout */
      body.layout-compact-bar { flex-direction: column; justify-content: space-between; padding: 48px 24px; }
      .bar-header { display: none; position: relative; z-index: 2; flex-direction: column; align-items: center; justify-content: center; text-align: center; gap: 12px; flex: 1; width: 100%; }
      body.layout-compact-bar .bar-header { display: flex; }
      body.layout-compact-bar .split-head,
      body.layout-compact-bar #cardTitle { display: none; }
      body.layout-compact-bar .card-wrap { flex-direction: column; align-items: center; gap: 10px; margin-top: auto; }
      body.layout-compact-bar .card-halo { background: none; box-shadow: none; padding: 0; border-radius: 999px; }
      body.layout-compact-bar .panel-card { width: 520px; max-width: calc(100vw - 32px); padding: 6px; border-radius: 999px; box-shadow: 0 20px 60px rgba(24, 25, 28, 0.1); transition: border-color 0.3s ease, box-shadow 0.3s ease; }
      html.dark body.layout-compact-bar .panel-card { box-shadow: 0 24px 64px rgba(0, 0, 0, 0.48); border-color: rgba(242, 236, 228, 0.14); }
      body.layout-compact-bar .panel-card.is-error { border-color: rgba(239, 68, 68, 0.7); box-shadow: 0 0 18px rgba(239, 68, 68, 0.22), 0 20px 60px rgba(24, 25, 28, 0.1); }
      html.dark body.layout-compact-bar .panel-card.is-error { border-color: rgba(239, 68, 68, 0.7); box-shadow: 0 0 18px rgba(239, 68, 68, 0.22), 0 24px 64px rgba(0, 0, 0, 0.48); }
      body.layout-compact-bar #unlockForm { display: flex; align-items: center; gap: 6px; }
      body.layout-compact-bar .split-row { flex: 1; margin: 0; }
      body.layout-compact-bar .input-shell,
      body.layout-compact-bar .input-shell:focus-within,
      html.dark body.layout-compact-bar .input-shell:focus-within { background: transparent; }
      body.layout-compact-bar .split-eye { padding: 0 12px 0 6px; }
      body.layout-compact-bar .input-shell.is-error { box-shadow: none; }
      body.layout-compact-bar .bloom-btn { width: auto; padding: 12px 26px; flex-shrink: 0; }

      /* 5. Side Sheet layout */
      .side-sheet-hero { display: none; flex: 1; padding: 48px 56px; position: relative; z-index: 2; flex-direction: column; justify-content: center; align-items: flex-start; min-height: 100vh; }
      .side-hero-inner { display: flex; flex-direction: column; align-items: flex-start; gap: 24px; max-width: 100%; }
      body.layout-side-sheet { justify-content: space-between; align-items: stretch; }
      body.layout-side-sheet .side-sheet-hero { display: flex; }
      body.layout-side-sheet .card-wrap { width: clamp(400px, 34vw, 480px); min-height: 100vh; flex-shrink: 0; border-left: 1px solid var(--border); background: var(--surface-78); backdrop-filter: blur(26px); -webkit-backdrop-filter: blur(26px); padding: 40px 34px; }
      html.dark body.layout-side-sheet .card-wrap { background: var(--surface-76); }
      body.layout-side-sheet .card-halo { background: none; box-shadow: none; padding: 0; width: 100%; }
      body.layout-side-sheet .panel-card { background: transparent; border: none; backdrop-filter: none; padding: 0; width: 100%; max-width: 320px; margin: 0 auto; }
      body.layout-side-sheet .split-head { margin-bottom: 20px; }
      body.layout-side-sheet #cardTitle { font-size: 24px; margin-bottom: 0; }
      body.layout-side-sheet .card-subtitle { display: block; }
      body.layout-side-sheet .split-input { padding: 15px 8px 15px 20px; font-size: 15px; }
      body.layout-side-sheet .split-eye { padding: 0 18px 0 8px; }
      body.layout-side-sheet .bloom-btn { padding: 16px 24px; font-size: 15px; }

      /* 6. Corner Dock layout */
      .corner-hero { display: none; position: relative; z-index: 2; max-width: 480px; flex-direction: column; align-items: flex-start; gap: 12px; }
      body.layout-corner-dock { flex-direction: column; align-items: stretch; justify-content: space-between; padding: 48px; }
      body.layout-corner-dock .corner-hero { display: flex; }
      body.layout-corner-dock.has-clock #cornerHeading { display: none; }
      body.layout-corner-dock .split-head { margin-bottom: 14px; }
      body.layout-corner-dock #cardTitle { display: block; font-size: 18px; margin-bottom: 0; }
      body.layout-corner-dock .panel-card { width: 356px; padding: 24px; }
      body.layout-corner-dock .card-wrap { flex-direction: row; align-items: flex-end; justify-content: flex-end; margin-top: auto; }

      /* 7. Top Ribbon layout */
      body.layout-top-ribbon { flex-direction: column; justify-content: flex-start; align-items: stretch; padding: 36px; }
      body.layout-top-ribbon .card-wrap { width: 100%; flex-direction: column; align-items: center; gap: 10px; }
      body.layout-top-ribbon .card-halo { background: none; box-shadow: none; padding: 0; width: 100%; max-width: 760px; border-radius: 999px; }
      body.layout-top-ribbon .panel-card { width: 100%; max-width: 100%; padding: 10px 18px; border-radius: 999px; display: flex; align-items: center; justify-content: space-between; gap: 16px; box-shadow: 0 18px 48px rgba(24, 25, 28, 0.08); }
      html.dark body.layout-top-ribbon .panel-card { box-shadow: 0 20px 50px rgba(0, 0, 0, 0.4); border-color: rgba(242, 236, 228, 0.14); }
      body.layout-top-ribbon .split-head { margin: 0; min-width: 0; }
      body.layout-top-ribbon #cardTitle { font-size: 17px; min-width: 0; margin: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      body:not(.has-clock):not(.layout-editorial-split):not(.layout-side-sheet):not(.layout-top-ribbon):not(.layout-minimal-spotlight):not(.layout-corner-dock) #cardTitle { font-size: 28px; line-height: 1.15; }
      body.layout-minimal-spotlight:not(.has-clock) #cardTitle { font-size: 34px; line-height: 1.12; }
      body.layout-minimal-spotlight.has-clock #cardTitle { font-size: 23px; line-height: 1.14; }
      body.layout-editorial-split.has-clock #splitHeading { font-size: clamp(20px, 2vw, 24px) !important; line-height: 1.12; opacity: 0.95; }
      body.layout-editorial-split:not(.has-clock) #splitHeading { font-size: clamp(26px, 2.8vw, 32px) !important; line-height: 1.1; }
      body.layout-side-sheet.has-clock #sideSheetHeading { font-size: clamp(24px, 2.4vw, 30px) !important; line-height: 1.1; }
      body.layout-side-sheet:not(.has-clock) #sideSheetHeading { font-size: clamp(34px, 3.6vw, 44px) !important; line-height: 1.08; }
      body.layout-corner-dock:not(.has-clock) #cornerHeading { font-size: clamp(30px, 3.2vw, 40px) !important; line-height: 1.1; }
      body.layout-compact-bar:not(.has-clock) #barHeading { font-size: clamp(32px, 3.4vw, 40px) !important; line-height: 1.12; }
      body.layout-top-ribbon:not(.has-clock) #cardTitle { font-size: 20px; line-height: 1.2; }
      body.layout-inset-banner:not(.has-clock) #insetHeading { font-size: 27px !important; line-height: 1.15; }
      body.layout-top-ribbon #unlockForm { display: flex; align-items: center; gap: 8px; flex-shrink: 0; }
      body.layout-top-ribbon .split-row { margin: 0; width: 280px; }
      body.layout-top-ribbon .split-input { padding: 10px 6px 10px 16px; font-size: 13px; }
      body.layout-top-ribbon .input-shell:focus-within,
      html.dark body.layout-top-ribbon .input-shell:focus-within { background: var(--pill); }
      body.layout-top-ribbon .split-eye { padding: 0 12px 0 6px; }
      body.layout-top-ribbon .split-eye:hover { color: var(--text); }
      body.layout-top-ribbon .bloom-btn { width: auto; padding: 10px 20px; font-size: 13px; flex-shrink: 0; }
      .top-ribbon-clock-wrap { display: none; position: relative; z-index: 2; flex: 1; align-items: center; justify-content: center; }

      /* 8. Inset Gradient Header Card layout */
      .inset-header { display: none; position: relative; min-height: 112px; border-radius: 20px; overflow: hidden; flex-direction: column; align-items: center; text-align: center; justify-content: center; padding: 20px; box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.22); }
      body.layout-inset-banner .inset-header { display: flex; }
      body.layout-inset-banner.has-clock .inset-header { min-height: 168px; height: auto; justify-content: center; gap: 10px; }
      .inset-clock-row { display: none; position: relative; z-index: 1; flex-direction: column; align-items: center; text-align: center; gap: 6px; }
      body.layout-inset-banner.has-clock .inset-clock-row { display: flex; }
      .inset-clock-time { font-size: clamp(44px, 4.4vw, 50px); font-weight: 700; letter-spacing: -0.04em; line-height: 0.94; font-variant-numeric: tabular-nums; white-space: nowrap; }
      .inset-clock-date { display: block; font-size: 12px; font-weight: 500; opacity: 0.82; }
      body.layout-inset-banner:not(.profile-cover) #mainLockClock { display: none !important; }
      body.layout-inset-banner.has-clock #insetHeading { font-size: 22px !important; line-height: 1.15; }
      body.layout-inset-banner .glow-a,
      body.layout-inset-banner .glow-b { display: none; }
      body.layout-inset-banner .card-halo { background: none; box-shadow: none; padding: 0; }
      body.layout-inset-banner .panel-card { width: 388px; padding: 10px; border-radius: 28px; background: var(--surface); border: 1px solid var(--border); box-shadow: 0 24px 64px rgba(24, 25, 28, 0.08); backdrop-filter: none; }
      html.dark body.layout-inset-banner .panel-card { border-color: rgba(242, 236, 228, 0.12); box-shadow: 0 24px 64px rgba(0, 0, 0, 0.48); }
      body.layout-inset-banner .split-head,
      body.layout-inset-banner #cardTitle { display: none; }
      body.layout-inset-banner #unlockForm { padding: 16px 14px 10px; }
      body.layout-inset-banner .lock-footer { padding: 0 14px 10px; }
      body.layout-inset-banner .err { padding: 12px 14px 0; margin-bottom: 0; }
      body.layout-inset-banner #cardStealthNote { padding: 12px 14px 0; margin-bottom: 0; }
      .lock-footer { margin-top: 10px; display: flex; align-items: center; justify-content: center; gap: 10px; flex-wrap: wrap; }
      .footer-sep { width: 1px; height: 12px; background: var(--border); flex-shrink: 0; }
      .hide-title-btn { display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px; border-radius: 999px; border: 1px solid rgba(24, 25, 28, 0.14); background: transparent; color: var(--muted); font-size: 11px; font-weight: 500; cursor: pointer; font-family: inherit; transition: color 0.15s, border-color 0.15s; }
      html.dark .hide-title-btn { border-color: rgba(242, 236, 228, 0.14); }
      .hide-title-btn:hover:not(:disabled) { color: var(--text); border-color: rgba(24, 25, 28, 0.3); }
      html.dark .hide-title-btn:hover:not(:disabled) { color: #F2ECE4; border-color: rgba(242, 236, 228, 0.3); }
      .hide-title-btn.is-hidden { color: #4e5159; background: rgba(24, 25, 28, 0.06); border-color: rgba(24, 25, 28, 0.16); cursor: default; pointer-events: none; }
      html.dark .hide-title-btn.is-hidden { color: #b6bac4; background: rgba(242, 236, 228, 0.06); border-color: rgba(242, 236, 228, 0.14); }

      /* Recovery modal isolated from lock-screen layout overrides */
      #recoveryModal { display: none; position: fixed; inset: 0; z-index: 30; align-items: center; justify-content: center; padding: 20px; background: rgba(16, 17, 20, 0.56); backdrop-filter: blur(14px); -webkit-backdrop-filter: blur(14px); }
      .rec-card { width: 400px; max-width: calc(100vw - 32px); padding: 28px; border-radius: 26px; border: 1px solid rgba(255, 255, 255, 0.8); background: var(--surface-92); backdrop-filter: blur(26px); -webkit-backdrop-filter: blur(26px); box-shadow: 0 24px 64px rgba(24, 25, 28, 0.14); text-align: left; }
      html.dark .rec-card { border-color: rgba(242, 236, 228, 0.12); background: var(--surface-94); box-shadow: 0 24px 64px rgba(0, 0, 0, 0.54); }
      #recoveryModal .pill-field,
      #recoveryModal .rec-shell { width: 100%; border-radius: 999px; background: rgba(24, 25, 28, 0.05); border: 1px solid rgba(24, 25, 28, 0.08); color: var(--text); transition: background 0.15s ease, border-color 0.15s ease; }
      html.dark #recoveryModal .pill-field,
      html.dark #recoveryModal .rec-shell { background: rgba(242, 236, 228, 0.08); border-color: rgba(242, 236, 228, 0.1); }
      #recoveryModal .pill-field:focus,
      #recoveryModal .rec-shell:focus-within { background: rgba(24, 25, 28, 0.08); border-color: rgba(24, 25, 28, 0.22); }
      html.dark #recoveryModal .pill-field:focus,
      html.dark #recoveryModal .rec-shell:focus-within { background: rgba(242, 236, 228, 0.13); border-color: rgba(242, 236, 228, 0.24); }
      #recoveryModal .rec-shell { display: flex; align-items: center; }
      #recoveryModal .rec-input { flex: 1; min-width: 0; background: transparent; border: none; outline: none; padding: 13px 8px 13px 18px; font-size: 14px; font-weight: 500; color: var(--text); font-family: inherit; }
      #recoveryModal .rec-input::placeholder,
      #recoveryModal .pill-field::placeholder { color: var(--muted); }
      #recoveryModal .bloom-btn { width: 100%; padding: 14px 20px; font-size: 14px; margin-top: 4px; }

      /* Profile Lock cover tab: optional live clock + plain Profile Locked heading */
      body.profile-cover .split-hero,
      body.profile-cover .side-sheet-hero,
      body.profile-cover .corner-hero,
      body.profile-cover .bar-header,
      body.profile-cover .top-ribbon-clock-wrap,
      body.profile-cover .inset-header,
      body.profile-cover #cardClockBar,
      body.profile-cover #spotlightRule,
      body.profile-cover #cardSubtitle,
      body.profile-cover #unlockForm,
      body.profile-cover #forgotWrap,
      body.profile-cover #errorBox,
      body.profile-cover #cardStealthNote,
      body.profile-cover #recoveryModal { display: none !important; }
      body.profile-cover { display: flex !important; flex-direction: column; align-items: center; justify-content: center; padding: 32px; }
      body.profile-cover .card-wrap { width: 100% !important; min-height: 0 !important; border: none !important; background: transparent !important; backdrop-filter: none !important; -webkit-backdrop-filter: none !important; padding: 0 !important; margin: 0 !important; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 14px; }
      body.profile-cover .card-halo { background: none !important; box-shadow: none !important; border-radius: 0 !important; padding: 0 !important; }
      body.profile-cover .panel-card { width: auto !important; max-width: 100% !important; padding: 0 !important; border: none !important; border-radius: 0 !important; background: transparent !important; backdrop-filter: none !important; -webkit-backdrop-filter: none !important; box-shadow: none !important; text-align: center; display: flex !important; align-items: center; justify-content: center; }
      body.profile-cover .split-head { display: block !important; margin: 0 !important; }
      body.profile-cover #cardTitle { display: block !important; margin: 0 !important; font-size: clamp(26px, 2.8vw, 34px) !important; line-height: 1.15 !important; font-weight: 600; letter-spacing: -0.025em; text-align: center; }
      body.profile-cover:not(.has-clock) #cardTitle { font-size: clamp(32px, 3.4vw, 40px) !important; line-height: 1.12 !important; }

      @media (max-width: 640px) {
        body.layout-editorial-split .panel-card { flex-direction: column; width: 420px; }
        .split-hero { width: 100%; min-height: 164px; padding: 22px; }
        body.layout-editorial-split .panel-main { padding: 16px 14px 12px; }
        body.layout-side-sheet { flex-direction: column; }
        .side-sheet-hero { min-height: 40vh; padding: 28px; }
        body.layout-side-sheet .card-wrap { width: 100%; min-height: auto; border-left: none; border-top: 1px solid var(--border); }
        body.layout-corner-dock { padding: 28px; }
        body.layout-top-ribbon { padding: 20px; }
        body.layout-top-ribbon .card-halo, body.layout-top-ribbon .panel-card { border-radius: 24px; flex-direction: column; align-items: stretch; }
        body.layout-top-ribbon #unlockForm { flex-direction: column; align-items: stretch; }
        body.layout-top-ribbon .split-row { width: 100%; }
        body.layout-top-ribbon .bloom-btn { width: 100%; }
      }
    </style>
  </head>
  <body>
    <div class="glow-layer">
      <div id="glowA" class="glow-a"></div>
      <div id="glowB" class="glow-b"></div>
      <div id="bgPattern" class="bg-pattern"></div>
    </div>

    <div class="side-sheet-hero animate-lock-enter">
      <div class="side-hero-inner">
        <div id="sideClock" class="lock-clock" style="text-align:left;"><div class="lock-clock-time"></div><div class="lock-clock-date"></div></div>
        <div class="side-domain-group">
          <div style="font-size: clamp(28px, 3vw, 36px); line-height: 1.08; font-weight: 600; letter-spacing: -0.025em; overflow-wrap: break-word;" id="sideSheetHeading">Locked</div>
        </div>
      </div>
    </div>

    <div class="corner-hero animate-lock-enter">
      <div id="cornerClock" class="lock-clock" style="text-align:left;"><div class="lock-clock-time"></div><div class="lock-clock-date"></div></div>
      <h1 id="cornerHeading" style="font-size: clamp(26px, 2.8vw, 34px); margin: 0; overflow-wrap: break-word;">Locked</h1>
      <p id="cornerStealthNote" class="stealth-note" style="margin:0;"></p>
    </div>

    <div class="bar-header animate-lock-enter">
      <div id="barClock" class="lock-clock" style="text-align:center;"><div class="lock-clock-time"></div><div class="lock-clock-date"></div></div>
      <h1 id="barHeading" style="font-size: clamp(26px, 2.8vw, 34px); margin-bottom: 0; max-width: 720px; overflow-wrap: break-word;">Locked</h1>
      <p id="barStealthNote" class="stealth-note" style="margin:0;"></p>
    </div>

    <main class="card-wrap animate-lock-enter">
      <div id="mainLockClock" class="lock-clock" style="text-align:center;"><div class="lock-clock-time"></div><div class="lock-clock-date"></div></div>
      <div class="card-halo">
        <div class="panel-card" id="lockPanelCard">
          <div id="splitHeroPanel" class="split-hero">
            <div id="splitPattern" class="bg-pattern" style="opacity: 0.6;"></div>
            <div class="split-hero-top">
              <div id="splitClock" class="lock-clock"><div class="lock-clock-time"></div><div class="lock-clock-date"></div></div>
            </div>
            <div class="split-hero-bottom">
              <h2 id="splitHeading" style="margin: 0; font-weight: 600; letter-spacing: -0.025em; overflow-wrap: break-word;">Locked</h2>
            </div>
          </div>
          <div id="insetHeader" class="inset-header">
            <div id="insetPattern" class="bg-pattern" style="opacity: 0.6;"></div>
            <div id="insetClockRow" class="inset-clock-row">
              <span id="insetClockTime" class="inset-clock-time"></span>
              <span id="insetClockDate" class="inset-clock-date"></span>
            </div>
            <h2 id="insetHeading" style="position: relative; z-index: 1; margin: 0; max-width: 100%; font-size: 24px; font-weight: 600; letter-spacing: -0.025em; text-align: center; overflow-wrap: break-word; line-height: 1.15;">Locked</h2>
          </div>
          <div class="panel-main">
            <div id="cardClockBar" class="card-clock-bar">
              <span id="cardClockTime" class="card-clock-time"></span>
              <span id="cardClockDate" class="card-clock-date"></span>
            </div>
            <div id="spotlightRule" class="spotlight-rule" aria-hidden="true"></div>
            <div class="split-head">
              <h1 id="cardTitle">Unlock</h1>
              <p id="cardSubtitle" class="card-subtitle">Enter your password to continue</p>
            </div>
            <p id="cardStealthNote" class="stealth-note"></p>
            <form id="unlockForm">
              <div class="split-row">
                <div class="input-shell" id="lockInputShell">
                  <input class="split-input" id="secretInput" type="password" placeholder="Enter Password" autofocus />
                  <span class="mode-badge" id="modeBadge">Master</span>
                  <button class="split-eye" type="button" id="toggleEye" aria-label="Show password">${EYE_OPEN_SVG}</button>
                </div>
              </div>
              <button class="bloom-btn" id="unlockBtn" type="submit">${LOCK_OUTLINE_14}<span>Unlock</span></button>
              <div id="unlock15Wrap" class="dur-toggle-wrap" style="display: none; margin-top: 12px; margin-bottom: 0;">
                <div id="unlock15Row" class="dur-toggle-row">
                  <span class="dur-text-group">
                    <label for="unlock15Check" class="dur-text-label">Unlock for</label>
                    <span class="hover-tip">
                      <span class="dur-num-wrap">
                        <input id="unlockDurationInput" class="dur-num-input no-spinners" type="text" inputmode="numeric" value="15" aria-label="Unlock duration minutes" />
                        <span class="dur-step-col">
                          <button type="button" id="unlockDurationUp" class="dur-step-btn" tabindex="-1" aria-label="Increase minutes">${STEP_UP_10}</button>
                          <button type="button" id="unlockDurationDown" class="dur-step-btn" tabindex="-1" aria-label="Decrease minutes">${STEP_DOWN_10}</button>
                        </span>
                      </span>
                      <span class="tip-box unlock15-tip" role="tooltip">Unlocks this page for a fixed 15 minutes regardless of activity, then re-locks automatically—even while you are active.</span>
                    </span>
                    <label for="unlock15Check" class="dur-text-label">min</label>
                  </span>
                  <span class="hover-tip">
                    <input type="checkbox" id="unlock15Check" class="latch-toggle" aria-label="Unlock for selected minutes" />
                    <span class="tip-box unlock15-tip" role="tooltip">Unlocks this page for a fixed 15 minutes regardless of activity, then re-locks automatically—even while you are active.</span>
                  </span>
                </div>
              </div>
            </form>
            <div id="forgotWrap" class="lock-footer">
              <button type="button" id="forgotTrigger" class="forgot-trigger">Forgot password?</button>
              <span id="hideTitleSep" class="footer-sep" style="display: none;" aria-hidden="true"></span>
              <button type="button" id="hideTitleBtn" class="hide-title-btn" style="display: none;"></button>
            </div>
          </div>
        </div>
      </div>
    </main>

    <div id="topRibbonClockWrap" class="top-ribbon-clock-wrap animate-lock-enter">
      <div id="topRibbonClock" class="lock-clock" style="text-align:center;"><div class="lock-clock-time"></div><div class="lock-clock-date"></div></div>
    </div>

    <div id="recoveryModal">
      <div class="rec-card animate-lock-enter" id="recPanelCard">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:12px; margin-bottom:16px;">
          <h2 id="recTitle" style="margin:0; font-size:18px; font-weight:600; letter-spacing:-0.015em;">Recovery</h2>
          <button type="button" id="recCloseBtn" class="rec-close-btn">Back</button>
        </div>
        <div class="err" id="recErrorBox"></div>
        <div id="recUnavailable" style="display:none; font-size:12px; color:var(--muted); line-height:1.55;"></div>
        <form id="recQuestionsForm" style="display:none; flex-direction:column; gap:12px;">
          <div id="recQuestionsList" style="display:flex; flex-direction:column; gap:12px;"></div>
          <button type="submit" class="bloom-btn" id="recVerifyBtn">Verify Answers</button>
        </form>
        <form id="recResetForm" style="display:none; flex-direction:column; gap:12px;">
          <div class="rec-shell" id="recNewShell">
            <input class="rec-input" id="recNewSecret" type="password" placeholder="New Password" />
            <button type="button" id="toggleRecEye1" class="rec-eye-btn" aria-label="Show password">${EYE_OPEN_SVG}</button>
          </div>
          <div class="rec-shell" id="recConfirmShell">
            <input class="rec-input" id="recConfirmSecret" type="password" placeholder="Confirm Password" />
            <button type="button" id="toggleRecEye2" class="rec-eye-btn" aria-label="Show password">${EYE_OPEN_SVG}</button>
          </div>
          <button type="submit" class="bloom-btn" id="recSaveBtn">Save &amp; Unlock</button>
        </form>
      </div>
    </div>
    <script src="crypto.js"></script>
    <script src="lock.js"></script>
  </body>
</html>
`;

  const lockJs = `(async () => {
  const FAVICON_LIGHT = '${buildAutoContrastSvgFaviconUri(false)}';
  const FAVICON_DARK = '${buildAutoContrastSvgFaviconUri(true)}';
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const syncBrowserTheme = (matches) => {
      const fav = document.getElementById('latch-favicon');
      if (fav) fav.setAttribute('href', matches ? FAVICON_DARK : FAVICON_LIGHT);
      try {
        if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.sendMessage) {
          chrome.runtime.sendMessage({ type: 'SET_BROWSER_THEME', isDark: Boolean(matches) }).catch(() => {});
        }
      } catch {}
    };
    syncBrowserTheme(mq.matches);
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', (e) => syncBrowserTheme(e.matches));
    }
  }
  const EYE_OPEN = '${EYE_OPEN_SVG}';
  const EYE_OFF = '${EYE_OFF_SVG}';
  const LOCK_OUTLINE_SVG = '${LOCK_OUTLINE_14}';
  const LOCK_OPEN_SVG = '${LOCK_OPEN_14}';
  const params = new URLSearchParams(window.location.search);
  const target = params.get('target') || 'https://example.com';
  const ruleId = params.get('ruleId');
  const mode = params.get('mode') || 'site';
  const tabId = params.get('tabId');
  const isPreview = params.get('preview') === '1';
  if (isPreview) document.body.classList.add('is-preview');
  const isProfileCover = mode === 'profile' && params.get('cover') === '1';

  if (isProfileCover) {
    document.body.classList.add('profile-cover');
    if (!isPreview && typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.sendMessage) {
      try {
        const status = await chrome.runtime.sendMessage({ type: 'GET_PROFILE_LOCK_STATUS' });
        if (status && status.profileLocked === false) {
          window.close();
          return;
        }
      } catch {}
    }
  }

  const config = await LatchCrypto.loadState();
  if (isPreview) {
    config.appearance = Object.assign({}, config.appearance || {});
    if (params.get('pTheme')) config.appearance.theme = params.get('pTheme');
    if (params.get('pDarkBg')) config.appearance.darkBgColor = params.get('pDarkBg');
    if (params.get('pLightBg')) config.appearance.lightBgColor = params.get('pLightBg');
    if (params.get('pAccent')) config.appearance.accentColor = params.get('pAccent');
    if (params.get('pGlow')) config.appearance.glowIntensity = params.get('pGlow');
    if (params.get('pAnim') !== null) config.appearance.animateGlow = params.get('pAnim') === '1';
    if (params.get('pLayout')) config.appearance.lockLayout = params.get('pLayout');
    if (params.get('pPat')) config.appearance.bgPattern = params.get('pPat');
    if (params.get('pOp') !== null && params.get('pOp') !== '') config.appearance.bgPatternOpacity = Number(params.get('pOp'));
    if (params.get('pScale') !== null && params.get('pScale') !== '') config.appearance.lockScale = Number(params.get('pScale'));
    if (params.get('pAccentOnly') !== null) config.appearance.useAccentOnly = params.get('pAccentOnly') === '1';
    if (params.get('pClock') !== null) config.appearance.showLockClock = params.get('pClock') === '1';
  }
  const isDark = config.appearance.theme === 'dark';
  const rawLayout = (config.appearance && config.appearance.lockLayout) || 'compact-bar';
  const layout = mode === 'profile'
    ? (isProfileCover ? 'glass-card' : (rawLayout === 'inset-banner' ? 'inset-banner' : 'glass-card'))
    : rawLayout;
  const bgPattern = (config.appearance && config.appearance.bgPattern) || 'dots';
  const bgOpacity = Math.max(0, Math.min(100, Number(config.appearance && config.appearance.bgPatternOpacity != null ? config.appearance.bgPatternOpacity : 40))) / 100;
  const lockScale = Math.max(0.5, Math.min(2.5, Number(config.appearance && config.appearance.lockScale != null ? config.appearance.lockScale : 1)));
  const showLockClock = (mode !== 'profile' || isProfileCover) && Boolean(config.appearance && (config.appearance.showLockClock !== undefined ? config.appearance.showLockClock : true));
  document.documentElement.classList.toggle('dark', isDark);
  LatchCrypto.applyDarkThemeVars(config.appearance);
  document.body.classList.add('layout-' + layout);
  document.body.classList.toggle('has-clock', showLockClock);

  const bgPatEl = document.getElementById('bgPattern');
  const insetPatEl = document.getElementById('insetPattern');
  const splitPatEl = document.getElementById('splitPattern');
  if (bgPattern === 'none') {
    bgPatEl.style.opacity = '0';
    insetPatEl.style.opacity = '0';
    if (splitPatEl) splitPatEl.style.opacity = '0';
  } else if (bgPattern === 'grain') {
    bgPatEl.classList.add('pattern-grain');
    bgPatEl.style.opacity = String(bgOpacity * (isDark ? 0.65 : 0.26));
    insetPatEl.classList.add('pattern-grain');
    insetPatEl.style.opacity = String(bgOpacity * 0.55);
    if (splitPatEl) {
      splitPatEl.classList.add('pattern-grain');
      splitPatEl.style.opacity = String(bgOpacity * 0.55);
    }
  } else {
    bgPatEl.classList.add('pattern-' + bgPattern);
    bgPatEl.style.opacity = String(bgOpacity);
    insetPatEl.classList.add('pattern-' + bgPattern);
    insetPatEl.style.opacity = String(bgOpacity * 0.75);
    if (splitPatEl) {
      splitPatEl.classList.add('pattern-' + bgPattern);
      splitPatEl.style.opacity = String(bgOpacity * 0.75);
    }
  }

  const cardWrapEl = document.querySelector('.card-wrap');
  const forgotWrapEl = document.getElementById('forgotWrap');
  const unlock15WrapEl = document.getElementById('unlock15Wrap');
  const unlock15CheckEl = document.getElementById('unlock15Check');
  const unlockDurationInputEl = document.getElementById('unlockDurationInput');
  const unlockDurationUpEl = document.getElementById('unlockDurationUp');
  const unlockDurationDownEl = document.getElementById('unlockDurationDown');
  const showDurationChoices =
    mode === 'site' || mode === 'session' || mode === 'extensions' || mode === 'settings';

  const readClampedLockMins = () => {
    const n = parseInt(unlockDurationInputEl ? unlockDurationInputEl.value : '15', 10);
    if (Number.isNaN(n)) return 15;
    return Math.max(1, Math.min(1440, n));
  };
  const unlock15TipEls = document.querySelectorAll('.unlock15-tip');
  const syncUnlock15Tip = () => {
    if (!unlock15TipEls.length || !unlockDurationInputEl) return;
    const m = String(readClampedLockMins());
    const msg = 'Unlocks this page for a fixed ' + m + ' minutes regardless of activity, then re-locks automatically—even while you are active.';
    unlock15TipEls.forEach((el) => {
      el.textContent = msg;
    });
  };
  syncUnlock15Tip();
  if (unlockDurationInputEl) {
    let lastValidLockMins = 15;
    let lockChangedWhileFocused = false;
    const lockDurWrapEl = unlockDurationInputEl.closest('.dur-num-wrap');
    const syncLockDurWidth = () => {
      const chars = Math.max(1, (unlockDurationInputEl.value || '').length);
      unlockDurationInputEl.style.width = Math.max(1.05, chars + 0.05) + 'ch';
    };
    syncLockDurWidth();
    const applyLockMins = (nextVal) => {
      const clamped = Math.max(1, Math.min(1440, nextVal));
      lastValidLockMins = clamped;
      if (document.activeElement === unlockDurationInputEl) {
        lockChangedWhileFocused = true;
      }
      unlockDurationInputEl.value = String(clamped);
      syncLockDurWidth();
      if (unlock15CheckEl) unlock15CheckEl.checked = true;
      syncUnlock15Tip();
    };
    unlockDurationInputEl.addEventListener('focus', () => {
      lockChangedWhileFocused = false;
    });
    unlockDurationInputEl.addEventListener('input', () => {
      lockChangedWhileFocused = true;
      const cleaned = unlockDurationInputEl.value.replace(/[^0-9]/g, '');
      unlockDurationInputEl.value = cleaned;
      syncLockDurWidth();
      const parsed = parseInt(cleaned, 10);
      if (!Number.isNaN(parsed) && parsed >= 1) {
        const clamped = Math.max(1, Math.min(1440, parsed));
        lastValidLockMins = clamped;
        if (clamped !== parsed) {
          unlockDurationInputEl.value = String(clamped);
          syncLockDurWidth();
        }
        if (unlock15CheckEl) unlock15CheckEl.checked = true;
        syncUnlock15Tip();
      }
    });
    unlockDurationInputEl.addEventListener('blur', () => {
      lockChangedWhileFocused = false;
      const parsed = parseInt(unlockDurationInputEl.value, 10);
      if (Number.isNaN(parsed) || parsed < 1) {
        unlockDurationInputEl.value = String(lastValidLockMins);
      } else {
        const clamped = Math.max(1, Math.min(1440, parsed));
        lastValidLockMins = clamped;
        unlockDurationInputEl.value = String(clamped);
      }
      syncLockDurWidth();
      syncUnlock15Tip();
    });
    unlockDurationInputEl.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        applyLockMins((parseInt(unlockDurationInputEl.value, 10) || lastValidLockMins) + (e.shiftKey ? 5 : 1));
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        applyLockMins((parseInt(unlockDurationInputEl.value, 10) || lastValidLockMins) - (e.shiftKey ? 5 : 1));
      } else if (e.key === 'Enter') {
        e.preventDefault();
        const parsed = parseInt(unlockDurationInputEl.value, 10);
        applyLockMins(Number.isNaN(parsed) || parsed < 1 ? lastValidLockMins : parsed);
        unlockDurationInputEl.blur();
      }
    });
    if (unlockDurationUpEl) {
      unlockDurationUpEl.addEventListener('mousedown', (e) => e.preventDefault());
      unlockDurationUpEl.addEventListener('click', () => {
        applyLockMins((parseInt(unlockDurationInputEl.value, 10) || lastValidLockMins) + 1);
      });
    }
    if (unlockDurationDownEl) {
      unlockDurationDownEl.addEventListener('mousedown', (e) => e.preventDefault());
      unlockDurationDownEl.addEventListener('click', () => {
        applyLockMins((parseInt(unlockDurationInputEl.value, 10) || lastValidLockMins) - 1);
      });
    }
    if (lockDurWrapEl) {
      lockDurWrapEl.addEventListener('mouseleave', () => {
        const active = document.activeElement;
        if (active === unlockDurationUpEl || active === unlockDurationDownEl) {
          active.blur();
        } else if (lockChangedWhileFocused && active === unlockDurationInputEl) {
          unlockDurationInputEl.blur();
        }
      });
    }
  }

  if (unlock15WrapEl) {
    unlock15WrapEl.style.display = showDurationChoices ? 'flex' : 'none';
  }

  let barUtilityRowEl = null;
  if (layout === 'compact-bar' || layout === 'top-ribbon') {
    if (cardWrapEl && forgotWrapEl) {
      barUtilityRowEl = document.createElement('div');
      barUtilityRowEl.className = 'bar-utility-row';
      if (unlock15WrapEl && showDurationChoices) {
        unlock15WrapEl.style.width = 'auto';
        unlock15WrapEl.style.marginTop = '0';
        unlock15WrapEl.style.marginBottom = '0';
        barUtilityRowEl.appendChild(unlock15WrapEl);
      }
      forgotWrapEl.style.marginTop = '0';
      barUtilityRowEl.appendChild(forgotWrapEl);
      cardWrapEl.appendChild(barUtilityRowEl);
    }
  }

  const topRibbonClockWrap = document.getElementById('topRibbonClockWrap');
  const activeClockId =
    layout === 'editorial-split'
      ? 'splitClock'
      : layout === 'side-sheet'
        ? 'sideClock'
        : layout === 'corner-dock'
          ? 'cornerClock'
          : layout === 'compact-bar'
            ? 'barClock'
            : layout === 'top-ribbon'
              ? 'topRibbonClock'
              : 'mainLockClock';

  if (showLockClock) {
    if (layout === 'top-ribbon' && topRibbonClockWrap) {
      topRibbonClockWrap.style.display = 'flex';
    }
    const clockEl = document.getElementById(activeClockId);
    if (clockEl && (isProfileCover || layout !== 'inset-banner')) {
      clockEl.style.display = 'flex';
    }
    const timeEl = clockEl ? clockEl.querySelector('.lock-clock-time') : null;
    const dateEl = clockEl ? clockEl.querySelector('.lock-clock-date') : null;
    const cardClockTimeEl = document.getElementById('cardClockTime');
    const cardClockDateEl = document.getElementById('cardClockDate');
    const insetClockTimeEl = document.getElementById('insetClockTime');
    const insetClockDateEl = document.getElementById('insetClockDate');
    const updateClock = () => {
      const now = new Date();
      const tStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      const wStr = now.toLocaleDateString([], { weekday: 'long' });
      const mdStr = now.toLocaleDateString([], { month: 'short', day: 'numeric' });
      const fullStr = wStr + ', ' + mdStr;
      if (timeEl) timeEl.textContent = tStr;
      if (dateEl) dateEl.textContent = fullStr;
      if (cardClockTimeEl) cardClockTimeEl.textContent = tStr;
      if (cardClockDateEl) cardClockDateEl.textContent = fullStr;
      if (insetClockTimeEl) insetClockTimeEl.textContent = tStr;
      if (insetClockDateEl) insetClockDateEl.textContent = fullStr;
    };
    updateClock();
    setInterval(updateClock, 1000);
  }

  if (lockScale !== 1) {
    if (layout === 'side-sheet' && lockScale > 1) {
      if (cardWrapEl) cardWrapEl.style.width = Math.round(460 * lockScale) + 'px';
    }
    const cardTarget = layout === 'side-sheet'
      ? document.querySelector('.card-wrap .panel-card')
      : document.querySelector('.card-wrap .card-halo');
    const zoomTargets = [
      document.querySelector('.side-hero-inner'),
      document.querySelector('.corner-hero'),
      document.querySelector('.bar-header'),
      document.getElementById('mainLockClock'),
      topRibbonClockWrap,
      cardTarget,
      document.getElementById('recPanelCard'),
    ];
    if (layout === 'compact-bar' || layout === 'top-ribbon') {
      if (barUtilityRowEl) zoomTargets.push(barUtilityRowEl);
    }
    zoomTargets.forEach((el) => {
      if (el) el.style.zoom = String(lockScale);
    });
  }

  let lastSavedLockJson = '';
  const rule =
    (config.rules || []).find((r) => r.id === ruleId) ||
    (mode !== 'extensions' && mode !== 'settings' && mode !== 'profile'
      ? (config.rules || []).find((r) => r.enabled && LatchCrypto.doesRuleMatchUrl(target, r))
      : null) ||
    null;
  const extDisplayDomain =
    target && (
      /^[a-z][a-z0-9+.-]*:\\/\\/extensions(\\/|\\?|#|$)/i.test(target) ||
      /^opera:\\/\\/settings\\/extensions/i.test(target)
    )
      ? target.split(/[?#]/)[0].replace(/\\/+$/, '')
      : 'Extensions Page';
  const isOptionsTarget = Boolean(target && target.startsWith(chrome.runtime.getURL('options.html')));
  const domain =
    mode === 'extensions'
      ? extDisplayDomain
      : mode === 'settings' || isOptionsTarget
        ? 'Extension Settings'
        : mode === 'profile'
          ? 'Browser Profile'
          : LatchCrypto.extractDomain(target);
  const displayUrl =
    mode === 'profile'
      ? 'Browser Profile'
      : mode === 'settings' || isOptionsTarget
        ? 'Extension Settings'
        : (LatchCrypto.formatDisplayUrl(target) || domain);
  const usesProfileCustomPin =
    mode === 'profile' &&
    config.auth &&
    config.auth.profileLockAuthType === 'custom-pin' &&
    Boolean(config.auth.profileLockPinHash && config.auth.profileLockPinSalt);
  const usesSettingsCustomPin =
    mode === 'settings' &&
    config.auth &&
    config.auth.settingsLockAuthType === 'custom-pin' &&
    Boolean(config.auth.settingsLockPinHash && config.auth.settingsLockPinSalt);
  const usesExtensionsCustomPin =
    mode === 'extensions' &&
    config.auth &&
    config.auth.extensionsGuardAuthType === 'custom-pin' &&
    Boolean(config.auth.extensionsGuardPinHash && config.auth.extensionsGuardPinSalt);
  const usesCustomPin = Boolean(
    usesProfileCustomPin ||
    usesSettingsCustomPin ||
    usesExtensionsCustomPin ||
    (rule && rule.authType === 'custom-pin' && rule.pinHash)
  );
  const accent = (config.appearance && config.appearance.accentColor) || '#E07A4B';
  const useAccentOnly = Boolean(config.appearance && config.appearance.useAccentOnly);
  const guardCustomHex =
    mode === 'profile'
      ? config.settings && config.settings.profileLockColor
      : mode === 'settings'
        ? config.settings && config.settings.settingsLockColor
        : mode === 'extensions'
          ? config.settings && config.settings.extensionsGuardColor
          : null;
  const isInternalTargetScheme = Boolean(
    target &&
    !/^(https?|ftp|file):/i.test(target) &&
    (/^[a-z][a-z0-9+.-]*:\\/\\//i.test(target) || /^(about:|view-source:|chrome-untrusted:|chrome-search:)/i.test(target))
  );
  const isSiteSpecific = (mode === 'site' || mode === 'tab' || mode === 'session') && !isInternalTargetScheme;
  const colors = !useAccentOnly && guardCustomHex
    ? [guardCustomHex, LatchCrypto.deriveSecondaryColor(guardCustomHex)]
    : !useAccentOnly && isSiteSpecific
      ? (rule && rule.useThemeColor
          ? [accent, LatchCrypto.deriveSecondaryColor(accent)]
          : ((rule && rule.accentColors) || LatchCrypto.deriveSiteColors(domain)))
      : [accent, accent];
  document.documentElement.style.setProperty('--accent', colors[0]);
  document.documentElement.style.setProperty('--accent-text', LatchCrypto.getContrastText(colors[0]));

  const isDomainMode = mode === 'site' || mode === 'tab' || mode === 'session';
  const canHideTitle = isDomainMode || mode === 'extensions' || mode === 'settings';
  let isDiscreet = isPreview
    ? params.get('pHideDomain') === '1'
    : mode === 'extensions'
      ? LatchCrypto.resolveRuleStealth({ stealthMode: (config.settings && config.settings.extensionsGuardStealthMode) || 'default' }, config.settings)
      : mode === 'settings'
        ? LatchCrypto.resolveRuleStealth({ stealthMode: (config.settings && config.settings.settingsLockStealthMode) || 'default' }, config.settings)
        : LatchCrypto.resolveRuleStealth(rule, config.settings);
  const modeLabel = usesCustomPin ? 'Custom' : 'Master';
  const applyHeadingAndTitle = () => {
    const currentHeading = mode === 'profile'
      ? 'Profile Locked'
      : mode === 'extensions'
        ? (isDiscreet ? 'Protected Tab' : 'Admin Guard')
        : mode === 'settings'
          ? (isDiscreet ? 'Protected Tab' : 'Latch Settings')
          : isDiscreet && isDomainMode
            ? 'Protected Tab'
            : (domain || (mode === 'tab' ? 'Tab Locked' : mode === 'session' ? 'Session Locked' : 'Locked Tab'));
    const isStealthSitePrompt = Boolean(isDiscreet && canHideTitle);
    document.title = mode === 'profile'
      ? 'Latch — Profile Lock'
      : isStealthSitePrompt
        ? 'Locked Tab'
        : 'Locked — ' + (domain || displayUrl);

    const cardTitleEl = document.getElementById('cardTitle');
    const cardSubtitleEl = document.getElementById('cardSubtitle');
    if (isProfileCover) {
      cardTitleEl.textContent = 'Profile Locked';
    } else if (layout === 'editorial-split' || layout === 'side-sheet') {
      cardTitleEl.textContent = 'Unlock';
      if (cardSubtitleEl) {
        cardSubtitleEl.textContent = layout === 'side-sheet'
          ? 'Password required to access this page'
          : 'Enter your password to continue';
      }
    } else if (layout === 'corner-dock') {
      cardTitleEl.textContent = showLockClock ? currentHeading : 'Unlock';
    } else {
      cardTitleEl.textContent = currentHeading;
    }
    cardTitleEl.style.marginBottom = '';

    document.getElementById('splitHeading').textContent = currentHeading;
    document.getElementById('sideSheetHeading').textContent = currentHeading;
    document.getElementById('cornerHeading').textContent = currentHeading;
    document.getElementById('barHeading').textContent = currentHeading;
    document.getElementById('insetHeading').textContent = currentHeading;

    const barNoteEl = document.getElementById('barStealthNote');
    const cornerNoteEl = document.getElementById('cornerStealthNote');
    const cardNoteEl = document.getElementById('cardStealthNote');
    if (barNoteEl) {
      barNoteEl.textContent = '';
      barNoteEl.style.display = 'none';
    }
    if (cornerNoteEl) {
      cornerNoteEl.textContent = '';
      cornerNoteEl.style.display = 'none';
    }
    if (cardNoteEl) {
      cardNoteEl.textContent = '';
      cardNoteEl.style.display = 'none';
    }
  };
  applyHeadingAndTitle();
  document.getElementById('modeBadge').textContent = modeLabel;
  document.getElementById('secretInput').placeholder = 'Enter Password';
  document.getElementById('forgotTrigger').textContent = 'Forgot password?';

  const glowA = document.getElementById('glowA');
  const glowB = document.getElementById('glowB');
  const animateGlow = config.appearance.animateGlow !== false;
  glowA.classList.toggle('animate-orb-a', animateGlow);
  glowB.classList.toggle('animate-orb-b', animateGlow);
  const vivid = config.appearance.glowIntensity !== 'soft';
  if (isDark) {
    glowA.style.background = 'radial-gradient(circle, rgba(242,236,228,0.62) 0%, ' + colors[1] + ' 38%, ' + colors[0] + ' 78%, transparent 100%)';
    glowA.style.opacity = vivid ? '0.72' : '0.44';
    glowB.style.background = colors[0];
    glowB.style.opacity = vivid ? '0.56' : '0.32';
  } else {
    glowA.style.background = colors[1];
    glowA.style.opacity = vivid ? '0.44' : '0.24';
    glowB.style.background = colors[0];
    glowB.style.opacity = vivid ? '0.34' : '0.18';
  }

  const splitHeroPanel = document.getElementById('splitHeroPanel');
  if (splitHeroPanel) {
    splitHeroPanel.style.background = 'radial-gradient(circle at 88% 12%, rgba(255,255,255,0.24) 0%, transparent 56%), linear-gradient(145deg, ' + colors[0] + ' 0%, ' + colors[1] + ' 100%)';
    splitHeroPanel.style.color = LatchCrypto.getContrastText(colors[0]);
  }

  const insetHeader = document.getElementById('insetHeader');
  insetHeader.style.background = 'radial-gradient(circle at 92% 8%, rgba(255,255,255,0.22) 0%, transparent 56%), linear-gradient(135deg, ' + colors[0] + ' 0%, ' + colors[1] + ' 100%)';
  insetHeader.style.color = LatchCrypto.getContrastText(colors[0]);

  const btnBg =
    'radial-gradient(circle at 50% 50%, rgba(255,255,255,0.28) 0%, transparent 66%), linear-gradient(135deg, ' +
    colors[0] + ' 0%, ' + colors[1] + ' 100%)';
  const btnFg = LatchCrypto.getContrastText(colors[0]);
  ['unlockBtn', 'recVerifyBtn', 'recSaveBtn'].forEach((id) => {
    const btn = document.getElementById(id);
    if (btn) {
      btn.style.background = btnBg;
      btn.style.color = btnFg;
    }
  });

  const wireEye = (btnId, inpId) => {
    const btn = document.getElementById(btnId);
    const inp = document.getElementById(inpId);
    if (!btn || !inp) return;
    btn.addEventListener('click', () => {
      const showing = inp.type === 'password';
      inp.type = showing ? 'text' : 'password';
      btn.innerHTML = showing ? EYE_OFF : EYE_OPEN;
    });
  };
  wireEye('toggleEye', 'secretInput');
  wireEye('toggleRecEye1', 'recNewSecret');
  wireEye('toggleRecEye2', 'recConfirmSecret');
  const secretInput = document.getElementById('secretInput');
  const lockInputShell = document.getElementById('lockInputShell');
  const lockPanelCard = document.getElementById('lockPanelCard');
  if (isProfileCover && secretInput) {
    secretInput.removeAttribute('autofocus');
    secretInput.blur();
  }

  let lockErrorGlowTimer = null;
  const clearPrimaryGlow = () => {
    if (lockErrorGlowTimer) {
      clearTimeout(lockErrorGlowTimer);
      lockErrorGlowTimer = null;
    }
    if (secretInput) secretInput.classList.remove('is-error');
    if (lockInputShell) lockInputShell.classList.remove('is-error');
    if (lockPanelCard) lockPanelCard.classList.remove('is-error');
  };
  const clearPrimaryError = () => {
    clearPrimaryGlow();
    if (secretInput) secretInput.placeholder = 'Enter Password';
  };
  secretInput.addEventListener('input', clearPrimaryError);

  async function completeUnlock() {
    if (isPreview) return;
    const unlockBtn = document.getElementById('unlockBtn');
    if (unlockBtn) {
      unlockBtn.disabled = true;
      unlockBtn.innerHTML = '<span class="animate-check-pop" style="display:inline-flex;">' + LOCK_OPEN_SVG + '</span><span>Unlocked</span>';
    }
    [
      cardWrapEl,
      document.querySelector('.split-hero'),
      document.querySelector('.side-sheet-hero'),
      document.querySelector('.corner-hero'),
      document.querySelector('.bar-header'),
      topRibbonClockWrap,
    ].forEach((el) => {
      if (el) {
        el.classList.remove('animate-lock-enter');
        el.classList.add('animate-latch-release');
      }
    });

    if (mode === 'profile') {
      await Promise.all([
        chrome.runtime.sendMessage({ type: 'UNLOCK_PROFILE' }).catch(() => {}),
        new Promise((resolve) => setTimeout(resolve, 185)),
      ]);
      return;
    }

    const lockNewTabs = Boolean(config.settings && config.settings.lockNewTabsForRules);
    const grantKey =
      mode === 'extensions'
        ? 'extensions-guard'
        : mode === 'settings'
          ? 'settings-console'
          : rule
            ? LatchCrypto.getEffectiveRuleGrantKey(rule.id, tabId ? Number(tabId) : 0, lockNewTabs)
            : mode === 'tab'
              ? 'tab:' + tabId
              : 'session-global';

    const selectedDurationMins = readClampedLockMins();

    await Promise.all([
      chrome.runtime.sendMessage({
        type: 'GRANT_UNLOCK',
        grantKey,
        tabId: tabId ? Number(tabId) : undefined,
        overrideMinutes: showDurationChoices && unlock15CheckEl && unlock15CheckEl.checked ? selectedDurationMins : null,
      }),
      new Promise((resolve) => setTimeout(resolve, 185)),
    ]);
    const isInternalTarget = Boolean(
      target &&
      !/^(https?|ftp|file):/i.test(target) &&
      (/^[a-z][a-z0-9+.-]*:\\/\\//i.test(target) || /^(about:|view-source:|chrome-untrusted:|chrome-search:)/i.test(target))
    );
    if (isInternalTarget && chrome.tabs && chrome.tabs.update) {
      let activeTabId = tabId ? Number(tabId) : null;
      if (!activeTabId && chrome.tabs.getCurrent) {
        const cur = await chrome.tabs.getCurrent().catch(() => null);
        if (cur && cur.id) activeTabId = cur.id;
      }
      if (activeTabId) {
        await chrome.tabs.update(activeTabId, { url: target }).catch(() => {
          window.location.href = target;
        });
        return;
      }
    }
    window.location.href = target;
  }

  document.getElementById('unlockForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const val = secretInput.value;

    const triggerCardShake = () => {
      const card = document.getElementById('lockPanelCard');
      if (!card) return;
      card.classList.remove('animate-latch-shake');
      void card.offsetWidth;
      card.classList.add('animate-latch-shake');
    };

    const showInlineError = (msg) => {
      if (lockErrorGlowTimer) clearTimeout(lockErrorGlowTimer);
      secretInput.value = '';
      secretInput.placeholder = msg;
      secretInput.classList.add('is-error');
      if (lockInputShell) lockInputShell.classList.add('is-error');
      if (lockPanelCard) lockPanelCard.classList.add('is-error');
      lockErrorGlowTimer = setTimeout(() => {
        clearPrimaryGlow();
      }, 2000);
      secretInput.focus();
      triggerCardShake();
    };

    if (!val.trim()) {
      showInlineError('Enter password.');
      return;
    }

    let ok = false;

    if (usesProfileCustomPin) {
      ok = await LatchCrypto.verifySecret(val, config.auth.profileLockPinHash, config.auth.profileLockPinSalt);
    } else if (usesSettingsCustomPin) {
      ok = await LatchCrypto.verifySecret(val, config.auth.settingsLockPinHash, config.auth.settingsLockPinSalt);
    } else if (usesExtensionsCustomPin) {
      ok = await LatchCrypto.verifySecret(val, config.auth.extensionsGuardPinHash, config.auth.extensionsGuardPinSalt);
    } else if (usesCustomPin && rule) {
      ok = await LatchCrypto.verifySecret(val, rule.pinHash, rule.pinSalt);
    }
    if (!ok && config.auth.masterHash) {
      ok = await LatchCrypto.verifySecret(val, config.auth.masterHash, config.auth.masterSalt);
    }

    if (!ok) {
      showInlineError('Incorrect password.');
      return;
    }

    await completeUnlock();
  });

  const EYE_OFF_12 = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"/><path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68"/><path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61"/><line x1="2" x2="22" y1="2" y2="22"/></svg>';
  const hideTitleBtn = document.getElementById('hideTitleBtn');
  const hideTitleSep = document.getElementById('hideTitleSep');
  if (hideTitleBtn && hideTitleSep && canHideTitle) {
    hideTitleBtn.style.display = 'inline-flex';
    hideTitleSep.style.display = 'inline-block';
    const renderHideBtn = () => {
      hideTitleBtn.classList.toggle('is-hidden', isDiscreet);
      hideTitleBtn.disabled = isDiscreet;
      hideTitleBtn.setAttribute('aria-disabled', String(isDiscreet));
      hideTitleBtn.innerHTML = EYE_OFF_12 + '<span>' + (isDiscreet ? 'Title hidden' : 'Hide title') + '</span>';
    };
    renderHideBtn();
    hideTitleBtn.addEventListener('click', async () => {
      if (isPreview || isDiscreet) return;
      clearPrimaryError();
      isDiscreet = true;
      if (mode === 'extensions') {
        config.settings.extensionsGuardStealthMode = 'hide';
      } else if (mode === 'settings') {
        config.settings.settingsLockStealthMode = 'hide';
      } else if (rule) {
        rule.stealthMode = 'hide';
        rule.stealthCloak = true;
      } else {
        config.settings.stealthCloakGlobal = true;
        config.settings.stealthHideDomain = true;
      }
      lastSavedLockJson = JSON.stringify(config);
      await LatchCrypto.saveState(config);
      applyHeadingAndTitle();
      renderHideBtn();
    });
  }

  const recModal = document.getElementById('recoveryModal');
  const recPanelCard = document.getElementById('recPanelCard');
  const recError = document.getElementById('recErrorBox');
  const recUnavailable = document.getElementById('recUnavailable');
  const recQuestionsForm = document.getElementById('recQuestionsForm');
  const recQuestionsList = document.getElementById('recQuestionsList');
  const recResetForm = document.getElementById('recResetForm');

  const clearRecError = () => {
    recError.style.display = 'none';
  };
  document.getElementById('recNewSecret').addEventListener('input', clearRecError);
  document.getElementById('recConfirmSecret').addEventListener('input', clearRecError);

  const triggerRecShake = () => {
    if (!recPanelCard) return;
    recPanelCard.classList.remove('animate-latch-shake');
    void recPanelCard.offsetWidth;
    recPanelCard.classList.add('animate-latch-shake');
  };

  document.getElementById('forgotTrigger').addEventListener('click', () => {
    if (isPreview) return;
    recModal.style.display = 'flex';
    clearRecError();
    const questions = (config.auth && config.auth.securityQuestions) || [];
    if (questions.length === 0) {
      document.getElementById('recTitle').textContent = 'Recovery';
      recUnavailable.style.display = 'block';
      recUnavailable.textContent = usesCustomPin && config.auth.masterHash
        ? 'No Security Questions configured yet. Enter your Master Password on the lock screen to unlock, or add Security Questions in Latch Settings.'
        : 'No Security Questions configured yet. Set up Recovery Questions in Latch Settings.';
      recQuestionsForm.style.display = 'none';
      recResetForm.style.display = 'none';
      return;
    }

    document.getElementById('recTitle').textContent = 'Security Questions';
    recUnavailable.style.display = 'none';
    recResetForm.style.display = 'none';
    recQuestionsForm.style.display = 'flex';
    recQuestionsList.innerHTML = '';
    questions.forEach((q, idx) => {
      const wrap = document.createElement('div');
      const lbl = document.createElement('div');
      lbl.textContent = q.question;
      lbl.style.fontSize = '12px';
      lbl.style.fontWeight = '500';
      lbl.style.marginBottom = '6px';
      lbl.style.color = 'var(--muted)';
      const inp = document.createElement('input');
      inp.className = 'pill-field';
      inp.placeholder = 'Answer ' + (idx + 1);
      inp.dataset.qIndex = String(idx);
      inp.addEventListener('input', clearRecError);
      wrap.appendChild(lbl);
      wrap.appendChild(inp);
      recQuestionsList.appendChild(wrap);
    });
    const firstRecInput = recQuestionsList.querySelector('input');
    if (firstRecInput) setTimeout(() => firstRecInput.focus(), 30);
  });

  const closeRecoveryModal = () => {
    recModal.style.display = 'none';
    if (secretInput) secretInput.focus();
  };
  document.getElementById('recCloseBtn').addEventListener('click', closeRecoveryModal);
  recModal.addEventListener('click', (e) => {
    if (e.target === recModal) closeRecoveryModal();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && recModal.style.display === 'flex') closeRecoveryModal();
  });

  recQuestionsForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearRecError();
    const questions = (config.auth && config.auth.securityQuestions) || [];
    const inputs = recQuestionsList.querySelectorAll('input');
    for (let i = 0; i < questions.length; i++) {
      const val = (inputs[i] ? inputs[i].value : '').trim().toLowerCase();
      const ok = await LatchCrypto.verifySecret(val, questions[i].answerHash, questions[i].answerSalt);
      if (!ok) {
        recError.textContent = 'One or more answers do not match.';
        recError.style.display = 'block';
        triggerRecShake();
        return;
      }
    }
    const customResetTitle = usesProfileCustomPin
      ? 'Reset Profile Password'
      : usesSettingsCustomPin
        ? 'Reset Settings Password'
        : usesExtensionsCustomPin
          ? 'Reset Extensions Guard Password'
          : 'Reset Site Password';
    const customResetPh = usesProfileCustomPin
      ? 'New Profile Password (4+ chars)'
      : usesSettingsCustomPin
        ? 'New Settings Password (4+ chars)'
        : usesExtensionsCustomPin
          ? 'New Guard Password (4+ chars)'
          : 'New Site Password (4+ chars)';
    const customConfPh = usesProfileCustomPin
      ? 'Confirm Profile Password'
      : usesSettingsCustomPin
        ? 'Confirm Settings Password'
        : usesExtensionsCustomPin
          ? 'Confirm Guard Password'
          : 'Confirm Site Password';
    document.getElementById('recTitle').textContent = usesCustomPin ? customResetTitle : 'Reset Master Password';
    document.getElementById('recNewSecret').placeholder = usesCustomPin ? customResetPh : 'New Master Password (4+ chars)';
    document.getElementById('recConfirmSecret').placeholder = usesCustomPin ? customConfPh : 'Confirm Password';
    recQuestionsForm.style.display = 'none';
    recResetForm.style.display = 'flex';
    const newRecInput = document.getElementById('recNewSecret');
    if (newRecInput) setTimeout(() => newRecInput.focus(), 30);
  });

  recResetForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearRecError();
    const nextSecret = document.getElementById('recNewSecret').value.trim();
    const confirmSecret = document.getElementById('recConfirmSecret').value;
    if (nextSecret.length < 4) {
      recError.textContent = 'Password must be 4+ characters.';
      recError.style.display = 'block';
      triggerRecShake();
      return;
    }
    if (nextSecret !== confirmSecret) {
      recError.textContent = 'Entries do not match.';
      recError.style.display = 'block';
      triggerRecShake();
      return;
    }
    const salt = LatchCrypto.generateSalt();
    const hash = await LatchCrypto.hashSecret(nextSecret, salt);
    if (usesProfileCustomPin) {
      config.auth.profileLockAuthType = 'custom-pin';
      config.auth.profileLockPinSalt = salt;
      config.auth.profileLockPinHash = hash;
    } else if (usesSettingsCustomPin) {
      config.auth.settingsLockAuthType = 'custom-pin';
      config.auth.settingsLockPinSalt = salt;
      config.auth.settingsLockPinHash = hash;
    } else if (usesExtensionsCustomPin) {
      config.auth.extensionsGuardAuthType = 'custom-pin';
      config.auth.extensionsGuardPinSalt = salt;
      config.auth.extensionsGuardPinHash = hash;
    } else if (usesCustomPin && rule) {
      rule.pinSalt = salt;
      rule.pinHash = hash;
    } else {
      config.auth.masterSalt = salt;
      config.auth.masterHash = hash;
    }
    lastSavedLockJson = JSON.stringify(config);
    await LatchCrypto.saveState(config);
    recModal.style.display = 'none';
    await completeUnlock();
  });

  if (!isPreview && typeof chrome !== 'undefined' && chrome.storage && chrome.storage.onChanged) {
    chrome.storage.onChanged.addListener((changes, namespace) => {
      if (namespace === 'local' && changes.latchConfig && changes.latchConfig.newValue) {
        const nextJson = JSON.stringify(changes.latchConfig.newValue);
        if (nextJson === lastSavedLockJson) return;
        if (!recModal || recModal.style.display !== 'flex') {
          window.location.reload();
        }
      }
    });
  }
})();
`;

  const popupHtml = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="color-scheme" content="light dark" />
    <title>Latch</title>
    <link id="latch-favicon" rel="icon" type="image/svg+xml" href="${buildAutoContrastSvgFaviconUri()}" />
    <link rel="stylesheet" href="styles.css" />
    <style>
      html, body {
        width: 340px;
        margin: 0;
        padding: 0;
        background: var(--surface);
        overflow: hidden;
      }
      body {
        position: relative;
      }
      .popup-ambient {
        position: fixed;
        top: -90px;
        right: -70px;
        width: 240px;
        height: 220px;
        border-radius: 999px;
        background: radial-gradient(circle, color-mix(in srgb, var(--accent) 18%, transparent) 0%, transparent 72%);
        filter: blur(26px);
        pointer-events: none;
        z-index: 0;
      }
      .popup-shell {
        position: relative;
        z-index: 1;
        background: transparent;
        animation: section-enter 0.2s cubic-bezier(0.16, 1, 0.3, 1) both;
      }
      .header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 12px 14px;
        border-bottom: 1px solid var(--border);
      }
      .brand {
        display: flex;
        align-items: center;
        gap: 9px;
        font-size: 14px;
        font-weight: 700;
        letter-spacing: -0.02em;
      }
      .gear-btn {
        width: 30px;
        height: 30px;
        border-radius: 10px;
        border: none;
        background: transparent;
        color: var(--muted);
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        transition: background-color 0.15s ease, color 0.15s ease;
      }
      .gear-btn:hover {
        background: var(--surface-2);
        color: var(--text);
      }
      .gear-btn:focus-visible,
      .btn:focus-visible,
      .quick-tile:focus-visible,
      .input-eye-btn:focus-visible {
        outline: 2px solid var(--accent);
        outline-offset: 2px;
      }
      .body-pad {
        padding: 14px;
        display: flex;
        flex-direction: column;
        gap: 10px;
      }
      .site-card {
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 12px 14px;
        border-radius: 12px;
        background: var(--surface-2);
      }
      .site-info {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
        gap: 2px;
      }
      .domain {
        font-size: 13px;
        font-weight: 600;
        letter-spacing: -0.01em;
        color: var(--text);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .site-meta {
        font-size: 11px;
        color: var(--muted);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        font-variant-numeric: tabular-nums;
      }
      .status-badge {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        font-size: 11.5px;
        font-weight: 600;
        flex-shrink: 0;
        color: #10b981;
        font-variant-numeric: tabular-nums;
      }
      .status-badge.locked {
        color: #ef4444;
      }
      .site-card-stacked {
        flex-direction: column;
        align-items: stretch;
        gap: 0;
      }
      .site-card-top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        min-width: 0;
      }
      .site-timer-section {
        padding-bottom: 12px;
        margin-bottom: 10px;
        border-bottom: 1px solid color-mix(in srgb, var(--border) 75%, transparent);
        display: flex;
        flex-direction: column;
        align-items: center;
        text-align: center;
        transition: opacity 0.2s ease, filter 0.2s ease;
      }
      .site-timer-section.is-locked {
        opacity: 0.45;
        filter: grayscale(1);
      }
      .site-timer-ring-wrap {
        position: relative;
        width: 86px;
        height: 86px;
        display: flex;
        align-items: center;
        justify-content: center;
      }
      .site-timer-ring-svg {
        width: 100%;
        height: 100%;
        transform: rotate(-90deg);
      }
      .site-timer-ring-track {
        fill: none;
        stroke: var(--surface);
        stroke-width: 6;
      }
      .site-timer-ring-arc {
        fill: none;
        stroke: #10b981;
        stroke-width: 6;
        stroke-linecap: round;
        transition: stroke-dashoffset 0.5s ease, stroke 0.2s ease;
      }
      .site-timer-ring-center {
        position: absolute;
        inset: 0;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        font-variant-numeric: tabular-nums;
      }
      .site-timer-center-num {
        font-size: 15px;
        font-weight: 700;
        line-height: 1;
        letter-spacing: -0.02em;
        color: var(--text);
      }
      .site-timer-center-num.is-compact {
        font-size: 12.5px;
      }
      .site-timer-center-num.is-off {
        font-size: 13px;
        font-weight: 600;
      }
      .site-timer-center-unit {
        font-size: 10px;
        font-weight: 500;
        color: var(--muted);
        margin-top: 4px;
        line-height: 1;
      }
      .site-timer-center-unit.is-off {
        font-size: 9.5px;
      }
      .site-timer-headline-row {
        margin-top: 8px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
        max-width: 100%;
      }
      .site-timer-mode-ico {
        display: inline-flex;
        align-items: center;
        flex-shrink: 0;
        color: #10b981;
      }
      .site-timer-mode-ico.fixed {
        color: #f59e0b;
      }
      .site-timer-mode-ico.muted {
        color: var(--muted);
      }
      .site-timer-mode-txt {
        font-size: 12px;
        font-weight: 600;
        color: var(--text);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .site-timer-subline {
        margin-top: 2px;
        font-size: 10.5px;
        color: var(--muted);
        font-variant-numeric: tabular-nums;
        line-height: 1.35;
      }
      .btn {
        width: 100%;
        height: 40px;
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 8px;
        padding: 0 16px;
        border-radius: 12px;
        border: none;
        font-weight: 600;
        font-size: 12.5px;
        cursor: pointer;
        transition: filter 0.15s ease, background-color 0.15s ease, transform 0.12s ease;
        font-family: inherit;
        white-space: nowrap;
      }
      .btn:hover:not(:disabled) { filter: brightness(1.07); }
      .btn:active:not(:disabled) { transform: scale(0.985); }
      .btn:disabled { opacity: 0.45; cursor: not-allowed; }
      .btn-primary {
        background: var(--accent);
        color: var(--accent-text);
        box-shadow: 0 4px 12px color-mix(in srgb, var(--accent) 26%, transparent);
      }
      .btn-secondary {
        background: var(--surface-2);
        color: var(--text);
        font-weight: 500;
      }
      .quick-grid {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 8px;
      }
      .quick-tile {
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        gap: 4px;
        padding: 10px 11px;
        border-radius: 12px;
        border: 1px solid var(--border);
        background: transparent;
        color: var(--text);
        cursor: pointer;
        font-family: inherit;
        text-align: left;
        min-width: 0;
        transition: background-color 0.15s ease, border-color 0.15s ease, transform 0.12s ease;
      }
      .quick-tile:hover {
        background: var(--surface-2);
        border-color: color-mix(in srgb, var(--accent) 42%, var(--border));
      }
      .quick-tile:active {
        transform: scale(0.985);
      }
      .quick-tile-top {
        display: flex;
        align-items: center;
        gap: 6px;
        font-size: 12px;
        font-weight: 600;
        color: var(--text);
        white-space: nowrap;
      }
      .quick-tile-sub {
        font-size: 10.5px;
        color: var(--muted);
        font-variant-numeric: tabular-nums;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        width: 100%;
      }
      .note {
        font-size: 12px;
        color: #ef4444;
        display: none;
        margin: 0;
      }
      .unlock-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
      }
      .unlock-title {
        font-size: 13px;
        font-weight: 600;
        color: var(--text);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .unlock-mode-label {
        font-size: 11px;
        font-weight: 500;
        color: var(--muted);
        flex-shrink: 0;
      }
      .popup-input-wrap {
        display: flex;
        align-items: center;
        gap: 4px;
        padding: 3px 4px 3px 12px;
        border-radius: 12px;
        border: 1px solid var(--border);
        background: var(--surface-2);
        transition: border-color 0.3s ease, box-shadow 0.3s ease, background-color 0.15s ease;
      }
      .popup-input-wrap:focus-within {
        border-color: var(--accent);
        background: var(--surface);
      }
      .popup-input-wrap.is-error {
        border-color: rgba(239, 68, 68, 0.72);
        box-shadow: 0 0 12px rgba(239, 68, 68, 0.22);
      }
      .popup-input {
        flex: 1;
        min-width: 0;
        border: none;
        outline: none;
        background: transparent;
        color: var(--text);
        font-size: 13px;
        padding: 7px 4px 7px 0;
        font-family: inherit;
      }
      .popup-input::placeholder {
        color: var(--muted);
        transition: color 0.3s ease;
      }
      .popup-input.is-error::placeholder {
        color: #dc2626;
        opacity: 1;
      }
      html.dark .popup-input.is-error::placeholder {
        color: #fca5a5;
        opacity: 1;
      }
      .input-eye-btn {
        width: 32px;
        height: 32px;
        border-radius: 9px;
        border: none;
        background: transparent;
        color: var(--muted);
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
        transition: background-color 0.15s ease, color 0.15s ease;
      }
      .input-eye-btn:hover {
        background: var(--surface-2);
        color: var(--text);
      }
      .btn-row {
        display: flex;
        gap: 8px;
      }
      .btn-row .btn {
        flex: 1;
        height: 38px;
      }
      .update-modal-backdrop {
        position: fixed;
        inset: 0;
        z-index: 90;
        display: none;
        align-items: center;
        justify-content: center;
        padding: 14px;
        background: rgba(0, 0, 0, 0.5);
        backdrop-filter: blur(8px);
        -webkit-backdrop-filter: blur(8px);
      }
      .update-modal-backdrop.open {
        display: flex;
        animation: section-enter 0.18s cubic-bezier(0.16, 1, 0.3, 1) both;
      }
      .update-modal-card {
        width: 100%;
        border-radius: 16px;
        border: 1px solid var(--border);
        background: var(--surface);
        box-shadow: 0 20px 44px rgba(0, 0, 0, 0.36);
        padding: 16px;
        display: flex;
        flex-direction: column;
        gap: 12px;
      }
      .update-modal-head {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 10px;
      }
      .update-modal-brand {
        display: flex;
        align-items: center;
        gap: 10px;
        min-width: 0;
      }
      .update-modal-icon {
        width: 30px;
        height: 30px;
        border-radius: 9px;
        background: color-mix(in srgb, var(--accent) 16%, transparent);
        color: var(--accent);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
      }
      .update-modal-title {
        font-size: 13.5px;
        font-weight: 700;
        letter-spacing: -0.015em;
        color: var(--text);
        line-height: 1.25;
      }
      .update-modal-sub {
        font-size: 11px;
        color: var(--muted);
        margin-top: 2px;
      }
      .update-modal-close {
        width: 26px;
        height: 26px;
        border-radius: 8px;
        border: none;
        background: transparent;
        color: var(--muted);
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
      }
      .update-modal-close:hover {
        background: var(--surface-2);
        color: var(--text);
      }
      .update-modal-list {
        margin: 0;
        padding: 10px 12px;
        border-radius: 12px;
        background: var(--surface-2);
        list-style: none;
        display: flex;
        flex-direction: column;
        gap: 7px;
        font-size: 11.5px;
        line-height: 1.42;
        color: var(--muted);
        max-height: 170px;
        overflow-y: auto;
      }
      .update-modal-list li {
        display: flex;
        align-items: flex-start;
        gap: 8px;
      }
      .update-modal-dot {
        width: 5px;
        height: 5px;
        border-radius: 999px;
        background: var(--accent);
        margin-top: 6px;
        flex-shrink: 0;
      }
      html.standalone-update,
      html.standalone-update body {
        width: 100%;
        min-height: 100vh;
        background: var(--bg);
        overflow: auto;
      }
      html.standalone-update .popup-shell {
        display: none;
      }
      html.standalone-update .update-modal-backdrop {
        background: transparent;
        backdrop-filter: none;
        -webkit-backdrop-filter: none;
        padding: 18px;
      }
      html.standalone-update .update-modal-card {
        max-width: 356px;
      }
    </style>
  </head>
  <body>
    <div class="popup-ambient" aria-hidden="true"></div>
    <div class="popup-shell">
      <div class="header">
        <div class="brand">${EXTENSION_SVG_LOGO}<span>Latch</span></div>
        <button id="openOptionsBtn" class="gear-btn" type="button" aria-label="Open extension settings">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/></svg>
        </button>
      </div>

      <div class="body-pad">
        <div id="setupGuide" style="display: none; flex-direction: column; gap: 10px;">
          <div class="site-card" style="align-items: flex-start;">
            <span style="width: 34px; height: 34px; border-radius: 10px; background: var(--surface); color: var(--accent); display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0;">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2.586 17.414A2 2 0 0 0 2 18.828V21a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h1a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h.172a2 2 0 0 0 1.414-.586l.814-.814a6.5 6.5 0 1 0-4-4z"/><circle cx="16.5" cy="7.5" r=".5" fill="currentColor"/></svg>
            </span>
            <div style="min-width: 0;">
              <div style="font-size: 13.5px; font-weight: 600; line-height: 1.25;">Complete first-time setup</div>
              <p style="margin: 4px 0 0; font-size: 11.5px; line-height: 1.48; color: var(--muted);">Set your Master Password and 2 Recovery Questions to activate Latch.</p>
            </div>
          </div>
          <button id="openSetupGuideBtn" class="btn btn-primary" type="button">
            <span>Complete Setup</span>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg>
          </button>
        </div>

        <div id="mainBox" style="display: flex; flex-direction: column; gap: 10px;">
          <div class="site-card site-card-stacked">
            <div id="siteTimerSection" class="site-timer-section" style="display: none;">
              <div class="site-timer-ring-wrap">
                <svg viewBox="0 0 88 88" class="site-timer-ring-svg" aria-hidden="true">
                  <circle cx="44" cy="44" r="36" class="site-timer-ring-track" />
                  <circle id="siteTimerArc" cx="44" cy="44" r="36" class="site-timer-ring-arc" />
                </svg>
                <div class="site-timer-ring-center">
                  <span id="siteTimerCenterNum" class="site-timer-center-num">0/15</span>
                  <span id="siteTimerCenterUnit" class="site-timer-center-unit">min</span>
                </div>
              </div>
              <div class="site-timer-headline-row">
                <span id="siteTimerIco" class="site-timer-mode-ico"></span>
                <span id="siteTimerModeText" class="site-timer-mode-txt">Locks after inactivity</span>
              </div>
              <div id="siteTimerSubline" class="site-timer-subline">Timer resets while active</div>
            </div>
            <div class="site-card-top">
              <div class="site-info">
                <span class="domain" id="activeDomain">Current Tab</span>
                <span class="site-meta" id="activeMeta">Active tab</span>
              </div>
              <span class="status-badge" id="statusBadge">
                ${LOCK_OPEN_14}
                <span id="statusText">Open</span>
              </span>
            </div>
          </div>

          <button id="openUnlockTabBtn" class="btn btn-primary" type="button" style="display: none;">
            ${LOCK_OPEN_14}
            <span id="openUnlockTabLabel">Unlock</span>
          </button>

          <button id="lockTabBtn" class="btn btn-primary" type="button">
            ${LOCK_OUTLINE_14}
            <span id="lockTabLabel">Lock this tab</span>
          </button>

          <div class="quick-grid">
            <button id="lockAllBtn" class="quick-tile" type="button">
              <span class="quick-tile-top">
                <svg width="13.5" height="13.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="m9 12 2 2 4-4"/></svg>
                <span>Lock All</span>
              </span>
              <span class="quick-tile-sub" id="lockAllShortcut">Alt+Shift+L</span>
            </button>

            <button id="lockProfileBtn" class="quick-tile" type="button">
              <span class="quick-tile-top">
                ${LOCK_OUTLINE_14}
                <span>Lock Profile</span>
              </span>
              <span class="quick-tile-sub">Suspend windows</span>
            </button>
          </div>
        </div>

        <form id="unlockTabForm" style="display: none; flex-direction: column; gap: 10px;">
          <div class="unlock-head">
            <span class="unlock-title" id="unlockTabTitle">Unlock</span>
            <span class="unlock-mode-label" id="unlockTabBadge">Master</span>
          </div>
          <div class="popup-input-wrap" id="unlockTabShell">
            <input id="unlockTabInput" class="popup-input" type="password" placeholder="Enter Password" />
            <button id="toggleUnlockTabEye" class="input-eye-btn" type="button" aria-label="Show password">${EYE_OPEN_SVG}</button>
          </div>
          <div class="dur-toggle-wrap" id="popupUnlock15Wrap">
            <div id="popupUnlock15Row" class="dur-toggle-row">
              <span class="dur-text-group">
                <label for="popupUnlock15Check" class="dur-text-label">Unlock for</label>
                <span class="hover-tip">
                  <span class="dur-num-wrap">
                    <input id="popupUnlockDurationInput" class="dur-num-input no-spinners" type="text" inputmode="numeric" value="15" aria-label="Unlock duration minutes" />
                    <span class="dur-step-col">
                      <button type="button" id="popupUnlockDurationUp" class="dur-step-btn" tabindex="-1" aria-label="Increase minutes">${STEP_UP_10}</button>
                      <button type="button" id="popupUnlockDurationDown" class="dur-step-btn" tabindex="-1" aria-label="Decrease minutes">${STEP_DOWN_10}</button>
                    </span>
                  </span>
                  <span class="tip-box popup-unlock15-tip" role="tooltip">Unlocks this page for a fixed 15 minutes regardless of activity, then re-locks automatically—even while you are active.</span>
                </span>
                <label for="popupUnlock15Check" class="dur-text-label">min</label>
              </span>
              <span class="hover-tip">
                <input type="checkbox" id="popupUnlock15Check" class="latch-toggle" aria-label="Unlock for selected minutes" />
                <span class="tip-box tip-right popup-unlock15-tip" role="tooltip">Unlocks this page for a fixed 15 minutes regardless of activity, then re-locks automatically—even while you are active.</span>
              </span>
            </div>
          </div>
          <div class="btn-row">
            <button id="unlockTabCancelBtn" class="btn btn-secondary" type="button">Cancel</button>
            <button id="unlockTabSubmitBtn" class="btn btn-primary" type="submit">Unlock</button>
          </div>
        </form>
      </div>
    </div>

    <div id="popupUpdateNoticeModal" class="update-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="popupUpdateNoticeTitle">
      <div class="update-modal-card">
        <div class="update-modal-head">
          <div class="update-modal-brand">
            <span class="update-modal-icon" aria-hidden="true">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${LATCH_OUTLINE_LOCK_PATH}"/></svg>
            </span>
            <div style="min-width:0;">
              <div id="popupUpdateNoticeTitle" class="update-modal-title">Updated to v1.1.0</div>
              <div id="popupUpdateNoticeSub" class="update-modal-sub">Changes since previous build</div>
            </div>
          </div>
          <button id="popupUpdateNoticeClose" class="update-modal-close" type="button" aria-label="Dismiss update notice">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>
          </button>
        </div>
        <ul id="popupUpdateNoticeList" class="update-modal-list"></ul>
        <button id="popupUpdateNoticeAck" class="btn btn-primary" type="button" style="height:36px;">Got it</button>
      </div>
    </div>

    <script src="crypto.js"></script>
    <script src="popup.js"></script>
  </body>
</html>
`;

  const popupJs = `(async () => {
  const FAVICON_LIGHT = '${buildAutoContrastSvgFaviconUri(false)}';
  const FAVICON_DARK = '${buildAutoContrastSvgFaviconUri(true)}';
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const syncBrowserTheme = (matches) => {
      const fav = document.getElementById('latch-favicon');
      if (fav) fav.setAttribute('href', matches ? FAVICON_DARK : FAVICON_LIGHT);
      try {
        if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.sendMessage) {
          chrome.runtime.sendMessage({ type: 'SET_BROWSER_THEME', isDark: Boolean(matches) }).catch(() => {});
        }
      } catch {}
    };
    syncBrowserTheme(mq.matches);
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', (e) => syncBrowserTheme(e.matches));
    }
  }
  const EYE_OPEN = '${EYE_OPEN_SVG}';
  const EYE_OFF = '${EYE_OFF_SVG}';
  const LOCK_SVG = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>';
  const OPEN_SVG = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 9.9-1"/></svg>';
  const CLOCK_14_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>';
  const TIMER_14_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="10" x2="14" y1="2" y2="2"/><line x1="12" x2="15" y1="14" y2="11"/><circle cx="12" cy="14" r="8"/></svg>';

  const config = await LatchCrypto.loadState();
  const isDark = config.appearance.theme === 'dark';
  document.documentElement.classList.toggle('dark', isDark);
  LatchCrypto.applyDarkThemeVars(config.appearance);
  const accent = (config.appearance && config.appearance.accentColor) || '#E07A4B';
  document.documentElement.style.setProperty('--accent', accent);
  document.documentElement.style.setProperty('--accent-text', LatchCrypto.getContrastText(accent));

  let tab = null;
  try {
    const queried = await chrome.tabs.query({ active: true, currentWindow: true });
    tab = (queried && queried[0]) || null;
  } catch {}
  const rawUrl = (tab && (tab.url || tab.pendingUrl)) || '';
  const isLockPage = rawUrl.startsWith(chrome.runtime.getURL('lock.html'));
  const isNativeBrowserUrl = (u) => {
    if (!u) return false;
    if (/^(about:|view-source:|chrome-untrusted:|chrome-search:|chrome-devtools:)/i.test(u)) return true;
    return (
      /^[a-z][a-z0-9+.-]*:\\/\\//i.test(u) &&
      !/^(https?|ftp|file|chrome-extension|extension):\\/\\//i.test(u)
    );
  };
  const isOptionsPageUrl = (u) =>
    Boolean(u && u.startsWith(chrome.runtime.getURL('options.html')));
  const isExtensionsPageUrl = (u) => {
    if (!u || /^(https?|ftp|file|chrome-extension|extension):/i.test(u)) return false;
    return (
      /^[a-z][a-z0-9+.-]*:\\/\\/extensions(\\/|\\?|#|$)/i.test(u) ||
      /^opera:\\/\\/settings\\/extensions(\\/|\\?|#|$)/i.test(u)
    );
  };
  let lockedTarget = '';
  let lockMode = 'site';
  let lockRuleId = null;
  if (isLockPage) {
    try {
      const u = new URL(rawUrl);
      lockedTarget = u.searchParams.get('target') || '';
      lockMode = u.searchParams.get('mode') || 'site';
      lockRuleId = u.searchParams.get('ruleId');
    } catch {}
  }

  const matchedRule = !isLockPage && rawUrl && !isNativeBrowserUrl(rawUrl) && !isOptionsPageUrl(rawUrl) && !rawUrl.startsWith('chrome-extension://') && !rawUrl.startsWith('extension://')
    ? (config.rules || []).find((r) => LatchCrypto.doesRuleMatchUrl(rawUrl, r))
    : ((config.rules || []).find((r) => lockRuleId && r.id === lockRuleId) ||
       (lockedTarget ? (config.rules || []).find((r) => r.enabled && LatchCrypto.doesRuleMatchUrl(lockedTarget, r)) : null));

  const hideDomain = LatchCrypto.resolveRuleStealth(matchedRule, config.settings);
  const extStealth = LatchCrypto.resolveRuleStealth(
    { stealthMode: (config.settings && config.settings.extensionsGuardStealthMode) || 'default' },
    config.settings
  );
  const settingsStealth = LatchCrypto.resolveRuleStealth(
    { stealthMode: (config.settings && config.settings.settingsLockStealthMode) || 'default' },
    config.settings
  );
  const isHiddenDomainLock =
    isLockPage &&
    ((hideDomain && (lockMode === 'site' || lockMode === 'tab' || lockMode === 'session')) ||
      (extStealth && lockMode === 'extensions') ||
      (settingsStealth && lockMode === 'settings'));
  const isOptionsTab = isOptionsPageUrl(rawUrl);
  const domain = rawUrl
    ? (isLockPage
        ? (isHiddenDomainLock
            ? 'Protected Tab'
            : lockMode === 'settings' || isOptionsPageUrl(lockedTarget)
              ? 'Extension Settings'
              : (LatchCrypto.formatDisplayUrl(lockedTarget) || LatchCrypto.extractDomain(lockedTarget) || 'Locked Tab'))
        : isOptionsTab
          ? 'Extension Settings'
          : (LatchCrypto.formatDisplayUrl(rawUrl) || LatchCrypto.extractDomain(rawUrl)))
    : 'No active site';
  const canLockCurrentTab = Boolean(
    rawUrl &&
    !isLockPage &&
    ((!rawUrl.startsWith('chrome-extension://') && !rawUrl.startsWith('extension://')) || isOptionsTab)
  );

  document.getElementById('activeDomain').textContent = domain;
  const shortcutStr = (config.settings && config.settings.panicShortcut) || 'Alt+Shift+L';
  document.getElementById('lockAllShortcut').textContent = shortcutStr;

  const activeMeta = document.getElementById('activeMeta');
  const statusBadge = document.getElementById('statusBadge');
  const siteTimerSection = document.getElementById('siteTimerSection');
  const siteTimerArc = document.getElementById('siteTimerArc');
  const siteTimerCenterNum = document.getElementById('siteTimerCenterNum');
  const siteTimerCenterUnit = document.getElementById('siteTimerCenterUnit');
  const siteTimerIco = document.getElementById('siteTimerIco');
  const siteTimerModeText = document.getElementById('siteTimerModeText');
  const siteTimerSubline = document.getElementById('siteTimerSubline');
  const RING_CIRC = 2 * Math.PI * 36;
  if (siteTimerArc) {
    siteTimerArc.setAttribute('stroke-dasharray', RING_CIRC.toFixed(2));
    siteTimerArc.setAttribute('stroke-dashoffset', RING_CIRC.toFixed(2));
  }

  const formatCompactRem = (ms) => {
    if (ms <= 0) return '00:00';
    const totalSec = Math.ceil(ms / 1000);
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return String(mins).padStart(2, '0') + ':' + String(secs).padStart(2, '0');
  };

  const renderCircularTimer = (opts) => {
    if (!siteTimerSection) return;
    siteTimerSection.style.display = 'flex';
    siteTimerSection.classList.toggle('is-locked', Boolean(opts.locked));
    const progress = typeof opts.progress === 'number' ? Math.max(0, Math.min(1, opts.progress)) : 0;
    const dashOffset = RING_CIRC * (1 - progress);
    if (siteTimerArc) {
      siteTimerArc.style.stroke = opts.ringColor || 'var(--muted)';
      siteTimerArc.setAttribute('stroke-dasharray', RING_CIRC.toFixed(2));
      siteTimerArc.setAttribute('stroke-dashoffset', dashOffset.toFixed(2));
    }
    if (siteTimerCenterNum) {
      const numStr = opts.centerNum || 'Off';
      siteTimerCenterNum.textContent = numStr;
      siteTimerCenterNum.classList.toggle('is-off', Boolean(opts.isOff));
      siteTimerCenterNum.classList.toggle('is-compact', !opts.isOff && numStr.length >= 6);
    }
    if (siteTimerCenterUnit) {
      siteTimerCenterUnit.textContent = opts.centerUnit || '';
      siteTimerCenterUnit.classList.toggle('is-off', Boolean(opts.isOff));
    }
    if (siteTimerIco) {
      siteTimerIco.className = 'site-timer-mode-ico' + (opts.icoTone ? ' ' + opts.icoTone : '');
      siteTimerIco.innerHTML = opts.isFixed ? TIMER_14_SVG : CLOCK_14_SVG;
    }
    if (siteTimerModeText) siteTimerModeText.textContent = opts.headline || '';
    if (siteTimerSubline) siteTimerSubline.textContent = opts.subline || '';
  };

  if (isLockPage) {
    statusBadge.classList.add('locked');
    statusBadge.innerHTML = LOCK_SVG + '<span>Locked</span>';
    if (activeMeta) {
      activeMeta.textContent = lockMode === 'tab'
        ? 'Tab lock · Manual lock'
        : lockMode === 'extensions'
          ? 'Access guard · Browser extensions'
          : lockMode === 'settings'
            ? 'Access guard · Extension settings'
            : matchedRule
              ? 'Site rule · Password required'
              : 'Session lock · Password required';
    }
    const lockedIdleMin = lockMode === 'extensions'
      ? Number((config.settings && config.settings.extensionsGuardIdleMinutes) || 0)
      : lockMode === 'settings'
        ? Number((config.settings && config.settings.settingsLockIdleMinutes) || 0)
        : (matchedRule ? matchedRule.inactivityMinutes : 0);
    const totalLockedMin = LatchCrypto.resolveIdleLimit(lockedIdleMin, config.settings.globalIdleMinutes);
    if (totalLockedMin > 0) {
      renderCircularTimer({
        locked: true,
        progress: 1,
        ringColor: 'var(--muted)',
        centerNum: formatCompactRem(totalLockedMin * 60000),
        centerUnit: 'Paused',
        isOff: false,
        icoTone: 'muted',
        isFixed: false,
        headline: 'Locks after inactivity',
        subline: 'Paused until unlocked · ' + totalLockedMin + ' min limit',
      });
    } else {
      renderCircularTimer({
        locked: true,
        progress: 0,
        ringColor: 'var(--muted)',
        centerNum: 'Off',
        centerUnit: 'Paused',
        isOff: true,
        icoTone: 'muted',
        isFixed: false,
        headline: 'No auto-lock timer',
        subline: 'Stays open once unlocked',
      });
    }
  } else if (rawUrl) {
    const isExtUrl = isExtensionsPageUrl(rawUrl);
    const isNativeTab = isNativeBrowserUrl(rawUrl);
    let resolvedMeta = isOptionsTab
      ? 'Extension settings'
      : isExtUrl && config.settings && config.settings.guardExtensionsPage
        ? 'Access guard · Unlocked'
        : isNativeTab
          ? 'Browser page · Native'
          : matchedRule
            ? 'Site rule · Active'
            : 'Active tab · Unprotected';
    const showNoTimerState = (headline, subline, unitLabel) => {
      renderCircularTimer({
        locked: false,
        progress: 0,
        ringColor: 'var(--muted)',
        centerNum: 'Off',
        centerUnit: unitLabel || 'Open',
        isOff: true,
        icoTone: 'muted',
        isFixed: false,
        headline: headline || 'No auto-lock timer',
        subline: subline || 'Use Lock this tab only to lock',
      });
    };
    try {
      const sessionData = await chrome.storage.session.get(['unlockGrants']);
      const grants = (sessionData && sessionData.unlockGrants) || {};
      const lockNewTabs = Boolean(config.settings && config.settings.lockNewTabsForRules);
      const hasSettingsGuardGrant = isOptionsTab && Boolean(config.settings && config.settings.lockSettingsWithMaster);
      const hasExtensionsGuardGrant = isExtUrl && Boolean(config.settings && config.settings.guardExtensionsPage);
      const grantKey = hasExtensionsGuardGrant
        ? 'extensions-guard'
        : hasSettingsGuardGrant
          ? 'settings-console'
          : matchedRule
            ? LatchCrypto.getEffectiveRuleGrantKey(matchedRule.id, tab && tab.id, lockNewTabs)
            : (!isNativeTab && !isOptionsTab ? 'session-global' : null);
      const effectiveIdleMin = hasExtensionsGuardGrant
        ? Number((config.settings && config.settings.extensionsGuardIdleMinutes) || 0)
        : hasSettingsGuardGrant
          ? Number((config.settings && config.settings.settingsLockIdleMinutes) || 0)
          : matchedRule
            ? matchedRule.inactivityMinutes
            : 0;
      let grant = grantKey ? grants[grantKey] : null;
      if (grant && LatchCrypto.isGrantValid(grant, effectiveIdleMin, config.settings.globalIdleMinutes)) {
        resolvedMeta = hasExtensionsGuardGrant || hasSettingsGuardGrant
          ? 'Access guard · Unlocked'
          : matchedRule
            ? 'Rule unlocked · Re-locks on close'
            : 'Session unlocked';
        const updateTimerBadge = () => {
          if (!grant || !LatchCrypto.isGrantValid(grant, effectiveIdleMin, config.settings.globalIdleMinutes)) {
            showNoTimerState('No auto-lock timer', 'Use Lock this tab only to lock', 'Open');
            return;
          }
          if (grant.overrideMinutes === -1) {
            statusBadge.innerHTML = OPEN_SVG + '<span>Session</span>';
            showNoTimerState('No auto-lock timer', 'Stays open until locked or closed', 'Session');
            return;
          }
          const isFixed = typeof grant.overrideMinutes === 'number' && grant.overrideMinutes > 0;
          const totalMin = isFixed
            ? grant.overrideMinutes
            : LatchCrypto.resolveIdleLimit(effectiveIdleMin, config.settings.globalIdleMinutes);
          const expMs = LatchCrypto.getGrantExpirationMs(grant, effectiveIdleMin, config.settings.globalIdleMinutes);
          if (expMs === null || !totalMin || totalMin <= 0) {
            statusBadge.innerHTML = OPEN_SVG + '<span>Unlocked</span>';
            showNoTimerState('No auto-lock timer', 'Stays open until locked or closed', 'Session');
            return;
          }
          statusBadge.innerHTML = OPEN_SVG + '<span>Unlocked</span>';
          const totalMs = totalMin * 60000;
          const remainingMs = Math.max(0, Math.min(totalMs, expMs - Date.now()));
          const progress = totalMs > 0
            ? Math.max(0, Math.min(1, remainingMs / totalMs))
            : 0;
          renderCircularTimer({
            locked: false,
            progress: progress,
            ringColor: isFixed ? '#f59e0b' : '#10b981',
            centerNum: formatCompactRem(remainingMs),
            centerUnit: 'left',
            isOff: false,
            icoTone: isFixed ? 'fixed' : '',
            isFixed: isFixed,
            headline: isFixed ? 'Locks even while active' : 'Locks after inactivity',
            subline: isFixed
              ? 'Fixed countdown · ' + totalMin + ' min total'
              : 'Resets while active · ' + totalMin + ' min limit',
          });
        };
        updateTimerBadge();
        setInterval(updateTimerBadge, 1000);
        if (chrome.storage && chrome.storage.onChanged) {
          chrome.storage.onChanged.addListener((changes, areaName) => {
            if (areaName === 'session' && changes.unlockGrants) {
              const nextGrants = changes.unlockGrants.newValue || {};
              grant = (grantKey && nextGrants[grantKey]) || null;
              updateTimerBadge();
            }
          });
        }
      } else {
        showNoTimerState('No auto-lock timer', 'Use Lock this tab only to lock', 'Open');
      }
    } catch {
      showNoTimerState('No auto-lock timer', 'Use Lock this tab only to lock', 'Open');
    }
    if (activeMeta) activeMeta.textContent = resolvedMeta;
  } else if (activeMeta) {
    activeMeta.textContent = 'No active web page';
  }

  const colors = [accent, accent];
  const primaryGrad =
    'radial-gradient(circle at 50% 50%, rgba(255,255,255,0.22) 0%, transparent 70%), linear-gradient(135deg, ' +
    colors[0] + ' 0%, ' + colors[1] + ' 100%)';
  const primaryFg = LatchCrypto.getContrastText(colors[0]);
  const lockTabBtn = document.getElementById('lockTabBtn');
  if (!canLockCurrentTab) {
    lockTabBtn.style.display = 'none';
  } else {
    lockTabBtn.style.display = 'flex';
    document.getElementById('lockTabLabel').textContent = 'Lock this tab only';
    lockTabBtn.style.background = primaryGrad;
    lockTabBtn.style.color = primaryFg;
  }

  const setupGuide = document.getElementById('setupGuide');
  const mainBox = document.getElementById('mainBox');
  const unlockTabForm = document.getElementById('unlockTabForm');
  const openUnlockTabBtn = document.getElementById('openUnlockTabBtn');
  const openSetupGuideBtn = document.getElementById('openSetupGuideBtn');
  const popupUnlock15Wrap = document.getElementById('popupUnlock15Wrap');
  const popupUnlock15Check = document.getElementById('popupUnlock15Check');
  const popupUnlockDurationInput = document.getElementById('popupUnlockDurationInput');
  const popupUnlockDurationUp = document.getElementById('popupUnlockDurationUp');
  const popupUnlockDurationDown = document.getElementById('popupUnlockDurationDown');

  const readClampedPopupMins = () => {
    const n = parseInt(popupUnlockDurationInput ? popupUnlockDurationInput.value : '15', 10);
    if (Number.isNaN(n)) return 15;
    return Math.max(1, Math.min(1440, n));
  };
  const popupUnlock15TipEls = document.querySelectorAll('.popup-unlock15-tip');
  const syncPopupUnlock15Tip = () => {
    if (!popupUnlock15TipEls.length || !popupUnlockDurationInput) return;
    const m = String(readClampedPopupMins());
    const msg = 'Unlocks this page for a fixed ' + m + ' minutes regardless of activity, then re-locks automatically—even while you are active.';
    popupUnlock15TipEls.forEach((el) => {
      el.textContent = msg;
    });
  };
  syncPopupUnlock15Tip();
  if (popupUnlockDurationInput) {
    let lastValidPopupMins = 15;
    let popupChangedWhileFocused = false;
    const popupDurWrapEl = popupUnlockDurationInput.closest('.dur-num-wrap');
    const syncPopupDurWidth = () => {
      const chars = Math.max(1, (popupUnlockDurationInput.value || '').length);
      popupUnlockDurationInput.style.width = Math.max(1.05, chars + 0.05) + 'ch';
    };
    syncPopupDurWidth();
    const applyPopupMins = (nextVal) => {
      const clamped = Math.max(1, Math.min(1440, nextVal));
      lastValidPopupMins = clamped;
      if (document.activeElement === popupUnlockDurationInput) {
        popupChangedWhileFocused = true;
      }
      popupUnlockDurationInput.value = String(clamped);
      syncPopupDurWidth();
      if (popupUnlock15Check) popupUnlock15Check.checked = true;
      syncPopupUnlock15Tip();
    };
    popupUnlockDurationInput.addEventListener('focus', () => {
      popupChangedWhileFocused = false;
    });
    popupUnlockDurationInput.addEventListener('input', () => {
      popupChangedWhileFocused = true;
      const cleaned = popupUnlockDurationInput.value.replace(/[^0-9]/g, '');
      popupUnlockDurationInput.value = cleaned;
      syncPopupDurWidth();
      const parsed = parseInt(cleaned, 10);
      if (!Number.isNaN(parsed) && parsed >= 1) {
        const clamped = Math.max(1, Math.min(1440, parsed));
        lastValidPopupMins = clamped;
        if (clamped !== parsed) {
          popupUnlockDurationInput.value = String(clamped);
          syncPopupDurWidth();
        }
        if (popupUnlock15Check) popupUnlock15Check.checked = true;
        syncPopupUnlock15Tip();
      }
    });
    popupUnlockDurationInput.addEventListener('blur', () => {
      popupChangedWhileFocused = false;
      const parsed = parseInt(popupUnlockDurationInput.value, 10);
      if (Number.isNaN(parsed) || parsed < 1) {
        popupUnlockDurationInput.value = String(lastValidPopupMins);
      } else {
        const clamped = Math.max(1, Math.min(1440, parsed));
        lastValidPopupMins = clamped;
        popupUnlockDurationInput.value = String(clamped);
      }
      syncPopupDurWidth();
      syncPopupUnlock15Tip();
    });
    popupUnlockDurationInput.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        applyPopupMins((parseInt(popupUnlockDurationInput.value, 10) || lastValidPopupMins) + (e.shiftKey ? 5 : 1));
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        applyPopupMins((parseInt(popupUnlockDurationInput.value, 10) || lastValidPopupMins) - (e.shiftKey ? 5 : 1));
      } else if (e.key === 'Enter') {
        e.preventDefault();
        const parsed = parseInt(popupUnlockDurationInput.value, 10);
        applyPopupMins(Number.isNaN(parsed) || parsed < 1 ? lastValidPopupMins : parsed);
        popupUnlockDurationInput.blur();
      }
    });
    if (popupUnlockDurationUp) {
      popupUnlockDurationUp.addEventListener('mousedown', (e) => e.preventDefault());
      popupUnlockDurationUp.addEventListener('click', () => {
        applyPopupMins((parseInt(popupUnlockDurationInput.value, 10) || lastValidPopupMins) + 1);
      });
    }
    if (popupUnlockDurationDown) {
      popupUnlockDurationDown.addEventListener('mousedown', (e) => e.preventDefault());
      popupUnlockDurationDown.addEventListener('click', () => {
        applyPopupMins((parseInt(popupUnlockDurationInput.value, 10) || lastValidPopupMins) - 1);
      });
    }
    if (popupDurWrapEl) {
      popupDurWrapEl.addEventListener('mouseleave', () => {
        const active = document.activeElement;
        if (active === popupUnlockDurationUp || active === popupUnlockDurationDown) {
          active.blur();
        } else if (popupChangedWhileFocused && active === popupUnlockDurationInput) {
          popupUnlockDurationInput.blur();
        }
      });
    }
  }

  const setupComplete = LatchCrypto.isSetupComplete(config);

  if (isLockPage && setupComplete && openUnlockTabBtn) {
    openUnlockTabBtn.style.display = 'flex';
    openUnlockTabBtn.className = 'btn btn-primary';
    openUnlockTabBtn.style.background = primaryGrad;
    openUnlockTabBtn.style.color = primaryFg;
    document.getElementById('openUnlockTabLabel').textContent = lockMode === 'tab' ? 'Unlock Tab' : 'Unlock';
  }

  if (!setupComplete) {
    setupGuide.style.display = 'flex';
    mainBox.style.display = 'none';
  }

  const wireEye = (btnId, inpId) => {
    const btn = document.getElementById(btnId);
    const inp = document.getElementById(inpId);
    if (!btn || !inp) return;
    btn.addEventListener('click', () => {
      const show = inp.type === 'password';
      inp.type = show ? 'text' : 'password';
      btn.innerHTML = show ? EYE_OFF : EYE_OPEN;
    });
  };
  wireEye('toggleUnlockTabEye', 'unlockTabInput');

  const triggerShake = (el) => {
    if (!el) return;
    el.classList.remove('animate-latch-shake');
    void el.offsetWidth;
    el.classList.add('animate-latch-shake');
  };

  let popupErrorGlowTimer = null;
  const clearPopupGlow = () => {
    if (popupErrorGlowTimer) {
      clearTimeout(popupErrorGlowTimer);
      popupErrorGlowTimer = null;
    }
    const inp = document.getElementById('unlockTabInput');
    const shell = document.getElementById('unlockTabShell');
    if (inp) inp.classList.remove('is-error');
    if (shell) shell.classList.remove('is-error');
  };

  const clearPopupUnlockError = () => {
    clearPopupGlow();
    const inp = document.getElementById('unlockTabInput');
    if (inp) inp.placeholder = 'Enter Password';
  };

  document.getElementById('unlockTabInput').addEventListener('input', clearPopupUnlockError);

  const openSetupInSecurity = async () => {
    await chrome.runtime.sendMessage({ type: 'GRANT_UNLOCK', grantKey: 'settings-console' }).catch(() => {});
    await chrome.tabs.create({ url: chrome.runtime.getURL('options.html') }).catch(() => {
      chrome.runtime.openOptionsPage();
    });
    window.close();
  };

  if (openSetupGuideBtn) {
    openSetupGuideBtn.addEventListener('click', openSetupInSecurity);
  }

  lockTabBtn.addEventListener('click', async () => {
    const targetLockUrl = tab && (tab.url || tab.pendingUrl);
    if (!tab || !tab.id || !targetLockUrl) return;
    await chrome.runtime.sendMessage({ type: 'LOCK_NOW', mode: 'tab', tabId: tab.id, url: targetLockUrl }).catch(() => {});
    window.close();
  });

  document.getElementById('lockAllBtn').addEventListener('click', async () => {
    await chrome.runtime.sendMessage({ type: 'LOCK_NOW', mode: 'all' }).catch(() => {});
    window.close();
  });

  const lockProfileBtn = document.getElementById('lockProfileBtn');
  if (lockProfileBtn) {
    lockProfileBtn.addEventListener('click', async () => {
      await chrome.runtime.sendMessage({ type: 'LOCK_PROFILE' }).catch(() => {});
      window.close();
    });
  }

  const allowDurChoice =
    lockMode === 'site' || lockMode === 'session' || lockMode === 'extensions' || lockMode === 'settings';
  const usesExtCustomOnLock = Boolean(
    lockMode === 'extensions' &&
    config.auth &&
    config.auth.extensionsGuardAuthType === 'custom-pin' &&
    config.auth.extensionsGuardPinHash &&
    config.auth.extensionsGuardPinSalt
  );
  const usesSettingsCustomOnLock = Boolean(
    lockMode === 'settings' &&
    config.auth &&
    config.auth.settingsLockAuthType === 'custom-pin' &&
    config.auth.settingsLockPinHash &&
    config.auth.settingsLockPinSalt
  );
  const usesCustomPinOnLock = Boolean(
    usesExtCustomOnLock ||
    usesSettingsCustomOnLock ||
    (matchedRule && matchedRule.authType === 'custom-pin' && matchedRule.pinHash)
  );
  openUnlockTabBtn.addEventListener('click', () => {
    mainBox.style.display = 'none';
    unlockTabForm.style.display = 'flex';
    document.getElementById('unlockTabTitle').textContent = 'Unlock ' + domain;
    document.getElementById('unlockTabBadge').textContent = usesCustomPinOnLock ? 'Custom or Master' : 'Master Password';
    document.getElementById('unlockTabInput').value = '';
    clearPopupUnlockError();
    if (popupUnlockDurationInput) {
      popupUnlockDurationInput.value = '15';
      popupUnlockDurationInput.style.width = '2.05ch';
    }
    syncPopupUnlock15Tip();
    if (popupUnlock15Check) popupUnlock15Check.checked = false;
    if (popupUnlock15Wrap) popupUnlock15Wrap.style.display = allowDurChoice ? 'flex' : 'none';
    document.getElementById('unlockTabInput').focus();
  });

  document.getElementById('unlockTabCancelBtn').addEventListener('click', () => {
    unlockTabForm.style.display = 'none';
    mainBox.style.display = 'flex';
    clearPopupUnlockError();
  });

  unlockTabForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const inp = document.getElementById('unlockTabInput');
    const shell = document.getElementById('unlockTabShell');
    const val = inp.value;

    const showPopupError = (msg) => {
      if (popupErrorGlowTimer) clearTimeout(popupErrorGlowTimer);
      inp.value = '';
      inp.placeholder = msg;
      inp.classList.add('is-error');
      if (shell) shell.classList.add('is-error');
      popupErrorGlowTimer = setTimeout(() => {
        clearPopupGlow();
      }, 2000);
      triggerShake(unlockTabForm);
      inp.focus();
    };

    if (!val.trim()) {
      showPopupError('Enter password.');
      return;
    }

    let ok = false;
    if (usesExtCustomOnLock) {
      ok = await LatchCrypto.verifySecret(val, config.auth.extensionsGuardPinHash, config.auth.extensionsGuardPinSalt);
    } else if (usesSettingsCustomOnLock) {
      ok = await LatchCrypto.verifySecret(val, config.auth.settingsLockPinHash, config.auth.settingsLockPinSalt);
    } else if (usesCustomPinOnLock && matchedRule) {
      ok = await LatchCrypto.verifySecret(val, matchedRule.pinHash, matchedRule.pinSalt);
    }
    if (!ok && config.auth.masterHash) {
      ok = await LatchCrypto.verifySecret(val, config.auth.masterHash, config.auth.masterSalt);
    }
    if (!ok) {
      showPopupError('Incorrect password.');
      return;
    }

    const submitBtn = document.getElementById('unlockTabSubmitBtn');
    submitBtn.disabled = true;
    submitBtn.textContent = 'Unlocked';

    const lockNewTabs = Boolean(config.settings && config.settings.lockNewTabsForRules);
    const grantKey =
      lockMode === 'extensions'
        ? 'extensions-guard'
        : lockMode === 'settings'
          ? 'settings-console'
          : matchedRule
            ? LatchCrypto.getEffectiveRuleGrantKey(matchedRule.id, tab && tab.id, lockNewTabs)
            : lockMode === 'tab'
              ? 'tab:' + tab.id
              : 'session-global';

    const selectedPopupMins = readClampedPopupMins();

    await Promise.all([
      chrome.runtime.sendMessage({
        type: 'GRANT_UNLOCK',
        grantKey,
        tabId: tab && tab.id ? tab.id : undefined,
        overrideMinutes: allowDurChoice && popupUnlock15Check && popupUnlock15Check.checked ? selectedPopupMins : null,
      }).catch(() => {}),
      new Promise((resolve) => setTimeout(resolve, 180)),
    ]);

    if (tab && tab.id && lockedTarget) {
      await chrome.tabs.update(tab.id, { url: lockedTarget }).catch(() => {});
    }
    window.close();
  });

  document.getElementById('openOptionsBtn').addEventListener('click', async () => {
    if (!setupComplete) {
      await openSetupInSecurity();
      return;
    }
    await chrome.tabs.create({ url: chrome.runtime.getURL('options.html') }).catch(() => {
      chrome.runtime.openOptionsPage();
    });
    window.close();
  });

  const popupUpdateModal = document.getElementById('popupUpdateNoticeModal');
  const popupUpdateTitle = document.getElementById('popupUpdateNoticeTitle');
  const popupUpdateSub = document.getElementById('popupUpdateNoticeSub');
  const popupUpdateList = document.getElementById('popupUpdateNoticeList');
  const popupUpdateClose = document.getElementById('popupUpdateNoticeClose');
  const popupUpdateAck = document.getElementById('popupUpdateNoticeAck');

  const isStandaloneUpdate = new URLSearchParams(window.location.search).get('updated') === '1';
  if (isStandaloneUpdate) {
    document.documentElement.classList.add('standalone-update');
    document.title = 'Latch Updated';
  }

  const dismissPopupUpdateNotice = async () => {
    if (popupUpdateModal) popupUpdateModal.classList.remove('open');
    document.body.style.minHeight = '';
    await chrome.storage.local.remove('latchPendingUpdateNotice').catch(() => {});
    chrome.action.setBadgeText({ text: '' }).catch(() => {});
    if (isStandaloneUpdate) {
      window.close();
    }
  };

  let showedUpdateNotice = false;
  try {
    const noticeRes = await chrome.storage.local.get(['latchPendingUpdateNotice']);
    const notice = noticeRes && noticeRes.latchPendingUpdateNotice;
    if (notice && notice.version && popupUpdateModal) {
      const notes = Array.isArray(notice.notes) && notice.notes.length
        ? notice.notes
        : (Array.isArray(LatchCrypto.RELEASE_NOTES) ? LatchCrypto.RELEASE_NOTES : []);
      if (popupUpdateTitle) {
        popupUpdateTitle.textContent = 'Latch updated to v' + notice.version;
      }
      if (popupUpdateSub) {
        popupUpdateSub.textContent = notice.previousVersion
          ? 'Updated from v' + notice.previousVersion + ' · Your setup is preserved'
          : 'Changes since the previous build';
      }
      if (popupUpdateList) {
        popupUpdateList.innerHTML = '';
        notes.forEach((item) => {
          const li = document.createElement('li');
          const dot = document.createElement('span');
          dot.className = 'update-modal-dot';
          const txt = document.createElement('span');
          txt.textContent = String(item);
          li.appendChild(dot);
          li.appendChild(txt);
          popupUpdateList.appendChild(li);
        });
      }
      popupUpdateModal.classList.add('open');
      showedUpdateNotice = true;
      const cardEl = popupUpdateModal.querySelector('.update-modal-card');
      requestAnimationFrame(() => {
        if (isStandaloneUpdate && cardEl) {
          const chromeH = Math.max(0, window.outerHeight - window.innerHeight);
          const targetH = Math.max(300, Math.min(540, cardEl.offsetHeight + 48 + chromeH));
          const targetW = Math.max(392, window.outerWidth || 392);
          try { window.resizeTo(targetW, targetH); } catch {}
        } else {
          const neededH = cardEl ? cardEl.offsetHeight + 28 : 300;
          if (document.body.scrollHeight < neededH) {
            document.body.style.minHeight = neededH + 'px';
          }
        }
      });
    }
  } catch {}

  if (isStandaloneUpdate && !showedUpdateNotice) {
    document.documentElement.classList.remove('standalone-update');
    document.title = 'Latch';
  }

  if (popupUpdateClose) popupUpdateClose.addEventListener('click', dismissPopupUpdateNotice);
  if (popupUpdateAck) popupUpdateAck.addEventListener('click', dismissPopupUpdateNotice);
  if (popupUpdateModal) {
    popupUpdateModal.addEventListener('click', (e) => {
      if (e.target === popupUpdateModal) dismissPopupUpdateNotice();
    });
  }
})();
`;

  const BOOK_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg>';
  const LOCK_ICON_SVG = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="' + LATCH_OUTLINE_LOCK_PATH + '"/></svg>';
  const PIPETTE_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m2 22 1-1h3l9-9"/><path d="M3 21v-3l9-9"/><path d="m15 6 3.4-3.4a2.1 2.1 0 1 1 3 3L18 9l.4.4a2.1 2.1 0 1 1-3 3l-3.8-3.8a2.1 2.1 0 1 1 3-3l.4.4Z"/></svg>';
  const CHEV_DOWN_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>';
  const SLIDERS_SVG = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="21" x2="14" y1="4" y2="4"/><line x1="10" x2="3" y1="4" y2="4"/><line x1="21" x2="12" y1="12" y2="12"/><line x1="8" x2="3" y1="12" y2="12"/><line x1="21" x2="16" y1="20" y2="20"/><line x1="12" x2="3" y1="20" y2="20"/><line x1="14" x2="14" y1="2" y2="6"/><line x1="8" x2="8" y1="10" y2="14"/><line x1="16" x2="16" y1="18" y2="22"/></svg>';
  const LIST_FILTER_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M7 12h10"/><path d="M10 18h4"/></svg>';
  const GLOBE_SVG = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/></svg>';
  const CLEAR_X_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>';

  const optionsHtml = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="color-scheme" content="light dark" />
    <title>Latch Settings</title>
    <link id="latch-favicon" rel="icon" type="image/svg+xml" href="${buildAutoContrastSvgFaviconUri()}" />
    <link rel="stylesheet" href="styles.css" />
    <style>
      @supports selector(::-webkit-scrollbar) { html { overflow-y: scroll; } }
      @supports not selector(::-webkit-scrollbar) { html { scrollbar-gutter: stable; } }
      body { min-height: 100vh; padding-bottom: 112px; position: relative; }
      .ambient-backdrop { position: fixed; inset: 0; pointer-events: none; overflow: hidden; z-index: 0; }
      .amb-glow-a, .amb-glow-b { position: absolute; border-radius: 999px; filter: blur(115px); }
      .amb-glow-a { width: 520px; height: 480px; top: -180px; right: -100px; }
      .amb-glow-b { width: 460px; height: 420px; bottom: -160px; left: -120px; }
      h1 { font-size: 16px; margin: 0; font-weight: 600; letter-spacing: -0.015em; }
      h2 { font-size: 15px; margin: 0; font-weight: 600; }
      h3 { font-size: 16px; margin: 0; font-weight: 600; }
      .container { position: relative; z-index: 10; max-width: 1024px; margin: 0 auto; padding: 28px 32px 0; }
      .panel { border: 1px solid var(--border); background: var(--surface-88); backdrop-filter: blur(20px); -webkit-backdrop-filter: blur(20px); border-radius: 16px; padding: 20px; margin-bottom: 24px; }
      .panel-divide { border: 1px solid var(--border); background: var(--surface-88); backdrop-filter: blur(20px); -webkit-backdrop-filter: blur(20px); border-radius: 16px; margin-bottom: 24px; overflow: visible; }
      html.dark .panel, html.dark .panel-divide, html.dark .how-card { background: var(--surface-86); }
      .setting-row { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 16px 20px; border-top: 1px solid var(--border); font-size: 14px; font-weight: 500; }
      .setting-row:first-child { border-top: none; }
      .row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
      .between { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; }
      input[type="text"], input[type="password"] {
        padding: 10px 14px; border-radius: 12px; border: 1px solid transparent;
        background: var(--surface-2); color: var(--text); font-size: 13px; outline: none; font-family: inherit;
        transition: border-color 0.15s ease, background-color 0.15s ease;
      }
      select {
        -webkit-appearance: none; appearance: none; cursor: pointer;
        padding: 7px 32px 7px 12px; border-radius: 12px; border: 1px solid var(--border);
        background-color: var(--surface-2); color: var(--text); font-size: 12px; font-weight: 500; outline: none; font-family: inherit;
        background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='14' height='14' viewBox='0 0 24 24' fill='none' stroke='%236d7078' stroke-width='2.1' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E");
        background-repeat: no-repeat;
        background-position: right 11px center;
        background-size: 13px 13px;
        padding-right: 32px !important;
        transition: border-color 0.15s ease, background-color 0.15s ease;
      }
      select:hover:not(:disabled) {
        border-color: color-mix(in srgb, var(--muted) 45%, var(--border));
      }
      select option {
        background: var(--surface);
        color: var(--text);
      }
      html.dark select {
        background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='14' height='14' viewBox='0 0 24 24' fill='none' stroke='%239397a1' stroke-width='2.1' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E");
      }
      input[type="text"]:focus, input[type="password"]:focus, select:focus { border-color: var(--accent); }
      .hdr-pill { display: inline-flex; align-items: center; gap: 6px; padding: 8px 14px; border-radius: 999px; border: 1px solid var(--border); background: var(--surface-72); color: var(--text); font-size: 12px; font-weight: 500; cursor: pointer; font-family: inherit; transition: background 0.15s, border-color 0.15s, transform 0.12s; white-space: nowrap; }
      html.dark .hdr-pill { background: var(--surface-72); }
      .hdr-pill:hover { background: var(--surface-2); }
      .hdr-pill:active { transform: scale(0.98); }
      .hdr-pill.active { background: var(--accent); color: var(--accent-text); border-color: var(--accent); font-weight: 600; }
      .btn-primary { display: inline-flex; align-items: center; justify-content: center; gap: 6px; padding: 8px 20px; border-radius: 999px; border: none; background: var(--accent); color: var(--accent-text); font-weight: 600; font-size: 12px; cursor: pointer; font-family: inherit; transition: filter 0.15s, transform 0.12s; }
      .btn-primary:hover { filter: brightness(1.08); }
      .btn-primary:active { transform: scale(0.98); }
      .btn-ghost { display: inline-flex; align-items: center; gap: 6px; padding: 6px 10px; border-radius: 8px; border: 1px solid var(--border); background: transparent; color: var(--muted); font-size: 12px; font-weight: 500; cursor: pointer; font-family: inherit; transition: background 0.15s, border-color 0.15s, color 0.15s, box-shadow 0.15s; }
      .btn-ghost:hover { background: var(--surface-2); color: var(--text); }
      .btn-ghost.active { background: color-mix(in srgb, var(--accent) 14%, transparent); border-color: var(--accent); box-shadow: 0 0 0 1px color-mix(in srgb, var(--accent) 26%, transparent); color: var(--text); font-weight: 600; }
      .btn-ghost.active svg { color: var(--accent); }
      .btn-round-outline { display: inline-flex; align-items: center; gap: 6px; padding: 8px 14px; border-radius: 999px; border: 1px solid var(--border); background: transparent; color: var(--text); font-size: 12px; font-weight: 500; cursor: pointer; font-family: inherit; transition: background 0.15s; }
      .btn-round-outline:hover { background: var(--surface-2); }
      .btn-danger-ghost { display: inline-flex; align-items: center; gap: 6px; padding: 6px 10px; border-radius: 8px; border: 1px solid transparent; background: transparent; color: #ef4444; font-size: 12px; font-weight: 500; cursor: pointer; font-family: inherit; transition: background 0.15s; }
      .btn-danger-ghost:hover { background: rgba(239, 68, 68, 0.12); }
      .pw-box { display: flex; align-items: center; border-radius: 12px; border: 1px solid transparent; background: var(--surface-2); width: 100%; transition: border-color 0.15s ease; }
      .pw-box:focus-within { border-color: var(--accent); }
      .pw-box input { border: none !important; background: transparent !important; flex: 1; min-width: 0; padding: 10px 6px 10px 14px; font-size: 14px; }
      .pw-eye { background: none; border: none; color: var(--muted); padding: 8px 12px; cursor: pointer; display: flex; align-items: center; }
      .pw-eye:hover { color: var(--text); }
      .pw-pair { display: flex; flex-direction: column; border-radius: 12px; border: 1px solid transparent; background: var(--surface-2); overflow: hidden; transition: border-color 0.15s ease; }
      .pw-pair:focus-within { border-color: var(--accent); }
      .pw-pair .pw-box { border: none !important; border-radius: 0 !important; background: transparent !important; }
      .pw-pair .pw-box + .pw-box { border-top: 1px solid var(--border) !important; }
      .centered-stack { max-width: 512px; margin: 16px auto 0; display: flex; flex-direction: column; gap: 12px; }
      .rec-pair { display: flex; flex-direction: column; gap: 0; border-radius: 12px; background: var(--surface-2); border: 1px solid transparent; overflow: hidden; transition: border-color 0.15s ease; }
      .rec-pair:focus-within { border-color: var(--accent); }
      .rec-pair-label { padding: 10px 14px; font-size: 12px; font-weight: 500; color: var(--muted); }
      .rec-pair select, .rec-pair input { width: 100%; border: none !important; border-radius: 0 !important; background-color: transparent !important; padding: 10px 14px; font-size: 14px; }
      .rec-pair select { padding-right: 38px !important; background-position: right 14px center; }
      .rec-pair input { border-top: 1px solid var(--border) !important; }
      .rec-pair select option { background: var(--surface); color: var(--text); }
      .site-color-pill { display: inline-flex; align-items: center; justify-content: space-between; gap: 8px; padding: 6px 12px; border-radius: 12px; border: 1px solid var(--border); background: var(--surface-2); color: var(--text); font-size: 12px; font-weight: 500; cursor: pointer; font-family: inherit; transition: border-color 0.15s, background 0.15s; }
      .site-color-pill:hover { border-color: color-mix(in srgb, var(--muted) 45%, var(--border)); }
      .site-color-pill.open { border-color: var(--accent); }
      .domain-bar { flex: 1; min-width: 240px; height: 44px; border-radius: 12px; border: 1px solid transparent; background: var(--surface-2); display: flex; align-items: center; padding: 0 8px 0 14px; gap: 8px; transition: border-color 0.15s ease; }
      .domain-bar:focus-within { border-color: var(--accent); }
      .domain-globe { color: var(--muted); display: inline-flex; align-items: center; flex-shrink: 0; }
      .domain-bar input[type="text"] { flex: 1; min-width: 0; border: none !important; background: transparent !important; padding: 0; font-size: 14px; height: 100%; }
      .domain-clear-btn { display: none; align-items: center; justify-content: center; width: 24px; height: 24px; border: none; border-radius: 6px; background: transparent; color: var(--muted); cursor: pointer; flex-shrink: 0; padding: 0; }
      .domain-clear-btn:hover { color: var(--text); }
      .domain-clear-btn.visible { display: inline-flex; }
      .domain-divider { width: 1px; height: 20px; background: var(--border); flex-shrink: 0; }
      .inline-color-wrap { position: relative; display: inline-flex; align-items: center; flex-shrink: 0; }
      .inline-color-btn { height: 28px; display: inline-flex; align-items: center; gap: 6px; padding: 0 8px; border-radius: 8px; border: 1px solid var(--border); background: var(--surface); color: var(--text); font-size: 11px; font-weight: 500; cursor: pointer; font-family: inherit; transition: border-color 0.15s, background 0.15s; }
      .inline-color-btn:hover { background: var(--surface-2); }
      .inline-color-btn.open { border-color: var(--accent); }
      .inline-color-swatch { width: 12px; height: 12px; border-radius: 999px; border: 1px solid var(--border); flex-shrink: 0; }
      .inline-color-label { font-variant-numeric: tabular-nums; color: var(--muted); }
      .popover-reset-btn { width: 100%; padding: 6px 10px; border-radius: 8px; border: 1px solid var(--border); background: var(--surface-2); color: var(--text); font-size: 11px; font-weight: 500; cursor: pointer; font-family: inherit; display: inline-flex; align-items: center; justify-content: center; gap: 6px; transition: filter 0.15s, border-color 0.15s; }
      .popover-reset-btn:hover { filter: brightness(1.06); }
      .popover-reset-btn.active { border-color: var(--accent); }
      .add-opts-collapse { display: grid; grid-template-rows: 0fr; opacity: 0; transition: grid-template-rows 0.28s cubic-bezier(0.16, 1, 0.3, 1), opacity 0.2s cubic-bezier(0.16, 1, 0.3, 1); }
      .add-opts-collapse.open { grid-template-rows: 1fr; opacity: 1; }
      .add-opts-clip { overflow: hidden; min-height: 0; }
      .add-opts-collapse.settled .add-opts-clip { overflow: visible; }
      .add-opts-drawer { margin-top: 14px; padding-top: 14px; border-top: 1px solid var(--border); font-size: 12px; color: var(--muted); transform: translate3d(0, -6px, 0); transition: transform 0.28s cubic-bezier(0.16, 1, 0.3, 1); }
      .add-opts-collapse.open .add-opts-drawer { transform: translate3d(0, 0, 0); }
      .add-opts-grid { display: grid; grid-template-columns: 1fr; gap: 12px 32px; }
      @media (min-width: 760px) {
        .add-opts-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      }
      .add-opt-cell { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-width: 0; }
      .add-opt-cell .latch-dd-trigger.latch-dd-default,
      .add-opt-cell .idle-seg,
      .add-opt-cell .pw-box { width: 212px; min-width: 212px; height: 34px; box-sizing: border-box; border-radius: 12px; flex-shrink: 0; }
      .add-opt-cell .latch-dd-trigger.latch-dd-default { padding: 0 12px; }
      .add-opt-cell .idle-seg { padding: 3px 4px; justify-content: space-between; }
      .add-opt-cell .pw-box { border: 1px solid var(--border); }
      .rule-entry { border-top: 1px solid var(--border); transition: background-color 0.15s ease; }
      .rule-entry:last-child { border-bottom-left-radius: 16px; border-bottom-right-radius: 16px; }
      .rule-row { display: flex; justify-content: space-between; align-items: center; padding: 14px 20px; font-size: 13px; gap: 12px; }
      .btn-icon-danger { display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; padding: 0; border-radius: 8px; border: 1px solid transparent; background: transparent; color: var(--muted); cursor: pointer; transition: color 0.15s, background 0.15s; flex-shrink: 0; }
      .btn-icon-danger:hover { color: #ef4444; background: rgba(239, 68, 68, 0.1); }
      .rule-entry:hover .rule-row { background: rgba(128, 128, 128, 0.05); }
      .rule-drawer-collapse { display: grid; grid-template-rows: 0fr; opacity: 0; transition: grid-template-rows 0.28s cubic-bezier(0.16, 1, 0.3, 1), opacity 0.2s cubic-bezier(0.16, 1, 0.3, 1); }
      .rule-drawer-collapse.open { grid-template-rows: 1fr; opacity: 1; }
      .rule-drawer-clip { overflow: hidden; min-height: 0; }
      .rule-drawer { padding: 0 20px 16px 20px; display: flex; flex-direction: column; gap: 12px; transform: translate3d(0, -6px, 0); transition: transform 0.28s cubic-bezier(0.16, 1, 0.3, 1); }
      .rule-drawer-collapse.open .rule-drawer { transform: translate3d(0, 0, 0); }
      .rule-drawer-inner { padding-top: 12px; border-top: 1px solid var(--border); display: flex; flex-direction: column; gap: 12px; }
      .cfg-stack { width: 100%; display: grid; grid-template-columns: 1fr; background: transparent; border: none; overflow: visible; }
      .cfg-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 11px 0; border-bottom: 1px solid var(--border); font-size: 12px; min-width: 0; }
      .cfg-row.cfg-row-col { flex-direction: column; align-items: stretch; justify-content: center; gap: 4px; }
      .cfg-row-line { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: nowrap; min-width: 0; width: 100%; }
      .cfg-row select, .cfg-row .latch-dd-trigger.latch-dd-default { padding: 0 12px; font-size: 12px; border-radius: 12px; min-width: 0; }
      .cfg-row .latch-dd-trigger.latch-dd-default,
      .cfg-row .site-color-pill,
      .cfg-row .idle-seg,
      .cfg-row .idle-seg-disabled { width: 212px; min-width: 212px; height: 34px; box-sizing: border-box; border-radius: 12px; flex-shrink: 0; }
      .cfg-row .site-color-pill { padding: 0 12px; justify-content: space-between; }
      .cfg-row .idle-seg { padding: 3px 4px; justify-content: space-between; }
      .cfg-row .idle-seg-disabled { padding: 0 12px; justify-content: center; }
      .cfg-row .cfg-ctrl.cfg-ctrl-custom .latch-dd-trigger.latch-dd-default { width: 148px; min-width: 148px; padding: 0 10px; }
      .cfg-row:first-child { padding-top: 2px; }
      .cfg-row:last-child { border-bottom: none; padding-bottom: 2px; }
      @media (min-width: 760px) {
        .cfg-stack { grid-template-columns: repeat(2, minmax(0, 1fr)); }
        .cfg-row { padding: 12px 0; border-bottom: 1px solid var(--border); }
        .cfg-row:nth-child(odd) { padding-right: 20px; border-right: 1px solid var(--border); }
        .cfg-row:nth-child(even) { padding-left: 20px; }
        .cfg-row:nth-child(1), .cfg-row:nth-child(2) { padding-top: 2px; }
        .cfg-row:nth-last-child(-n+2) { border-bottom: none; padding-bottom: 2px; }
      }
      .cfg-label { display: inline-flex; align-items: center; gap: 6px; color: var(--muted); font-weight: 500; min-width: 0; }
      .cfg-ctrl { display: flex; align-items: center; justify-content: flex-end; gap: 6px; flex-wrap: wrap; min-width: 0; }
      .edited-tag { display: inline-flex; align-items: center; padding: 2px 6px; border-radius: 6px; border: 1px solid rgba(16, 185, 129, 0.25); background: rgba(16, 185, 129, 0.1); color: #059669; font-size: 10px; font-weight: 600; line-height: 1.2; flex-shrink: 0; }
      html.dark .edited-tag { color: #34d399; background: rgba(16, 185, 129, 0.14); border-color: rgba(16, 185, 129, 0.28); }
      .exc-row { padding-top: 12px; border-top: 1px solid var(--border); display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; }
      .exc-chip { display: inline-flex; align-items: center; gap: 6px; padding: 3px 10px; border-radius: 999px; background: var(--surface-2); border: 1px solid var(--border); font-size: 11px; color: var(--text); }
      .exc-chip-del { background: none; border: none; color: var(--muted); cursor: pointer; padding: 0 2px; font-size: 13px; line-height: 1; display: inline-flex; align-items: center; }
      .exc-chip-del:hover { color: #ef4444; }
      .first-run-banner { display: none; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; border: 1px solid var(--border); border-radius: 16px; padding: 14px 20px; margin-bottom: 20px; background: var(--surface-88); backdrop-filter: blur(20px); -webkit-backdrop-filter: blur(20px); }
      html.dark .first-run-banner { background: var(--surface-86); }
      .first-run-banner.staged { border-color: rgba(16, 185, 129, 0.28); color: #059669; }
      html.dark .first-run-banner.staged { color: #34d399; }
      .first-run-btn { display: inline-flex; align-items: center; gap: 6px; padding: 8px 16px; border-radius: 999px; border: none; background: var(--accent); color: var(--accent-text); font-size: 12px; font-weight: 600; cursor: pointer; font-family: inherit; transition: filter 0.15s, transform 0.12s; white-space: nowrap; }
      .first-run-btn:hover { filter: brightness(1.08); }
      .first-run-btn:active { transform: scale(0.98); }
      .site-dot { width: 12px; height: 12px; border-radius: 999px; flex-shrink: 0; }
      .bottom-bar { position: fixed; bottom: 20px; left: 50%; transform: translateX(-50%); z-index: 40; max-width: calc(100vw - 24px); display: flex; align-items: center; justify-content: center; gap: 10px; flex-wrap: wrap; }
      @media (min-width: 780px) { .bottom-bar { flex-wrap: nowrap; } }
      .dock { position: relative; max-width: 100%; display: flex; align-items: center; gap: 2px; padding: 6px; border-radius: 999px; border: 1px solid var(--border); background: var(--surface-88); backdrop-filter: blur(22px); -webkit-backdrop-filter: blur(22px); box-shadow: 0 18px 48px rgba(0,0,0,0.28); }
      .save-dock { position: relative; flex-shrink: 0; display: flex; align-items: center; gap: 4px; padding: 6px; border-radius: 999px; border: 1px solid var(--border); background: var(--surface-88); backdrop-filter: blur(22px); -webkit-backdrop-filter: blur(22px); box-shadow: 0 18px 48px rgba(0,0,0,0.28); }
      html.dark .dock, html.dark .save-dock { background: var(--surface-88); }
      .save-btn-group { display: inline-flex; align-items: center; border-radius: 999px; }
      .save-btn-group.dirty { background: var(--accent); color: var(--accent-text); box-shadow: 0 2px 8px rgba(0, 0, 0, 0.22); }
      .save-dock-btn { display: inline-flex; align-items: center; gap: 6px; padding: 8px 20px; border-radius: 999px; border: 1px solid transparent; background: transparent; color: var(--muted); font-size: 12px; font-weight: 600; cursor: default; opacity: 0.6; font-family: inherit; white-space: nowrap; transition: filter 0.15s, transform 0.12s, opacity 0.2s, background 0.2s, border-color 0.2s, color 0.2s; }
      .save-dock-btn.dirty { background: transparent; color: inherit; opacity: 1; cursor: pointer; padding: 8px 12px 8px 16px; border-top-right-radius: 0; border-bottom-right-radius: 0; }
      .save-dock-btn.dirty:hover { filter: brightness(1.08); }
      .save-dock-btn.dirty:active { transform: scale(0.98); }
      .save-dock-btn.saved { background: rgba(16, 185, 129, 0.14); border-color: rgba(16, 185, 129, 0.35); color: #10b981; opacity: 1; cursor: default; }
      .save-group-sep { display: none; width: 1px; height: 16px; background: currentColor; opacity: 0.25; flex-shrink: 0; }
      .save-group-sep.visible { display: inline-block; }
      .save-drop-btn { display: none; align-items: center; justify-content: center; padding: 8px 12px 8px 8px; border-radius: 0 999px 999px 0; border: none; background: transparent; color: inherit; cursor: pointer; transition: filter 0.15s; }
      .save-drop-btn.visible { display: inline-flex; }
      .save-drop-btn:hover { filter: brightness(1.08); }
      .save-drop-btn svg { transition: transform 0.15s ease; }
      .save-drop-btn[aria-expanded="true"] svg { transform: rotate(180deg); }
      .save-menu { position: absolute; right: 0; bottom: calc(100% + 12px); z-index: 55; width: 320px; max-width: calc(100vw - 24px); border-radius: 16px; border: 1px solid var(--border); background: var(--surface-96); backdrop-filter: blur(24px); -webkit-backdrop-filter: blur(24px); box-shadow: 0 24px 60px rgba(0, 0, 0, 0.42); overflow: hidden; opacity: 0; transform: translateY(6px) scale(0.97); pointer-events: none; transition: opacity 0.18s ease, transform 0.18s cubic-bezier(0.16, 1, 0.3, 1); }
      html.dark .save-menu { background: var(--surface-96); }
      .save-menu.open { opacity: 1; transform: translateY(0) scale(1); pointer-events: auto; }
      .save-menu-hdr { padding: 10px 16px; border-bottom: 1px solid var(--border); display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 12px; font-weight: 600; color: var(--text); }
      .save-menu-list { max-height: 256px; overflow-y: auto; }
      .save-menu-item { padding: 10px 16px; border-top: 1px solid var(--border); display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
      .save-menu-item:first-child { border-top: none; }
      .save-menu-lbl { font-size: 12px; font-weight: 500; color: var(--text); }
      .save-menu-det { font-size: 11px; color: var(--muted); margin-top: 2px; }
      .save-menu-sec { padding: 2px 6px; border-radius: 6px; background: var(--surface-2); color: var(--muted); font-size: 10px; font-weight: 500; flex-shrink: 0; }
      .discard-dock-btn { display: none; align-items: center; padding: 8px 14px; border-radius: 999px; border: none; background: transparent; color: var(--muted); font-size: 12px; font-weight: 500; cursor: pointer; font-family: inherit; white-space: nowrap; transition: background 0.15s, color 0.15s; }
      .discard-dock-btn.visible { display: inline-flex; }
      .discard-dock-btn:hover { background: var(--surface-2); color: var(--text); }
      .dock-sep { width: 1px; height: 20px; background: var(--border); margin: 0 4px; flex-shrink: 0; }
      .dock-active-bg { position: absolute; top: 6px; left: 0; bottom: 6px; border-radius: 999px; background: var(--accent); box-shadow: 0 2px 8px rgba(0, 0, 0, 0.22); transition: transform 0.32s cubic-bezier(0.16, 1, 0.3, 1), width 0.32s cubic-bezier(0.16, 1, 0.3, 1), opacity 0.2s ease; pointer-events: none; z-index: 0; }
      .dock-btn { position: relative; z-index: 1; display: inline-flex; align-items: center; gap: 6px; padding: 8px 14px; border-radius: 999px; border: none; background: transparent; color: var(--muted); font-size: 12px; font-weight: 500; cursor: pointer; font-family: inherit; white-space: nowrap; transition: color 0.2s ease; }
      .dock-btn:hover { color: var(--text); }
      .dock-btn.active { color: var(--accent-text); font-weight: 600; }
      .dock-lock-btn { display: inline-flex; align-items: center; justify-content: center; width: 32px; height: 32px; padding: 0; border-radius: 999px; border: none; background: transparent; color: var(--muted); cursor: pointer; transition: background 0.15s, color 0.15s; flex-shrink: 0; }
      .dock-lock-btn:hover { background: var(--surface-2); color: var(--text); }
      .swatch { width: 28px; height: 28px; border-radius: 999px; border: none; cursor: pointer; padding: 0; transition: transform 0.15s, box-shadow 0.15s; }
      .swatch:hover { transform: scale(1.06); }
      .swatch.active { transform: scale(1.1); box-shadow: 0 0 0 2px var(--surface), 0 0 0 4px var(--text); }
      .pipette-btn { width: 28px; height: 28px; border-radius: 999px; border: 1px solid var(--border); background: var(--surface-2); color: var(--muted); cursor: pointer; display: inline-flex; align-items: center; justify-content: center; transition: transform 0.15s, border-color 0.15s; }
      .pipette-btn:hover { transform: scale(1.06); color: var(--text); }
      .pipette-btn.open { border-color: var(--text); color: var(--text); }
      .color-popover { position: absolute; right: 0; top: 100%; margin-top: 10px; z-index: 55; width: 240px; border-radius: 16px; border: 1px solid var(--border); background: var(--surface); padding: 14px; box-shadow: 0 24px 60px rgba(0,0,0,0.42); display: flex; flex-direction: column; gap: 12px; opacity: 0; transform: translateY(-6px) scale(0.97); pointer-events: none; transition: opacity 0.18s ease, transform 0.18s cubic-bezier(0.16, 1, 0.3, 1); }
      .color-popover.align-left { right: auto; left: 0; }
      .color-popover.portal-pop { position: fixed; right: auto; left: 0; top: 0; margin-top: 0; z-index: 9999; }
      .color-popover.open { opacity: 1; transform: translateY(0) scale(1); pointer-events: auto; }
      .sv-pad { position: relative; width: 100%; height: 128px; border-radius: 12px; overflow: hidden; cursor: crosshair; user-select: none; touch-action: none; border: 1px solid var(--border); }
      .sv-knob { position: absolute; width: 14px; height: 14px; transform: translate(-50%, -50%); border-radius: 999px; border: 2px solid #ffffff; box-shadow: 0 0 0 1px rgba(0,0,0,0.45); pointer-events: none; }
      .hue-range { width: 100%; height: 10px; border-radius: 999px; appearance: none; -webkit-appearance: none; cursor: pointer; outline: none; background: linear-gradient(to right, #FF0000 0%, #FFFF00 17%, #00FF00 33%, #00FFFF 50%, #0000FF 67%, #FF00FF 83%, #FF0000 100%); }
      .hue-range::-webkit-slider-thumb { appearance: none; -webkit-appearance: none; width: 14px; height: 14px; border-radius: 999px; background: #ffffff; border: 2px solid #18191c; box-shadow: 0 1px 3px rgba(0,0,0,0.35); cursor: pointer; }
      .pat-trigger { display: inline-flex; align-items: center; justify-content: space-between; gap: 10px; min-width: 216px; padding: 6px 16px 6px 12px; border-radius: 12px; border: 1px solid var(--border); background: var(--surface-2); color: var(--text); font-size: 12px; font-weight: 500; cursor: pointer; font-family: inherit; }
      .pat-menu { position: absolute; right: 0; top: 100%; margin-top: 8px; z-index: 55; width: 100%; border-radius: 16px; border: 1px solid var(--border); background: var(--surface); padding: 6px; box-shadow: 0 24px 60px rgba(0,0,0,0.42); display: flex; flex-direction: column; gap: 2px; opacity: 0; transform: translateY(-6px) scale(0.97); pointer-events: none; transition: opacity 0.18s ease, transform 0.18s cubic-bezier(0.16, 1, 0.3, 1); }
      .pat-menu.open { opacity: 1; transform: translateY(0) scale(1); pointer-events: auto; }
      .pat-opt { width: 100%; display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 8px 10px; border-radius: 12px; border: none; background: transparent; color: var(--muted); font-size: 12px; font-weight: 500; cursor: pointer; font-family: inherit; text-align: left; }
      .pat-opt:hover { background: var(--surface-2); color: var(--text); }
      .pat-opt.selected { background: var(--surface-2); color: var(--text); }
      .pat-swatch { width: 24px; height: 20px; border-radius: 6px; border: 1px solid var(--border); background-color: var(--bg); flex-shrink: 0; }
      .layout-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; margin-top: 12px; }
      @media (max-width: 680px) { .layout-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
      .layout-card { width: 100%; padding: 10px; border-radius: 12px; border: 1px solid var(--border); background: transparent; color: var(--muted); font-size: 12px; font-weight: 500; cursor: pointer; text-align: center; display: flex; flex-direction: column; align-items: center; gap: 8px; transition: border-color 0.15s, background 0.15s, color 0.15s; font-family: inherit; }
      .layout-card:hover { background: var(--surface-2); color: var(--text); }
      .layout-card.active { border-color: var(--accent); background: var(--surface-2); color: var(--text); box-shadow: 0 1px 3px rgba(0,0,0,0.14); }
      .wire-frame { width: 100%; aspect-ratio: 16 / 9; border-radius: 8px; border: 1px solid var(--border); background: var(--bg); overflow: hidden; position: relative; }
      .guard-notice { padding: 12px 20px; background: var(--surface-2); font-size: 12px; color: var(--muted); border-top-left-radius: 16px; border-top-right-radius: 16px; }
      .section { display: none; }
      .section.active { display: block; animation: section-enter 0.24s cubic-bezier(0.16, 1, 0.3, 1) both; }
      .auth-pending { opacity: 0 !important; pointer-events: none !important; }
      .onboarding-wrap { display: none; position: relative; z-index: 20; min-height: 100vh; align-items: center; justify-content: center; padding: 32px 20px; }
      body.needs-setup { padding-bottom: 0; }
      body.needs-setup .onboarding-wrap { display: flex; }
      body.needs-setup .container, body.needs-setup .bottom-bar { display: none !important; }
      @keyframes onboarding-enter {
        from { opacity: 0; transform: translateY(14px) scale(0.982); }
        to { opacity: 1; transform: translateY(0) scale(1); }
      }
      .onboarding-card { width: 100%; max-width: 520px; border: 1px solid var(--border); background: var(--surface-92); backdrop-filter: blur(22px); -webkit-backdrop-filter: blur(22px); border-radius: 20px; padding: 28px; box-shadow: 0 24px 64px rgba(0, 0, 0, 0.22); display: flex; flex-direction: column; gap: 20px; animation: onboarding-enter 0.45s cubic-bezier(0.16, 1, 0.3, 1) both; }
      html.dark .onboarding-card { background: var(--surface-90); }
      @keyframes splash-spin {
        from { transform: rotate(0deg); }
        to { transform: rotate(360deg); }
      }
      @keyframes splash-progress {
        from { transform: scaleX(0.06); }
        to { transform: scaleX(1); }
      }
      .install-splash { display: none; position: fixed; inset: 0; z-index: 60; align-items: center; justify-content: center; padding: 24px; opacity: 1; transform: scale(1); transition: opacity 0.34s cubic-bezier(0.16, 1, 0.3, 1), transform 0.34s cubic-bezier(0.16, 1, 0.3, 1); }
      body.welcome-loading { padding-bottom: 0; }
      body.welcome-loading .install-splash { display: flex; }
      body.welcome-loading.welcome-exiting .install-splash { opacity: 0; transform: scale(0.985); pointer-events: none; }
      body.welcome-loading .onboarding-wrap, body.welcome-loading .container, body.welcome-loading .bottom-bar { display: none !important; }
      .splash-card { width: 100%; max-width: 340px; border: 1px solid var(--border); background: var(--surface-90); backdrop-filter: blur(24px); -webkit-backdrop-filter: blur(24px); border-radius: 22px; padding: 34px 28px 30px; box-shadow: 0 24px 64px rgba(0, 0, 0, 0.2); display: flex; flex-direction: column; align-items: center; text-align: center; gap: 16px; animation: section-enter 0.32s cubic-bezier(0.16, 1, 0.3, 1) both; }
      html.dark .splash-card { background: var(--surface-90); }
      .splash-emblem { position: relative; width: 74px; height: 74px; display: flex; align-items: center; justify-content: center; }
      .splash-ring { position: absolute; inset: 0; width: 74px; height: 74px; animation: splash-spin 1.15s linear infinite; }
      .splash-title { margin: 0; font-size: 17px; font-weight: 600; letter-spacing: -0.02em; color: var(--text); }
      .splash-sub { margin: 4px 0 0; font-size: 12px; color: var(--muted); }
      .splash-bar-track { width: 100%; height: 4px; border-radius: 999px; background: var(--surface-2); overflow: hidden; margin-top: 4px; }
      .splash-bar-fill { width: 100%; height: 100%; border-radius: 999px; background: var(--accent); transform-origin: left center; animation: splash-progress 1.85s cubic-bezier(0.22, 1, 0.36, 1) forwards; }
      .ob-section-lbl { font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.06em; color: var(--muted); display: flex; align-items: center; gap: 6px; margin-bottom: 8px; }
      @media (prefers-reduced-motion: reduce) {
        .section.active, .rule-drawer-collapse, .rule-drawer, .add-opts-collapse, .add-opts-drawer, .dock-active-bg, .color-popover, .pat-menu, .onboarding-card, .splash-card, .splash-ring, .splash-bar-fill {
          animation: none !important;
          transition: none !important;
        }
        .splash-bar-fill { transform: scaleX(1); }
      }
      .status-text { font-size: 12px; min-height: 16px; }
      #ruleFormErr { font-size: 12px; color: #ef4444; margin-top: 10px; }
      #ruleFormErr:empty { display: none; }
      .search-box { position: relative; flex: 1; min-width: 180px; max-width: 280px; }
      .search-box .search-ico { position: absolute; left: 10px; top: 50%; transform: translateY(-50%); color: var(--muted); pointer-events: none; }
      .search-box input { width: 100%; padding: 7px 28px 7px 32px; font-size: 12px; }
      .search-clear-btn { display: none; align-items: center; justify-content: center; position: absolute; right: 6px; top: 50%; transform: translateY(-50%); width: 20px; height: 20px; padding: 0; border: none; border-radius: 6px; background: transparent; color: var(--muted); cursor: pointer; }
      .search-clear-btn:hover { color: var(--text); }
      .search-clear-btn.visible { display: inline-flex; }
      .filter-wrap { position: relative; flex-shrink: 0; }
      .filter-trigger { display: inline-flex; align-items: center; gap: 7px; min-width: 196px; padding: 6px 12px; border-radius: 12px; border: 1px solid var(--border); background: var(--surface-2); color: var(--text); font-size: 12px; font-weight: 500; cursor: pointer; font-family: inherit; white-space: nowrap; transition: border-color 0.15s, background 0.15s, box-shadow 0.15s; }
      .filter-trigger:hover { filter: brightness(1.04); }
      .filter-trigger.filtered { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 12%, transparent); box-shadow: 0 0 0 1px color-mix(in srgb, var(--accent) 22%, transparent); font-weight: 600; }
      .filter-trigger .filter-ico { color: var(--muted); display: inline-flex; }
      .filter-trigger.filtered .filter-ico { color: var(--accent); }
      .filter-trigger .filter-chev { margin-left: auto; color: var(--muted); display: inline-flex; transition: transform 0.15s ease; }
      .filter-trigger[aria-expanded="true"] .filter-chev { transform: rotate(180deg); }
      .filter-count-pill { display: inline-flex; align-items: center; justify-content: center; min-width: 18px; height: 18px; padding: 0 5px; border-radius: 6px; background: var(--surface); border: 1px solid var(--border); font-size: 10px; font-weight: 600; font-variant-numeric: tabular-nums; color: var(--muted); }
      .filter-menu { position: absolute; right: 0; top: calc(100% + 8px); z-index: 55; width: 100%; border-radius: 16px; border: 1px solid var(--border); background: var(--surface-96); backdrop-filter: blur(24px); -webkit-backdrop-filter: blur(24px); padding: 6px; box-shadow: 0 20px 50px rgba(0, 0, 0, 0.34); display: flex; flex-direction: column; gap: 2px; opacity: 0; transform: translateY(-6px) scale(0.97); pointer-events: none; transition: opacity 0.16s ease, transform 0.16s cubic-bezier(0.16, 1, 0.3, 1); }
      html.dark .filter-menu { background: var(--surface-96); }
      .filter-menu.open { opacity: 1; transform: translateY(0) scale(1); pointer-events: auto; }
      .filter-opt { width: 100%; display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 8px 10px; border-radius: 12px; border: none; background: transparent; color: var(--muted); font-size: 12px; font-weight: 500; cursor: pointer; font-family: inherit; text-align: left; transition: background 0.12s, color 0.12s; }
      .filter-opt:hover { background: var(--surface-2); color: var(--text); }
      .filter-opt.selected { background: var(--surface-2); color: var(--text); font-weight: 600; }
      .filter-opt-left { display: inline-flex; align-items: center; gap: 8px; min-width: 0; }
      .filter-dot { width: 6px; height: 6px; border-radius: 999px; flex-shrink: 0; }
      .filter-opt-right { display: inline-flex; align-items: center; gap: 8px; flex-shrink: 0; }
      .filter-opt-count { font-size: 11px; font-variant-numeric: tabular-nums; color: var(--muted); }
      .filter-opt-chk { display: none; color: var(--accent); }
      .filter-opt.selected .filter-opt-chk { display: inline-flex; }
      .filter-sep { height: 1px; background: var(--border); margin: 4px 2px; }
      .accordion-btn { width: 100%; display: flex; align-items: center; justify-content: space-between; padding: 16px 20px; background: transparent; border: none; color: var(--text); font-size: 14px; font-weight: 500; cursor: pointer; font-family: inherit; border-radius: 16px; }
      .accordion-btn:hover { background: var(--surface-2); }
      .site-chip { display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px; border-radius: 999px; border: 1px solid var(--border); background: transparent; color: var(--text); font-size: 11px; font-weight: 500; cursor: pointer; font-family: inherit; transition: background 0.15s; }
      .site-chip:hover { background: var(--surface-2); }
      .site-chip.active { background: var(--accent); color: var(--accent-text); border-color: var(--accent); }
      .preview-stage { width: 100%; max-width: 720px; margin: 16px auto 0; aspect-ratio: 16 / 9; border-radius: 12px; border: 1px solid var(--border); overflow: hidden; position: relative; background: var(--bg); }
      .preview-scaler { position: absolute; top: 0; left: 0; width: 1280px; height: 720px; transform-origin: top left; }
      .how-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; margin-bottom: 24px; }
      @media (max-width: 720px) { .how-grid { grid-template-columns: 1fr; } }
      .how-card { border: 1px solid var(--border); background: var(--surface-88); backdrop-filter: blur(20px); -webkit-backdrop-filter: blur(20px); border-radius: 16px; padding: 24px; display: flex; flex-direction: column; gap: 12px; }
      .slider-ctrl { width: 172px; }
      .num-pill { display: inline-flex; align-items: center; width: 72px; padding: 6px 10px; border-radius: 12px; border: 1px solid transparent; background: var(--surface-2); transition: border-color 0.15s ease; }
      .num-pill:focus-within { border-color: var(--accent); }
      .num-pill input { width: 100%; border: none !important; background: transparent !important; padding: 0 !important; font-size: 12px; font-weight: 500; font-variant-numeric: tabular-nums; text-align: right; color: var(--text); outline: none; font-family: inherit; }
      .num-pill span { font-size: 12px; color: var(--muted); margin-left: 2px; user-select: none; }
      .idle-seg { display: inline-flex; align-items: center; gap: 4px; padding: 4px; border-radius: 12px; border: 1px solid var(--border); background: var(--surface-2); }
      .idle-seg-disabled { display: inline-flex; align-items: center; padding: 6px 12px; border-radius: 12px; border: 1px solid var(--border); background: var(--surface-2); font-size: 12px; font-weight: 500; color: var(--muted); opacity: 0.75; cursor: not-allowed; }
      .idle-seg-btn { padding: 4px 10px; border-radius: 8px; border: none; background: transparent; color: var(--muted); font-size: 12px; font-weight: 500; cursor: pointer; font-family: inherit; white-space: nowrap; transition: background 0.15s, color 0.15s, box-shadow 0.15s; }
      .idle-seg-btn:hover { color: var(--text); }
      .idle-seg-btn.active { background: var(--surface); color: var(--text); box-shadow: 0 1px 2px rgba(0, 0, 0, 0.12); }
      .idle-seg-num { display: inline-flex; align-items: center; padding: 2px 6px; border-radius: 8px; color: var(--muted); cursor: text; transition: background 0.15s, color 0.15s, box-shadow 0.15s; }
      .idle-seg-num:hover { color: var(--text); }
      .idle-seg-num.active { background: var(--surface); color: var(--text); box-shadow: 0 1px 2px rgba(0, 0, 0, 0.12); }
      .idle-seg-inp { width: 32px !important; border: none !important; border-radius: 0 !important; background: transparent !important; padding: 0 !important; text-align: center; font-size: 12px; font-weight: 500; font-variant-numeric: tabular-nums; color: inherit !important; outline: none; font-family: inherit; }
      .idle-seg-unit { font-size: 11px; opacity: 0.75; padding-right: 4px; user-select: none; }
      .idle-seg-steps { display: flex; flex-direction: column; flex-shrink: 0; }
      .idle-seg-step { display: flex; align-items: center; justify-content: center; width: 14px; height: 10px; padding: 0; border: none; background: transparent; color: inherit; opacity: 0.7; cursor: pointer; transition: opacity 0.12s; }
      .idle-seg-step:hover { opacity: 1; }
      .update-modal-backdrop { position: fixed; inset: 0; z-index: 95; display: none; align-items: center; justify-content: center; padding: 20px; background: rgba(0, 0, 0, 0.52); backdrop-filter: blur(10px); -webkit-backdrop-filter: blur(10px); }
      .update-modal-backdrop.open { display: flex; animation: section-enter 0.2s cubic-bezier(0.16, 1, 0.3, 1) both; }
      .update-modal-card { width: 100%; max-width: 440px; border-radius: 20px; border: 1px solid var(--border); background: var(--surface); box-shadow: 0 24px 60px rgba(0, 0, 0, 0.38); padding: 22px; display: flex; flex-direction: column; gap: 14px; }
      .update-modal-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
      .update-modal-brand { display: flex; align-items: center; gap: 11px; min-width: 0; }
      .update-modal-icon { width: 34px; height: 34px; border-radius: 10px; background: color-mix(in srgb, var(--accent) 16%, transparent); color: var(--accent); display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; }
      .update-modal-title { font-size: 16px; font-weight: 700; letter-spacing: -0.02em; color: var(--text); line-height: 1.25; }
      .update-modal-sub { font-size: 12px; color: var(--muted); margin-top: 2px; }
      .update-modal-close { width: 28px; height: 28px; border-radius: 9px; border: none; background: transparent; color: var(--muted); cursor: pointer; display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; }
      .update-modal-close:hover { background: var(--surface-2); color: var(--text); }
      .update-modal-list { margin: 0; padding: 14px 16px; border-radius: 14px; background: var(--surface-2); list-style: none; display: flex; flex-direction: column; gap: 9px; font-size: 12.5px; line-height: 1.5; color: var(--muted); max-height: 260px; overflow-y: auto; }
      .update-modal-list li { display: flex; align-items: flex-start; gap: 9px; }
      .update-modal-dot { width: 6px; height: 6px; border-radius: 999px; background: var(--accent); margin-top: 7px; flex-shrink: 0; }
    </style>
  </head>
  <body>
    <div id="ambientBackdrop" class="ambient-backdrop" aria-hidden="true">
      <div id="ambGlowA" class="amb-glow-a"></div>
      <div id="ambGlowB" class="amb-glow-b"></div>
      <div id="ambPattern" class="bg-pattern"></div>
    </div>

    <div id="installSplash" class="install-splash" aria-live="polite" aria-busy="true">
      <div class="splash-card">
        <div class="splash-emblem">
          <svg class="splash-ring" viewBox="0 0 74 74" fill="none" aria-hidden="true">
            <circle cx="37" cy="37" r="33" stroke="var(--border)" stroke-width="2.5" />
            <circle cx="37" cy="37" r="33" stroke="var(--accent)" stroke-width="2.5" stroke-linecap="round" stroke-dasharray="62 150" />
          </svg>
          <div style="transform:scale(1.15);">${EXTENSION_SVG_LOGO}</div>
        </div>
        <div>
          <h1 class="splash-title">Preparing Latch</h1>
          <p class="splash-sub">Initializing your local security vault…</p>
        </div>
        <div class="splash-bar-track" aria-hidden="true">
          <div class="splash-bar-fill"></div>
        </div>
      </div>
    </div>

    <div id="onboardingOverlay" class="onboarding-wrap auth-pending">
      <form id="onboardingForm" class="onboarding-card">
        <div style="display:flex;align-items:flex-start;gap:14px;">
          <div style="transform:scale(1.3);transform-origin:top left;flex-shrink:0;margin-right:6px;margin-top:2px;">${EXTENSION_SVG_LOGO}</div>
          <div style="min-width:0;">
            <h1 style="font-size:18px;margin:0 0 4px;">Complete First-Time Setup</h1>
            <p style="margin:0;font-size:12px;line-height:1.55;color:var(--muted);">Create your Master Password and 2 Recovery Questions to activate Latch. All rules start turned off until you enable them.</p>
          </div>
        </div>

        <div>
          <div class="ob-section-lbl">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="color:var(--accent);"><path d="M2.586 17.414A2 2 0 0 0 2 18.828V21a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h1a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h.172a2 2 0 0 0 1.414-.586l.814-.814a6.5 6.5 0 1 0-4-4z"/><circle cx="16.5" cy="7.5" r=".5" fill="currentColor"/></svg>
            <span>Master Password</span>
          </div>
          <div style="display:flex;flex-direction:column;gap:8px;">
            <div class="pw-box">
              <input id="obMasterNew" type="password" placeholder="Create Master Password (4+ characters)" />
              <button type="button" class="pw-eye" data-eye="obMasterNew" aria-label="Show password">${EYE_OPEN_SVG}</button>
            </div>
            <div class="pw-box">
              <input id="obMasterConf" type="password" placeholder="Confirm Master Password" />
              <button type="button" class="pw-eye" data-eye="obMasterConf" aria-label="Show password">${EYE_OPEN_SVG}</button>
            </div>
          </div>
        </div>

        <div>
          <div class="ob-section-lbl"><span>Recovery Questions</span></div>
          <div style="display:flex;flex-direction:column;gap:10px;">
            <div class="rec-pair">
              <select id="obSq1Select" aria-label="Recovery Question 1"></select>
              <input id="obSq1Answer" type="text" placeholder="Answer 1 (2+ characters)" />
            </div>
            <div class="rec-pair">
              <select id="obSq2Select" aria-label="Recovery Question 2"></select>
              <input id="obSq2Answer" type="text" placeholder="Answer 2 (2+ characters)" />
            </div>
          </div>
        </div>

        <p id="obErr" style="display:none;margin:0;font-size:12px;font-weight:500;color:#ef4444;"></p>

        <div style="display:flex;flex-direction:column;gap:10px;">
          <button id="obSubmitBtn" class="btn-primary" type="submit" style="width:100%;padding:12px 20px;font-size:13px;">
            <span>Complete Setup &amp; Continue</span>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg>
          </button>
          <input type="file" id="obImportBackupInput" accept=".json,application/json" style="display:none;" aria-label="Restore Latch backup JSON file" />
          <button id="obImportBackupBtn" type="button" style="background:none;border:none;color:var(--muted);font-size:12px;font-weight:500;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:6px;padding:4px 8px;font-family:inherit;">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" x2="12" y1="3" y2="15"/></svg>
            <span>Restore from backup (.json)</span>
          </button>
        </div>
      </form>
    </div>

    <main class="container auth-pending">
      <!-- Section 1: Rules & Passwords -->
      <div id="sec-rules" class="section active">
        <div id="firstRunBanner" class="first-run-banner">
          <div style="display:flex;align-items:center;gap:10px;min-width:0;">
            <span style="width:28px;height:28px;border-radius:999px;background:var(--surface-2);color:var(--accent);display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M2.586 17.414A2 2 0 0 0 2 18.828V21a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h1a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h.172a2 2 0 0 0 1.414-.586l.814-.814a6.5 6.5 0 1 0-4-4z"/><circle cx="16.5" cy="7.5" r=".5" fill="currentColor"/></svg>
            </span>
            <span id="firstRunMsg" style="font-size:13px;font-weight:500;">Set a Master Password to activate locking.</span>
          </div>
          <button id="firstRunActionBtn" class="first-run-btn" type="button">
            <span>Set Master Password</span>
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg>
          </button>
        </div>

        <div class="panel-divide">
          <div class="setting-row" style="padding:14px 20px;">
            <h2>Access Guards</h2>
            <span style="font-size:11px;color:var(--muted);">Synced with Security</span>
          </div>
          <div id="guardsList"></div>
        </div>

        <div class="panel">
          <div class="row" style="align-items:center;gap:10px;">
            <div class="domain-bar">
              <span class="domain-globe" aria-hidden="true">${GLOBE_SVG}</span>
              <input id="newPattern" type="text" placeholder="Domain or URL (e.g. netflix.com)" aria-label="Domain or URL pattern" />
              <button id="clearPatternBtn" class="domain-clear-btn" type="button" aria-label="Clear domain input">${CLEAR_X_SVG}</button>
              <span class="domain-divider" aria-hidden="true"></span>
              <div id="newRuleColorWrap" class="inline-color-wrap"></div>
            </div>
            <button id="toggleAddOptsBtn" class="btn-ghost" style="height:44px;border-radius:12px;padding:0 14px;flex-shrink:0;" type="button" aria-expanded="false">
              ${SLIDERS_SVG}
              <span>Options</span>
            </button>
            <button id="addRuleBtn" class="btn-primary" style="height:44px;border-radius:12px;padding:0 24px;font-size:13px;flex-shrink:0;" type="button">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M5 12h14"/><path d="M12 5v14"/></svg>
              <span>Add</span>
            </button>
          </div>
          <div id="addRuleOpts" class="add-opts-collapse">
            <div class="add-opts-clip">
              <div class="add-opts-drawer">
                <div class="add-opts-grid">
              <div class="add-opt-cell">
                <span>Unlock with</span>
                <div class="hover-tip">
                  <select id="newRuleAuth">
                    <option value="master">Master Password</option>
                    <option value="custom-pin">Custom Password</option>
                  </select>
                  <div class="tip-box">Unlock with your Master Password or assign a separate custom password just for this rule.</div>
                </div>
              </div>
              <div id="newPinCol" style="display:none;flex-direction:column;gap:4px;min-width:0;">
                <div class="add-opt-cell">
                  <span>Site password</span>
                  <div id="newPinWrap" class="pw-box">
                    <input id="newPin" type="password" placeholder="4+ characters" style="padding:5px 4px 5px 12px;font-size:12px;" />
                    <button type="button" class="pw-eye" data-eye="newPin" style="padding:5px 10px;" aria-label="Show password">${EYE_OPEN_SVG}</button>
                  </div>
                </div>
                <span id="newPinHint" style="display:none;font-size:11px;color:#d97706;font-weight:500;text-align:right;"></span>
              </div>
              <div class="add-opt-cell">
                <span>Auto-lock</span>
                <div class="hover-tip">
                  <div id="newRuleIdleControl"></div>
                  <div class="tip-box">Auto-lock after inactivity: use your Security setting or pick a timeout for this rule.</div>
                </div>
              </div>
              <div class="add-opt-cell">
                <span>Hide title &amp; domain</span>
                <div class="hover-tip">
                  <select id="newRuleCloak">
                    <option value="default">Off (Global)</option>
                    <option value="show">Off</option>
                    <option value="hide">Hidden</option>
                  </select>
                  <div class="tip-box tip-right">Hides this site's browser tab title behind "Locked Tab" and shows "Protected Tab" on lock screens and in the popup.</div>
                </div>
              </div>
              <div class="add-opt-cell">
                <span>Auto-lock on tab switch</span>
                <div class="hover-tip">
                  <select id="newRuleTabSwitch">
                    <option value="default">Off (Global)</option>
                    <option value="on">On</option>
                    <option value="off">Off</option>
                  </select>
                  <div class="tip-box tip-right">Immediately locks this site whenever you switch away to another tab, or follows your global Security default.</div>
                </div>
              </div>
              <div class="add-opt-cell">
                <span>Pause tab &amp; audio</span>
                <div class="hover-tip">
                  <select id="newRuleMutePause">
                    <option value="default">Off (Global)</option>
                    <option value="on">On</option>
                    <option value="off">Off</option>
                  </select>
                  <div class="tip-box tip-right">Halts active page scripts, timers, background requests, and tab audio whenever this site locks, or follows your global Security default.</div>
                </div>
              </div>
                </div>
              </div>
            </div>
          </div>
          <div id="ruleFormErr"></div>
        </div>

        <div class="panel-divide">
          <div class="between" style="padding:14px 20px;">
            <div class="search-box">
              <svg class="search-ico" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>
              <input id="rulesSearch" type="text" placeholder="Search rules..." />
              <button id="clearRulesSearchBtn" class="search-clear-btn" type="button" aria-label="Clear search">${CLEAR_X_SVG}</button>
            </div>
            <div id="ruleFilterWrap" class="filter-wrap">
              <button id="ruleFilterTrigger" class="filter-trigger" type="button" aria-haspopup="listbox" aria-expanded="false">
                <span class="filter-ico" aria-hidden="true">${LIST_FILTER_SVG}</span>
                <span style="color:var(--muted);font-weight:400;">Filter:</span>
                <span id="ruleFilterLabel">All</span>
                <span id="ruleFilterCount" class="filter-count-pill">0</span>
                <span class="filter-chev" aria-hidden="true">${CHEV_DOWN_SVG}</span>
              </button>
              <div id="ruleFilterMenu" class="filter-menu" role="listbox" aria-label="Filter rules">
                <button type="button" class="filter-opt selected" data-filter="all" role="option" aria-selected="true">
                  <span class="filter-opt-left"><span>All</span></span>
                  <span class="filter-opt-right"><span class="filter-opt-count" data-filter-count="all">0</span><span class="filter-opt-chk" aria-hidden="true"></span></span>
                </button>
                <button type="button" class="filter-opt" data-filter="active" role="option" aria-selected="false">
                  <span class="filter-opt-left"><span class="filter-dot" style="background:#10b981;"></span><span>Active</span></span>
                  <span class="filter-opt-right"><span class="filter-opt-count" data-filter-count="active">0</span><span class="filter-opt-chk" aria-hidden="true"></span></span>
                </button>
                <button type="button" class="filter-opt" data-filter="inactive" role="option" aria-selected="false">
                  <span class="filter-opt-left"><span class="filter-dot" style="background:var(--muted);"></span><span>Inactive</span></span>
                  <span class="filter-opt-right"><span class="filter-opt-count" data-filter-count="inactive">0</span><span class="filter-opt-chk" aria-hidden="true"></span></span>
                </button>
                <div class="filter-sep" aria-hidden="true"></div>
                <button type="button" class="filter-opt" data-filter="master" role="option" aria-selected="false">
                  <span class="filter-opt-left"><span>Master Password</span></span>
                  <span class="filter-opt-right"><span class="filter-opt-count" data-filter-count="master">0</span><span class="filter-opt-chk" aria-hidden="true"></span></span>
                </button>
                <button type="button" class="filter-opt" data-filter="custom-pin" role="option" aria-selected="false">
                  <span class="filter-opt-left"><span>Custom Password</span></span>
                  <span class="filter-opt-right"><span class="filter-opt-count" data-filter-count="custom-pin">0</span><span class="filter-opt-chk" aria-hidden="true"></span></span>
                </button>
              </div>
            </div>
          </div>
          <div id="rulesList"></div>
        </div>
      </div>

      <!-- Section 2: Security -->
      <div id="sec-security" class="section">
        <div class="panel-divide">
          <div class="setting-row" style="padding:14px 20px;">
            <h2>Locking &amp; Timing</h2>
            <span style="font-size:11px;color:var(--muted);">Global defaults apply to all rules unless overridden</span>
          </div>
          <div class="setting-row">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              <span>Auto-lock after inactivity</span>
              <span class="default-pill">Global Default</span>
              <span class="edited-tag" data-edited-key="globalIdle" style="display:none;">Edited</span>
            </div>
            <div class="hover-tip">
              <div id="idleControl"></div>
              <div class="tip-box tip-right">Global default: automatically re-locks unlocked sites and Latch Settings after this many minutes with no activity.</div>
            </div>
          </div>
          <div class="setting-row">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              <span>Lock newly opened tabs for rules</span>
              <span class="edited-tag" data-edited-key="lockNewTabs" style="display:none;">Edited</span>
            </div>
            <div class="hover-tip">
              <input type="checkbox" id="lockNewTabsCheck" class="latch-toggle" />
              <div class="tip-box tip-right">Automatically locks any newly opened tab for a website in your rules, even if that website is already unlocked in another tab.</div>
            </div>
          </div>
          <div class="setting-row">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              <span>Auto-lock tab when switching away</span>
              <span class="default-pill">Global Default</span>
              <span class="edited-tag" data-edited-key="lockOnTabSwitch" style="display:none;">Edited</span>
            </div>
            <div class="hover-tip">
              <input type="checkbox" id="lockOnTabSwitchCheck" class="latch-toggle" />
              <div class="tip-box tip-right">Global default: immediately locks an unlocked protected tab or guard page when you switch to another tab unless overridden per rule.</div>
            </div>
          </div>
          <div class="setting-row">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              <span>Auto-lock on OS sleep / screen lock</span>
              <span class="edited-tag" data-edited-key="lockOnScreenLock" style="display:none;">Edited</span>
            </div>
            <div class="hover-tip">
              <input type="checkbox" id="screenLockCheck" class="latch-toggle" />
              <div class="tip-box tip-right">Immediately locks all protected tabs and clears unlock timers whenever your computer sleeps or locks its screen.</div>
            </div>
          </div>
        </div>

        <div class="panel-divide">
          <div class="setting-row" style="padding:14px 20px;">
            <h2>Access Guards</h2>
            <span style="font-size:11px;color:var(--muted);">Configure custom passwords, timers &amp; colors in Rules &amp; Passwords</span>
          </div>
          <div id="guardNotice" class="guard-notice" style="display:none;border-top:1px solid var(--border);border-top-left-radius:0;border-top-right-radius:0;">
            Create a Master Password below to activate password-protected guards.
          </div>
          <div class="setting-row">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              <span>Lock browser profile on startup</span>
              <span class="edited-tag" data-edited-key="lockProfileOnStartup" style="display:none;">Edited</span>
            </div>
            <div class="hover-tip">
              <input type="checkbox" id="profileStartupCheck" class="latch-toggle" />
              <div class="tip-box tip-right">Opens a dedicated standalone password window and suspends all main browser windows whenever you launch this browser profile.</div>
            </div>
          </div>
          <div class="setting-row">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              <span>Lock extension settings with Master Password</span>
              <span class="edited-tag" data-edited-key="lockSettingsWithMaster" style="display:none;">Edited</span>
            </div>
            <div class="hover-tip">
              <input type="checkbox" id="lockSettingsCheck" class="latch-toggle" />
              <div class="tip-box tip-right">Requires your password to open Latch Settings and automatically re-locks settings using its inactivity timer.</div>
            </div>
          </div>
          <div class="setting-row">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              <span>Password-protect browser's Extensions page</span>
              <span class="edited-tag" data-edited-key="guardExtensionsPage" style="display:none;">Edited</span>
            </div>
            <div class="hover-tip">
              <input type="checkbox" id="guardCheck" class="latch-toggle" />
              <div class="tip-box tip-right">Redirects your browser's Extensions page to your lock screen so protected tabs cannot be bypassed casually.</div>
            </div>
          </div>
        </div>

        <div class="panel-divide">
          <div class="setting-row" style="padding:14px 20px;">
            <h2>Privacy</h2>
          </div>
          <div class="setting-row">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              <span>Pause tab activity &amp; silence audio when locked</span>
              <span class="default-pill">Global Default</span>
              <span class="edited-tag" data-edited-key="muteAndPauseOnLock" style="display:none;">Edited</span>
            </div>
            <div class="hover-tip">
              <input type="checkbox" id="muteCheck" class="latch-toggle" />
              <div class="tip-box tip-right">Global default: stops page loading, silences all audio/video streams, and redirects the tab to the lock screen so scripts cannot keep running unless overridden per rule.</div>
            </div>
          </div>
          <div class="setting-row">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              <span>Hide tab titles &amp; domain names</span>
              <span class="default-pill">Global Default</span>
              <span class="edited-tag" data-edited-key="stealthGlobal" style="display:none;">Edited</span>
            </div>
            <div class="hover-tip">
              <input type="checkbox" id="cloakGlobalCheck" class="latch-toggle" />
              <div class="tip-box tip-right">Global default: replaces locked browser tab titles with "Locked Tab" and shows "Protected Tab" instead of the domain name unless overridden per rule.</div>
            </div>
          </div>
        </div>

        <div class="panel" id="masterPanel">
          <div class="between">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              <h2>Master Password</h2>
              <span class="edited-tag" data-edited-key="masterPassword" style="display:none;">Edited</span>
            </div>
            <div class="row" style="gap:12px;">
              <button id="forgotMasterBtn" type="button" style="display:none;background:none;border:none;color:var(--muted);font-size:12px;font-weight:500;cursor:pointer;">Forgot password?</button>
              <span id="masterBadge" style="display:inline-flex;align-items:center;gap:6px;font-size:12px;color:var(--muted);font-weight:500;">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M2.586 17.414A2 2 0 0 0 2 18.828V21a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h1a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h.172a2 2 0 0 0 1.414-.586l.814-.814a6.5 6.5 0 1 0-4-4z"/><circle cx="16.5" cy="7.5" r=".5" fill="currentColor"/></svg>
                <span id="masterBadgeText">Not Set</span>
              </span>
            </div>
          </div>
          <div id="masterStandardBox" class="centered-stack">
            <div id="curMasterTipWrap" class="hover-tip" style="width:100%;">
              <div class="pw-box" id="curMasterWrap" style="width:100%;">
                <input id="curMasterPass" type="password" placeholder="Current Password" />
                <button type="button" class="pw-eye" data-eye="curMasterPass" aria-label="Show password">${EYE_OPEN_SVG}</button>
              </div>
              <div class="tip-box">Your main password that unlocks any protected website, tab, or settings page.</div>
            </div>
            <div class="hover-tip" style="width:100%;">
              <div class="pw-pair" style="width:100%;">
                <div class="pw-box">
                  <input id="newMasterPass" type="password" placeholder="New Password" />
                  <button type="button" class="pw-eye" data-eye="newMasterPass" aria-label="Show password">${EYE_OPEN_SVG}</button>
                </div>
                <div class="pw-box">
                  <input id="confMasterPass" type="password" placeholder="Confirm Password" />
                  <button type="button" class="pw-eye" data-eye="confMasterPass" aria-label="Show password">${EYE_OPEN_SVG}</button>
                </div>
              </div>
              <div class="tip-box">Your main password that unlocks any protected website, tab, or settings page.</div>
            </div>
            <div class="between">
              <span id="masterStatus" class="status-text"></span>
              <button id="saveMasterOptionsBtn" class="btn-primary" type="button">Update</button>
            </div>
          </div>
          <div id="masterRecoveryBox" class="centered-stack" style="display:none;">
            <div id="masterRecQuestions" style="display:flex;flex-direction:column;gap:10px;"></div>
            <div class="pw-pair">
              <div class="pw-box">
                <input id="recMasterNew" type="password" placeholder="New Master Password" />
                <button type="button" class="pw-eye" data-eye="recMasterNew" aria-label="Show password">${EYE_OPEN_SVG}</button>
              </div>
              <div class="pw-box">
                <input id="recMasterConf" type="password" placeholder="Confirm New Password" />
                <button type="button" class="pw-eye" data-eye="recMasterConf" aria-label="Show password">${EYE_OPEN_SVG}</button>
              </div>
            </div>
            <div class="between">
              <span id="recMasterStatus" class="status-text" style="color:#ef4444;"></span>
              <div class="row">
                <button type="button" id="cancelRecMasterBtn" class="btn-ghost">Cancel</button>
                <button type="button" id="confirmRecMasterBtn" class="btn-primary">Verify &amp; Reset</button>
              </div>
            </div>
          </div>
        </div>

        <div class="panel">
          <div class="between">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              <h2>Recovery Questions</h2>
              <span class="edited-tag" data-edited-key="securityQuestions" style="display:none;">Edited</span>
            </div>
            <span style="display:inline-flex;align-items:center;gap:6px;font-size:12px;color:var(--muted);font-weight:500;">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><path d="M12 17h.01"/></svg>
              <span id="sqBadge">Not Set</span>
            </span>
          </div>
          <div class="centered-stack">
            <div class="hover-tip" style="width:100%;">
              <div class="rec-pair" style="width:100%;">
                <select id="sq1Select"></select>
                <input id="sq1Answer" type="text" placeholder="Answer 1" />
              </div>
              <div class="tip-box">Fallback recovery if you ever forget your Master Password or a website's Custom Password. Answers are salted and hashed locally.</div>
            </div>
            <div class="hover-tip" style="width:100%;">
              <div class="rec-pair" style="width:100%;">
                <select id="sq2Select"></select>
                <input id="sq2Answer" type="text" placeholder="Answer 2" />
              </div>
              <div class="tip-box">Fallback recovery if you ever forget your Master Password or a website's Custom Password. Answers are salted and hashed locally.</div>
            </div>
            <div class="pw-box" id="sqMasterWrap" style="display:none;">
              <input id="sqMasterCheck" type="password" placeholder="Current Password" />
              <button type="button" class="pw-eye" data-eye="sqMasterCheck" aria-label="Show password">${EYE_OPEN_SVG}</button>
            </div>
            <div class="between">
              <span id="sqStatus" class="status-text"></span>
              <button id="saveSqBtn" class="btn-primary" type="button">Save Questions</button>
            </div>
          </div>
        </div>

        <div class="panel" style="display:flex;flex-direction:column;gap:14px;font-size:12px;color:var(--muted);">
          <div style="display:flex;flex-direction:column;gap:8px;">
            <div class="between" style="align-items:center;gap:12px;flex-wrap:wrap;">
              <h3 style="margin:0;color:var(--text);">OS-Level Extension Removal Lock</h3>
              <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;flex-shrink:0;">
                <select id="policyOsSelect" aria-label="Select operating system for OS policy" style="min-width:128px;height:34px;flex-shrink:0;">
                  <option value="windows">Windows</option>
                  <option value="macos">macOS</option>
                  <option value="linux">Linux</option>
                </select>
                <select id="policyBrowserSelect" aria-label="Target Chromium browser for OS policy" style="min-width:172px;height:34px;flex-shrink:0;">
                  <option value="chrome">Google Chrome</option>
                  <option value="edge">Microsoft Edge</option>
                  <option value="brave">Brave</option>
                  <option value="vivaldi">Vivaldi</option>
                  <option value="opera">Opera / Opera GX</option>
                  <option value="chromium">Chromium</option>
                </select>
              </div>
            </div>
            <p style="margin:0;line-height:1.55;">
              Enforce Latch with your browser&rsquo;s <strong style="color:var(--text);font-weight:500;">ExtensionSettings</strong> OS policy so &ldquo;Remove&rdquo; and the disable toggle stay locked. Latch retrieves its 32-character Store Extension ID automatically&mdash;choose your OS and browser below to copy the script or download the policy file.
            </p>
          </div>
          <div id="policyDetectedIdNote" style="font-size:11px;color:var(--muted);line-height:1.5;"></div>
          <div id="policyValidationError" style="display:none;font-size:11.5px;color:#ef4444;font-weight:500;"></div>
          <div id="policyOperaNote" style="display:none;font-size:11px;color:#f59e0b;">
            Note: Opera / Opera GX does not support Chromium enterprise ExtensionSettings OS policies. Use Chrome, Edge, Brave, Vivaldi, or Chromium for OS-level removal locking.
          </div>
          <div class="row" style="gap:8px;">
            <button type="button" id="copyPolicyScriptBtn" class="btn-round-outline">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/></svg>
              <span id="copyPolicyScriptLabel">Copy PowerShell</span>
            </button>
            <button type="button" class="btn-round-outline policy-dl" data-os-group="windows" data-os="windows-ps1">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="4 17 10 11 4 5"/><line x1="12" x2="20" y1="19" y2="19"/></svg>
              <span>PowerShell (.ps1)</span>
            </button>
            <button type="button" class="btn-round-outline policy-dl" data-os-group="windows" data-os="windows">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/></svg>
              <span>Registry (.reg)</span>
            </button>
            <button type="button" class="btn-round-outline policy-dl" data-os-group="macos" data-os="macos-sh" style="display:none;">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="4 17 10 11 4 5"/><line x1="12" x2="20" y1="19" y2="19"/></svg>
              <span>Script (.sh)</span>
            </button>
            <button type="button" class="btn-round-outline policy-dl" data-os-group="macos" data-os="macos-mobileconfig" style="display:none;">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/></svg>
              <span>Profile (.mobileconfig)</span>
            </button>
            <button type="button" class="btn-round-outline policy-dl" data-os-group="macos" data-os="macos-plist" style="display:none;">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/></svg>
              <span>Plist (.plist)</span>
            </button>
            <button type="button" class="btn-round-outline policy-dl" data-os-group="linux" data-os="linux-sh" style="display:none;">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="4 17 10 11 4 5"/><line x1="12" x2="20" y1="19" y2="19"/></svg>
              <span>Script (.sh)</span>
            </button>
            <button type="button" class="btn-round-outline policy-dl" data-os-group="linux" data-os="linux" style="display:none;">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/></svg>
              <span>Policy (policies.json)</span>
            </button>
            <button type="button" id="copyRemovePolicyBtn" class="btn-round-outline" style="color:var(--muted);">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/></svg>
              <span id="copyRemovePolicyLabel">Copy Remove Script</span>
            </button>
          </div>
          <div style="padding-top:2px;">
            <button type="button" id="openOsLockHelpLink" style="background:none;border:none;padding:0;color:var(--accent);font-size:12px;font-weight:500;cursor:pointer;display:inline-flex;align-items:center;gap:4px;">
              <span>View OS lock setup instructions in Help</span>
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M7 17 17 7"/><path d="M7 7h10v10"/></svg>
            </button>
          </div>
        </div>
      </div>

      <!-- Section 3: Theme -->
      <div id="sec-theme" class="section">
        <div class="panel-divide">
          <div class="setting-row">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              <span>Theme</span>
              <span class="edited-tag" data-edited-key="theme" style="display:none;">Edited</span>
            </div>
            <div class="hover-tip">
              <div class="seg-group">
                <button type="button" class="seg-btn theme-opt" data-theme="light">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/></svg>
                  <span>Light</span>
                </button>
                <button type="button" class="seg-btn theme-opt" data-theme="dark">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>
                  <span>Dark</span>
                </button>
              </div>
              <div class="tip-box tip-right">Switch the studio and lock screen between light and matte dark themes.</div>
            </div>
          </div>

          <div class="setting-row" style="flex-wrap:wrap;">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              <span>Background Color</span>
              <span class="edited-tag" data-edited-key="bgColor" style="display:none;">Edited</span>
            </div>
            <div class="row" style="gap:10px;">
              <span id="darkBgLabel" style="font-size:11px;color:var(--muted);text-transform:uppercase;margin-right:4px;">#0A0A0A</span>
              <div id="darkBgSwatches" class="row" style="gap:10px;"></div>
              <div style="position:relative;display:inline-flex;align-items:center;" id="darkBgPickerWrap">
                <button type="button" id="darkBgPickerTrigger" class="pipette-btn" aria-label="Open custom background color picker">
                  ${PIPETTE_SVG}
                </button>
                <div id="darkBgPopover" class="color-popover">
                  <div id="darkBgSvPad" class="sv-pad">
                    <div style="position:absolute;inset:0;background:linear-gradient(to right, #FFFFFF, transparent);"></div>
                    <div style="position:absolute;inset:0;background:linear-gradient(to top, #000000, transparent);"></div>
                    <div id="darkBgSvKnob" class="sv-knob"></div>
                  </div>
                  <input type="range" id="darkBgHueSlider" class="hue-range" min="0" max="359" value="225" aria-label="Background hue" />
                  <div class="row" style="gap:8px;flex-wrap:nowrap;">
                    <span id="darkBgPopoverSwatch" style="width:28px;height:28px;border-radius:8px;flex-shrink:0;border:1px solid var(--border);"></span>
                    <input type="text" id="darkBgHexCodeInput" maxlength="7" aria-label="Background hex color code" style="flex:1;min-width:0;padding:6px 10px;border-radius:8px;font-size:12px;text-transform:uppercase;" />
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div class="setting-row" style="flex-wrap:wrap;">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              <span>Accent Color</span>
              <span class="edited-tag" data-edited-key="accentColor" style="display:none;">Edited</span>
            </div>
            <div class="row" style="gap:10px;">
              <span id="accentHexLabel" style="font-size:11px;color:var(--muted);text-transform:uppercase;margin-right:4px;">#E07A4B</span>
              <div id="accentSwatches" class="row" style="gap:10px;"></div>
              <div style="position:relative;display:inline-flex;align-items:center;" id="colorPickerWrap">
                <button type="button" id="colorPickerTrigger" class="pipette-btn" aria-label="Open custom accent color picker">
                  ${PIPETTE_SVG}
                </button>
                <div id="colorPopover" class="color-popover">
                  <div id="svPad" class="sv-pad">
                    <div style="position:absolute;inset:0;background:linear-gradient(to right, #FFFFFF, transparent);"></div>
                    <div style="position:absolute;inset:0;background:linear-gradient(to top, #000000, transparent);"></div>
                    <div id="svKnob" class="sv-knob"></div>
                  </div>
                  <input type="range" id="hueSlider" class="hue-range" min="0" max="359" value="19" aria-label="Hue" />
                  <div class="row" style="gap:8px;flex-wrap:nowrap;">
                    <span id="popoverSwatch" style="width:28px;height:28px;border-radius:8px;flex-shrink:0;border:1px solid var(--border);"></span>
                    <input type="text" id="hexCodeInput" maxlength="7" aria-label="Hex color code" style="flex:1;min-width:0;padding:6px 10px;border-radius:8px;font-size:12px;text-transform:uppercase;" />
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div class="setting-row">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              <span>Use accent color only on locked pages</span>
              <span class="edited-tag" data-edited-key="useAccentOnly" style="display:none;">Edited</span>
            </div>
            <div class="hover-tip">
              <input type="checkbox" id="accentOnlyCheck" class="latch-toggle" />
              <div class="tip-box tip-right">Apply your selected Accent Color to all locked pages instead of auto-matching each website's logo colors.</div>
            </div>
          </div>

          <div class="setting-row">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              <span>Gradient Glow</span>
              <span class="edited-tag" data-edited-key="glowIntensity" style="display:none;">Edited</span>
            </div>
            <div class="hover-tip">
              <div class="seg-group">
                <button type="button" class="seg-btn glow-opt" data-glow="soft">Soft</button>
                <button type="button" class="seg-btn glow-opt" data-glow="vivid">Vivid</button>
              </div>
              <div class="tip-box tip-right">Adjust how vibrant the moving ambient gradient glows appear behind lock screens and Settings.</div>
            </div>
          </div>

          <div class="setting-row">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              <span>Animate background glow</span>
              <span class="edited-tag" data-edited-key="animateGlow" style="display:none;">Edited</span>
            </div>
            <div class="hover-tip">
              <input type="checkbox" id="animateGlowCheck" class="latch-toggle" />
              <div class="tip-box tip-right">Gently drift the ambient gradient orbs across locked tabs and Settings backdrops.</div>
            </div>
          </div>

          <div class="setting-row">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              <span>Background Pattern</span>
              <span class="edited-tag" data-edited-key="bgPattern" style="display:none;">Edited</span>
            </div>
            <div id="patternTipWrap" class="hover-tip">
              <div style="position:relative;" id="patternDropdownWrap">
                <button type="button" id="patternTrigger" class="pat-trigger" aria-haspopup="listbox" aria-expanded="false">
                  <span style="display:inline-flex;align-items:center;gap:8px;min-width:0;">
                    <span id="patActiveSwatch" class="pat-swatch" style="width:20px;height:20px;"></span>
                    <span id="patActiveLabel">Film Grain</span>
                  </span>
                  <span id="patChevron" style="color:var(--muted);display:inline-flex;transition:transform 0.15s;">${CHEV_DOWN_SVG}</span>
                </button>
                <div id="patternMenu" class="pat-menu" role="listbox"></div>
              </div>
              <div class="tip-box tip-right">Overlay Film Grain or one of 7 subtle geometric textures across the lock screen and Settings backdrop.</div>
            </div>
          </div>

          <div class="setting-row" id="patternOpacityCard" style="transition:opacity 0.2s ease;">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              <span>Pattern Opacity</span>
              <span class="edited-tag" data-edited-key="bgPatternOpacity" style="display:none;">Edited</span>
            </div>
            <div id="patternOpacityTipWrap" class="hover-tip">
              <div class="row" style="gap:12px;flex-wrap:nowrap;">
                <input type="range" id="patternOpacitySlider" class="latch-slider slider-ctrl" min="0" max="100" step="5" value="75" aria-label="Background pattern opacity" />
                <div class="num-pill">
                  <input type="number" id="patternOpacityInput" class="no-spinners" min="0" max="100" step="1" value="75" aria-label="Pattern opacity percentage" />
                  <span>%</span>
                </div>
              </div>
              <div class="tip-box tip-right">Control how visible the selected background pattern appears on lock screens and Settings.</div>
            </div>
          </div>

          <div style="padding:20px;border-top:1px solid var(--border);">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              <span style="font-size:14px;font-weight:500;">Lock Screen Layout</span>
              <span class="edited-tag" data-edited-key="lockLayout" style="display:none;">Edited</span>
            </div>
            <div id="layoutGrid" class="layout-grid"></div>
          </div>

          <div class="setting-row">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              <span>Large clock on lock screen</span>
              <span class="edited-tag" data-edited-key="showLockClock" style="display:none;">Edited</span>
            </div>
            <div class="hover-tip">
              <input type="checkbox" id="lockClockCheck" class="latch-toggle" />
              <div class="tip-box tip-right">Displays the current time and date in large typography on the lock screen, like a phone lock screen.</div>
            </div>
          </div>

          <div class="setting-row">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              <span>Lock Screen Scale</span>
              <span class="edited-tag" data-edited-key="lockScale" style="display:none;">Edited</span>
            </div>
            <div class="hover-tip">
              <div class="row" style="gap:12px;flex-wrap:nowrap;">
                <input type="range" id="scaleSlider" class="latch-slider slider-ctrl" min="50" max="250" step="5" value="100" aria-label="Lock Screen Scale" />
                <div class="num-pill">
                  <input type="number" id="scaleInput" class="no-spinners" min="50" max="250" step="1" value="100" aria-label="Lock screen scale percentage" />
                  <span>%</span>
                </div>
              </div>
              <div class="tip-box tip-right">Resize lock screen cards, headings, and password inputs from 50% to 250% to fit your display comfortably.</div>
            </div>
          </div>
        </div>

        <div class="panel">
          <div class="between">
            <div style="display:flex;align-items:center;gap:10px;">
              <span style="font-size:14px;font-weight:600;">Preview</span>
              <span id="previewHexNote" style="font-size:11px;color:var(--muted);"></span>
            </div>
            <div id="previewSites" class="row" style="gap:6px;"></div>
          </div>
          <div class="preview-stage">
            <div class="preview-scaler">
              <iframe id="previewFrame" title="Lock Screen Live Preview" style="width:100%;height:100%;border:none;display:block;"></iframe>
            </div>
          </div>
        </div>
      </div>

      <!-- Section 4: Help -->
      <div id="sec-how-it-works" class="section">
        <div class="panel-divide">
          <div style="padding:18px 24px;">
            <h2 style="font-size:16px;">Help</h2>
            <p style="margin:4px 0 0;font-size:12px;color:var(--muted);">Step-by-step instructions to configure rules, enforce OS-level protection, and understand every Latch setting.</p>
          </div>
          <div class="setting-row" style="padding:16px 24px;align-items:flex-start;justify-content:flex-start;gap:14px;">
            <div style="width:32px;height:32px;border-radius:10px;background:var(--surface-2);display:flex;align-items:center;justify-content:center;flex-shrink:0;color:var(--accent);">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M2.586 17.414A2 2 0 0 0 2 18.828V21a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h1a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h.172a2 2 0 0 0 1.414-.586l.814-.814a6.5 6.5 0 1 0-4-4z"/><circle cx="16.5" cy="7.5" r=".5" fill="currentColor"/></svg>
            </div>
            <div>
              <div style="font-size:11px;font-weight:600;color:var(--accent);text-transform:uppercase;letter-spacing:0.05em;">Step 01</div>
              <div style="font-size:14px;font-weight:600;margin:2px 0 4px;">Complete your Master Password &amp; Recovery Questions</div>
              <p style="margin:0;font-size:12px;line-height:1.55;color:var(--muted);font-weight:400;">On first install, Latch requires setting your Master Password (minimum 4 characters) and two Recovery Questions before locking activates. Your two questions let you reset a forgotten Master Password or site Custom Password completely offline.</p>
            </div>
          </div>
          <div class="setting-row" style="padding:16px 24px;align-items:flex-start;justify-content:flex-start;gap:14px;">
            <div style="width:32px;height:32px;border-radius:10px;background:var(--surface-2);display:flex;align-items:center;justify-content:center;flex-shrink:0;color:var(--accent);">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/></svg>
            </div>
            <div>
              <div style="font-size:11px;font-weight:600;color:var(--accent);text-transform:uppercase;letter-spacing:0.05em;">Step 02</div>
              <div style="font-size:14px;font-weight:600;margin:2px 0 4px;">Enable or add websites in Rules &amp; Passwords</div>
              <p style="margin:0;font-size:12px;line-height:1.55;color:var(--muted);font-weight:400;">All example rules (such as mail.google.com and youtube.com) start turned off by default. Flip any rule on or add your own, then use Options or Configure for a Custom Password, per-site auto-lock timer, or Hide title &amp; domain dropdown.</p>
            </div>
          </div>
          <div class="setting-row" style="padding:16px 24px;align-items:flex-start;justify-content:flex-start;gap:14px;">
            <div style="width:32px;height:32px;border-radius:10px;background:var(--surface-2);display:flex;align-items:center;justify-content:center;flex-shrink:0;color:var(--accent);">
              ${LOCK_ICON_SVG}
            </div>
            <div>
              <div style="font-size:11px;font-weight:600;color:var(--accent);text-transform:uppercase;letter-spacing:0.05em;">Step 03</div>
              <div style="font-size:14px;font-weight:600;margin:2px 0 4px;">Lock tabs or your entire browser profile</div>
              <p style="margin:0;font-size:12px;line-height:1.55;color:var(--muted);font-weight:400;">Click the Latch toolbar icon to Lock this tab only, Lock All (Alt+Shift+L), or Lock Profile. Enable Lock browser profile on startup in Security (and choose Master Password or a Dedicated Password in Rules &amp; Passwords) to open a standalone password window and suspend all main windows whenever the profile launches.</p>
            </div>
          </div>
          <div class="setting-row" style="padding:16px 24px;align-items:flex-start;justify-content:flex-start;gap:14px;">
            <div style="width:32px;height:32px;border-radius:10px;background:var(--surface-2);display:flex;align-items:center;justify-content:center;flex-shrink:0;color:var(--accent);">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="M12 8v4"/><path d="M12 16h.01"/></svg>
            </div>
            <div>
              <div style="font-size:11px;font-weight:600;color:var(--accent);text-transform:uppercase;letter-spacing:0.05em;">Step 04</div>
              <div style="font-size:14px;font-weight:600;margin:2px 0 4px;">Enable OS-Level Removal Lock</div>
              <p style="margin:0;font-size:12px;line-height:1.55;color:var(--muted);font-weight:400;">In Security, download your browser&rsquo;s Windows, macOS, or Linux policy and follow the setup steps below so Remove and Disable stay locked.</p>
            </div>
          </div>
          <div class="setting-row" style="padding:16px 24px;align-items:flex-start;justify-content:flex-start;gap:14px;">
            <div style="width:32px;height:32px;border-radius:10px;background:var(--surface-2);display:flex;align-items:center;justify-content:center;flex-shrink:0;color:var(--accent);">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="13.5" cy="6.5" r=".5" fill="currentColor"/><circle cx="17.5" cy="10.5" r=".5" fill="currentColor"/><circle cx="8.5" cy="7.5" r=".5" fill="currentColor"/><circle cx="6.5" cy="12.5" r=".5" fill="currentColor"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z"/></svg>
            </div>
            <div>
              <div style="font-size:11px;font-weight:600;color:var(--accent);text-transform:uppercase;letter-spacing:0.05em;">Step 05</div>
              <div style="font-size:14px;font-weight:600;margin:2px 0 4px;">Customize Theme, Clock, Layout &amp; Scale</div>
              <p style="margin:0;font-size:12px;line-height:1.55;color:var(--muted);font-weight:400;">Use Theme to pick Light or Dark mode, custom accent colors, gradient glow, background patterns with opacity, one of 8 lock screen layouts, a large phone-style lock screen clock, and 50%&ndash;250% display scale. Click Save Changes beside the bottom menu when ready.</p>
            </div>
          </div>
        </div>

        <div class="panel" style="display:flex;flex-direction:column;gap:14px;font-size:12px;color:var(--muted);">
          <div>
            <h3 style="margin:0 0 4px;color:var(--text);">Backup &amp; Restore</h3>
            <p style="margin:0;line-height:1.55;">
              Export your Rules &amp; Passwords, Master Password, Recovery Questions, Theme, and Security settings to a local .json file before moving folders, packing a .crx, or reinstalling Latch.
            </p>
          </div>
          <input type="file" id="importBackupInput" accept=".json,application/json" style="display:none;" aria-label="Import Latch backup JSON file" />
          <div class="row" style="gap:8px;">
            <button type="button" id="exportBackupBtn" class="btn-round-outline">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/></svg>
              <span>Export Backup (.json)</span>
            </button>
            <button type="button" id="importBackupBtn" class="btn-round-outline">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" x2="12" y1="3" y2="15"/></svg>
              <span>Import Backup (.json)</span>
            </button>
            <span id="backupStatus" class="status-text" style="padding-left:4px;"></span>
          </div>
        </div>

        <div id="osLockHelpCard" class="panel-divide" style="scroll-margin-top:24px;font-size:12px;color:var(--muted);">
          <div style="padding:18px 24px;display:flex;flex-direction:column;gap:8px;">
            <div class="between" style="align-items:center;gap:12px;flex-wrap:wrap;">
              <h3 style="margin:0;color:var(--text);">OS-Level Extension Removal Lock</h3>
              <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;flex-shrink:0;">
                <select id="osLockHelpOsSelect" aria-label="Select operating system for OS lock instructions" style="min-width:128px;height:34px;flex-shrink:0;">
                  <option value="windows">Windows</option>
                  <option value="macos">macOS</option>
                  <option value="linux">Linux</option>
                </select>
                <select id="osLockHelpBrowserSelect" aria-label="Select browser for OS lock instructions" style="min-width:172px;height:34px;flex-shrink:0;">
                  <option value="chrome">Google Chrome</option>
                  <option value="edge">Microsoft Edge</option>
                  <option value="brave">Brave</option>
                  <option value="vivaldi">Vivaldi</option>
                  <option value="opera">Opera / Opera GX</option>
                  <option value="chromium">Chromium</option>
                </select>
              </div>
            </div>
            <p style="margin:0;line-height:1.55;">
              Enforce Latch via your browser&rsquo;s <strong style="color:var(--text);font-weight:500;">ExtensionSettings</strong> OS policy so Remove and Disable controls stay locked.
            </p>
          </div>

          <div style="padding:16px 24px;display:flex;flex-direction:column;gap:12px;">
            <div id="osLockHelpOperaNote" style="display:none;border:1px solid rgba(245,158,11,0.3);background:rgba(245,158,11,0.1);border-radius:12px;padding:10px 14px;font-size:11.5px;color:#f59e0b;">
              Note: Opera / Opera GX does not support Chromium enterprise ExtensionSettings OS policies. Select Google Chrome, Microsoft Edge, Brave, Vivaldi, or Chromium for OS-level removal locking.
            </div>
            <div class="how-grid" style="margin-bottom:0;gap:12px;">
              <div style="background:var(--surface-2);border-radius:12px;padding:14px 16px;display:flex;flex-direction:column;gap:6px;line-height:1.55;">
                <div style="font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.05em;color:var(--accent);">1. Download or Copy Policy</div>
                <div>Open <strong style="color:var(--text);font-weight:600;">Security</strong>, select <strong style="color:var(--text);font-weight:600;" data-help-os-label>Windows</strong> and <strong style="color:var(--text);font-weight:600;" data-help-browser-label>Google Chrome</strong>, then copy the script or download the policy file. Latch retrieves its 32-character Store ID and update URL automatically.</div>
              </div>
              <div style="background:var(--surface-2);border-radius:12px;padding:14px 16px;display:flex;flex-direction:column;gap:6px;line-height:1.55;">
                <div style="font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.05em;color:var(--accent);">2. Restart &amp; Verify</div>
                <div>After applying, restart <span data-help-browser-label>Google Chrome</span> completely and check <span style="color:var(--text);" data-help-policy-url>chrome://policy</span> (Status: <strong style="color:var(--text);font-weight:600;">OK</strong>). On <span style="color:var(--text);" data-help-extensions-url>chrome://extensions</span>, Latch will show &ldquo;Installed by your organization&rdquo;.</div>
              </div>
            </div>
          </div>

          <div data-os-guide="windows" style="padding:16px 24px;display:flex;flex-direction:column;gap:10px;line-height:1.55;">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
              <span style="font-size:14px;font-weight:500;color:var(--text);">Windows &middot; <span data-help-browser-label>Google Chrome</span></span>
              <span style="font-size:11px;color:var(--muted);">PowerShell (recommended) or .reg</span>
            </div>
            <div style="background:var(--surface-2);border-radius:12px;padding:14px 16px;display:flex;flex-direction:column;gap:8px;">
              <div><strong style="color:var(--text);font-weight:600;">Install (recommended &mdash; PowerShell):</strong> In <strong style="color:var(--text);font-weight:600;">Security</strong>, select <span style="color:var(--text);">Windows</span> and <span style="color:var(--text);" data-help-browser-label>Google Chrome</span>, click <span style="color:var(--text);">Copy PowerShell</span> (or download <span style="color:var(--text);">.ps1</span>), open <strong style="color:var(--text);font-weight:600;">PowerShell as Administrator</strong>, and paste &amp; run it. It ensures the registry key exists, writes <span style="color:var(--text);">ExtensionSettings</span> as a string, verifies the value, and closes all background <span data-help-browser-label>Google Chrome</span> processes so the policy loads on next launch.</div>
              <div><strong style="color:var(--text);font-weight:600;">Alternative (.reg):</strong> Double-click <span style="color:var(--text);" data-help-reg-file>latch-chrome-windows-policy.reg</span> to merge it into Registry Editor as Administrator, then fully quit <span data-help-browser-label>Google Chrome</span> (including any background tray icon) and reopen it.</div>
              <div><strong style="color:var(--text);font-weight:600;">Non-domain PCs:</strong> On non-domain Windows PCs, if <span data-help-browser-label>Google Chrome</span> ignores local <span style="color:var(--text);">force_installed</span> policies, enroll the browser in free cloud browser management (such as Chrome Enterprise Core).</div>
              <div><strong style="color:var(--text);font-weight:600;">Remove later:</strong> In <strong style="color:var(--text);font-weight:600;">PowerShell as Administrator</strong>, run <code style="background:var(--surface);border-radius:4px;padding:1px 5px;font-family:monospace;font-size:11px;color:var(--text);" data-help-win-remove>Remove-ItemProperty -Path &quot;HKLM:\\SOFTWARE\\Policies\\Google\\Chrome&quot; -Name &quot;ExtensionSettings&quot; -ErrorAction SilentlyContinue</code>, then fully close and reopen <span data-help-browser-label>Google Chrome</span>.</div>
            </div>
          </div>

          <div data-os-guide="macos" style="padding:16px 24px;display:none;flex-direction:column;gap:10px;line-height:1.55;">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
              <span style="font-size:14px;font-weight:500;color:var(--text);">macOS &middot; <span data-help-browser-label>Google Chrome</span></span>
              <span style="font-size:11px;color:var(--muted);">Terminal script, .mobileconfig, or .plist</span>
            </div>
            <div style="background:var(--surface-2);border-radius:12px;padding:14px 16px;display:flex;flex-direction:column;gap:8px;">
              <div><strong style="color:var(--text);font-weight:600;">Install (recommended &mdash; Terminal):</strong> In <strong style="color:var(--text);font-weight:600;">Security</strong>, select <span style="color:var(--text);">macOS</span> and <span style="color:var(--text);" data-help-browser-label>Google Chrome</span>, click <span style="color:var(--text);">Copy Terminal Script</span> (or download <span style="color:var(--text);" data-help-mac-sh>latch-chrome-macos-lock.sh</span>), and paste &amp; run it in <strong style="color:var(--text);font-weight:600;">Terminal</strong>. It writes <span style="font-family:monospace;font-size:11px;color:var(--text);" data-help-plist-path>/Library/Managed Preferences/com.google.Chrome.plist</span>, refreshes preferences, verifies it with <span style="color:var(--text);">plutil</span>, and quits <span data-help-browser-label>Google Chrome</span> so the policy loads on next launch.</div>
              <div><strong style="color:var(--text);font-weight:600;">Alternative (.mobileconfig):</strong> Download <span style="color:var(--text);">Profile (.mobileconfig)</span>, double-click it, and install it under <strong style="color:var(--text);font-weight:600;">System Settings &rarr; Privacy &amp; Security &rarr; Profiles / Device Management</strong>, then quit and reopen <span data-help-browser-label>Google Chrome</span>.</div>
              <div><strong style="color:var(--text);font-weight:600;">Remove later:</strong> Remove <span style="color:var(--text);">Latch Extension Lock Policy</span> in <strong style="color:var(--text);font-weight:600;">System Settings &rarr; Profiles</strong>, or run <code style="background:var(--surface);border-radius:4px;padding:1px 5px;font-family:monospace;font-size:11px;color:var(--text);" data-help-mac-remove>sudo rm -f &quot;/Library/Managed Preferences/com.google.Chrome.plist&quot; &amp;&amp; sudo killall cfprefsd</code> in Terminal, then reopen <span data-help-browser-label>Google Chrome</span>.</div>
            </div>
          </div>

          <div data-os-guide="linux" style="padding:16px 24px;display:none;flex-direction:column;gap:10px;line-height:1.55;">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
              <span style="font-size:14px;font-weight:500;color:var(--text);">Linux &middot; <span data-help-browser-label>Google Chrome</span></span>
              <span style="font-size:11px;color:var(--muted);">Terminal script or policies.json</span>
            </div>
            <div style="background:var(--surface-2);border-radius:12px;padding:14px 16px;display:flex;flex-direction:column;gap:10px;">
              <div><strong style="color:var(--text);font-weight:600;">Install (recommended &mdash; Terminal):</strong> In <strong style="color:var(--text);font-weight:600;">Security</strong>, select <span style="color:var(--text);">Linux</span> and <span style="color:var(--text);" data-help-browser-label>Google Chrome</span>, click <span style="color:var(--text);">Copy Terminal Script</span> (or download <span style="color:var(--text);" data-help-linux-sh>latch-chrome-linux-lock.sh</span>), and paste &amp; run it in <strong style="color:var(--text);font-weight:600;">Terminal</strong>. It creates <span style="font-family:monospace;font-size:11px;color:var(--text);" data-help-linux-dir>/etc/opt/chrome/policies/managed</span>, writes &amp; verifies <span style="font-family:monospace;font-size:11px;color:var(--text);" data-help-linux-file>latch-chrome-policy.json</span>, and closes <span data-help-browser-label>Google Chrome</span> so the policy loads on next launch.</div>
              <div><strong style="color:var(--text);font-weight:600;">Manual alternative (policies.json):</strong> Copy <span style="color:var(--text);" data-help-linux-file>latch-chrome-policy.json</span> into <code style="background:var(--surface);border-radius:4px;padding:1px 5px;font-family:monospace;font-size:11px;color:var(--text);" data-help-linux-dir>/etc/opt/chrome/policies/managed</code> (create with <span style="color:var(--text);">sudo mkdir -p</span> if needed), then restart <span data-help-browser-label>Google Chrome</span> completely and check <span style="color:var(--text);" data-help-policy-url>chrome://policy</span> (Status: <span style="color:var(--text);">OK</span>).</div>
              <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:6px;font-size:11px;">
                <div data-help-linux-row="chrome" style="background:var(--surface);border-radius:8px;padding:7px 10px;display:flex;align-items:center;justify-content:space-between;gap:8px;">
                  <span style="font-weight:500;color:var(--text);">Google Chrome</span>
                  <span style="font-family:monospace;color:var(--muted);">/etc/opt/chrome/policies/managed</span>
                </div>
                <div data-help-linux-row="edge" style="background:var(--surface);border-radius:8px;padding:7px 10px;display:flex;align-items:center;justify-content:space-between;gap:8px;">
                  <span style="font-weight:500;color:var(--text);">Microsoft Edge</span>
                  <span style="font-family:monospace;color:var(--muted);">/etc/opt/edge/policies/managed</span>
                </div>
                <div data-help-linux-row="brave" style="background:var(--surface);border-radius:8px;padding:7px 10px;display:flex;align-items:center;justify-content:space-between;gap:8px;">
                  <span style="font-weight:500;color:var(--text);">Brave</span>
                  <span style="font-family:monospace;color:var(--muted);">/etc/brave/policies/managed</span>
                </div>
                <div data-help-linux-row="vivaldi" style="background:var(--surface);border-radius:8px;padding:7px 10px;display:flex;align-items:center;justify-content:space-between;gap:8px;">
                  <span style="font-weight:500;color:var(--text);">Vivaldi</span>
                  <span style="font-family:monospace;color:var(--muted);">/etc/vivaldi/policies/managed</span>
                </div>
                <div data-help-linux-row="chromium" style="background:var(--surface);border-radius:8px;padding:7px 10px;display:flex;align-items:center;justify-content:space-between;gap:8px;">
                  <span style="font-weight:500;color:var(--text);">Chromium</span>
                  <span style="font-family:monospace;color:var(--muted);">/etc/chromium/policies/managed</span>
                </div>
              </div>
              <div><strong style="color:var(--text);font-weight:600;">Remove later:</strong> Run <code style="background:var(--surface);border-radius:4px;padding:1px 5px;font-family:monospace;font-size:11px;color:var(--text);" data-help-linux-remove>sudo rm -f &quot;/etc/opt/chrome/policies/managed/latch-chrome-policy.json&quot;</code> in Terminal and restart <span data-help-browser-label>Google Chrome</span>.</div>
            </div>
          </div>
        </div>

        <div class="panel" style="display:flex;flex-direction:column;gap:12px;font-size:12px;color:var(--muted);">
          <div>
            <h3 style="margin:0 0 4px;color:var(--text);">Updating Latch Without Losing Setup</h3>
            <p style="margin:0;line-height:1.55;">
              When Latch updates through the Chrome Web Store, Chrome preserves your Extension ID and local storage automatically&mdash;your Master Password, Recovery Questions, rules, and theme stay intact with no re-setup needed.
            </p>
          </div>
          <div style="background:var(--surface-2);border-radius:12px;padding:14px 16px;display:flex;flex-direction:column;gap:8px;line-height:1.55;">
            <div><strong style="color:var(--text);font-weight:600;">1. Automatic Store updates:</strong> New Chrome Web Store releases update seamlessly in place without resetting your configuration.</div>
            <div><strong style="color:var(--text);font-weight:600;">2. Unpacked testing:</strong> If loading an unpacked folder locally, overwrite the same folder and click <strong style="color:var(--text);font-weight:600;">Reload (&#8635;)</strong> on <span style="color:var(--text);">chrome://extensions</span> instead of loading a new folder.</div>
            <div><strong style="color:var(--text);font-weight:600;">3. Moving browsers or devices:</strong> Use <strong style="color:var(--text);font-weight:600;">Backup &amp; Restore</strong> right above to export your setup to a .json file and import it anywhere in one click.</div>
          </div>
        </div>

        <div class="panel-divide">
          <div style="padding:18px 24px;display:flex;align-items:flex-start;gap:12px;">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="color:var(--accent);flex-shrink:0;margin-top:2px;"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><path d="M12 17h.01"/></svg>
            <div>
              <h3 style="margin:0;">What if you forget all passwords and recovery questions?</h3>
              <p style="margin:4px 0 0;font-size:12px;line-height:1.55;color:var(--muted);">Latch encrypts every password and recovery answer locally with one-way SHA-256 hashing and zero servers&mdash;so there is no cloud reset or backdoor. Here is how to regain access depending on your setup:</p>
            </div>
          </div>
          <div style="padding:16px 24px;border-top:1px solid var(--border);">
            <div style="font-size:14px;font-weight:500;margin-bottom:4px;">Forgot a Site Custom Password (but still know your Master Password)</div>
            <p style="margin:0;font-size:12px;line-height:1.55;color:var(--muted);">Enter your Master Password directly into the locked site&rsquo;s password box&mdash;it always acts as a master fallback to unlock any custom-password site.</p>
          </div>
          <div style="padding:16px 24px;border-top:1px solid var(--border);">
            <div style="font-size:14px;font-weight:500;margin-bottom:4px;">Forgot Master Password &amp; Recovery Questions (OS lock not installed)</div>
            <p style="margin:0;font-size:12px;line-height:1.55;color:var(--muted);">Open your browser&rsquo;s Extensions page and click Remove on Latch to wipe all local hashes and rules, then reinstall the extension to start fresh. If Admin Guard blocks the Extensions page, use a secondary browser profile to manage extensions, or remove the extension folder on disk and restart your browser.</p>
          </div>
          <div style="padding:16px 24px;border-top:1px solid var(--border);">
            <div style="font-size:14px;font-weight:500;margin-bottom:4px;">Forgot everything while OS-Level Removal Lock is active</div>
            <p style="margin:0;font-size:12px;line-height:1.55;color:var(--muted);">First remove the OS-level browser policy using your Administrator / sudo steps in &ldquo;Part C &mdash; Remove the Lock Later&rdquo; above and restart your browser. Once restarted, the Remove button on the Extensions page becomes active again so you can uninstall and reinstall Latch cleanly.</p>
          </div>
        </div>

        <div class="how-grid" style="grid-template-columns:repeat(3, minmax(0, 1fr));">
          <div class="how-card">
            <div class="between">
              <span style="font-size:12px;font-weight:600;color:var(--accent);">01</span>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="color:var(--muted);"><circle cx="12" cy="12" r="10"/><line x1="10" x2="10" y1="15" y2="9"/><line x1="14" x2="14" y1="15" y2="9"/></svg>
            </div>
            <h3>Full tab suspension on lock</h3>
            <p style="margin:0;font-size:12px;line-height:1.6;color:var(--muted);">When a site locks with pause enabled, active page scripts, timers, background requests, and media streams halt cleanly before replacing the tab with the lock screen.</p>
          </div>
          <div class="how-card">
            <div class="between">
              <span style="font-size:12px;font-weight:600;color:var(--accent);">02</span>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="color:var(--muted);"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
            </div>
            <h3>Auto-lock &amp; fixed 15-minute timers</h3>
            <p style="margin:0;font-size:12px;line-height:1.6;color:var(--muted);">Once unlocked, sites stay open while you read, scroll, type, or play video/audio, and re-lock based on your rule or global inactivity timer, OS screen lock, or an exact 15-minute countdown.</p>
          </div>
          <div class="how-card">
            <div class="between">
              <span style="font-size:12px;font-weight:600;color:var(--accent);">03</span>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="color:var(--muted);"><path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="m9 12 2 2 4-4"/></svg>
            </div>
            <h3>100% private &amp; local</h3>
            <p style="margin:0;font-size:12px;line-height:1.6;color:var(--muted);">Every password and recovery answer is salted and SHA-256 hashed inside your browser&rsquo;s local storage. Nothing ever touches a server.</p>
          </div>
        </div>

        <div class="panel-divide">
          <div style="padding:18px 24px;">
            <h3 style="margin:0;">All Settings Explained</h3>
            <p style="margin:4px 0 0;font-size:12px;color:var(--muted);">Complete breakdown of every option across Rules &amp; Passwords, Security, Theme, Toolbar Popup, and Backup &amp; Restore.</p>
          </div>

          <div style="padding:10px 24px;background:var(--surface-2);font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.05em;color:var(--accent);">Rules &amp; Passwords</div>
          <div class="setting-row" style="padding:14px 24px;">
            <span style="font-size:14px;font-weight:500;">Browser Profile Lock (Master vs. Dedicated Password)</span>
            <span style="font-size:12px;color:var(--muted);text-align:right;max-width:440px;">Configures whether Profile Lock unlocks with your Master Password or a separate 4+ character Dedicated Password (Master Password always acts as fallback).</span>
          </div>
          <div class="setting-row" style="padding:14px 24px;">
            <span style="font-size:14px;font-weight:500;">Domain or URL Pattern</span>
            <span style="font-size:12px;color:var(--muted);text-align:right;max-width:440px;">Locks entire domains (youtube.com), subdomains (*.reddit.com), or specific paths (github.com/settings/tokens).</span>
          </div>
          <div class="setting-row" style="padding:14px 24px;">
            <span style="font-size:14px;font-weight:500;">Unlock with (Master Password vs. Custom Password)</span>
            <span style="font-size:12px;color:var(--muted);text-align:right;max-width:440px;">Uses your Master Password by default, or sets a separate 4+ character custom password for a specific site (Master Password still works as fallback).</span>
          </div>
          <div class="setting-row" style="padding:14px 24px;">
            <span style="font-size:14px;font-weight:500;">Auto-lock dropdown</span>
            <span style="font-size:12px;color:var(--muted);text-align:right;max-width:440px;">Dropdown that lets a site follow your Security setting ((Global) option) or override it with 1&ndash;60 min or Never.</span>
          </div>
          <div class="setting-row" style="padding:14px 24px;">
            <span style="font-size:14px;font-weight:500;">Hide title &amp; domain dropdown</span>
            <span style="font-size:12px;color:var(--muted);text-align:right;max-width:440px;">Dropdown ((Global), Off, or Hidden) that masks a site&rsquo;s browser tab title as &ldquo;Locked Tab&rdquo; and domain as &ldquo;Protected Tab&rdquo;.</span>
          </div>
          <div class="setting-row" style="padding:14px 24px;">
            <span style="font-size:14px;font-weight:500;">Auto-lock on tab switch dropdown</span>
            <span style="font-size:12px;color:var(--muted);text-align:right;max-width:440px;">Dropdown ((Global), On, or Off) inside rule and guard Configure drawers that immediately locks the tab as soon as you switch to another tab.</span>
          </div>
          <div class="setting-row" style="padding:14px 24px;">
            <span style="font-size:14px;font-weight:500;">Pause tab &amp; audio dropdown</span>
            <span style="font-size:12px;color:var(--muted);text-align:right;max-width:440px;">Dropdown ((Global), On, or Off) inside rule Configure drawers and Add Options that halts page scripts and silences tab audio when locked.</span>
          </div>
          <div class="setting-row" style="padding:14px 24px;">
            <span style="font-size:14px;font-weight:500;">Site Color</span>
            <span style="font-size:12px;color:var(--muted);text-align:right;max-width:440px;">Automatically extracts colors from the site&rsquo;s logo/favicon when added, or lets you pick any custom hue in Configure.</span>
          </div>
          <div class="setting-row" style="padding:14px 24px;">
            <span style="font-size:14px;font-weight:500;">Exceptions (always open)</span>
            <span style="font-size:12px;color:var(--muted);text-align:right;max-width:440px;">Whitelists specific subdomains (e.g. music.youtube.com) or exact paths (e.g. /messages) to stay open while the rest of the site locks.</span>
          </div>

          <div style="padding:10px 24px;background:var(--surface-2);font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.05em;color:var(--accent);">Security &amp; Privacy</div>
          <div class="setting-row" style="padding:14px 24px;">
            <span style="font-size:14px;font-weight:500;">Auto-lock after inactivity (Global Default)</span>
            <span style="font-size:12px;color:var(--muted);text-align:right;max-width:440px;">Off (Never) by default. Global idle timer (Never, 1&ndash;60 min) that resets automatically while you move the mouse, scroll, type, or play video/audio, and re-locks unlocked websites and Latch Settings once idle.</span>
          </div>
          <div class="setting-row" style="padding:14px 24px;">
            <span style="font-size:14px;font-weight:500;">Lock newly opened tabs for rules</span>
            <span style="font-size:12px;color:var(--muted);text-align:right;max-width:440px;">Off by default. When enabled, opening any website from your rules in a new tab locks that new tab automatically, even if the website is already unlocked in another tab.</span>
          </div>
          <div class="setting-row" style="padding:14px 24px;">
            <span style="font-size:14px;font-weight:500;">Auto-lock tab when switching away (Global Default)</span>
            <span style="font-size:12px;color:var(--muted);text-align:right;max-width:440px;">Off by default. Immediately locks an unlocked protected website, Extension Settings, or Extensions guard tab the moment you switch away to another browser tab.</span>
          </div>
          <div class="setting-row" style="padding:14px 24px;">
            <span style="font-size:14px;font-weight:500;">Auto-lock on OS sleep / screen lock</span>
            <span style="font-size:12px;color:var(--muted);text-align:right;max-width:440px;">Immediately locks all protected tabs and clears active unlock timers when your computer sleeps, closes its lid, or locks its OS screen.</span>
          </div>
          <div class="setting-row" style="padding:14px 24px;">
            <span style="font-size:14px;font-weight:500;">Lock browser profile on startup</span>
            <span style="font-size:12px;color:var(--muted);text-align:right;max-width:440px;">Suspends all main browser windows behind a dedicated standalone password window whenever this browser profile opens. Supports a Dedicated Password and custom color.</span>
          </div>
          <div class="setting-row" style="padding:14px 24px;">
            <span style="font-size:14px;font-weight:500;">Lock extension settings with Master Password</span>
            <span style="font-size:12px;color:var(--muted);text-align:right;max-width:440px;">Requires your Master Password (or optional Custom Password) before opening Latch Settings and automatically re-locks settings using its inactivity timeout.</span>
          </div>
          <div class="setting-row" style="padding:14px 24px;">
            <span style="font-size:14px;font-weight:500;">Password-protect browser&rsquo;s Extensions page</span>
            <span style="font-size:12px;color:var(--muted);text-align:right;max-width:440px;">Off by default. When enabled, redirects your browser&rsquo;s Extensions page to your lock screen with configurable password, auto-lock, color, and title hiding.</span>
          </div>
          <div class="setting-row" style="padding:14px 24px;">
            <span style="font-size:14px;font-weight:500;">Pause tab activity &amp; silence audio when locked (Global Default)</span>
            <span style="font-size:12px;color:var(--muted);text-align:right;max-width:440px;">Off by default. Global default that halts page loading, cancels media playback, and mutes tab audio as soon as a tab locks unless overridden per rule.</span>
          </div>
          <div class="setting-row" style="padding:14px 24px;">
            <span style="font-size:14px;font-weight:500;">Hide tab titles &amp; domain names (Global Default)</span>
            <span style="font-size:12px;color:var(--muted);text-align:right;max-width:440px;">Off by default. Replaces locked tab titles with &ldquo;Locked Tab&rdquo; and hides domains behind &ldquo;Protected Tab&rdquo; for every rule set to follow global.</span>
          </div>
          <div class="setting-row" style="padding:14px 24px;">
            <span style="font-size:14px;font-weight:500;">Master Password &amp; Recovery Questions</span>
            <span style="font-size:12px;color:var(--muted);text-align:right;max-width:440px;">Your central credential plus two locally hashed fallback questions that reset your Master Password or a site Custom Password completely offline.</span>
          </div>
          <div class="setting-row" style="padding:14px 24px;">
            <span style="font-size:14px;font-weight:500;">OS-Level Extension Removal Lock</span>
            <span style="font-size:12px;color:var(--muted);text-align:right;max-width:440px;">Generates OS-specific Chromium ExtensionSettings scripts and policy files (PowerShell .ps1/.reg for Windows, .sh/.mobileconfig/.plist for macOS, .sh/policies.json for Linux) for Chrome, Edge, Brave, Vivaldi, and Chromium so store-installed Latch extensions lock Remove and Disable controls.</span>
          </div>

          <div style="padding:10px 24px;background:var(--surface-2);font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.05em;color:var(--accent);">Theme &amp; Lock Screen</div>
          <div class="setting-row" style="padding:14px 24px;">
            <span style="font-size:14px;font-weight:500;">Theme (Light / Dark) &amp; Background Color</span>
            <span style="font-size:12px;color:var(--muted);text-align:right;max-width:440px;">Switches Settings, popup, and lock screens between custom Light paper palettes and Dark matte palettes. Selecting a light or dark color in the custom picker switches modes automatically.</span>
          </div>
          <div class="setting-row" style="padding:14px 24px;">
            <span style="font-size:14px;font-weight:500;">Accent Color &amp; Use accent color only</span>
            <span style="font-size:12px;color:var(--muted);text-align:right;max-width:440px;">Sets your accent color across buttons and navigation, and optionally overrides each site&rsquo;s automatic gradient on locked screens.</span>
          </div>
          <div class="setting-row" style="padding:14px 24px;">
            <span style="font-size:14px;font-weight:500;">Gradient Glow &amp; Animate background glow</span>
            <span style="font-size:12px;color:var(--muted);text-align:right;max-width:440px;">Controls Soft vs. Vivid ambient bloom intensity and toggles smooth animated orb motion on or off.</span>
          </div>
          <div class="setting-row" style="padding:14px 24px;">
            <span style="font-size:14px;font-weight:500;">Background Pattern &amp; Pattern Opacity</span>
            <span style="font-size:12px;color:var(--muted);text-align:right;max-width:440px;">Overlays None, Film Grain, or 7 geometric textures (Grid, Dots, Diagonal, Crosshatch, Rings, Plus, Waves) at 0%&ndash;100% opacity.</span>
          </div>
          <div class="setting-row" style="padding:14px 24px;">
            <span style="font-size:14px;font-weight:500;">Lock Screen Layout &amp; Scale</span>
            <span style="font-size:12px;color:var(--muted);text-align:right;max-width:440px;">Chooses one of 8 lock screen layouts and scales cards, headings, and inputs from 50% to 250%.</span>
          </div>
          <div class="setting-row" style="padding:14px 24px;">
            <span style="font-size:14px;font-weight:500;">Large clock on lock screen</span>
            <span style="font-size:12px;color:var(--muted);text-align:right;max-width:440px;">Displays the current time and date in large phone-lock-screen typography directly on lock screens across every layout.</span>
          </div>

          <div style="padding:10px 24px;background:var(--surface-2);font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.05em;color:var(--accent);">Popup, Lock Screen &amp; Backup Tools</div>
          <div class="setting-row" style="padding:14px 24px;">
            <span style="font-size:14px;font-weight:500;">Hide title button &amp; Title hidden tag</span>
            <span style="font-size:12px;color:var(--muted);text-align:right;max-width:440px;">Clicking Hide title immediately hides a site&rsquo;s tab title and domain with no password needed. When already hidden, Latch displays &ldquo;Protected Tab&rdquo; and shows a non-clickable gray &ldquo;Title hidden&rdquo; tag.</span>
          </div>
          <div class="setting-row" style="padding:14px 24px;">
            <span style="font-size:14px;font-weight:500;">Unlock for 15 min toggle</span>
            <span style="font-size:12px;color:var(--muted);text-align:right;max-width:440px;">Temporarily grants an exact, fixed 15-minute unlock right from the lock screen or popup; browsing activity never extends or resets this 15-minute countdown.</span>
          </div>
          <div class="setting-row" style="padding:14px 24px;">
            <span style="font-size:14px;font-weight:500;">Lock this tab only, Lock All &amp; Lock Profile</span>
            <span style="font-size:12px;color:var(--muted);text-align:right;max-width:440px;">Locks the active tab, locks all open tabs (Alt+Shift+L), or triggers Lock Profile to minimize and suspend all main browser windows behind a dedicated Profile Lock window.</span>
          </div>
          <div class="setting-row" style="padding:14px 24px;">
            <span style="font-size:14px;font-weight:500;">Backup &amp; Restore (.json)</span>
            <span style="font-size:12px;color:var(--muted);text-align:right;max-width:440px;">Located above in Help&mdash;exports and imports all Rules &amp; Passwords, Master Password, Recovery Questions, Theme, and Security settings in one portable file.</span>
          </div>
        </div>
      </div>
    </main>

    <div class="bottom-bar auth-pending">
      <nav class="dock" aria-label="Settings sections">
        <span class="hover-tip">
          <button id="lockSettingsNowBtn" class="dock-lock-btn" type="button" aria-label="Lock extension settings now">
            ${LOCK_ICON_SVG}
          </button>
          <div class="tip-box tip-left">Lock extension settings now</div>
        </span>
        <span class="dock-sep" aria-hidden="true"></span>
        <div id="dockActiveBg" class="dock-active-bg"></div>
        <button type="button" class="dock-btn active" data-sec="rules">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/></svg>
          <span>Rules &amp; Passwords</span>
        </button>
        <button type="button" class="dock-btn" data-sec="security">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/></svg>
          <span>Security</span>
        </button>
        <button type="button" class="dock-btn" data-sec="theme">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="13.5" cy="6.5" r=".5" fill="currentColor"/><circle cx="17.5" cy="10.5" r=".5" fill="currentColor"/><circle cx="8.5" cy="7.5" r=".5" fill="currentColor"/><circle cx="6.5" cy="12.5" r=".5" fill="currentColor"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z"/></svg>
          <span>Theme</span>
        </button>
        <button type="button" class="dock-btn" data-sec="how-it-works">
          ${BOOK_SVG}
          <span>Help</span>
        </button>
      </nav>

      <div class="save-dock" id="saveDockWrap">
        <div id="saveChangesMenu" class="save-menu" role="region" aria-label="Pending changes">
          <div class="save-menu-hdr">
            <span>Changes to save</span>
            <span id="saveMenuCount" class="edited-tag" style="font-variant-numeric:tabular-nums;">0</span>
          </div>
          <div id="saveMenuList" class="save-menu-list"></div>
        </div>
        <button id="discardChangesBtn" class="discard-dock-btn" type="button">Discard</button>
        <div id="saveBtnGroup" class="save-btn-group">
          <button id="saveChangesBtn" class="save-dock-btn" type="button" disabled>Save Changes</button>
          <span id="saveGroupSep" class="save-group-sep" aria-hidden="true"></span>
          <button id="saveMenuTrigger" class="save-drop-btn" type="button" aria-label="View pending changes" aria-expanded="false">${CHEV_DOWN_SVG}</button>
        </div>
      </div>
    </div>

    <div id="optionsUpdateNoticeModal" class="update-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="optionsUpdateNoticeTitle">
      <div class="update-modal-card">
        <div class="update-modal-head">
          <div class="update-modal-brand">
            <span class="update-modal-icon" aria-hidden="true">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${LATCH_OUTLINE_LOCK_PATH}"/></svg>
            </span>
            <div style="min-width:0;">
              <div id="optionsUpdateNoticeTitle" class="update-modal-title">Latch updated to v1.1.0</div>
              <div id="optionsUpdateNoticeSub" class="update-modal-sub">Changes since the previous build</div>
            </div>
          </div>
          <button id="optionsUpdateNoticeClose" class="update-modal-close" type="button" aria-label="Dismiss update notice">
            ${CLEAR_X_SVG}
          </button>
        </div>
        <ul id="optionsUpdateNoticeList" class="update-modal-list"></ul>
        <div style="display:flex;justify-content:flex-end;">
          <button id="optionsUpdateNoticeAck" class="btn-primary" type="button">Got it</button>
        </div>
      </div>
    </div>

    <div id="policyScriptModal" class="update-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="policyScriptModalHeading">
      <div class="update-modal-card" style="max-width:640px;max-height:85vh;">
        <div class="update-modal-head">
          <div class="update-modal-brand">
            <span id="policyScriptModalIcon" class="update-modal-icon" aria-hidden="true">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="4 17 10 11 4 5"/><line x1="12" x2="20" y1="19" y2="19"/></svg>
            </span>
            <div style="min-width:0;">
              <div id="policyScriptModalHeading" class="update-modal-title">Policy Script</div>
              <div id="policyScriptPreviewTitle" class="update-modal-sub">Run in Windows PowerShell (as Administrator)</div>
            </div>
          </div>
          <button id="hidePolicyScriptPreviewBtn" class="update-modal-close" type="button" aria-label="Close script popup">
            ${CLEAR_X_SVG}
          </button>
        </div>
        <pre id="policyScriptPreviewCode" style="margin:0;flex:1;min-height:0;overflow:auto;background:var(--surface-2);border:1px solid var(--border);border-radius:12px;padding:12px 14px;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:11.5px;line-height:1.55;color:var(--text);user-select:all;"></pre>
        <div style="display:flex;justify-content:flex-end;gap:8px;">
          <button id="copyPolicyModalAgainBtn" class="btn-round-outline" type="button">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/></svg>
            <span id="copyPolicyModalAgainLabel">Copy Again</span>
          </button>
          <button id="policyScriptModalDoneBtn" class="btn-primary" type="button">Done</button>
        </div>
      </div>
    </div>

    <script src="crypto.js"></script>
    <script src="options.js"></script>
  </body>
</html>
`;

  const optionsJs = `(async () => {
  const EYE_OPEN = '${EYE_OPEN_SVG}';
  const EYE_OFF = '${EYE_OFF_SVG}';
  const TRASH_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/></svg>';
  const SLIDERS_SVG = '${SLIDERS_SVG}';
  const CHECK_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>';
  const STEP_UP = '${STEP_UP_10}';
  const STEP_DOWN = '${STEP_DOWN_10}';

  function createIdleControl(opts) {
    const allowGlobal = Boolean(opts.allowGlobal);
    const disabled = Boolean(opts.disabled);
    const disabledLabel = opts.disabledLabel || 'Startup & manual only';
    const ariaLabel = opts.ariaLabel || 'Auto-lock minutes';
    if (disabled) {
      const span = document.createElement('span');
      span.className = 'idle-seg-disabled';
      span.setAttribute('aria-disabled', 'true');
      span.textContent = disabledLabel;
      span.setValue = () => {};
      span.getValue = () => -1;
      return span;
    }

    let currentVal = typeof opts.value === 'number' ? opts.value : 0;
    let lastCustom = currentVal > 0 ? currentVal : 15;

    const wrap = document.createElement('div');
    wrap.className = 'idle-seg';

    let globalBtn = null;
    if (allowGlobal) {
      globalBtn = document.createElement('button');
      globalBtn.type = 'button';
      globalBtn.className = 'idle-seg-btn';
      globalBtn.textContent = 'Global';
      wrap.appendChild(globalBtn);
    }

    const neverBtn = document.createElement('button');
    neverBtn.type = 'button';
    neverBtn.className = 'idle-seg-btn';
    neverBtn.textContent = 'Never';
    wrap.appendChild(neverBtn);

    const numWrap = document.createElement('div');
    numWrap.className = 'idle-seg-num';

    const inp = document.createElement('input');
    inp.type = 'text';
    inp.inputMode = 'numeric';
    inp.className = 'idle-seg-inp no-spinners';
    inp.setAttribute('aria-label', ariaLabel);
    inp.value = String(lastCustom);

    const unit = document.createElement('span');
    unit.className = 'idle-seg-unit';
    unit.textContent = 'min';

    const steps = document.createElement('div');
    steps.className = 'idle-seg-steps';

    const upBtn = document.createElement('button');
    upBtn.type = 'button';
    upBtn.className = 'idle-seg-step';
    upBtn.tabIndex = -1;
    upBtn.setAttribute('aria-label', 'Increase minutes');
    upBtn.innerHTML = STEP_UP;

    const downBtn = document.createElement('button');
    downBtn.type = 'button';
    downBtn.className = 'idle-seg-step';
    downBtn.tabIndex = -1;
    downBtn.setAttribute('aria-label', 'Decrease minutes');
    downBtn.innerHTML = STEP_DOWN;

    steps.appendChild(upBtn);
    steps.appendChild(downBtn);
    numWrap.appendChild(inp);
    numWrap.appendChild(unit);
    numWrap.appendChild(steps);
    wrap.appendChild(numWrap);

    const clampMins = (n) => Math.max(1, Math.min(1440, Math.round(n)));

    const syncVisuals = () => {
      const isGlobal = allowGlobal && currentVal === 0;
      const isNever = allowGlobal ? currentVal === -1 : currentVal === 0;
      const isCustom = currentVal > 0;
      if (globalBtn) globalBtn.classList.toggle('active', isGlobal);
      neverBtn.classList.toggle('active', isNever);
      numWrap.classList.toggle('active', isCustom);
      if (isCustom) {
        lastCustom = currentVal;
        if (document.activeElement !== inp) inp.value = String(currentVal);
      } else if (document.activeElement !== inp) {
        inp.value = String(lastCustom);
      }
    };
    syncVisuals();

    const emit = (nextVal, meta) => {
      const changed = nextVal !== currentVal;
      currentVal = nextVal;
      if (nextVal > 0) lastCustom = nextVal;
      syncVisuals();
      if (changed && typeof opts.onChange === 'function') {
        opts.onChange(nextVal, meta || {});
      } else if (meta && meta.commit && typeof opts.onCommit === 'function') {
        opts.onCommit(currentVal);
      }
    };

    if (globalBtn) {
      globalBtn.addEventListener('click', () => emit(0, { commit: true }));
    }
    neverBtn.addEventListener('click', () => emit(allowGlobal ? -1 : 0, { commit: true }));

    numWrap.addEventListener('click', () => {
      if (currentVal <= 0) emit(lastCustom, { live: true });
      inp.focus();
    });
    inp.addEventListener('focus', () => {
      if (currentVal <= 0) emit(lastCustom, { live: true });
    });
    inp.addEventListener('input', () => {
      const cleaned = inp.value.replace(/[^0-9]/g, '');
      inp.value = cleaned;
      const parsed = parseInt(cleaned, 10);
      if (!Number.isNaN(parsed) && parsed >= 1) {
        const clamped = clampMins(parsed);
        lastCustom = clamped;
        emit(clamped, { live: true });
      }
    });
    const commitInput = () => {
      const parsed = parseInt(inp.value, 10);
      if (Number.isNaN(parsed) || parsed < 1) {
        inp.value = String(lastCustom);
        if (currentVal > 0 && typeof opts.onCommit === 'function') opts.onCommit(currentVal);
        return;
      }
      const clamped = clampMins(parsed);
      lastCustom = clamped;
      inp.value = String(clamped);
      emit(clamped, { commit: true });
    };
    inp.addEventListener('blur', commitInput);
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        const cur = parseInt(inp.value, 10);
        const base = currentVal > 0 ? (Number.isNaN(cur) ? lastCustom : cur) : lastCustom;
        const next = clampMins(currentVal > 0 ? base + (e.shiftKey ? 5 : 1) : base);
        inp.value = String(next);
        emit(next, { live: true });
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        const cur = parseInt(inp.value, 10);
        const base = currentVal > 0 ? (Number.isNaN(cur) ? lastCustom : cur) : lastCustom;
        const next = clampMins(currentVal > 0 ? base - (e.shiftKey ? 5 : 1) : base);
        inp.value = String(next);
        emit(next, { live: true });
      } else if (e.key === 'Enter') {
        e.preventDefault();
        commitInput();
        inp.blur();
      }
    });
    upBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const cur = parseInt(inp.value, 10);
      const base = currentVal > 0 ? (Number.isNaN(cur) ? lastCustom : cur) : lastCustom;
      const next = clampMins(currentVal > 0 ? base + 1 : base);
      inp.value = String(next);
      emit(next, { commit: true });
    });
    downBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const cur = parseInt(inp.value, 10);
      const base = currentVal > 0 ? (Number.isNaN(cur) ? lastCustom : cur) : lastCustom;
      const next = clampMins(currentVal > 0 ? base - 1 : base);
      inp.value = String(next);
      emit(next, { commit: true });
    });

    wrap.setValue = (v) => {
      currentVal = typeof v === 'number' ? v : 0;
      if (currentVal > 0) lastCustom = currentVal;
      syncVisuals();
    };
    wrap.getValue = () => currentVal;
    return wrap;
  }

  const FAVICON_LIGHT = '${buildAutoContrastSvgFaviconUri(false)}';
  const FAVICON_DARK = '${buildAutoContrastSvgFaviconUri(true)}';
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const syncBrowserTheme = (matches) => {
      const fav = document.getElementById('latch-favicon');
      if (fav) fav.setAttribute('href', matches ? FAVICON_DARK : FAVICON_LIGHT);
      try {
        if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.sendMessage) {
          chrome.runtime.sendMessage({ type: 'SET_BROWSER_THEME', isDark: Boolean(matches) }).catch(() => {});
        }
      } catch {}
    };
    syncBrowserTheme(mq.matches);
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', (e) => syncBrowserTheme(e.matches));
    }
  }
  let savedConfig = await LatchCrypto.loadState();
  const isSettingsAuthValid = async (cfg) => {
    if (!(LatchCrypto.isSetupComplete(cfg) && cfg.settings && cfg.settings.lockSettingsWithMaster)) {
      return true;
    }
    try {
      const sess = await chrome.storage.session.get(['unlockGrants']);
      const grant = sess && sess.unlockGrants && sess.unlockGrants['settings-console'];
      const settingsIdle = Number((cfg.settings && cfg.settings.settingsLockIdleMinutes) || 0);
      return LatchCrypto.isGrantValid(grant, settingsIdle, cfg.settings.globalIdleMinutes);
    } catch {
      return true;
    }
  };
  if (!(await isSettingsAuthValid(savedConfig))) {
    window.location.replace(
      chrome.runtime.getURL('lock.html') + '?mode=settings&target=' + encodeURIComponent(window.location.href)
    );
    return;
  }
  const initParams = new URLSearchParams(window.location.search);
  const setupCompleteAtBoot = LatchCrypto.isSetupComplete(savedConfig);
  const isFirstInstallWelcome = initParams.get('welcome') === '1' && !setupCompleteAtBoot;
  const bootApp = savedConfig.appearance || {};
  const bootAccent = (bootApp.accentColor || '#E07A4B').toUpperCase();
  document.documentElement.classList.toggle('dark', bootApp.theme === 'dark');
  LatchCrypto.applyDarkThemeVars(bootApp);
  document.documentElement.style.setProperty('--accent', bootAccent);
  document.documentElement.style.setProperty('--accent-text', LatchCrypto.getContrastText(bootAccent));
  if (isFirstInstallWelcome) {
    try { window.history.replaceState(null, '', 'options.html'); } catch {}
    document.body.classList.add('welcome-loading');
  }
  document.body.classList.toggle('needs-setup', !setupCompleteAtBoot);
  document.querySelectorAll('.auth-pending').forEach((el) => el.classList.remove('auth-pending'));
  if (isFirstInstallWelcome) {
    setTimeout(() => {
      document.body.classList.add('welcome-exiting');
    }, 1700);
    setTimeout(() => {
      document.body.classList.remove('welcome-loading', 'welcome-exiting');
      const firstInput = document.getElementById('obMasterNew');
      if (firstInput && document.body.classList.contains('needs-setup')) {
        firstInput.focus();
      }
    }, 2050);
  }

  chrome.storage.onChanged.addListener((changes, namespace) => {
    if (
      namespace === 'session' &&
      changes.unlockGrants &&
      LatchCrypto.isSetupComplete(savedConfig) &&
      savedConfig.settings &&
      savedConfig.settings.lockSettingsWithMaster
    ) {
      const nextGrants = changes.unlockGrants.newValue || {};
      const grant = nextGrants['settings-console'];
      const settingsIdle = Number((savedConfig.settings && savedConfig.settings.settingsLockIdleMinutes) || 0);
      if (!LatchCrypto.isGrantValid(grant, settingsIdle, savedConfig.settings.globalIdleMinutes)) {
        window.location.replace(
          chrome.runtime.getURL('lock.html') + '?mode=settings&target=' + encodeURIComponent(window.location.href)
        );
      }
    }
  });

  let config = JSON.parse(JSON.stringify(savedConfig));
  let currentFilter = 'all';
  let currentSearch = '';
  let expandedRuleId = null;
  let editingPinId = null;
  let rulePinFeedback = null;
  let expandedGuardId = null;
  let editingGuardPinId = null;
  let guardPinFeedback = null;
  let newRuleColorMode = 'auto';
  let newRuleCustomColor = null;
  let previewSite = 'youtube.com';
  let justSavedTimer = null;
  let isShowingSaved = false;

  const isDirty = () => JSON.stringify(savedConfig) !== JSON.stringify(config);

  const saveDockWrap = document.getElementById('saveDockWrap');
  const saveBtnGroup = document.getElementById('saveBtnGroup');
  const saveChangesBtn = document.getElementById('saveChangesBtn');
  const saveGroupSep = document.getElementById('saveGroupSep');
  const saveMenuTrigger = document.getElementById('saveMenuTrigger');
  const saveChangesMenu = document.getElementById('saveChangesMenu');
  const saveMenuCount = document.getElementById('saveMenuCount');
  const saveMenuList = document.getElementById('saveMenuList');
  const discardChangesBtn = document.getElementById('discardChangesBtn');

  const normHexVal = (v) => String(v || '').trim().toUpperCase();
  const normRuleStealth = (r) =>
    r && (r.stealthMode === 'default' || r.stealthMode === 'hide' || r.stealthMode === 'show')
      ? r.stealthMode
      : (r && r.stealthCloak ? 'hide' : 'default');
  const normRuleTabSwitch = (m) =>
    m === 'on' || m === 'off' ? m : 'default';
  const normRuleMutePause = (m) =>
    m === 'on' || m === 'off' ? m : 'default';

  const createEditedTag = (label) => {
    const s = document.createElement('span');
    s.className = 'edited-tag';
    s.textContent = label || 'Edited';
    return s;
  };

  const isRuleFieldDirty = (saved, draft, field) => {
    if (!saved) return false;
    if (field === 'enabled') return Boolean(saved.enabled) !== Boolean(draft.enabled);
    if (field === 'auth') {
      return (
        (saved.authType === 'custom-pin' ? 'custom-pin' : 'master') !== (draft.authType === 'custom-pin' ? 'custom-pin' : 'master') ||
        (saved.pinHash || null) !== (draft.pinHash || null) ||
        (saved.pinSalt || null) !== (draft.pinSalt || null)
      );
    }
    if (field === 'idle') return (saved.inactivityMinutes ?? 0) !== (draft.inactivityMinutes ?? 0);
    if (field === 'color') {
      const st = Boolean(saved.useThemeColor);
      const dt = Boolean(draft.useThemeColor);
      if (st !== dt) return true;
      if (st && dt) return false;
      return normHexVal(saved.accentColors && saved.accentColors[0]) !== normHexVal(draft.accentColors && draft.accentColors[0]);
    }
    if (field === 'stealth') return normRuleStealth(saved) !== normRuleStealth(draft);
    if (field === 'tabSwitch') return normRuleTabSwitch(saved.lockOnTabSwitchMode) !== normRuleTabSwitch(draft.lockOnTabSwitchMode);
    if (field === 'mutePause') return normRuleMutePause(saved.muteAndPauseMode) !== normRuleMutePause(draft.muteAndPauseMode);
    if (field === 'exceptions') return JSON.stringify(saved.exceptions || []) !== JSON.stringify(draft.exceptions || []);
    return false;
  };

  const isRuleDirty = (saved, draft) => {
    if (!saved) return true;
    return (
      isRuleFieldDirty(saved, draft, 'enabled') ||
      isRuleFieldDirty(saved, draft, 'auth') ||
      isRuleFieldDirty(saved, draft, 'idle') ||
      isRuleFieldDirty(saved, draft, 'color') ||
      isRuleFieldDirty(saved, draft, 'stealth') ||
      isRuleFieldDirty(saved, draft, 'tabSwitch') ||
      isRuleFieldDirty(saved, draft, 'mutePause') ||
      isRuleFieldDirty(saved, draft, 'exceptions')
    );
  };

  const isGuardFieldDirty = (guardId, field) => {
    const sa = savedConfig.auth || {};
    const ss = savedConfig.settings || {};
    const da = config.auth || {};
    const ds = config.settings || {};
    if (guardId === 'profile') {
      if (field === 'enabled') return Boolean(ss.lockProfileOnStartup) !== Boolean(ds.lockProfileOnStartup);
      if (field === 'auth') {
        return (
          (sa.profileLockAuthType === 'custom-pin' ? 'custom-pin' : 'master') !== (da.profileLockAuthType === 'custom-pin' ? 'custom-pin' : 'master') ||
          (sa.profileLockPinHash || null) !== (da.profileLockPinHash || null) ||
          (sa.profileLockPinSalt || null) !== (da.profileLockPinSalt || null)
        );
      }
      if (field === 'color') return normHexVal(ss.profileLockColor) !== normHexVal(ds.profileLockColor);
      return false;
    }
    if (guardId === 'settings') {
      if (field === 'enabled') return Boolean(ss.lockSettingsWithMaster) !== Boolean(ds.lockSettingsWithMaster);
      if (field === 'auth') {
        return (
          (sa.settingsLockAuthType === 'custom-pin' ? 'custom-pin' : 'master') !== (da.settingsLockAuthType === 'custom-pin' ? 'custom-pin' : 'master') ||
          (sa.settingsLockPinHash || null) !== (da.settingsLockPinHash || null) ||
          (sa.settingsLockPinSalt || null) !== (da.settingsLockPinSalt || null)
        );
      }
      if (field === 'idle') return (ss.settingsLockIdleMinutes ?? 0) !== (ds.settingsLockIdleMinutes ?? 0);
      if (field === 'color') return normHexVal(ss.settingsLockColor) !== normHexVal(ds.settingsLockColor);
      if (field === 'stealth') return normRuleStealth({ stealthMode: ss.settingsLockStealthMode }) !== normRuleStealth({ stealthMode: ds.settingsLockStealthMode });
      if (field === 'tabSwitch') return normRuleTabSwitch(ss.settingsLockOnTabSwitchMode) !== normRuleTabSwitch(ds.settingsLockOnTabSwitchMode);
      return false;
    }
    if (field === 'enabled') return Boolean(ss.guardExtensionsPage) !== Boolean(ds.guardExtensionsPage);
    if (field === 'auth') {
      return (
        (sa.extensionsGuardAuthType === 'custom-pin' ? 'custom-pin' : 'master') !== (da.extensionsGuardAuthType === 'custom-pin' ? 'custom-pin' : 'master') ||
        (sa.extensionsGuardPinHash || null) !== (da.extensionsGuardPinHash || null) ||
        (sa.extensionsGuardPinSalt || null) !== (da.extensionsGuardPinSalt || null)
      );
    }
    if (field === 'idle') return (ss.extensionsGuardIdleMinutes ?? 0) !== (ds.extensionsGuardIdleMinutes ?? 0);
    if (field === 'color') return normHexVal(ss.extensionsGuardColor) !== normHexVal(ds.extensionsGuardColor);
    if (field === 'stealth') return normRuleStealth({ stealthMode: ss.extensionsGuardStealthMode }) !== normRuleStealth({ stealthMode: ds.extensionsGuardStealthMode });
    if (field === 'tabSwitch') return normRuleTabSwitch(ss.extensionsGuardOnTabSwitchMode) !== normRuleTabSwitch(ds.extensionsGuardOnTabSwitchMode);
    return false;
  };

  const isGuardDirty = (guardId) => (
    isGuardFieldDirty(guardId, 'enabled') ||
    isGuardFieldDirty(guardId, 'auth') ||
    isGuardFieldDirty(guardId, 'idle') ||
    isGuardFieldDirty(guardId, 'color') ||
    isGuardFieldDirty(guardId, 'stealth') ||
    isGuardFieldDirty(guardId, 'tabSwitch')
  );

  const getEditedMap = () => {
    const sa = savedConfig.auth || {};
    const ss = savedConfig.settings || {};
    const sp = savedConfig.appearance || {};
    const da = config.auth || {};
    const ds = config.settings || {};
    const dp = config.appearance || {};
    const darkBgDirty = normHexVal(LatchCrypto.resolveDarkBgPalette(sp.darkBgColor).bg) !== normHexVal(LatchCrypto.resolveDarkBgPalette(dp.darkBgColor).bg);
    const lightBgDirty = normHexVal(LatchCrypto.resolveLightBgPalette(sp.lightBgColor).bg) !== normHexVal(LatchCrypto.resolveLightBgPalette(dp.lightBgColor).bg);
    return {
      globalIdle: ss.globalIdleMinutes !== ds.globalIdleMinutes,
      lockNewTabs: Boolean(ss.lockNewTabsForRules) !== Boolean(ds.lockNewTabsForRules),
      lockOnTabSwitch: Boolean(ss.lockOnTabSwitch) !== Boolean(ds.lockOnTabSwitch),
      lockOnScreenLock: (ss.lockOnScreenLock !== false) !== (ds.lockOnScreenLock !== false),
      lockProfileOnStartup: Boolean(ss.lockProfileOnStartup) !== Boolean(ds.lockProfileOnStartup),
      lockSettingsWithMaster: Boolean(ss.lockSettingsWithMaster) !== Boolean(ds.lockSettingsWithMaster),
      guardExtensionsPage: Boolean(ss.guardExtensionsPage) !== Boolean(ds.guardExtensionsPage),
      muteAndPauseOnLock: Boolean(ss.muteAndPauseOnLock) !== Boolean(ds.muteAndPauseOnLock),
      stealthGlobal: Boolean(ss.stealthCloakGlobal || ss.stealthHideDomain) !== Boolean(ds.stealthCloakGlobal || ds.stealthHideDomain),
      masterPassword: (sa.masterHash || null) !== (da.masterHash || null) || (sa.masterSalt || null) !== (da.masterSalt || null),
      securityQuestions: JSON.stringify(sa.securityQuestions || []) !== JSON.stringify(da.securityQuestions || []),
      theme: sp.theme !== dp.theme,
      darkBgColor: darkBgDirty,
      lightBgColor: lightBgDirty,
      bgColor: darkBgDirty || lightBgDirty,
      accentColor: normHexVal(sp.accentColor) !== normHexVal(dp.accentColor),
      useAccentOnly: Boolean(sp.useAccentOnly) !== Boolean(dp.useAccentOnly),
      glowIntensity: (sp.glowIntensity || 'vivid') !== (dp.glowIntensity || 'vivid'),
      animateGlow: (sp.animateGlow !== false) !== (dp.animateGlow !== false),
      bgPattern: (sp.bgPattern || 'none') !== (dp.bgPattern || 'none'),
      bgPatternOpacity: Math.round(sp.bgPatternOpacity ?? 75) !== Math.round(dp.bgPatternOpacity ?? 75),
      lockLayout: (sp.lockLayout || 'glass-card') !== (dp.lockLayout || 'glass-card'),
      showLockClock: Boolean(sp.showLockClock) !== Boolean(dp.showLockClock),
      lockScale: Math.round((sp.lockScale ?? 1) * 100) !== Math.round((dp.lockScale ?? 1) * 100),
    };
  };

  const summarizePendingChanges = () => {
    const items = [];
    const savedRulesById = new Map((savedConfig.rules || []).map((r) => [r.id, r]));
    const draftRulesById = new Map((config.rules || []).map((r) => [r.id, r]));

    (config.rules || []).forEach((rule) => {
      const prev = savedRulesById.get(rule.id);
      if (!prev) {
        items.push({
          section: 'Rules',
          label: 'Add ' + rule.pattern,
          detail: rule.authType === 'custom-pin' ? 'Custom password' : 'Master password',
        });
        return;
      }
      const parts = [];
      if (isRuleFieldDirty(prev, rule, 'enabled')) parts.push(rule.enabled ? 'Turned on' : 'Turned off');
      if (isRuleFieldDirty(prev, rule, 'auth')) parts.push('Unlock');
      if (isRuleFieldDirty(prev, rule, 'idle')) parts.push('Auto-lock');
      if (isRuleFieldDirty(prev, rule, 'tabSwitch')) parts.push('Tab switch');
      if (isRuleFieldDirty(prev, rule, 'mutePause')) parts.push('Pause & silence');
      if (isRuleFieldDirty(prev, rule, 'color')) parts.push('Color');
      if (isRuleFieldDirty(prev, rule, 'stealth')) parts.push('Hide title');
      if (isRuleFieldDirty(prev, rule, 'exceptions')) parts.push('Exceptions');
      if (parts.length > 0) {
        items.push({ section: 'Rules', label: rule.pattern, detail: parts.join(', ') });
      }
    });

    (savedConfig.rules || []).forEach((prev) => {
      if (!draftRulesById.has(prev.id)) {
        items.push({ section: 'Rules', label: 'Remove ' + prev.pattern });
      }
    });

    [
      { id: 'profile', title: 'Profile Lock', onVal: Boolean(config.settings.lockProfileOnStartup) },
      { id: 'settings', title: 'Extension Settings Lock', onVal: Boolean(config.settings.lockSettingsWithMaster) },
      { id: 'extensions', title: 'Extensions Page Guard', onVal: Boolean(config.settings.guardExtensionsPage) },
    ].forEach((g) => {
      const parts = [];
      if (isGuardFieldDirty(g.id, 'enabled')) parts.push(g.onVal ? 'Turned on' : 'Turned off');
      if (isGuardFieldDirty(g.id, 'auth')) parts.push('Unlock');
      if (isGuardFieldDirty(g.id, 'idle')) parts.push('Auto-lock');
      if (isGuardFieldDirty(g.id, 'tabSwitch')) parts.push('Tab switch');
      if (isGuardFieldDirty(g.id, 'color')) parts.push('Color');
      if (isGuardFieldDirty(g.id, 'stealth')) parts.push('Hide title');
      if (parts.length > 0) {
        items.push({ section: 'Guards', label: g.title, detail: parts.join(', ') });
      }
    });

    const ed = getEditedMap();
    const ds = config.settings || {};
    const dp = config.appearance || {};
    if (ed.globalIdle) items.push({ section: 'Security', label: 'Auto-lock after inactivity', detail: ds.globalIdleMinutes === 0 ? 'Off' : ds.globalIdleMinutes + ' min' });
    if (ed.lockNewTabs) items.push({ section: 'Security', label: 'Lock newly opened tabs', detail: ds.lockNewTabsForRules ? 'On' : 'Off' });
    if (ed.lockOnTabSwitch) items.push({ section: 'Security', label: 'Auto-lock tab on switch', detail: ds.lockOnTabSwitch ? 'On' : 'Off' });
    if (ed.lockOnScreenLock) items.push({ section: 'Security', label: 'Auto-lock on OS sleep', detail: ds.lockOnScreenLock !== false ? 'On' : 'Off' });
    if (ed.muteAndPauseOnLock) items.push({ section: 'Security', label: 'Pause tab & silence audio', detail: ds.muteAndPauseOnLock ? 'On' : 'Off' });
    if (ed.stealthGlobal) items.push({ section: 'Security', label: 'Hide titles & domains', detail: (ds.stealthCloakGlobal || ds.stealthHideDomain) ? 'On' : 'Off' });
    if (ed.masterPassword) items.push({ section: 'Security', label: (savedConfig.auth && savedConfig.auth.masterHash) ? 'Master Password updated' : 'Master Password created' });
    if (ed.securityQuestions) items.push({ section: 'Security', label: (savedConfig.auth && savedConfig.auth.securityQuestions && savedConfig.auth.securityQuestions.length) ? 'Recovery Questions updated' : 'Recovery Questions set' });
    if (ed.theme) items.push({ section: 'Theme', label: 'Theme', detail: dp.theme === 'dark' ? 'Dark' : 'Light' });
    if (ed.darkBgColor) items.push({ section: 'Theme', label: 'Dark Background Color', detail: LatchCrypto.resolveDarkBgPalette(dp.darkBgColor).bg });
    if (ed.lightBgColor) items.push({ section: 'Theme', label: 'Light Background Color', detail: LatchCrypto.resolveLightBgPalette(dp.lightBgColor).bg });
    if (ed.accentColor) items.push({ section: 'Theme', label: 'Accent Color', detail: normHexVal(dp.accentColor) });
    if (ed.useAccentOnly) items.push({ section: 'Theme', label: 'Use accent color only', detail: dp.useAccentOnly ? 'On' : 'Off' });
    if (ed.glowIntensity) items.push({ section: 'Theme', label: 'Gradient Glow', detail: dp.glowIntensity === 'soft' ? 'Soft' : 'Vivid' });
    if (ed.animateGlow) items.push({ section: 'Theme', label: 'Animate background glow', detail: dp.animateGlow !== false ? 'On' : 'Off' });
    if (ed.bgPattern) items.push({ section: 'Theme', label: 'Background Pattern', detail: dp.bgPattern || 'none' });
    if (ed.bgPatternOpacity) items.push({ section: 'Theme', label: 'Pattern Opacity', detail: Math.round(dp.bgPatternOpacity ?? 75) + '%' });
    if (ed.lockLayout) {
      const layoutOpt = LAYOUT_OPTIONS.find((o) => o.id === (dp.lockLayout || 'glass-card'));
      items.push({ section: 'Theme', label: 'Lock Screen Layout', detail: (layoutOpt && layoutOpt.label) || dp.lockLayout || 'glass-card' });
    }
    if (ed.showLockClock) items.push({ section: 'Theme', label: 'Large clock on lock screen', detail: dp.showLockClock ? 'On' : 'Off' });
    if (ed.lockScale) items.push({ section: 'Theme', label: 'Lock Screen Scale', detail: Math.round((dp.lockScale ?? 1) * 100) + '%' });

    return items;
  };

  const syncEditedIndicators = () => {
    const ed = getEditedMap();
    document.querySelectorAll('[data-edited-key]').forEach((el) => {
      const k = el.getAttribute('data-edited-key');
      el.style.display = ed[k] ? 'inline-flex' : 'none';
    });
  };

  const closeSaveMenu = () => {
    if (saveChangesMenu) saveChangesMenu.classList.remove('open');
    if (saveMenuTrigger) saveMenuTrigger.setAttribute('aria-expanded', 'false');
  };

  const renderSaveMenu = (items) => {
    if (!saveMenuList || !saveMenuCount) return;
    saveMenuCount.textContent = String(items.length);
    saveMenuList.innerHTML = '';
    items.forEach((item) => {
      const row = document.createElement('div');
      row.className = 'save-menu-item';
      const left = document.createElement('div');
      left.style.minWidth = '0';
      const lbl = document.createElement('div');
      lbl.className = 'save-menu-lbl';
      lbl.textContent = item.label;
      left.appendChild(lbl);
      if (item.detail) {
        const det = document.createElement('div');
        det.className = 'save-menu-det';
        det.textContent = item.detail;
        left.appendChild(det);
      }
      const sec = document.createElement('span');
      sec.className = 'save-menu-sec';
      sec.textContent = item.section;
      row.appendChild(left);
      row.appendChild(sec);
      saveMenuList.appendChild(row);
    });
  };

  const clearStagedFeedback = () => {
    rulePinFeedback = null;
    guardPinFeedback = null;
    const masterStatusEl = document.getElementById('masterStatus');
    if (masterStatusEl) {
      masterStatusEl.textContent = '';
      masterStatusEl.style.color = '';
    }
    const sqStatusEl = document.getElementById('sqStatus');
    if (sqStatusEl) {
      sqStatusEl.textContent = '';
      sqStatusEl.style.color = '';
    }
  };

  const updateSaveBar = () => {
    const dirty = isDirty();
    if (!dirty) {
      clearStagedFeedback();
      closeSaveMenu();
    }
    syncEditedIndicators();
    const pendingItems = dirty ? summarizePendingChanges() : [];
    renderSaveMenu(pendingItems);
    discardChangesBtn.classList.toggle('visible', dirty);
    saveBtnGroup.classList.toggle('dirty', dirty);
    saveGroupSep.classList.toggle('visible', dirty && pendingItems.length > 0);
    saveMenuTrigger.classList.toggle('visible', dirty && pendingItems.length > 0);
    saveChangesBtn.disabled = !dirty;
    saveChangesBtn.classList.toggle('dirty', dirty);
    saveChangesBtn.classList.toggle('saved', isShowingSaved && !dirty);
    if (isShowingSaved && !dirty) {
      saveChangesBtn.innerHTML = '<span class="animate-check-pop" style="color:#10b981;display:inline-flex;">' + CHECK_SVG + '</span><span>Saved</span>';
    } else if (dirty) {
      saveChangesBtn.innerHTML = '<span style="width:6px;height:6px;border-radius:999px;background:currentColor;display:inline-block;"></span><span>Save Changes</span>';
    } else {
      saveChangesBtn.textContent = 'Save Changes';
    }
  };

  if (saveMenuTrigger) {
    saveMenuTrigger.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!isDirty()) return;
      const open = saveChangesMenu.classList.toggle('open');
      saveMenuTrigger.setAttribute('aria-expanded', String(open));
    });
  }

  const QUESTION_PRESETS = [
    'What was the name of your first pet?',
    'What city were you born in?',
    'What was your childhood nickname?',
    'What is the name of your favorite teacher?',
    'What street did you grow up on?',
    'What was the make of your first car?',
  ];
  const ACCENT_PRESETS = [
    { hex: '#E07A4B', name: 'Terracotta' },
    { hex: '#D6B899', name: 'Warm Sand' },
    { hex: '#7A9E7E', name: 'Sage' },
    { hex: '#D9534F', name: 'Crimson' },
    { hex: '#6B8CAE', name: 'Slate' },
    { hex: '#9B7EDE', name: 'Iris' },
  ];
  const PATTERN_OPTIONS = [
    { id: 'none', label: 'None', css: '' },
    { id: 'grain', label: 'Film Grain', css: 'background-image:url("data:image/svg+xml,' + encodeURIComponent('<svg viewBox="0 0 120 120" xmlns="http://www.w3.org/2000/svg"><filter id="n"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="3" stitchTiles="stitch"/><feColorMatrix type="saturate" values="0"/></filter><rect width="100%" height="100%" filter="url(%23n)" opacity="0.65"/></svg>') + '");background-size:64px 64px;' },
    { id: 'grid', label: 'Architectural Grid', css: 'background-image:linear-gradient(to right, rgba(147,151,161,0.38) 1px, transparent 1px), linear-gradient(to bottom, rgba(147,151,161,0.38) 1px, transparent 1px);background-size:7px 7px;' },
    { id: 'dots', label: 'Dot Matrix', css: 'background-image:radial-gradient(rgba(147,151,161,0.6) 1px, transparent 1px);background-size:5px 5px;' },
    { id: 'diagonal', label: 'Diagonal Lines', css: 'background-image:repeating-linear-gradient(135deg, rgba(147,151,161,0.42) 0px, rgba(147,151,161,0.42) 1px, transparent 1px, transparent 5px);' },
    { id: 'crosshatch', label: 'Crosshatch', css: 'background-image:repeating-linear-gradient(45deg, rgba(147,151,161,0.34) 0px, rgba(147,151,161,0.34) 1px, transparent 1px, transparent 6px), repeating-linear-gradient(-45deg, rgba(147,151,161,0.34) 0px, rgba(147,151,161,0.34) 1px, transparent 1px, transparent 6px);' },
    { id: 'rings', label: 'Concentric Rings', css: 'background-image:repeating-radial-gradient(circle at 50% 50%, transparent 0px, transparent 4px, rgba(147,151,161,0.45) 5px, transparent 6px);' },
    { id: 'plus', label: 'Plus Grid', css: 'background-image:url("data:image/svg+xml,' + encodeURIComponent('<svg width="10" height="10" viewBox="0 0 10 10" xmlns="http://www.w3.org/2000/svg"><path d="M5 3v4M3 5h4" stroke="rgba(147,151,161,0.65)" stroke-width="1"/></svg>') + '");background-size:10px 10px;' },
    { id: 'waves', label: 'Topographic Waves', css: 'background-image:url("data:image/svg+xml,' + encodeURIComponent('<svg width="20" height="8" viewBox="0 0 20 8" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M0 4 Q 5 0 10 4 T 20 4" stroke="rgba(147,151,161,0.55)" stroke-width="1"/></svg>') + '");background-size:20px 8px;' },
  ];
  const SAMPLE_SITES = ['youtube.com', 'mail.google.com', 'chase.com', 'spotify.com', 'discord.com', 'figma.com', 'twitch.tv'];
  const LAYOUT_OPTIONS = [
    { id: 'glass-card', label: 'Frosted Card', tip: 'Centered frosted-glass card over the gradient.' },
    { id: 'editorial-split', label: 'Split Card', tip: 'Two-column card pairing a gradient domain panel with unlock controls.' },
    { id: 'minimal-spotlight', label: 'Minimal', tip: 'Frameless floating domain, input, and button over the gradient.' },
    { id: 'compact-bar', label: 'Bottom Bar', tip: 'Centered domain above a horizontal unlock bar along the bottom.' },
    { id: 'side-sheet', label: 'Side Panel', tip: 'Full-height frosted panel docked cleanly on the right edge.' },
    { id: 'corner-dock', label: 'Corner Card', tip: 'Upper-left domain paired with a bottom-right unlock card.' },
    { id: 'top-ribbon', label: 'Top Bar', tip: 'Slim frosted unlock bar anchored across the top.' },
    { id: 'inset-banner', label: 'Banner Card', tip: 'Card featuring a top gradient banner with domain and unlock controls below.' },
  ];

  const escapeHtml = (s) =>
    String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function hexToHsv(hex) {
    const clean = String(hex || '').replace('#', '');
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

  function hsvToHex(h, s, v) {
    const sN = Math.max(0, Math.min(100, s)) / 100;
    const vN = Math.max(0, Math.min(100, v)) / 100;
    const c = vN * sN;
    const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
    const m = vN - c;
    let r = 0, g = 0, b = 0;
    if (h >= 0 && h < 60) { r = c; g = x; }
    else if (h < 120) { r = x; g = c; }
    else if (h < 180) { g = c; b = x; }
    else if (h < 240) { g = x; b = c; }
    else if (h < 300) { r = x; b = c; }
    else { r = c; b = x; }
    const toHex = (n) => Math.round((n + m) * 255).toString(16).padStart(2, '0');
    return ('#' + toHex(r) + toHex(g) + toHex(b)).toUpperCase();
  }

  let pickerHsv = hexToHsv((config.appearance && config.appearance.accentColor) || '#E07A4B');
  const getActiveBgPalette = (app = config.appearance) => (
    app && app.theme === 'dark'
      ? LatchCrypto.resolveDarkBgPalette(app.darkBgColor)
      : LatchCrypto.resolveLightBgPalette(app && app.lightBgColor)
  );
  let darkBgHsv = hexToHsv(getActiveBgPalette().bg);
  let previewTimer = null;
  const scheduleLivePreview = (delayMs = 80) => {
    if (previewTimer) clearTimeout(previewTimer);
    previewTimer = setTimeout(() => {
      refreshLivePreview();
    }, delayMs);
  };

  const syncPreviewScale = () => {
    const stage = document.querySelector('.preview-stage');
    const scaler = document.querySelector('.preview-scaler');
    if (!stage || !scaler) return;
    const w = stage.clientWidth;
    if (w > 0) {
      scaler.style.transform = 'scale(' + (w / 1280) + ')';
    }
  };
  if (typeof ResizeObserver !== 'undefined') {
    const stageEl = document.querySelector('.preview-stage');
    if (stageEl) new ResizeObserver(syncPreviewScale).observe(stageEl);
  }
  window.addEventListener('resize', syncPreviewScale);
  syncPreviewScale();

  const refreshLivePreview = () => {
    syncPreviewScale();
    const frame = document.getElementById('previewFrame');
    if (frame) {
      const a = config.appearance || {};
      const q = new URLSearchParams({
        mode: 'site',
        target: 'https://' + previewSite,
        preview: '1',
        pTheme: a.theme || 'dark',
        pDarkBg: LatchCrypto.resolveDarkBgPalette(a.darkBgColor).bg,
        pLightBg: LatchCrypto.resolveLightBgPalette(a.lightBgColor).bg,
        pAccent: a.accentColor || '#E07A4B',
        pGlow: a.glowIntensity || 'vivid',
        pAnim: a.animateGlow !== false ? '1' : '0',
        pLayout: a.lockLayout || 'compact-bar',
        pPat: a.bgPattern || 'dots',
        pOp: String(a.bgPatternOpacity ?? 40),
        pScale: String(a.lockScale ?? 1),
        pAccentOnly: a.useAccentOnly ? '1' : '0',
        pClock: (a.showLockClock !== undefined ? a.showLockClock : true) ? '1' : '0',
        t: String(Date.now()),
      });
      frame.src = 'lock.html?' + q.toString();
    }
  };

  const syncColorPickerUi = (syncHsv) => {
    const accent = ((config.appearance && config.appearance.accentColor) || '#E07A4B').toUpperCase();
    if (syncHsv) pickerHsv = hexToHsv(accent);
    const pad = document.getElementById('svPad');
    const knob = document.getElementById('svKnob');
    const hue = document.getElementById('hueSlider');
    const popSwatch = document.getElementById('popoverSwatch');
    const hexIn = document.getElementById('hexCodeInput');
    if (pad) pad.style.backgroundColor = hsvToHex(pickerHsv.h, 100, 100);
    if (knob) {
      knob.style.left = pickerHsv.s + '%';
      knob.style.top = (100 - pickerHsv.v) + '%';
      knob.style.backgroundColor = accent;
    }
    if (hue) hue.value = String(pickerHsv.h);
    if (popSwatch) popSwatch.style.backgroundColor = accent;
    if (hexIn && document.activeElement !== hexIn) hexIn.value = accent;
  };

  const syncDarkBgPickerUi = (syncHsv) => {
    const bgHex = getActiveBgPalette().bg.toUpperCase();
    if (syncHsv) darkBgHsv = hexToHsv(bgHex);
    const pad = document.getElementById('darkBgSvPad');
    const knob = document.getElementById('darkBgSvKnob');
    const hue = document.getElementById('darkBgHueSlider');
    const popSwatch = document.getElementById('darkBgPopoverSwatch');
    const hexIn = document.getElementById('darkBgHexCodeInput');
    if (pad) pad.style.backgroundColor = hsvToHex(darkBgHsv.h, 100, 100);
    if (knob) {
      knob.style.left = darkBgHsv.s + '%';
      knob.style.top = (100 - darkBgHsv.v) + '%';
      knob.style.backgroundColor = bgHex;
    }
    if (hue) hue.value = String(darkBgHsv.h);
    if (popSwatch) popSwatch.style.backgroundColor = bgHex;
    if (hexIn && document.activeElement !== hexIn) hexIn.value = bgHex;
  };

  const applyAppearancePreview = () => {
    const app = config.appearance || {};
    const isDark = app.theme === 'dark';
    document.documentElement.classList.toggle('dark', isDark);
    LatchCrypto.applyDarkThemeVars(app);
    const accent = (app.accentColor || '#E07A4B').toUpperCase();
    document.documentElement.style.setProperty('--accent', accent);
    document.documentElement.style.setProperty('--accent-text', LatchCrypto.getContrastText(accent));
    const vivid = app.glowIntensity !== 'soft';
    const animGlow = app.animateGlow !== false;
    const glowA = document.getElementById('ambGlowA');
    const glowB = document.getElementById('ambGlowB');
    const ambPat = document.getElementById('ambPattern');
    if (glowA && glowB) {
      glowA.classList.toggle('animate-orb-a', animGlow);
      glowB.classList.toggle('animate-orb-b', animGlow);
      if (isDark) {
        glowA.style.background = 'radial-gradient(circle, rgba(242,236,228,0.34) 0%, ' + accent + ' 42%, transparent 78%)';
        glowA.style.opacity = vivid ? '0.46' : '0.26';
        glowB.style.background = accent;
        glowB.style.opacity = vivid ? '0.32' : '0.18';
      } else {
        glowA.style.background = accent;
        glowA.style.opacity = vivid ? '0.28' : '0.15';
        glowB.style.background = accent;
        glowB.style.opacity = vivid ? '0.20' : '0.11';
      }
    }
    if (ambPat) {
      const patId = app.bgPattern || 'dots';
      const op = Math.max(0, Math.min(100, Number(app.bgPatternOpacity != null ? app.bgPatternOpacity : 40))) / 100;
      ambPat.className = 'bg-pattern';
      if (patId === 'none') {
        ambPat.style.opacity = '0';
      } else if (patId === 'grain') {
        ambPat.classList.add('pattern-grain');
        ambPat.style.opacity = String(op * (isDark ? 0.55 : 0.22));
      } else {
        ambPat.classList.add('pattern-' + patId);
        ambPat.style.opacity = String(op * (isDark ? 0.7 : 0.65));
      }
    }
    positionDockPill();
  };

  const applyThemeAndAccent = (syncPicker = true) => {
    const accent = ((config.appearance && config.appearance.accentColor) || '#E07A4B').toUpperCase();
    document.getElementById('accentHexLabel').textContent = accent;

    const activeBgPal = getActiveBgPalette();
    const darkBgLabel = document.getElementById('darkBgLabel');
    if (darkBgLabel) {
      darkBgLabel.textContent = activeBgPal.bg;
    }

    document.querySelectorAll('.theme-opt').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.theme === config.appearance.theme);
    });
    document.querySelectorAll('.glow-opt').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.glow === (config.appearance.glowIntensity || 'vivid'));
    });
    document.querySelectorAll('.swatch:not(.bg-swatch)').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.hex.toLowerCase() === accent.toLowerCase());
    });
    document.querySelectorAll('.bg-swatch').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.hex.toUpperCase() === activeBgPal.bg.toUpperCase());
    });
    syncColorPickerUi(syncPicker);
    syncDarkBgPickerUi(syncPicker);
    updateSaveBar();
  };

  const positionDockPill = () => {
    const pill = document.getElementById('dockActiveBg');
    const activeBtn = document.querySelector('.dock-btn.active');
    if (!pill) return;
    if (!activeBtn) {
      pill.style.opacity = '0';
      return;
    }
    const dockRect = activeBtn.closest('.dock').getBoundingClientRect();
    const btnRect = activeBtn.getBoundingClientRect();
    pill.style.opacity = '1';
    pill.style.width = btnRect.width + 'px';
    pill.style.transform = 'translateX(' + (btnRect.left - dockRect.left) + 'px)';
  };
  window.addEventListener('resize', positionDockPill);

  document.getElementById('lockSettingsNowBtn').addEventListener('click', async () => {
    if (!LatchCrypto.isSetupComplete(savedConfig)) {
      const secBtn = document.querySelector('.dock-btn[data-sec="security"]');
      if (secBtn) secBtn.click();
      const status = document.getElementById('masterStatus');
      if (status) {
        status.textContent = 'Create and save a Master Password and 2 Recovery Questions first to lock settings.';
        status.style.color = '#ef4444';
      }
      const newInp = document.getElementById('newMasterPass');
      if (newInp) newInp.focus();
      return;
    }
    await chrome.runtime.sendMessage({ type: 'LOCK_SETTINGS' }).catch(() => {});
    window.location.href = chrome.runtime.getURL('lock.html') + '?mode=settings&target=' + encodeURIComponent(window.location.href);
  });

  // Bottom dock navigation
  document.querySelectorAll('.dock-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.dock-btn').forEach((b) => b.classList.remove('active'));
      document.querySelectorAll('.section').forEach((s) => s.classList.remove('active'));
      btn.classList.add('active');
      document.getElementById('sec-' + btn.dataset.sec).classList.add('active');
      positionDockPill();
      if (btn.dataset.sec === 'theme') {
        syncPreviewScale();
        refreshLivePreview();
      }
    });
  });

  const bindEnterClick = (id, btnId) => {
    const inp = document.getElementById(id);
    if (!inp) return;
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        const btn = document.getElementById(btnId);
        if (btn) btn.click();
      }
    });
  };
  bindEnterClick('newPattern', 'addRuleBtn');
  bindEnterClick('newPin', 'addRuleBtn');
  bindEnterClick('curMasterPass', 'saveMasterOptionsBtn');
  bindEnterClick('newMasterPass', 'saveMasterOptionsBtn');
  bindEnterClick('confMasterPass', 'saveMasterOptionsBtn');
  bindEnterClick('recMasterNew', 'confirmRecMasterBtn');
  bindEnterClick('recMasterConf', 'confirmRecMasterBtn');
  bindEnterClick('sq1Answer', 'saveSqBtn');
  bindEnterClick('sq2Answer', 'saveSqBtn');
  bindEnterClick('sqMasterCheck', 'saveSqBtn');

  // Wire all password eye buttons with SVG swap
  document.querySelectorAll('[data-eye]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = document.getElementById(btn.dataset.eye);
      if (!target) return;
      const show = target.type === 'password';
      target.type = show ? 'text' : 'password';
      btn.innerHTML = show ? EYE_OFF : EYE_OPEN;
    });
  });

  const formatIdle = (m) => (m === -1 || m === 0 ? 'Never' : m + ' min');

  const syncAddRuleDefaultsUi = () => {
    const globalHide = Boolean(config.settings && (config.settings.stealthCloakGlobal || config.settings.stealthHideDomain));
    const newRuleCloakEl = document.getElementById('newRuleCloak');
    if (newRuleCloakEl) {
      const defOpt = newRuleCloakEl.querySelector('option[value="default"]');
      if (defOpt) defOpt.textContent = (globalHide ? 'Hidden' : 'Off') + ' (Global)';
      if (newRuleCloakEl._latchRefresh) newRuleCloakEl._latchRefresh();
    }
    const globalTabSwitch = Boolean(config.settings && config.settings.lockOnTabSwitch);
    const newRuleTabSwitchEl = document.getElementById('newRuleTabSwitch');
    if (newRuleTabSwitchEl) {
      const defOpt = newRuleTabSwitchEl.querySelector('option[value="default"]');
      if (defOpt) defOpt.textContent = (globalTabSwitch ? 'On' : 'Off') + ' (Global)';
      if (newRuleTabSwitchEl._latchRefresh) newRuleTabSwitchEl._latchRefresh();
    }
    const globalMutePause = Boolean(config.settings && config.settings.muteAndPauseOnLock);
    const newRuleMutePauseEl = document.getElementById('newRuleMutePause');
    if (newRuleMutePauseEl) {
      const defOpt = newRuleMutePauseEl.querySelector('option[value="default"]');
      if (defOpt) defOpt.textContent = (globalMutePause ? 'On' : 'Off') + ' (Global)';
      if (newRuleMutePauseEl._latchRefresh) newRuleMutePauseEl._latchRefresh();
    }
  };

  const toggleAddOptsBtn = document.getElementById('toggleAddOptsBtn');
  const addRuleOpts = document.getElementById('addRuleOpts');
  let addOptsSettleTimer = null;
  const setAddOptsOpen = (open) => {
    if (!addRuleOpts || !toggleAddOptsBtn) return;
    if (addOptsSettleTimer) {
      clearTimeout(addOptsSettleTimer);
      addOptsSettleTimer = null;
    }
    if (open) {
      addRuleOpts.classList.remove('settled');
      void addRuleOpts.offsetHeight;
      addRuleOpts.classList.add('open');
      toggleAddOptsBtn.classList.add('active');
      toggleAddOptsBtn.setAttribute('aria-expanded', 'true');
      addOptsSettleTimer = setTimeout(() => {
        addOptsSettleTimer = null;
        if (addRuleOpts.classList.contains('open')) {
          addRuleOpts.classList.add('settled');
        }
      }, 300);
    } else {
      addRuleOpts.classList.remove('settled');
      void addRuleOpts.offsetHeight;
      addRuleOpts.classList.remove('open');
      toggleAddOptsBtn.classList.remove('active');
      toggleAddOptsBtn.setAttribute('aria-expanded', 'false');
    }
  };
  toggleAddOptsBtn.addEventListener('click', () => {
    setAddOptsOpen(!addRuleOpts.classList.contains('open'));
  });

  const newPatternEl = document.getElementById('newPattern');
  const clearPatternBtn = document.getElementById('clearPatternBtn');
  const syncClearPatternBtn = () => {
    if (clearPatternBtn && newPatternEl) {
      clearPatternBtn.classList.toggle('visible', Boolean(newPatternEl.value));
    }
  };
  if (newPatternEl) {
    newPatternEl.addEventListener('input', () => {
      document.getElementById('ruleFormErr').textContent = '';
      syncClearPatternBtn();
    });
  }
  if (clearPatternBtn && newPatternEl) {
    clearPatternBtn.addEventListener('click', () => {
      newPatternEl.value = '';
      syncClearPatternBtn();
      newPatternEl.focus();
    });
  }

  function positionPopoverEl(pop, triggerEl, alignRight, lockDirection = false) {
    if (!pop || !triggerEl) return;
    const rect = triggerEl.getBoundingClientRect();
    const popWidth = 240;
    const estHeight = pop.offsetHeight || 275;
    const rawLeft = alignRight ? (rect.right - popWidth) : rect.left;
    const left = Math.max(12, Math.min(window.innerWidth - popWidth - 12, rawLeft));
    const spaceBelow = window.innerHeight - rect.bottom - 12;
    const spaceAbove = rect.top - 12;
    const computedOpenAbove = spaceBelow < estHeight && spaceAbove > spaceBelow;
    const openAbove = lockDirection && pop.dataset.openAbove
      ? pop.dataset.openAbove === '1'
      : computedOpenAbove;
    pop.dataset.openAbove = openAbove ? '1' : '0';
    pop.style.left = left + 'px';
    if (openAbove) {
      pop.style.top = 'auto';
      pop.style.bottom = Math.max(12, window.innerHeight - rect.top + 10) + 'px';
    } else {
      pop.style.bottom = 'auto';
      pop.style.top = Math.min(window.innerHeight - estHeight - 12, rect.bottom + 10) + 'px';
    }
  }

  function closeColorPopover(pop) {
    if (!pop) return;
    const wasOpen = pop.classList.contains('open');
    pop.classList.remove('open');
    delete pop.dataset.openAbove;
    if (pop._triggerEl) pop._triggerEl.classList.remove('open');
    if (wasOpen && typeof pop._onClose === 'function') {
      pop._onClose();
    }
  }

  function closeAllColorPopovers() {
    document.querySelectorAll('.color-popover.open').forEach((p) => closeColorPopover(p));
    document.querySelectorAll('.site-color-pill.open, .inline-color-btn.open, #colorPickerTrigger.open, #darkBgPickerTrigger.open').forEach((b) => b.classList.remove('open'));
  }

  window.addEventListener('scroll', () => {
    document.querySelectorAll('.color-popover.portal-pop.open').forEach((pop) => {
      if (pop._triggerEl && document.body.contains(pop._triggerEl)) {
        positionPopoverEl(pop, pop._triggerEl, pop.dataset.alignRight === '1', true);
      } else {
        closeColorPopover(pop);
      }
    });
  }, true);
  window.addEventListener('resize', () => {
    document.querySelectorAll('.color-popover.portal-pop.open').forEach((pop) => {
      if (pop._triggerEl && document.body.contains(pop._triggerEl)) {
        positionPopoverEl(pop, pop._triggerEl, pop.dataset.alignRight === '1', true);
      } else {
        closeColorPopover(pop);
      }
    });
  });

  function createColorPopover({
    triggerEl,
    alignRight = false,
    getColor,
    getIsAuto,
    resetLabel,
    getThemeColor,
    getIsThemeSelected,
    themeLabel,
    onSelectThemeColor,
    onColorChange,
    onResetAuto,
    onClose,
    ownerScope,
  }) {
    const pop = document.createElement('div');
    pop.className = 'color-popover portal-pop' + (alignRight ? '' : ' align-left');
    pop.dataset.alignRight = alignRight ? '1' : '0';
    if (ownerScope) pop.dataset.ownerScope = ownerScope;
    pop._triggerEl = triggerEl;
    pop._onClose = onClose || null;
    pop.addEventListener('mousedown', (e) => e.stopPropagation());

    const pad = document.createElement('div');
    pad.className = 'sv-pad';
    const whiteGrad = document.createElement('div');
    whiteGrad.setAttribute('style', 'position:absolute;inset:0;background:linear-gradient(to right, #FFFFFF, transparent);');
    const blackGrad = document.createElement('div');
    blackGrad.setAttribute('style', 'position:absolute;inset:0;background:linear-gradient(to top, #000000, transparent);');
    const knob = document.createElement('div');
    knob.className = 'sv-knob';
    pad.appendChild(whiteGrad);
    pad.appendChild(blackGrad);
    pad.appendChild(knob);

    const hue = document.createElement('input');
    hue.type = 'range';
    hue.className = 'hue-range';
    hue.min = '0';
    hue.max = '359';
    hue.setAttribute('aria-label', 'Hue');

    const hexRow = document.createElement('div');
    hexRow.className = 'row';
    hexRow.style.gap = '8px';
    hexRow.style.flexWrap = 'nowrap';
    const popSwatch = document.createElement('span');
    popSwatch.setAttribute('style', 'width:28px;height:28px;border-radius:8px;flex-shrink:0;border:1px solid var(--border);');
    const hexInp = document.createElement('input');
    hexInp.type = 'text';
    hexInp.maxLength = 7;
    hexInp.setAttribute('aria-label', 'Hex color code');
    hexInp.setAttribute('style', 'flex:1;min-width:0;padding:6px 10px;border-radius:8px;font-size:12px;text-transform:uppercase;');
    hexRow.appendChild(popSwatch);
    hexRow.appendChild(hexInp);

    pop.appendChild(pad);
    pop.appendChild(hue);
    pop.appendChild(hexRow);

    let themeBtn = null;
    let themeBtnDot = null;
    if (typeof onSelectThemeColor === 'function') {
      themeBtn = document.createElement('button');
      themeBtn.type = 'button';
      themeBtn.className = 'popover-reset-btn';
      themeBtnDot = document.createElement('span');
      themeBtnDot.setAttribute('style', 'width:10px;height:10px;border-radius:999px;border:1px solid var(--border);flex-shrink:0;');
      const themeBtnLbl = document.createElement('span');
      themeBtnLbl.textContent = themeLabel || 'Use Theme Color';
      themeBtn.appendChild(themeBtnDot);
      themeBtn.appendChild(themeBtnLbl);
      themeBtn.onclick = () => {
        closeColorPopover(pop);
        onSelectThemeColor();
      };
      pop.appendChild(themeBtn);
    }

    let resetBtn = null;
    if (typeof onResetAuto === 'function') {
      resetBtn = document.createElement('button');
      resetBtn.type = 'button';
      resetBtn.className = 'popover-reset-btn';
      resetBtn.textContent = resetLabel || 'Reset to Auto';
      resetBtn.onclick = () => {
        closeColorPopover(pop);
        onResetAuto();
      };
      pop.appendChild(resetBtn);
    }

    let hsv = hexToHsv(getColor());
    let isDraggingPad = false;
    const syncPopUi = (syncHsv) => {
      const curHex = getColor().toUpperCase();
      if (syncHsv) {
        const parsed = hexToHsv(curHex);
        hsv = parsed.s === 0 ? { ...parsed, h: hsv.h } : parsed;
      }
      pad.style.backgroundColor = hsvToHex(hsv.h, 100, 100);
      knob.style.left = hsv.s + '%';
      knob.style.top = (100 - hsv.v) + '%';
      knob.style.backgroundColor = curHex;
      hue.value = String(hsv.h);
      popSwatch.style.backgroundColor = curHex;
      if (document.activeElement !== hexInp) hexInp.value = curHex;
      if (themeBtn && themeBtnDot) {
        const tHex = typeof getThemeColor === 'function' ? getThemeColor() : ((config.appearance && config.appearance.accentColor) || '#E07A4B');
        themeBtnDot.style.backgroundColor = tHex;
        themeBtn.classList.toggle('active', Boolean(getIsThemeSelected && getIsThemeSelected()));
      }
      if (resetBtn && getIsAuto) {
        resetBtn.style.display = getIsAuto() ? 'none' : 'inline-flex';
      }
    };
    syncPopUi(true);

    const updateFromPad = (clientX, clientY) => {
      const rect = pad.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const s = Math.max(0, Math.min(100, ((clientX - rect.left) / rect.width) * 100));
      const v = Math.max(0, Math.min(100, (1 - (clientY - rect.top) / rect.height) * 100));
      hsv = { h: hsv.h, s: Math.round(s), v: Math.round(v) };
      onColorChange(hsvToHex(hsv.h, hsv.s, hsv.v));
      syncPopUi(false);
    };

    pad.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (document.activeElement === hexInp) hexInp.blur();
      isDraggingPad = true;
      try { pad.setPointerCapture(e.pointerId); } catch (_) {}
      updateFromPad(e.clientX, e.clientY);
    });
    pad.addEventListener('pointermove', (e) => {
      if (!isDraggingPad && (e.buttons & 1) !== 1) return;
      updateFromPad(e.clientX, e.clientY);
    });
    const endPadDrag = (e) => {
      isDraggingPad = false;
      try {
        if (pad.hasPointerCapture(e.pointerId)) pad.releasePointerCapture(e.pointerId);
      } catch (_) {}
    };
    pad.addEventListener('pointerup', endPadDrag);
    pad.addEventListener('pointercancel', endPadDrag);
    hue.addEventListener('input', () => {
      hsv = { ...hsv, h: Number(hue.value) };
      onColorChange(hsvToHex(hsv.h, hsv.s, hsv.v));
      syncPopUi(false);
    });
    hexInp.addEventListener('input', () => {
      const upper = hexInp.value.toUpperCase();
      hexInp.value = upper;
      if (/^#[0-9A-F]{6}$/.test(upper)) {
        const parsed = hexToHsv(upper);
        hsv = parsed.s === 0 ? { ...parsed, h: hsv.h } : parsed;
        onColorChange(upper);
        syncPopUi(false);
      }
    });

    document.body.appendChild(pop);

    triggerEl.addEventListener('click', (e) => {
      e.stopPropagation();
      const wasOpen = pop.classList.contains('open');
      closeAllColorPopovers();
      if (!wasOpen) {
        syncPopUi(true);
        positionPopoverEl(pop, triggerEl, alignRight, false);
        pop.classList.add('open');
        triggerEl.classList.add('open');
      }
    });

    return { pop, syncPopUi };
  }

  const newRuleColorWrap = document.getElementById('newRuleColorWrap');
  let syncNewRuleColorBtn = () => {};
  if (newRuleColorWrap) {
    const nrBtn = document.createElement('button');
    nrBtn.type = 'button';
    nrBtn.className = 'inline-color-btn';
    nrBtn.setAttribute('aria-label', 'Pick lock screen color for new rule');
    const nrSwatch = document.createElement('span');
    nrSwatch.className = 'inline-color-swatch';
    const nrLbl = document.createElement('span');
    nrLbl.className = 'inline-color-label';
    nrBtn.appendChild(nrSwatch);
    nrBtn.appendChild(nrLbl);

    syncNewRuleColorBtn = () => {
      const accentHex = ((config.appearance && config.appearance.accentColor) || '#E07A4B').toUpperCase();
      if (newRuleColorMode === 'auto') {
        nrSwatch.style.background = 'conic-gradient(from 45deg, ' + accentHex + ', #F59E0B, #10B981, #3B82F6, ' + accentHex + ')';
        nrLbl.textContent = 'Auto';
      } else if (newRuleColorMode === 'theme') {
        nrSwatch.style.background = '';
        nrSwatch.style.backgroundColor = accentHex;
        nrLbl.textContent = 'Theme';
      } else {
        nrSwatch.style.background = '';
        nrSwatch.style.backgroundColor = (newRuleCustomColor || accentHex).toUpperCase();
        nrLbl.textContent = (newRuleCustomColor || accentHex).toUpperCase();
      }
    };
    syncNewRuleColorBtn();

    createColorPopover({
      triggerEl: nrBtn,
      alignRight: true,
      getColor: () =>
        (newRuleColorMode === 'custom' && newRuleCustomColor
          ? newRuleCustomColor
          : (config.appearance && config.appearance.accentColor) || '#E07A4B'
        ).toUpperCase(),
      getIsAuto: () => newRuleColorMode === 'auto',
      resetLabel: 'Use Auto Site Color',
      getThemeColor: () => ((config.appearance && config.appearance.accentColor) || '#E07A4B').toUpperCase(),
      getIsThemeSelected: () => newRuleColorMode === 'theme',
      themeLabel: 'Use Theme Color',
      onSelectThemeColor: () => {
        newRuleColorMode = 'theme';
        newRuleCustomColor = null;
        syncNewRuleColorBtn();
      },
      onColorChange: (hex) => {
        newRuleColorMode = 'custom';
        newRuleCustomColor = hex;
        syncNewRuleColorBtn();
      },
      onResetAuto: () => {
        newRuleColorMode = 'auto';
        newRuleCustomColor = null;
        syncNewRuleColorBtn();
      },
      ownerScope: 'add-rule',
    });

    newRuleColorWrap.appendChild(nrBtn);
  }

  function syncBadgeEl(parent, labelText) {
    if (!parent) return;
    const existing = parent.querySelector('.edited-tag');
    if (labelText) {
      if (existing) {
        if (existing.textContent !== labelText) existing.textContent = labelText;
      } else {
        parent.appendChild(createEditedTag(labelText));
      }
    } else if (existing) {
      existing.remove();
    }
  }

  function getGuardsSnapshot() {
    const themeAccent = ((config.appearance && config.appearance.accentColor) || '#E07A4B').toUpperCase();
    const globalIdle = Number((config.settings && config.settings.globalIdleMinutes) || 0);
    const globalHide = Boolean(config.settings && (config.settings.stealthCloakGlobal || config.settings.stealthHideDomain));
    const globalTabSwitch = Boolean(config.settings && config.settings.lockOnTabSwitch);

    const profileAuthType = config.auth.profileLockAuthType === 'custom-pin' ? 'custom-pin' : 'master';
    const hasProfilePin = Boolean(config.auth.profileLockPinHash && config.auth.profileLockPinSalt);
    const settingsAuthType = config.auth.settingsLockAuthType === 'custom-pin' ? 'custom-pin' : 'master';
    const hasSettingsPin = Boolean(config.auth.settingsLockPinHash && config.auth.settingsLockPinSalt);
    const settingsIdleVal = Number((config.settings && config.settings.settingsLockIdleMinutes) || 0);
    const settingsEffectiveIdle = LatchCrypto.resolveIdleLimit(settingsIdleVal, globalIdle);
    const settingsStealthMode =
      config.settings.settingsLockStealthMode === 'hide' || config.settings.settingsLockStealthMode === 'show'
        ? config.settings.settingsLockStealthMode
        : 'default';
    const settingsEffectiveStealth = settingsStealthMode === 'hide' ? true : settingsStealthMode === 'show' ? false : globalHide;
    const settingsTabSwitchMode =
      config.settings.settingsLockOnTabSwitchMode === 'on' || config.settings.settingsLockOnTabSwitchMode === 'off'
        ? config.settings.settingsLockOnTabSwitchMode
        : 'default';
    const settingsEffectiveTabSwitch = LatchCrypto.resolveRuleTabSwitch(settingsTabSwitchMode, config.settings);

    const extAuthType = config.auth.extensionsGuardAuthType === 'custom-pin' ? 'custom-pin' : 'master';
    const hasExtPin = Boolean(config.auth.extensionsGuardPinHash && config.auth.extensionsGuardPinSalt);
    const extIdleVal = Number((config.settings && config.settings.extensionsGuardIdleMinutes) || 0);
    const extEffectiveIdle = LatchCrypto.resolveIdleLimit(extIdleVal, globalIdle);
    const extStealthMode =
      config.settings.extensionsGuardStealthMode === 'hide' || config.settings.extensionsGuardStealthMode === 'show'
        ? config.settings.extensionsGuardStealthMode
        : 'default';
    const extEffectiveStealth = extStealthMode === 'hide' ? true : extStealthMode === 'show' ? false : globalHide;
    const extTabSwitchMode =
      config.settings.extensionsGuardOnTabSwitchMode === 'on' || config.settings.extensionsGuardOnTabSwitchMode === 'off'
        ? config.settings.extensionsGuardOnTabSwitchMode
        : 'default';
    const extEffectiveTabSwitch = LatchCrypto.resolveRuleTabSwitch(extTabSwitchMode, config.settings);

    return {
      themeAccent,
      globalIdle,
      globalHide,
      globalTabSwitch,
      guards: [
        {
          id: 'profile',
          title: 'Lock browser profile on startup',
          subtitle:
            (profileAuthType === 'custom-pin'
              ? (hasProfilePin ? 'Dedicated password' : 'Master (Password not set)')
              : 'Master') +
            ' · ' + (config.settings.lockProfileOnStartup ? 'Active on startup' : 'Manual lock only') +
            (config.settings.profileLockColor ? ' · ' + config.settings.profileLockColor.toUpperCase() : ''),
          enabled: Boolean(config.settings.lockProfileOnStartup),
          onToggle: (v) => {
            config.settings.lockProfileOnStartup = v;
          },
          authType: profileAuthType,
          hasPin: hasProfilePin,
          customOptionLabel: 'Dedicated Password',
          setAuthMode: (modeVal) => {
            if (modeVal === 'master') {
              config.auth.profileLockAuthType = 'master';
              config.auth.profileLockPinHash = null;
              config.auth.profileLockPinSalt = null;
            } else {
              config.auth.profileLockAuthType = 'custom-pin';
            }
          },
          savePin: async (secret) => {
            const salt = LatchCrypto.generateSalt();
            config.auth.profileLockPinSalt = salt;
            config.auth.profileLockPinHash = await LatchCrypto.hashSecret(secret, salt);
            config.auth.profileLockAuthType = 'custom-pin';
          },
          customColor: config.settings.profileLockColor || null,
          setColor: (hex) => {
            config.settings.profileLockColor = hex;
          },
        },
        {
          id: 'settings',
          title: 'Lock extension settings with Master Password',
          subtitle:
            (settingsAuthType === 'custom-pin'
              ? (hasSettingsPin ? 'Custom password' : 'Master (Password not set)')
              : 'Master') +
            ' · ' + (settingsIdleVal === 0 ? 'Global (' + formatIdle(settingsEffectiveIdle) + ')' : formatIdle(settingsIdleVal)) +
            (settingsEffectiveTabSwitch ? ' · Lock on tab switch' : '') +
            (settingsEffectiveStealth ? ' · Title & domain hidden' : '') +
            (config.settings.settingsLockColor ? ' · ' + config.settings.settingsLockColor.toUpperCase() : ''),
          enabled: Boolean(config.settings.lockSettingsWithMaster),
          onToggle: (v) => {
            config.settings.lockSettingsWithMaster = v;
          },
          authType: settingsAuthType,
          hasPin: hasSettingsPin,
          customOptionLabel: 'Custom Password',
          setAuthMode: (modeVal) => {
            if (modeVal === 'master') {
              config.auth.settingsLockAuthType = 'master';
              config.auth.settingsLockPinHash = null;
              config.auth.settingsLockPinSalt = null;
            } else {
              config.auth.settingsLockAuthType = 'custom-pin';
            }
          },
          savePin: async (secret) => {
            const salt = LatchCrypto.generateSalt();
            config.auth.settingsLockPinSalt = salt;
            config.auth.settingsLockPinHash = await LatchCrypto.hashSecret(secret, salt);
            config.auth.settingsLockAuthType = 'custom-pin';
          },
          customColor: config.settings.settingsLockColor || null,
          setColor: (hex) => {
            config.settings.settingsLockColor = hex;
          },
          idleVal: settingsIdleVal,
          setIdle: (val) => {
            config.settings.settingsLockIdleMinutes = val;
          },
          stealthVal: settingsStealthMode,
          setStealth: (modeVal) => {
            config.settings.settingsLockStealthMode = modeVal;
          },
          tabSwitchVal: settingsTabSwitchMode,
          setTabSwitch: (modeVal) => {
            config.settings.settingsLockOnTabSwitchMode = modeVal;
          },
        },
        {
          id: 'extensions',
          title: "Password-protect browser's Extensions page",
          subtitle:
            (extAuthType === 'custom-pin'
              ? (hasExtPin ? 'Custom password' : 'Master (Password not set)')
              : 'Master') +
            ' · ' + (extIdleVal === 0 ? 'Global (' + formatIdle(extEffectiveIdle) + ')' : formatIdle(extIdleVal)) +
            (extEffectiveTabSwitch ? ' · Lock on tab switch' : '') +
            (extEffectiveStealth ? ' · Title & domain hidden' : '') +
            (config.settings.extensionsGuardColor ? ' · ' + config.settings.extensionsGuardColor.toUpperCase() : ''),
          enabled: Boolean(config.settings.guardExtensionsPage),
          onToggle: (v) => {
            config.settings.guardExtensionsPage = v;
          },
          authType: extAuthType,
          hasPin: hasExtPin,
          customOptionLabel: 'Custom Password',
          setAuthMode: (modeVal) => {
            if (modeVal === 'master') {
              config.auth.extensionsGuardAuthType = 'master';
              config.auth.extensionsGuardPinHash = null;
              config.auth.extensionsGuardPinSalt = null;
            } else {
              config.auth.extensionsGuardAuthType = 'custom-pin';
            }
          },
          savePin: async (secret) => {
            const salt = LatchCrypto.generateSalt();
            config.auth.extensionsGuardPinSalt = salt;
            config.auth.extensionsGuardPinHash = await LatchCrypto.hashSecret(secret, salt);
            config.auth.extensionsGuardAuthType = 'custom-pin';
          },
          customColor: config.settings.extensionsGuardColor || null,
          setColor: (hex) => {
            config.settings.extensionsGuardColor = hex;
          },
          idleVal: extIdleVal,
          setIdle: (val) => {
            config.settings.extensionsGuardIdleMinutes = val;
          },
          stealthVal: extStealthMode,
          setStealth: (modeVal) => {
            config.settings.extensionsGuardStealthMode = modeVal;
          },
          tabSwitchVal: extTabSwitchMode,
          setTabSwitch: (modeVal) => {
            config.settings.extensionsGuardOnTabSwitchMode = modeVal;
          },
        },
      ],
    };
  }

  function createGuardEntry(guardId) {
    const entry = document.createElement('div');
    entry.className = 'rule-entry';
    entry.dataset.guardId = guardId;

    const row = document.createElement('div');
    row.className = 'rule-row';

    const left = document.createElement('div');
    left.style.display = 'flex';
    left.style.alignItems = 'center';
    left.style.gap = '12px';
    left.style.minWidth = '0';

    const dot = document.createElement('span');
    dot.className = 'site-dot';

    const info = document.createElement('div');
    info.style.minWidth = '0';
    const titleRow = document.createElement('div');
    titleRow.style.display = 'flex';
    titleRow.style.alignItems = 'center';
    titleRow.style.gap = '8px';
    titleRow.style.minWidth = '0';
    const titleEl = document.createElement('div');
    titleEl.style.fontWeight = '600';
    titleEl.style.fontSize = '14px';
    titleEl.style.overflow = 'hidden';
    titleEl.style.textOverflow = 'ellipsis';
    titleEl.style.whiteSpace = 'nowrap';
    titleRow.appendChild(titleEl);

    const subEl = document.createElement('div');
    subEl.style.fontSize = '12px';
    subEl.style.color = 'var(--muted)';
    subEl.style.marginTop = '2px';

    info.appendChild(titleRow);
    info.appendChild(subEl);
    left.appendChild(dot);
    left.appendChild(info);

    const right = document.createElement('div');
    right.className = 'row';
    right.style.gap = '10px';
    right.style.flexShrink = '0';

    const cfgBtn = document.createElement('button');
    cfgBtn.type = 'button';
    cfgBtn.className = 'btn-ghost';
    cfgBtn.setAttribute('aria-expanded', 'false');
    cfgBtn.innerHTML = SLIDERS_SVG + '<span>Configure</span>';

    const chk = document.createElement('input');
    chk.type = 'checkbox';
    chk.className = 'latch-toggle';

    right.appendChild(cfgBtn);
    right.appendChild(chk);
    row.appendChild(left);
    row.appendChild(right);
    entry.appendChild(row);

    let latestModel = null;
    let latestSnap = null;
    let drawerWrap = null;
    let drawer = null;
    let drawerCtrl = null;

    const refreshSelfOnly = () => {
      const snap = getGuardsSnapshot();
      const model = snap.guards.find((item) => item.id === guardId);
      if (model) entry._sync(model, snap);
    };

    cfgBtn.onclick = () => {
      const isExpanded = expandedGuardId === guardId;
      if (isExpanded) {
        expandedGuardId = null;
        editingGuardPinId = null;
        guardPinFeedback = null;
      } else {
        expandedGuardId = guardId;
        editingGuardPinId = null;
        if (guardPinFeedback && guardPinFeedback.guardId !== guardId) guardPinFeedback = null;
      }
      renderGuards();
    };

    chk.onchange = () => {
      if (!latestModel) return;
      latestModel.onToggle(chk.checked);
      syncSecurityControls();
      syncSecurityUi();
      refreshSelfOnly();
      updateSaveBar();
    };

    const mountDrawer = (g, snap) => {
      drawerWrap = document.createElement('div');
      drawerWrap.className = 'rule-drawer-collapse';
      const drawerClip = document.createElement('div');
      drawerClip.className = 'rule-drawer-clip';
      drawer = document.createElement('div');
      drawer.className = 'rule-drawer';
      const inner = document.createElement('div');
      inner.className = 'rule-drawer-inner';
      const stack = document.createElement('div');
      stack.className = 'cfg-stack';

      const guardFeedbackEl = document.createElement('div');
      const syncGuardFeedbackEl = () => {
        if (guardPinFeedback && guardPinFeedback.guardId === guardId && guardPinFeedback.type === 'error') {
          guardFeedbackEl.className = '';
          guardFeedbackEl.style.display = 'block';
          guardFeedbackEl.style.fontSize = '12px';
          guardFeedbackEl.style.marginTop = '4px';
          guardFeedbackEl.style.fontWeight = '500';
          guardFeedbackEl.style.color = '#ef4444';
          guardFeedbackEl.textContent = guardPinFeedback.text;
        } else {
          guardFeedbackEl.className = '';
          guardFeedbackEl.style.display = 'none';
          guardFeedbackEl.textContent = '';
        }
      };

      // Row 1: Unlock
      const authRow = document.createElement('div');
      authRow.className = 'cfg-row cfg-row-col';
      const authLine = document.createElement('div');
      authLine.className = 'cfg-row-line';
      const authLbl = document.createElement('div');
      authLbl.className = 'cfg-label';
      const authSpan = document.createElement('span');
      authSpan.textContent = 'Unlock';
      authLbl.appendChild(authSpan);

      const authCtrl = document.createElement('div');
      authCtrl.className = 'cfg-ctrl';
      const authSel = document.createElement('select');
      [
        { v: 'master', l: 'Master Password' },
        { v: 'custom-pin', l: g.customOptionLabel },
      ].forEach((o) => {
        const opt = document.createElement('option');
        opt.value = o.v;
        opt.textContent = o.l;
        authSel.appendChild(opt);
      });
      authCtrl.appendChild(authSel);
      if (window.LatchDropdown) {
        window.LatchDropdown.enhance(authSel, {
          variant: 'default',
          menuAlign: 'right',
          minMenuWidth: 168,
        });
      }

      const pwWrap = document.createElement('div');
      pwWrap.className = 'pw-box';
      pwWrap.style.width = '112px';
      pwWrap.style.height = '34px';
      pwWrap.style.flexShrink = '0';
      pwWrap.style.borderRadius = '12px';
      const pinInp = document.createElement('input');
      pinInp.type = 'password';
      pinInp.style.padding = '5px 2px 5px 10px';
      pinInp.style.fontSize = '12px';
      const eyeBtn = document.createElement('button');
      eyeBtn.type = 'button';
      eyeBtn.className = 'pw-eye';
      eyeBtn.style.padding = '4px 6px';
      eyeBtn.innerHTML = EYE_OPEN;
      eyeBtn.onclick = () => {
        const show = pinInp.type === 'password';
        pinInp.type = show ? 'text' : 'password';
        eyeBtn.innerHTML = show ? EYE_OFF : EYE_OPEN;
      };
      pwWrap.appendChild(pinInp);
      pwWrap.appendChild(eyeBtn);

      const saveBtn = document.createElement('button');
      saveBtn.type = 'button';
      saveBtn.className = 'btn-primary';
      saveBtn.style.height = '34px';
      saveBtn.style.padding = '0 12px';
      saveBtn.style.borderRadius = '12px';
      saveBtn.style.flexShrink = '0';

      const guardPinHintEl = document.createElement('div');
      guardPinHintEl.style.fontSize = '11px';
      guardPinHintEl.style.fontWeight = '500';
      guardPinHintEl.style.color = '#d97706';
      guardPinHintEl.style.textAlign = 'right';
      guardPinHintEl.style.display = 'none';

      pinInp.addEventListener('input', () => {
        const v = pinInp.value.trim();
        if (guardPinFeedback && guardPinFeedback.guardId === guardId) {
          guardPinFeedback = null;
          syncGuardFeedbackEl();
        }
        if (v.length > 0 && v.length < 4) {
          guardPinHintEl.textContent = 'Min 4 chars (' + v.length + '/4)';
          guardPinHintEl.style.display = 'block';
        } else {
          guardPinHintEl.style.display = 'none';
        }
      });
      saveBtn.onclick = async () => {
        const val = pinInp.value.trim();
        if (val.length < 4) {
          guardPinFeedback = {
            guardId,
            type: 'error',
            text: 'Password must be at least 4 characters.',
          };
          syncGuardFeedbackEl();
          pinInp.focus();
          return;
        }
        if (latestModel) await latestModel.savePin(val);
        pinInp.value = '';
        pinInp.type = 'password';
        eyeBtn.innerHTML = EYE_OPEN;
        guardPinHintEl.style.display = 'none';
        editingGuardPinId = null;
        guardPinFeedback = null;
        refreshSelfOnly();
        updateSaveBar();
      };
      pinInp.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          saveBtn.click();
        }
      });

      authSel.onchange = () => {
        guardPinFeedback = null;
        if (!latestModel) return;
        if (authSel.value === 'master') {
          latestModel.setAuthMode('master');
          pinInp.value = '';
          pinInp.type = 'password';
          eyeBtn.innerHTML = EYE_OPEN;
          guardPinHintEl.style.display = 'none';
          editingGuardPinId = null;
        } else {
          latestModel.setAuthMode('custom-pin');
          editingGuardPinId = guardId;
        }
        refreshSelfOnly();
        updateSaveBar();
      };

      authCtrl.appendChild(pwWrap);
      authCtrl.appendChild(saveBtn);
      authLine.appendChild(authLbl);
      authLine.appendChild(authCtrl);
      authRow.appendChild(authLine);
      authRow.appendChild(guardPinHintEl);
      stack.appendChild(authRow);

      // Row 2: Auto-lock
      const hasIdle = typeof g.idleVal === 'number' && typeof g.setIdle === 'function';
      const idleRow = document.createElement('div');
      idleRow.className = 'cfg-row';
      if (!hasIdle) idleRow.style.opacity = '0.5';
      const idleLbl = document.createElement('div');
      idleLbl.className = 'cfg-label';
      const idleSpan = document.createElement('span');
      idleSpan.textContent = 'Auto-lock';
      idleLbl.appendChild(idleSpan);
      const idleCtrl = createIdleControl({
        value: hasIdle ? g.idleVal : -1,
        allowGlobal: true,
        disabled: !hasIdle,
        disabledLabel: 'Startup & manual only',
        ariaLabel: 'Auto-lock after inactivity for ' + g.title,
        onChange: (val) => {
          if (!hasIdle || !latestModel || typeof latestModel.setIdle !== 'function') return;
          latestModel.setIdle(val);
          refreshSelfOnly();
          updateSaveBar();
        },
        onCommit: () => {
          refreshSelfOnly();
        },
      });
      idleRow.appendChild(idleLbl);
      idleRow.appendChild(idleCtrl);
      stack.appendChild(idleRow);

      // Row 3: Color
      const colorRow = document.createElement('div');
      colorRow.className = 'cfg-row';
      const colorLbl = document.createElement('div');
      colorLbl.className = 'cfg-label';
      const colorTitle = document.createElement('span');
      colorTitle.textContent = 'Color';
      colorLbl.appendChild(colorTitle);

      const colorWrap = document.createElement('div');
      colorWrap.style.position = 'relative';
      colorWrap.style.display = 'inline-flex';
      colorWrap.style.alignItems = 'center';
      const colorTrigger = document.createElement('button');
      colorTrigger.type = 'button';
      colorTrigger.className = 'site-color-pill';
      colorTrigger.setAttribute('aria-label', 'Lock screen color for ' + g.title);
      const colorLeftTxt = document.createElement('span');
      colorLeftTxt.style.color = 'var(--muted)';
      colorLeftTxt.textContent = 'Color';
      const colorRightWrap = document.createElement('span');
      colorRightWrap.style.display = 'inline-flex';
      colorRightWrap.style.alignItems = 'center';
      colorRightWrap.style.gap = '8px';
      const colorDot = document.createElement('span');
      colorDot.style.width = '14px';
      colorDot.style.height = '14px';
      colorDot.style.borderRadius = '999px';
      colorDot.style.border = '1px solid var(--border)';
      colorDot.style.flexShrink = '0';
      const colorHexTxt = document.createElement('span');
      colorHexTxt.style.fontVariantNumeric = 'tabular-nums';
      colorRightWrap.appendChild(colorDot);
      colorRightWrap.appendChild(colorHexTxt);
      colorTrigger.appendChild(colorLeftTxt);
      colorTrigger.appendChild(colorRightWrap);

      const colorPopCtrl = createColorPopover({
        triggerEl: colorTrigger,
        alignRight: true,
        getColor: () => ((latestModel && latestModel.customColor) || (latestSnap && latestSnap.themeAccent) || '#E07A4B').toUpperCase(),
        getIsAuto: () => !(latestModel && latestModel.customColor),
        resetLabel: 'Use Theme Accent',
        onColorChange: (hex) => {
          if (!latestModel) return;
          latestModel.setColor(hex);
          latestModel.customColor = hex;
          refreshSelfOnly();
          updateSaveBar();
        },
        onResetAuto: () => {
          if (!latestModel) return;
          latestModel.setColor(null);
          latestModel.customColor = null;
          refreshSelfOnly();
          updateSaveBar();
        },
        ownerScope: 'guards',
      });

      colorWrap.appendChild(colorTrigger);
      colorRow.appendChild(colorLbl);
      colorRow.appendChild(colorWrap);
      stack.appendChild(colorRow);

      // Row 4: Hide title & domain
      const hasStealth = g.stealthVal !== undefined && typeof g.setStealth === 'function';
      const cloakRow = document.createElement('div');
      cloakRow.className = 'cfg-row';
      if (!hasStealth) cloakRow.style.opacity = '0.5';
      const cloakLbl = document.createElement('div');
      cloakLbl.className = 'cfg-label';
      const cloakSpan = document.createElement('span');
      cloakSpan.textContent = 'Hide title & domain';
      cloakLbl.appendChild(cloakSpan);
      const cloakSel = document.createElement('select');
      if (!hasStealth) {
        cloakSel.disabled = true;
        cloakSel.style.cursor = 'not-allowed';
        const opt = document.createElement('option');
        opt.value = 'show';
        opt.textContent = 'Not applicable';
        opt.selected = true;
        cloakSel.appendChild(opt);
      } else {
        [
          { v: 'default', l: (snap.globalHide ? 'Hidden' : 'Off') + ' (Global)' },
          { v: 'show', l: 'Off' },
          { v: 'hide', l: 'Hidden' },
        ].forEach((o) => {
          const opt = document.createElement('option');
          opt.value = o.v;
          opt.textContent = o.l;
          cloakSel.appendChild(opt);
        });
        cloakSel.onchange = () => {
          if (!latestModel || typeof latestModel.setStealth !== 'function') return;
          latestModel.setStealth(cloakSel.value);
          refreshSelfOnly();
          updateSaveBar();
        };
      }
      cloakRow.appendChild(cloakLbl);
      cloakRow.appendChild(cloakSel);
      if (window.LatchDropdown) {
        window.LatchDropdown.enhance(cloakSel, {
          variant: 'default',
          menuAlign: 'right',
          minMenuWidth: 140,
        });
      }
      stack.appendChild(cloakRow);

      // Row 5 (Col 1): Auto-lock on tab switch
      const hasTabSwitch = g.tabSwitchVal !== undefined && typeof g.setTabSwitch === 'function';
      const tsRow = document.createElement('div');
      tsRow.className = 'cfg-row';
      if (!hasTabSwitch) tsRow.style.opacity = '0.5';
      const tsLbl = document.createElement('div');
      tsLbl.className = 'cfg-label';
      const tsSpan = document.createElement('span');
      tsSpan.textContent = 'Auto-lock on tab switch';
      tsLbl.appendChild(tsSpan);
      const tsSel = document.createElement('select');
      if (!hasTabSwitch) {
        tsSel.disabled = true;
        tsSel.style.cursor = 'not-allowed';
        const opt = document.createElement('option');
        opt.value = 'off';
        opt.textContent = 'Not applicable';
        opt.selected = true;
        tsSel.appendChild(opt);
      } else {
        [
          { v: 'default', l: (snap.globalTabSwitch ? 'On' : 'Off') + ' (Global)' },
          { v: 'on', l: 'On' },
          { v: 'off', l: 'Off' },
        ].forEach((o) => {
          const opt = document.createElement('option');
          opt.value = o.v;
          opt.textContent = o.l;
          tsSel.appendChild(opt);
        });
        tsSel.onchange = () => {
          if (!latestModel || typeof latestModel.setTabSwitch !== 'function') return;
          latestModel.setTabSwitch(tsSel.value);
          refreshSelfOnly();
          updateSaveBar();
        };
      }
      tsRow.appendChild(tsLbl);
      tsRow.appendChild(tsSel);
      if (window.LatchDropdown) {
        window.LatchDropdown.enhance(tsSel, {
          variant: 'default',
          menuAlign: 'right',
          minMenuWidth: 154,
        });
      }
      stack.appendChild(tsRow);

      // Row 6 (Col 2): Pause tab & audio (not applicable to guards)
      const mpRow = document.createElement('div');
      mpRow.className = 'cfg-row';
      mpRow.style.opacity = '0.5';
      const mpLbl = document.createElement('div');
      mpLbl.className = 'cfg-label';
      const mpSpan = document.createElement('span');
      mpSpan.textContent = 'Pause tab & audio';
      mpLbl.appendChild(mpSpan);
      const mpSel = document.createElement('select');
      mpSel.disabled = true;
      mpSel.style.cursor = 'not-allowed';
      const mpOpt = document.createElement('option');
      mpOpt.value = 'off';
      mpOpt.textContent = 'Not applicable';
      mpOpt.selected = true;
      mpSel.appendChild(mpOpt);
      mpRow.appendChild(mpLbl);
      mpRow.appendChild(mpSel);
      if (window.LatchDropdown) {
        window.LatchDropdown.enhance(mpSel, {
          variant: 'default',
          menuAlign: 'right',
          minMenuWidth: 154,
        });
      }
      stack.appendChild(mpRow);

      inner.appendChild(stack);
      drawer.appendChild(inner);
      drawer.appendChild(guardFeedbackEl);
      drawerClip.appendChild(drawer);
      drawerWrap.appendChild(drawerClip);

      let closeTimer = null;
      drawerCtrl = {
        sync(curG, curSnap) {
          syncGuardFeedbackEl();
          syncBadgeEl(authLbl, isGuardFieldDirty(guardId, 'auth') ? 'Edited' : null);
          const isGuardCustom = curG.authType === 'custom-pin' || editingGuardPinId === guardId;
          authCtrl.classList.toggle('cfg-ctrl-custom', isGuardCustom);
          const desiredAuth = isGuardCustom ? 'custom-pin' : 'master';
          if (authSel.value !== desiredAuth) authSel.value = desiredAuth;
          pwWrap.style.display = isGuardCustom ? 'flex' : 'none';
          saveBtn.style.display = isGuardCustom ? 'inline-flex' : 'none';
          if (!isGuardCustom) guardPinHintEl.style.display = 'none';
          pinInp.placeholder = curG.hasPin ? 'New (4+)' : '4+ chars';
          saveBtn.textContent = curG.hasPin ? 'Update' : 'Save';

          syncBadgeEl(idleLbl, isGuardFieldDirty(guardId, 'idle') ? 'Edited' : null);
          if (hasIdle && idleCtrl.getValue() !== curG.idleVal) {
            idleCtrl.setValue(curG.idleVal);
          }

          syncBadgeEl(colorLbl, isGuardFieldDirty(guardId, 'color') ? 'Edited' : null);
          colorDot.style.backgroundColor = (curG.customColor || curSnap.themeAccent).toUpperCase();
          colorHexTxt.textContent = curG.customColor ? curG.customColor.toUpperCase() : 'Theme';
          if (colorPopCtrl && colorPopCtrl.pop && !colorPopCtrl.pop.classList.contains('open')) {
            colorPopCtrl.syncPopUi(true);
          }

          syncBadgeEl(cloakLbl, isGuardFieldDirty(guardId, 'stealth') ? 'Edited' : null);
          if (hasStealth) {
            const opt0 = cloakSel.options[0];
            const nextL = (curSnap.globalHide ? 'Hidden' : 'Off') + ' (Global)';
            if (opt0 && opt0.textContent !== nextL) opt0.textContent = nextL;
            if (cloakSel.value !== curG.stealthVal) cloakSel.value = curG.stealthVal;
            if (cloakSel._latchDropdownCtrl) cloakSel._latchDropdownCtrl.sync();
          }

          syncBadgeEl(tsLbl, isGuardFieldDirty(guardId, 'tabSwitch') ? 'Edited' : null);
          if (hasTabSwitch) {
            const opt0 = tsSel.options[0];
            const nextL = (curSnap.globalTabSwitch ? 'On' : 'Off') + ' (Global)';
            if (opt0 && opt0.textContent !== nextL) opt0.textContent = nextL;
            if (tsSel.value !== curG.tabSwitchVal) tsSel.value = curG.tabSwitchVal;
            if (tsSel._latchDropdownCtrl) tsSel._latchDropdownCtrl.sync();
          }
        },
        open() {
          if (closeTimer) {
            clearTimeout(closeTimer);
            closeTimer = null;
          }
          if (drawerWrap) {
            void drawerWrap.offsetHeight;
            drawerWrap.classList.add('open');
          }
        },
        close() {
          if (closeTimer || !drawerWrap) return;
          if (colorPopCtrl && colorPopCtrl.pop && colorPopCtrl.pop.classList.contains('open')) {
            closeColorPopover(colorPopCtrl.pop);
          }
          drawerWrap.classList.remove('open');
          closeTimer = setTimeout(() => {
            closeTimer = null;
            if (drawerCtrl) drawerCtrl.destroy();
          }, 300);
        },
        destroy() {
          if (closeTimer) {
            clearTimeout(closeTimer);
            closeTimer = null;
          }
          if (colorPopCtrl && colorPopCtrl.pop) colorPopCtrl.pop.remove();
          if (drawerWrap) drawerWrap.remove();
          drawerWrap = null;
          drawer = null;
          drawerCtrl = null;
        },
      };
    };

    entry._sync = (g, snap) => {
      latestModel = g;
      latestSnap = snap;
      const dotPrimary = g.customColor || snap.themeAccent;
      const dotSecondary = LatchCrypto.deriveSecondaryColor(dotPrimary);
      dot.style.background = 'linear-gradient(135deg, ' + dotPrimary + ', ' + dotSecondary + ')';
      titleEl.textContent = g.title;
      syncBadgeEl(titleRow, isGuardDirty(g.id) ? 'Edited' : null);
      subEl.textContent = g.subtitle;

      const isExpanded = expandedGuardId === g.id;
      cfgBtn.className = 'btn-ghost' + (isExpanded ? ' active' : '');
      cfgBtn.setAttribute('aria-expanded', String(isExpanded));
      chk.setAttribute('aria-label', g.title);
      if (chk.checked !== g.enabled) chk.checked = g.enabled;

      if (isExpanded) {
        if (!drawer) {
          mountDrawer(g, snap);
          entry.appendChild(drawerWrap);
        }
        drawerCtrl.sync(g, snap);
        drawerCtrl.open();
      } else if (drawerCtrl) {
        drawerCtrl.close();
      }
    };

    entry._destroy = () => {
      if (drawerCtrl) drawerCtrl.destroy();
      entry.remove();
    };

    return entry;
  }

  function renderGuards() {
    const list = document.getElementById('guardsList');
    if (!list) return;
    const snap = getGuardsSnapshot();
    const existing = list.querySelectorAll('[data-guard-id]');
    if (existing.length !== snap.guards.length) {
      document.querySelectorAll('.color-popover[data-owner-scope="guards"]').forEach((p) => p.remove());
      list.innerHTML = '';
      snap.guards.forEach((g) => {
        const entry = createGuardEntry(g.id);
        list.appendChild(entry);
        entry._sync(g, snap);
      });
      return;
    }
    snap.guards.forEach((g) => {
      const entry = list.querySelector('[data-guard-id="' + g.id + '"]');
      if (entry && entry._sync) entry._sync(g, snap);
    });
  }

  const FILTER_LABELS = {
    all: 'All',
    active: 'Active',
    inactive: 'Inactive',
    master: 'Master Password',
    'custom-pin': 'Custom Password',
  };

  function syncFilterUi(searchMatches) {
    const counts = {
      all: searchMatches.length,
      active: searchMatches.filter((r) => Boolean(r.enabled)).length,
      inactive: searchMatches.filter((r) => !r.enabled).length,
      master: searchMatches.filter((r) => r.authType !== 'custom-pin').length,
      'custom-pin': searchMatches.filter((r) => r.authType === 'custom-pin').length,
    };
    const trigger = document.getElementById('ruleFilterTrigger');
    const lblEl = document.getElementById('ruleFilterLabel');
    const cntEl = document.getElementById('ruleFilterCount');
    if (trigger) trigger.classList.toggle('filtered', currentFilter !== 'all');
    if (lblEl) lblEl.textContent = FILTER_LABELS[currentFilter] || 'All';
    if (cntEl) cntEl.textContent = String(counts[currentFilter] != null ? counts[currentFilter] : counts.all);
    document.querySelectorAll('#ruleFilterMenu .filter-opt').forEach((opt) => {
      const fKey = opt.dataset.filter;
      const isSelected = fKey === currentFilter;
      opt.classList.toggle('selected', isSelected);
      opt.setAttribute('aria-selected', String(isSelected));
      const cSpan = opt.querySelector('[data-filter-count]');
      if (cSpan && counts[fKey] != null) cSpan.textContent = String(counts[fKey]);
      const chkSpan = opt.querySelector('.filter-opt-chk');
      if (chkSpan) chkSpan.innerHTML = isSelected ? CHECK_SVG : '';
    });
    const clearBtn = document.getElementById('clearRulesSearchBtn');
    if (clearBtn) clearBtn.classList.toggle('visible', Boolean(currentSearch));
  }

  function getFilteredRulesData() {
    const searchMatches = (config.rules || []).filter((r) => {
      if (!currentSearch) return true;
      const q = currentSearch.toLowerCase();
      return r.pattern.toLowerCase().includes(q) || (r.label && r.label.toLowerCase().includes(q));
    });
    const filtered = searchMatches.filter((r) => {
      if (currentFilter === 'active') return Boolean(r.enabled);
      if (currentFilter === 'inactive') return !r.enabled;
      if (currentFilter === 'master') return r.authType !== 'custom-pin';
      if (currentFilter === 'custom-pin') return r.authType === 'custom-pin';
      return true;
    });
    return { searchMatches, filtered };
  }

  let pendingRuleFilterTimer = null;

  function scheduleFilteredRuleReflow() {
    if (pendingRuleFilterTimer) clearTimeout(pendingRuleFilterTimer);
    pendingRuleFilterTimer = setTimeout(() => {
      pendingRuleFilterTimer = null;
      renderRules();
    }, 240);
  }

  function createRuleEntry(ruleId) {
    const entry = document.createElement('div');
    entry.className = 'rule-entry';
    entry.dataset.ruleId = ruleId;

    const row = document.createElement('div');
    row.className = 'rule-row';

    const left = document.createElement('div');
    left.style.display = 'flex';
    left.style.alignItems = 'center';
    left.style.gap = '12px';
    left.style.minWidth = '0';

    const dot = document.createElement('span');
    dot.className = 'site-dot';

    const info = document.createElement('div');
    info.style.minWidth = '0';
    const patRow = document.createElement('div');
    patRow.style.display = 'flex';
    patRow.style.alignItems = 'center';
    patRow.style.gap = '8px';
    patRow.style.minWidth = '0';
    const patText = document.createElement('div');
    patText.style.fontWeight = '600';
    patText.style.fontSize = '14px';
    patText.style.overflow = 'hidden';
    patText.style.textOverflow = 'ellipsis';
    patText.style.whiteSpace = 'nowrap';
    patRow.appendChild(patText);

    const subLine = document.createElement('div');
    subLine.style.fontSize = '12px';
    subLine.style.color = 'var(--muted)';
    subLine.style.marginTop = '2px';

    info.appendChild(patRow);
    info.appendChild(subLine);
    left.appendChild(dot);
    left.appendChild(info);

    const right = document.createElement('div');
    right.className = 'row';
    right.style.gap = '10px';
    right.style.flexShrink = '0';

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'btn-icon-danger';
    delBtn.innerHTML = TRASH_SVG;

    const cfgBtn = document.createElement('button');
    cfgBtn.type = 'button';
    cfgBtn.className = 'btn-ghost';
    cfgBtn.setAttribute('aria-expanded', 'false');
    cfgBtn.innerHTML = SLIDERS_SVG + '<span>Configure</span>';

    const chk = document.createElement('input');
    chk.type = 'checkbox';
    chk.className = 'latch-toggle';

    right.appendChild(delBtn);
    right.appendChild(cfgBtn);
    right.appendChild(chk);
    row.appendChild(left);
    row.appendChild(right);
    entry.appendChild(row);

    let latestRule = null;
    let latestGlobals = null;
    let latestSavedRule = null;
    let drawerWrap = null;
    let drawer = null;
    let drawerCtrl = null;

    const getLiveGlobals = () => ({
      globalIdle: Number((config.settings && config.settings.globalIdleMinutes) || 0),
      globalHide: Boolean(config.settings && (config.settings.stealthCloakGlobal || config.settings.stealthHideDomain)),
      globalTabSwitch: Boolean(config.settings && config.settings.lockOnTabSwitch),
      globalMutePause: Boolean(config.settings && config.settings.muteAndPauseOnLock),
      themeAccent: ((config.appearance && config.appearance.accentColor) || '#E07A4B').toUpperCase(),
    });

    const syncSelfOnly = () => {
      const curRule = (config.rules || []).find((r) => r.id === ruleId);
      if (!curRule) return;
      const savedRule = (savedConfig.rules || []).find((sr) => sr.id === ruleId) || null;
      entry._sync(curRule, getLiveGlobals(), savedRule);
    };

    cfgBtn.onclick = () => {
      const prevExpandedId = expandedRuleId;
      if (expandedRuleId === ruleId) {
        expandedRuleId = null;
        editingPinId = null;
        rulePinFeedback = null;
      } else {
        expandedRuleId = ruleId;
        editingPinId = null;
        if (rulePinFeedback && rulePinFeedback.ruleId !== ruleId) rulePinFeedback = null;
      }
      const list = document.getElementById('rulesList');
      if (list && prevExpandedId && prevExpandedId !== ruleId) {
        const prevEntry = list.querySelector('[data-rule-id="' + prevExpandedId + '"]');
        if (prevEntry && prevEntry._syncSelf) prevEntry._syncSelf();
      }
      syncSelfOnly();
    };

    chk.onchange = () => {
      if (!latestRule) return;
      latestRule.enabled = chk.checked;
      syncSelfOnly();
      syncFilterUi(getFilteredRulesData().searchMatches);
      updateSaveBar();
      if (currentFilter === 'active' || currentFilter === 'inactive') {
        scheduleFilteredRuleReflow();
      }
    };

    delBtn.onclick = () => {
      config.rules = (config.rules || []).filter((r) => r.id !== ruleId);
      if (expandedRuleId === ruleId) {
        expandedRuleId = null;
        editingPinId = null;
        rulePinFeedback = null;
      }
      entry._destroy();
      const { searchMatches, filtered } = getFilteredRulesData();
      syncFilterUi(searchMatches);
      if (filtered.length === 0) renderRules();
      updateSaveBar();
    };

    const mountDrawer = (rule, globals) => {
      drawerWrap = document.createElement('div');
      drawerWrap.className = 'rule-drawer-collapse';
      const drawerClip = document.createElement('div');
      drawerClip.className = 'rule-drawer-clip';
      drawer = document.createElement('div');
      drawer.className = 'rule-drawer';
      const inner = document.createElement('div');
      inner.className = 'rule-drawer-inner';
      const stack = document.createElement('div');
      stack.className = 'cfg-stack';

      const ruleFeedbackEl = document.createElement('div');
      const syncRuleFeedbackEl = () => {
        if (rulePinFeedback && rulePinFeedback.ruleId === ruleId && rulePinFeedback.type === 'error') {
          ruleFeedbackEl.className = '';
          ruleFeedbackEl.style.display = 'block';
          ruleFeedbackEl.style.fontSize = '12px';
          ruleFeedbackEl.style.fontWeight = '500';
          ruleFeedbackEl.style.color = '#ef4444';
          ruleFeedbackEl.textContent = rulePinFeedback.text;
        } else {
          ruleFeedbackEl.className = '';
          ruleFeedbackEl.style.display = 'none';
          ruleFeedbackEl.textContent = '';
        }
      };

      // Row 1: Unlock
      const authRow = document.createElement('div');
      authRow.className = 'cfg-row cfg-row-col';
      const authLine = document.createElement('div');
      authLine.className = 'cfg-row-line';
      const authLbl = document.createElement('div');
      authLbl.className = 'cfg-label';
      const authSpan = document.createElement('span');
      authSpan.textContent = 'Unlock';
      authLbl.appendChild(authSpan);

      const authCtrl = document.createElement('div');
      authCtrl.className = 'cfg-ctrl';
      const authSel = document.createElement('select');
      [
        { v: 'master', l: 'Master Password' },
        { v: 'custom-pin', l: 'Custom Password' },
      ].forEach((o) => {
        const opt = document.createElement('option');
        opt.value = o.v;
        opt.textContent = o.l;
        authSel.appendChild(opt);
      });
      authCtrl.appendChild(authSel);
      if (window.LatchDropdown) {
        window.LatchDropdown.enhance(authSel, {
          variant: 'default',
          menuAlign: 'right',
          minMenuWidth: 168,
        });
      }

      const pwWrap = document.createElement('div');
      pwWrap.className = 'pw-box';
      pwWrap.style.width = '112px';
      pwWrap.style.height = '34px';
      pwWrap.style.flexShrink = '0';
      pwWrap.style.borderRadius = '12px';
      const pinInp = document.createElement('input');
      pinInp.type = 'password';
      pinInp.style.padding = '5px 2px 5px 10px';
      pinInp.style.fontSize = '12px';
      const eyeBtn = document.createElement('button');
      eyeBtn.type = 'button';
      eyeBtn.className = 'pw-eye';
      eyeBtn.style.padding = '4px 6px';
      eyeBtn.innerHTML = EYE_OPEN;
      eyeBtn.onclick = () => {
        const show = pinInp.type === 'password';
        pinInp.type = show ? 'text' : 'password';
        eyeBtn.innerHTML = show ? EYE_OFF : EYE_OPEN;
      };
      pwWrap.appendChild(pinInp);
      pwWrap.appendChild(eyeBtn);

      const saveBtn = document.createElement('button');
      saveBtn.type = 'button';
      saveBtn.className = 'btn-primary';
      saveBtn.style.height = '34px';
      saveBtn.style.padding = '0 12px';
      saveBtn.style.borderRadius = '12px';
      saveBtn.style.flexShrink = '0';

      const rulePinHintEl = document.createElement('div');
      rulePinHintEl.style.fontSize = '11px';
      rulePinHintEl.style.fontWeight = '500';
      rulePinHintEl.style.color = '#d97706';
      rulePinHintEl.style.textAlign = 'right';
      rulePinHintEl.style.display = 'none';

      pinInp.addEventListener('input', () => {
        const v = pinInp.value.trim();
        if (rulePinFeedback && rulePinFeedback.ruleId === ruleId) {
          rulePinFeedback = null;
          syncRuleFeedbackEl();
        }
        if (v.length > 0 && v.length < 4) {
          rulePinHintEl.textContent = 'Min 4 chars (' + v.length + '/4)';
          rulePinHintEl.style.display = 'block';
        } else {
          rulePinHintEl.style.display = 'none';
        }
      });
      saveBtn.onclick = async () => {
        const val = pinInp.value.trim();
        if (val.length < 4) {
          rulePinFeedback = {
            ruleId,
            type: 'error',
            text: 'Custom password must be at least 4 characters.',
          };
          syncRuleFeedbackEl();
          pinInp.focus();
          return;
        }
        if (!latestRule) return;
        const salt = LatchCrypto.generateSalt();
        latestRule.pinSalt = salt;
        latestRule.pinHash = await LatchCrypto.hashSecret(val, salt);
        latestRule.authType = 'custom-pin';
        pinInp.value = '';
        pinInp.type = 'password';
        eyeBtn.innerHTML = EYE_OPEN;
        rulePinHintEl.style.display = 'none';
        editingPinId = null;
        rulePinFeedback = null;
        syncSelfOnly();
        syncFilterUi(getFilteredRulesData().searchMatches);
        updateSaveBar();
        if (currentFilter === 'master' || currentFilter === 'custom-pin') {
          scheduleFilteredRuleReflow();
        }
      };
      pinInp.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          saveBtn.click();
        }
      });

      authSel.onchange = () => {
        rulePinFeedback = null;
        if (!latestRule) return;
        if (authSel.value === 'master') {
          latestRule.authType = 'master';
          latestRule.pinHash = null;
          latestRule.pinSalt = null;
          pinInp.value = '';
          pinInp.type = 'password';
          eyeBtn.innerHTML = EYE_OPEN;
          rulePinHintEl.style.display = 'none';
          editingPinId = null;
          syncSelfOnly();
          syncFilterUi(getFilteredRulesData().searchMatches);
          updateSaveBar();
          if (currentFilter === 'master' || currentFilter === 'custom-pin') {
            scheduleFilteredRuleReflow();
          }
        } else {
          editingPinId = ruleId;
          syncSelfOnly();
        }
      };

      authCtrl.appendChild(pwWrap);
      authCtrl.appendChild(saveBtn);
      authLine.appendChild(authLbl);
      authLine.appendChild(authCtrl);
      authRow.appendChild(authLine);
      authRow.appendChild(rulePinHintEl);
      stack.appendChild(authRow);

      // Row 2: Auto-lock
      const idleRow = document.createElement('div');
      idleRow.className = 'cfg-row';
      const idleLbl = document.createElement('div');
      idleLbl.className = 'cfg-label';
      const idleSpan = document.createElement('span');
      idleSpan.textContent = 'Auto-lock';
      idleLbl.appendChild(idleSpan);
      const idleCtrl = createIdleControl({
        value: rule.inactivityMinutes,
        allowGlobal: true,
        ariaLabel: 'Auto-lock after inactivity for ' + rule.pattern,
        onChange: (val) => {
          if (!latestRule) return;
          latestRule.inactivityMinutes = val;
          syncSelfOnly();
          updateSaveBar();
        },
        onCommit: () => {
          syncSelfOnly();
        },
      });
      idleRow.appendChild(idleLbl);
      idleRow.appendChild(idleCtrl);
      stack.appendChild(idleRow);

      // Row 3: Color
      const colorRow = document.createElement('div');
      colorRow.className = 'cfg-row';
      const colorLbl = document.createElement('div');
      colorLbl.className = 'cfg-label';
      const colorTitle = document.createElement('span');
      colorTitle.textContent = 'Color';
      colorLbl.appendChild(colorTitle);

      const colorWrap = document.createElement('div');
      colorWrap.style.position = 'relative';
      colorWrap.style.display = 'inline-flex';
      colorWrap.style.alignItems = 'center';

      const colorTrigger = document.createElement('button');
      colorTrigger.type = 'button';
      colorTrigger.className = 'site-color-pill';
      colorTrigger.setAttribute('aria-label', 'Lock screen color for ' + rule.pattern);
      const colorLeftTxt = document.createElement('span');
      colorLeftTxt.style.color = 'var(--muted)';
      colorLeftTxt.textContent = 'Color';
      const colorRightWrap = document.createElement('span');
      colorRightWrap.style.display = 'inline-flex';
      colorRightWrap.style.alignItems = 'center';
      colorRightWrap.style.gap = '8px';
      const colorDot = document.createElement('span');
      colorDot.style.width = '14px';
      colorDot.style.height = '14px';
      colorDot.style.borderRadius = '999px';
      colorDot.style.border = '1px solid var(--border)';
      colorDot.style.flexShrink = '0';
      const colorHexTxt = document.createElement('span');
      colorHexTxt.style.fontVariantNumeric = 'tabular-nums';
      colorRightWrap.appendChild(colorDot);
      colorRightWrap.appendChild(colorHexTxt);
      colorTrigger.appendChild(colorLeftTxt);
      colorTrigger.appendChild(colorRightWrap);

      const colorPopCtrl = createColorPopover({
        triggerEl: colorTrigger,
        alignRight: true,
        getColor: () => {
          const r = latestRule;
          const tHex = ((config.appearance && config.appearance.accentColor) || '#E07A4B').toUpperCase();
          if (!r) return tHex;
          return r.useThemeColor
            ? tHex
            : ((r.accentColors && r.accentColors[0]) || '#E07A4B').toUpperCase();
        },
        getThemeColor: () => ((config.appearance && config.appearance.accentColor) || '#E07A4B').toUpperCase(),
        getIsThemeSelected: () => Boolean(latestRule && latestRule.useThemeColor),
        themeLabel: 'Use Theme Color',
        onSelectThemeColor: () => {
          if (!latestRule) return;
          const tHex = ((config.appearance && config.appearance.accentColor) || '#E07A4B').toUpperCase();
          latestRule.useThemeColor = true;
          latestRule.accentColors = [tHex, LatchCrypto.deriveSecondaryColor(tHex)];
          syncSelfOnly();
          updateSaveBar();
        },
        onColorChange: (nextHex) => {
          if (!latestRule) return;
          latestRule.useThemeColor = false;
          latestRule.accentColors = [nextHex, LatchCrypto.deriveSecondaryColor(nextHex)];
          syncSelfOnly();
          updateSaveBar();
        },
        ownerScope: 'rules',
      });

      colorWrap.appendChild(colorTrigger);
      colorRow.appendChild(colorLbl);
      colorRow.appendChild(colorWrap);
      stack.appendChild(colorRow);

      // Row 4: Hide tab title & domain
      const cloakRow = document.createElement('div');
      cloakRow.className = 'cfg-row';
      const cloakLbl = document.createElement('div');
      cloakLbl.className = 'cfg-label';
      const cloakSpan = document.createElement('span');
      cloakSpan.textContent = 'Hide title & domain';
      cloakLbl.appendChild(cloakSpan);
      const cloakSel = document.createElement('select');
      [
        { v: 'default', l: (globals.globalHide ? 'Hidden' : 'Off') + ' (Global)' },
        { v: 'show', l: 'Off' },
        { v: 'hide', l: 'Hidden' },
      ].forEach((o) => {
        const opt = document.createElement('option');
        opt.value = o.v;
        opt.textContent = o.l;
        cloakSel.appendChild(opt);
      });
      cloakSel.onchange = () => {
        if (!latestRule) return;
        latestRule.stealthMode = cloakSel.value;
        latestRule.stealthCloak = cloakSel.value === 'hide';
        syncSelfOnly();
        updateSaveBar();
      };
      cloakRow.appendChild(cloakLbl);
      cloakRow.appendChild(cloakSel);
      if (window.LatchDropdown) {
        window.LatchDropdown.enhance(cloakSel, {
          variant: 'default',
          menuAlign: 'right',
          minMenuWidth: 140,
        });
      }
      stack.appendChild(cloakRow);

      // Row 5 (Col 1): Auto-lock on tab switch
      const tsRow = document.createElement('div');
      tsRow.className = 'cfg-row';
      const tsLbl = document.createElement('div');
      tsLbl.className = 'cfg-label';
      const tsSpan = document.createElement('span');
      tsSpan.textContent = 'Auto-lock on tab switch';
      tsLbl.appendChild(tsSpan);
      const tsSel = document.createElement('select');
      [
        { v: 'default', l: (globals.globalTabSwitch ? 'On' : 'Off') + ' (Global)' },
        { v: 'on', l: 'On' },
        { v: 'off', l: 'Off' },
      ].forEach((o) => {
        const opt = document.createElement('option');
        opt.value = o.v;
        opt.textContent = o.l;
        tsSel.appendChild(opt);
      });
      tsSel.onchange = () => {
        if (!latestRule) return;
        latestRule.lockOnTabSwitchMode = tsSel.value;
        syncSelfOnly();
        updateSaveBar();
      };
      tsRow.appendChild(tsLbl);
      tsRow.appendChild(tsSel);
      if (window.LatchDropdown) {
        window.LatchDropdown.enhance(tsSel, {
          variant: 'default',
          menuAlign: 'right',
          minMenuWidth: 154,
        });
      }
      stack.appendChild(tsRow);

      // Row 6 (Col 2): Pause tab & audio
      const mpRow = document.createElement('div');
      mpRow.className = 'cfg-row';
      const mpLbl = document.createElement('div');
      mpLbl.className = 'cfg-label';
      const mpSpan = document.createElement('span');
      mpSpan.textContent = 'Pause tab & audio';
      mpLbl.appendChild(mpSpan);
      const mpSel = document.createElement('select');
      [
        { v: 'default', l: (globals.globalMutePause ? 'On' : 'Off') + ' (Global)' },
        { v: 'on', l: 'On' },
        { v: 'off', l: 'Off' },
      ].forEach((o) => {
        const opt = document.createElement('option');
        opt.value = o.v;
        opt.textContent = o.l;
        mpSel.appendChild(opt);
      });
      mpSel.onchange = () => {
        if (!latestRule) return;
        latestRule.muteAndPauseMode = mpSel.value;
        syncSelfOnly();
        updateSaveBar();
      };
      mpRow.appendChild(mpLbl);
      mpRow.appendChild(mpSel);
      if (window.LatchDropdown) {
        window.LatchDropdown.enhance(mpSel, {
          variant: 'default',
          menuAlign: 'right',
          minMenuWidth: 154,
        });
      }
      stack.appendChild(mpRow);

      inner.appendChild(stack);
      drawer.appendChild(inner);

      const excRow = document.createElement('div');
      excRow.className = 'exc-row';
      const excLeft = document.createElement('div');
      excLeft.className = 'row';
      excLeft.style.gap = '8px';

      const syncExcChips = (curRule, curSavedRule) => {
        excLeft.innerHTML = '';
        const excLabel = document.createElement('span');
        excLabel.style.fontSize = '12px';
        excLabel.style.color = 'var(--muted)';
        excLabel.textContent = 'Keep open:';
        excLeft.appendChild(excLabel);
        if (curSavedRule && isRuleFieldDirty(curSavedRule, curRule, 'exceptions')) {
          excLeft.appendChild(createEditedTag('Edited'));
        }
        const excs = curRule.exceptions || [];
        if (excs.length === 0) {
          const noneTxt = document.createElement('span');
          noneTxt.style.fontSize = '11px';
          noneTxt.style.color = 'var(--muted)';
          noneTxt.textContent = 'No exceptions';
          excLeft.appendChild(noneTxt);
        } else {
          excs.forEach((exc) => {
            const chip = document.createElement('span');
            chip.className = 'exc-chip';
            const chipLbl = document.createElement('span');
            chipLbl.textContent = exc;
            const chipDel = document.createElement('button');
            chipDel.type = 'button';
            chipDel.className = 'exc-chip-del';
            chipDel.setAttribute('aria-label', 'Remove exception ' + exc);
            chipDel.innerHTML = '&times;';
            chipDel.onclick = () => {
              if (!latestRule) return;
              latestRule.exceptions = (latestRule.exceptions || []).filter((x) => x !== exc);
              syncSelfOnly();
              updateSaveBar();
            };
            chip.appendChild(chipLbl);
            chip.appendChild(chipDel);
            excLeft.appendChild(chip);
          });
        }
      };

      const excAddWrap = document.createElement('div');
      excAddWrap.className = 'row';
      excAddWrap.style.gap = '6px';
      const excInp = document.createElement('input');
      excInp.type = 'text';
      excInp.placeholder = 'e.g. /messages or sub.site.com';
      excInp.style.padding = '5px 10px';
      excInp.style.fontSize = '12px';
      excInp.style.width = '188px';
      const excBtn = document.createElement('button');
      excBtn.type = 'button';
      excBtn.className = 'btn-ghost';
      excBtn.textContent = 'Allow';
      const commitExc = () => {
        if (!latestRule) return;
        const cleaned = LatchCrypto.normalizeExceptionPattern(excInp.value);
        if (!cleaned) return;
        latestRule.exceptions = latestRule.exceptions || [];
        if (!latestRule.exceptions.includes(cleaned)) {
          latestRule.exceptions.push(cleaned);
        }
        excInp.value = '';
        syncSelfOnly();
        updateSaveBar();
      };
      excBtn.onclick = commitExc;
      excInp.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          commitExc();
        }
      });
      excAddWrap.appendChild(excInp);
      excAddWrap.appendChild(excBtn);
      excRow.appendChild(excLeft);
      excRow.appendChild(excAddWrap);
      drawer.appendChild(ruleFeedbackEl);
      drawer.appendChild(excRow);
      drawerClip.appendChild(drawer);
      drawerWrap.appendChild(drawerClip);

      let lastExcKey = null;
      let closeTimer = null;
      drawerCtrl = {
        sync(curRule, curGlobals, curSavedRule) {
          syncRuleFeedbackEl();
          syncBadgeEl(authLbl, curSavedRule && isRuleFieldDirty(curSavedRule, curRule, 'auth') ? 'Edited' : null);
          const isRuleCustom = curRule.authType === 'custom-pin' || editingPinId === ruleId;
          authCtrl.classList.toggle('cfg-ctrl-custom', isRuleCustom);
          const desiredAuth = isRuleCustom ? 'custom-pin' : 'master';
          if (authSel.value !== desiredAuth) authSel.value = desiredAuth;
          pwWrap.style.display = isRuleCustom ? 'flex' : 'none';
          saveBtn.style.display = isRuleCustom ? 'inline-flex' : 'none';
          if (!isRuleCustom) rulePinHintEl.style.display = 'none';
          pinInp.placeholder = curRule.pinHash ? 'New (4+)' : '4+ chars';
          saveBtn.textContent = curRule.pinHash ? 'Update' : 'Save';

          syncBadgeEl(idleLbl, curSavedRule && isRuleFieldDirty(curSavedRule, curRule, 'idle') ? 'Edited' : null);
          if (idleCtrl.getValue() !== curRule.inactivityMinutes) {
            idleCtrl.setValue(curRule.inactivityMinutes);
          }

          syncBadgeEl(colorLbl, curSavedRule && isRuleFieldDirty(curSavedRule, curRule, 'color') ? 'Edited' : null);
          const primarySiteColor = curRule.useThemeColor
            ? curGlobals.themeAccent
            : ((curRule.accentColors && curRule.accentColors[0]) || '#E07A4B').toUpperCase();
          colorDot.style.backgroundColor = primarySiteColor;
          colorHexTxt.textContent = curRule.useThemeColor ? 'Theme' : primarySiteColor;
          if (colorPopCtrl && colorPopCtrl.pop && !colorPopCtrl.pop.classList.contains('open')) {
            colorPopCtrl.syncPopUi(true);
          }

          syncBadgeEl(cloakLbl, curSavedRule && isRuleFieldDirty(curSavedRule, curRule, 'stealth') ? 'Edited' : null);
          const curStealthMode = curRule.stealthMode || (curRule.stealthCloak ? 'hide' : 'default');
          if (cloakSel.options[0]) {
            const nextL = (curGlobals.globalHide ? 'Hidden' : 'Off') + ' (Global)';
            if (cloakSel.options[0].textContent !== nextL) cloakSel.options[0].textContent = nextL;
          }
          if (cloakSel.value !== curStealthMode) cloakSel.value = curStealthMode;
          if (cloakSel._latchDropdownCtrl) cloakSel._latchDropdownCtrl.sync();

          syncBadgeEl(tsLbl, curSavedRule && isRuleFieldDirty(curSavedRule, curRule, 'tabSwitch') ? 'Edited' : null);
          const curTsMode = normRuleTabSwitch(curRule.lockOnTabSwitchMode);
          if (tsSel.options[0]) {
            const nextL = (curGlobals.globalTabSwitch ? 'On' : 'Off') + ' (Global)';
            if (tsSel.options[0].textContent !== nextL) tsSel.options[0].textContent = nextL;
          }
          if (tsSel.value !== curTsMode) tsSel.value = curTsMode;
          if (tsSel._latchDropdownCtrl) tsSel._latchDropdownCtrl.sync();

          syncBadgeEl(mpLbl, curSavedRule && isRuleFieldDirty(curSavedRule, curRule, 'mutePause') ? 'Edited' : null);
          const curMpMode = normRuleMutePause(curRule.muteAndPauseMode);
          if (mpSel.options[0]) {
            const nextL = (curGlobals.globalMutePause ? 'On' : 'Off') + ' (Global)';
            if (mpSel.options[0].textContent !== nextL) mpSel.options[0].textContent = nextL;
          }
          if (mpSel.value !== curMpMode) mpSel.value = curMpMode;
          if (mpSel._latchDropdownCtrl) mpSel._latchDropdownCtrl.sync();

          const excDirty = Boolean(curSavedRule && isRuleFieldDirty(curSavedRule, curRule, 'exceptions'));
          const nextExcKey = (excDirty ? '1:' : '0:') + JSON.stringify(curRule.exceptions || []);
          if (nextExcKey !== lastExcKey) {
            lastExcKey = nextExcKey;
            syncExcChips(curRule, curSavedRule);
          }
        },
        open() {
          if (closeTimer) {
            clearTimeout(closeTimer);
            closeTimer = null;
          }
          if (drawerWrap) {
            void drawerWrap.offsetHeight;
            drawerWrap.classList.add('open');
          }
        },
        close() {
          if (closeTimer || !drawerWrap) return;
          if (colorPopCtrl && colorPopCtrl.pop && colorPopCtrl.pop.classList.contains('open')) {
            closeColorPopover(colorPopCtrl.pop);
          }
          drawerWrap.classList.remove('open');
          closeTimer = setTimeout(() => {
            closeTimer = null;
            if (drawerCtrl) drawerCtrl.destroy();
          }, 300);
        },
        destroy() {
          if (closeTimer) {
            clearTimeout(closeTimer);
            closeTimer = null;
          }
          if (colorPopCtrl && colorPopCtrl.pop) colorPopCtrl.pop.remove();
          if (drawerWrap) drawerWrap.remove();
          drawerWrap = null;
          drawer = null;
          drawerCtrl = null;
        },
      };
    };

    entry._sync = (rule, globals, savedRule) => {
      latestRule = rule;
      latestGlobals = globals;
      latestSavedRule = savedRule;

      const isNewRule = !savedRule;
      const ruleChanged = Boolean(savedRule && isRuleDirty(savedRule, rule));
      const effective = LatchCrypto.resolveIdleLimit(rule.inactivityMinutes, globals.globalIdle);
      const idleText = rule.inactivityMinutes === 0 ? 'Global (' + formatIdle(effective) + ')' : formatIdle(rule.inactivityMinutes);
      const effectiveStealth = LatchCrypto.resolveRuleStealth(rule, config.settings);
      const effectiveTabSwitch = LatchCrypto.resolveRuleTabSwitch(rule, config.settings);
      const effectiveMutePause = LatchCrypto.resolveRuleMutePause(rule, config.settings);
      const cols = rule.useThemeColor
        ? [globals.themeAccent, LatchCrypto.deriveSecondaryColor(globals.themeAccent)]
        : (rule.accentColors && rule.accentColors.length >= 2)
          ? rule.accentColors
          : LatchCrypto.deriveSiteColors(rule.pattern);

      dot.style.background = 'linear-gradient(135deg, ' + cols[0] + ', ' + cols[1] + ')';
      patText.textContent = rule.pattern;
      syncBadgeEl(patRow, isNewRule ? 'New' : (ruleChanged ? 'Edited' : null));

      rule.exceptions = rule.exceptions || [];
      const excCount = rule.exceptions.length;
      subLine.textContent =
        (rule.authType === 'custom-pin'
          ? (rule.pinHash ? 'Custom Password' : 'Custom Password (not set)')
          : 'Master') +
        ' · ' + idleText +
        (effectiveTabSwitch ? ' · Lock on tab switch' : '') +
        (effectiveMutePause ? ' · Pause & silence' : '') +
        (effectiveStealth ? ' · Title & domain hidden' : '') +
        (excCount > 0 ? ' · ' + excCount + (excCount === 1 ? ' exception' : ' exceptions') : '');

      delBtn.setAttribute('aria-label', 'Remove ' + rule.pattern);
      const isExpanded = expandedRuleId === rule.id;
      cfgBtn.className = 'btn-ghost' + (isExpanded ? ' active' : '');
      cfgBtn.setAttribute('aria-expanded', String(isExpanded));
      if (chk.checked !== Boolean(rule.enabled)) chk.checked = Boolean(rule.enabled);

      if (isExpanded) {
        if (!drawer) {
          mountDrawer(rule, globals);
          entry.appendChild(drawerWrap);
        }
        drawerCtrl.sync(rule, globals, savedRule);
        drawerCtrl.open();
      } else if (drawerCtrl) {
        drawerCtrl.close();
      }
    };

    entry._syncSelf = syncSelfOnly;
    entry._destroy = () => {
      if (drawerCtrl) drawerCtrl.destroy();
      entry.remove();
    };

    return entry;
  }

  function renderRules() {
    if (pendingRuleFilterTimer) {
      clearTimeout(pendingRuleFilterTimer);
      pendingRuleFilterTimer = null;
    }
    const list = document.getElementById('rulesList');
    if (!list) return;

    const { searchMatches, filtered } = getFilteredRulesData();
    syncFilterUi(searchMatches);

    if (filtered.length === 0) {
      list.querySelectorAll('[data-rule-id]').forEach((el) => {
        if (el._destroy) el._destroy();
        else el.remove();
      });
      document.querySelectorAll('.color-popover[data-owner-scope="rules"]').forEach((p) => p.remove());
      const hasCriteria = Boolean(currentSearch || currentFilter !== 'all');
      list.innerHTML = '<div data-rules-empty="1" style="padding:40px;text-align:center;color:var(--muted);font-size:13px;">' +
        '<div>' + (hasCriteria ? 'No matching rules' : 'No rules') + '</div>' +
        (hasCriteria ? '<button type="button" id="resetRulesFilterBtn" class="btn-ghost" style="margin-top:10px;">Reset filters</button>' : '') +
        '</div>';
      const resetBtn = document.getElementById('resetRulesFilterBtn');
      if (resetBtn) {
        resetBtn.onclick = () => {
          currentFilter = 'all';
          currentSearch = '';
          const searchInp = document.getElementById('rulesSearch');
          if (searchInp) searchInp.value = '';
          renderRules();
        };
      }
      return;
    }

    const emptyNode = list.querySelector('[data-rules-empty]');
    if (emptyNode) emptyNode.remove();

    const globals = {
      globalIdle: Number((config.settings && config.settings.globalIdleMinutes) || 0),
      globalHide: Boolean(config.settings && (config.settings.stealthCloakGlobal || config.settings.stealthHideDomain)),
      globalTabSwitch: Boolean(config.settings && config.settings.lockOnTabSwitch),
      globalMutePause: Boolean(config.settings && config.settings.muteAndPauseOnLock),
      themeAccent: ((config.appearance && config.appearance.accentColor) || '#E07A4B').toUpperCase(),
    };
    const savedRulesById = new Map((savedConfig.rules || []).map((sr) => [sr.id, sr]));
    const filteredIds = new Set(filtered.map((r) => r.id));

    const existingById = new Map();
    Array.from(list.children).forEach((child) => {
      const id = child.dataset && child.dataset.ruleId;
      if (!id || !filteredIds.has(id)) {
        if (child._destroy) child._destroy();
        else child.remove();
      } else {
        existingById.set(id, child);
      }
    });

    let cursor = list.firstElementChild;
    filtered.forEach((rule) => {
      let entry = existingById.get(rule.id);
      if (!entry) {
        entry = createRuleEntry(rule.id);
        list.insertBefore(entry, cursor);
      } else if (entry !== cursor) {
        list.insertBefore(entry, cursor);
      } else {
        cursor = entry.nextElementSibling;
      }
      entry._sync(rule, globals, savedRulesById.get(rule.id) || null);
    });
  }

  document.getElementById('newRuleAuth').addEventListener('change', (e) => {
    const isCustom = e.target.value === 'custom-pin';
    const pinColEl = document.getElementById('newPinCol');
    if (pinColEl) pinColEl.style.display = isCustom ? 'flex' : 'none';
    const hintEl = document.getElementById('newPinHint');
    if (hintEl && !isCustom) hintEl.style.display = 'none';
    document.getElementById('ruleFormErr').textContent = '';
  });
  const newPinInpEl = document.getElementById('newPin');
  if (newPinInpEl) {
    newPinInpEl.addEventListener('input', () => {
      const v = newPinInpEl.value.trim();
      const hintEl = document.getElementById('newPinHint');
      if (hintEl) {
        if (v.length > 0 && v.length < 4) {
          hintEl.textContent = 'Min 4 chars (' + v.length + '/4)';
          hintEl.style.display = 'block';
        } else {
          hintEl.style.display = 'none';
        }
      }
      document.getElementById('ruleFormErr').textContent = '';
    });
  }
  let newRuleIdleValue = 0;
  const newRuleIdleMount = document.getElementById('newRuleIdleControl');
  if (newRuleIdleMount) {
    newRuleIdleMount.appendChild(createIdleControl({
      value: newRuleIdleValue,
      allowGlobal: true,
      ariaLabel: 'Auto-lock after inactivity',
      onChange: (val) => {
        newRuleIdleValue = val;
      },
    }));
  }
  document.getElementById('newRuleCloak').addEventListener('change', syncAddRuleDefaultsUi);
  const newRuleTabSwitchEl = document.getElementById('newRuleTabSwitch');
  if (newRuleTabSwitchEl) newRuleTabSwitchEl.addEventListener('change', syncAddRuleDefaultsUi);
  const newRuleMutePauseEl = document.getElementById('newRuleMutePause');
  if (newRuleMutePauseEl) newRuleMutePauseEl.addEventListener('change', syncAddRuleDefaultsUi);
  if (window.LatchDropdown) {
    window.LatchDropdown.enhance(document.getElementById('newRuleAuth'), {
      variant: 'default',
      menuAlign: 'right',
      minMenuWidth: 168,
    });
    window.LatchDropdown.enhance(document.getElementById('newRuleCloak'), {
      variant: 'default',
      menuAlign: 'right',
      minMenuWidth: 140,
    });
    if (newRuleTabSwitchEl) {
      window.LatchDropdown.enhance(newRuleTabSwitchEl, {
        variant: 'default',
        menuAlign: 'right',
        minMenuWidth: 148,
      });
    }
    if (newRuleMutePauseEl) {
      window.LatchDropdown.enhance(newRuleMutePauseEl, {
        variant: 'default',
        menuAlign: 'right',
        minMenuWidth: 148,
      });
    }
  }

  document.getElementById('rulesSearch').addEventListener('input', (e) => {
    currentSearch = e.target.value.trim();
    renderRules();
  });

  const clearRulesSearchBtn = document.getElementById('clearRulesSearchBtn');
  if (clearRulesSearchBtn) {
    clearRulesSearchBtn.addEventListener('click', () => {
      currentSearch = '';
      const searchInp = document.getElementById('rulesSearch');
      if (searchInp) {
        searchInp.value = '';
        searchInp.focus();
      }
      renderRules();
    });
  }

  const ruleFilterWrap = document.getElementById('ruleFilterWrap');
  const ruleFilterTrigger = document.getElementById('ruleFilterTrigger');
  const ruleFilterMenu = document.getElementById('ruleFilterMenu');
  if (ruleFilterTrigger && ruleFilterMenu) {
    const closeRuleFilterMenu = () => {
      ruleFilterMenu.classList.remove('open');
      ruleFilterTrigger.setAttribute('aria-expanded', 'false');
    };
    ruleFilterTrigger.addEventListener('click', (e) => {
      e.stopPropagation();
      const isOpen = ruleFilterMenu.classList.toggle('open');
      ruleFilterTrigger.setAttribute('aria-expanded', String(isOpen));
    });
    ruleFilterMenu.querySelectorAll('.filter-opt').forEach((opt) => {
      opt.addEventListener('click', () => {
        currentFilter = opt.dataset.filter || 'all';
        closeRuleFilterMenu();
        renderRules();
      });
    });
    document.addEventListener('click', (e) => {
      if (ruleFilterWrap && !ruleFilterWrap.contains(e.target)) {
        closeRuleFilterMenu();
      }
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeRuleFilterMenu();
    });
  }

  const addRuleBtn = document.getElementById('addRuleBtn');
  addRuleBtn.addEventListener('click', async () => {
    const errEl = document.getElementById('ruleFormErr');
    errEl.textContent = '';
    const pattern = LatchCrypto.normalizeRulePattern(document.getElementById('newPattern').value);
    const authType = document.getElementById('newRuleAuth').value;
    const pin = document.getElementById('newPin').value.trim();
    const inactivityMinutes = newRuleIdleValue;
    const stealthMode = document.getElementById('newRuleCloak').value || 'default';
    const stealthCloak = stealthMode === 'hide';
    const lockOnTabSwitchMode = (document.getElementById('newRuleTabSwitch') && document.getElementById('newRuleTabSwitch').value) || 'default';
    const muteAndPauseMode = (document.getElementById('newRuleMutePause') && document.getElementById('newRuleMutePause').value) || 'default';
    if (!pattern) {
      errEl.textContent = 'Enter a valid domain or URL pattern.';
      return;
    }
    if (authType === 'custom-pin' && pin.length < 4) {
      setAddOptsOpen(true);
      errEl.textContent = 'Custom password must be at least 4 characters.';
      const pinField = document.getElementById('newPin');
      if (pinField) pinField.focus();
      return;
    }
    addRuleBtn.disabled = true;
    try {
      let pinHash = null;
      let pinSalt = null;
      if (authType === 'custom-pin') {
        pinSalt = LatchCrypto.generateSalt();
        pinHash = await LatchCrypto.hashSecret(pin, pinSalt);
      }
      const currentThemeHex = ((config.appearance && config.appearance.accentColor) || '#E07A4B').toUpperCase();
      const resolvedColors = newRuleColorMode === 'theme'
        ? [currentThemeHex, LatchCrypto.deriveSecondaryColor(currentThemeHex)]
        : newRuleColorMode === 'custom' && newRuleCustomColor
          ? [newRuleCustomColor, LatchCrypto.deriveSecondaryColor(newRuleCustomColor)]
          : await LatchCrypto.resolveAutoSiteColors(LatchCrypto.extractDomain(pattern));
      config.rules.unshift({
        id: 'rule-' + Date.now(),
        pattern,
        label: pattern,
        enabled: true,
        authType,
        pinHash,
        pinSalt,
        inactivityMinutes,
        accentColors: resolvedColors,
        useThemeColor: newRuleColorMode === 'theme',
        stealthMode,
        stealthCloak,
        lockOnTabSwitchMode,
        muteAndPauseMode,
        exceptions: [],
        createdAt: Date.now(),
      });
      document.getElementById('newPattern').value = '';
      document.getElementById('newPin').value = '';
      const hintEl = document.getElementById('newPinHint');
      if (hintEl) hintEl.style.display = 'none';
      newRuleColorMode = 'auto';
      newRuleCustomColor = null;
      syncNewRuleColorBtn();
      syncClearPatternBtn();
      renderRules();
      updateSaveBar();
    } finally {
      addRuleBtn.disabled = false;
    }
  });

  const firstRunActionBtn = document.getElementById('firstRunActionBtn');
  if (firstRunActionBtn) {
    firstRunActionBtn.addEventListener('click', () => {
      const secBtn = document.querySelector('.dock-btn[data-sec="security"]');
      if (secBtn) secBtn.click();
      setTimeout(() => {
        const inp = document.getElementById('newMasterPass');
        if (inp) inp.focus();
      }, 60);
    });
  }

  // Security Section Sync
  const syncSecurityUi = () => {
    const hasMaster = Boolean(config.auth && config.auth.masterHash);
    const hasQuestions = Boolean(config.auth && config.auth.securityQuestions && config.auth.securityQuestions.length >= 2);
    const setupComplete = LatchCrypto.isSetupComplete(config);
    const savedSetupComplete = LatchCrypto.isSetupComplete(savedConfig);
    const banner = document.getElementById('firstRunBanner');
    const bannerMsg = document.getElementById('firstRunMsg');
    if (banner && bannerMsg && firstRunActionBtn) {
      if (savedSetupComplete) {
        banner.style.display = 'none';
      } else if (setupComplete) {
        banner.style.display = 'flex';
        banner.classList.add('staged');
        bannerMsg.textContent = 'Setup staged — save changes to activate.';
        firstRunActionBtn.style.display = 'none';
      } else {
        banner.style.display = 'flex';
        banner.classList.remove('staged');
        bannerMsg.textContent = 'Set a Master Password and 2 Recovery Questions to activate locking.';
        firstRunActionBtn.style.display = 'inline-flex';
      }
    }
    document.getElementById('curMasterWrap').style.display = hasMaster ? 'flex' : 'none';
    const curTipWrap = document.getElementById('curMasterTipWrap');
    if (curTipWrap) curTipWrap.style.display = hasMaster ? 'inline-flex' : 'none';
    document.getElementById('masterBadgeText').textContent = hasMaster ? 'Configured' : 'Not Set';
    document.getElementById('saveMasterOptionsBtn').textContent = hasMaster ? 'Update' : 'Save';
    document.getElementById('forgotMasterBtn').style.display = hasMaster && hasQuestions ? 'inline-block' : 'none';
    document.getElementById('sqBadge').textContent = hasQuestions ? '2 Questions Set' : 'Not Set';
    document.getElementById('sqMasterWrap').style.display = hasMaster && hasQuestions ? 'flex' : 'none';
    document.getElementById('saveSqBtn').textContent = hasQuestions ? 'Update Questions' : 'Save Questions';
    positionDockPill();
    const showNotice = !setupComplete && (
      config.settings.lockProfileOnStartup ||
      config.settings.lockSettingsWithMaster ||
      config.settings.guardExtensionsPage
    );
    document.getElementById('guardNotice').style.display = showNotice ? 'block' : 'none';
  };

  const sq1Select = document.getElementById('sq1Select');
  const sq2Select = document.getElementById('sq2Select');
  const obSq1Select = document.getElementById('obSq1Select');
  const obSq2Select = document.getElementById('obSq2Select');
  QUESTION_PRESETS.forEach((q) => {
    [sq1Select, sq2Select, obSq1Select, obSq2Select].forEach((sel) => {
      if (!sel) return;
      const o = document.createElement('option');
      o.value = q;
      o.textContent = q;
      sel.appendChild(o);
    });
  });
  sq1Select.value = (config.auth.securityQuestions && config.auth.securityQuestions[0]?.question) || QUESTION_PRESETS[0];
  sq2Select.value = (config.auth.securityQuestions && config.auth.securityQuestions[1]?.question) || QUESTION_PRESETS[1];
  if (obSq1Select) obSq1Select.value = QUESTION_PRESETS[0];
  if (obSq2Select) obSq2Select.value = QUESTION_PRESETS[1];
  if (window.LatchDropdown) {
    [sq1Select, sq2Select, obSq1Select, obSq2Select].forEach((sel) => {
      if (sel) {
        window.LatchDropdown.enhance(sel, {
          variant: 'grouped',
          menuAlign: 'left',
          maxMenuWidth: 520,
        });
      }
    });
  }

  // Mandatory First-Time Setup Onboarding Form
  const onboardingForm = document.getElementById('onboardingForm');
  const obErr = document.getElementById('obErr');
  const obSubmitBtn = document.getElementById('obSubmitBtn');
  if (onboardingForm) {
    ['obMasterNew', 'obMasterConf', 'obSq1Select', 'obSq1Answer', 'obSq2Select', 'obSq2Answer'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) {
        el.addEventListener('input', () => {
          if (obErr) obErr.style.display = 'none';
        });
        el.addEventListener('change', () => {
          if (obErr) obErr.style.display = 'none';
        });
      }
    });
    onboardingForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (obErr) obErr.style.display = 'none';
      const newVal = document.getElementById('obMasterNew').value.trim();
      const confVal = document.getElementById('obMasterConf').value;
      const q1 = obSq1Select ? obSq1Select.value : QUESTION_PRESETS[0];
      const q2 = obSq2Select ? obSq2Select.value : QUESTION_PRESETS[1];
      const a1 = document.getElementById('obSq1Answer').value.trim().toLowerCase();
      const a2 = document.getElementById('obSq2Answer').value.trim().toLowerCase();

      const showObErr = (msg, color = '#ef4444') => {
        if (!obErr) return;
        obErr.textContent = msg;
        obErr.style.color = color;
        obErr.style.display = 'block';
      };

      if (newVal.length < 4) {
        showObErr('Master Password must be at least 4 characters.');
        document.getElementById('obMasterNew').focus();
        return;
      }
      if (newVal !== confVal) {
        showObErr('Passwords do not match.');
        document.getElementById('obMasterConf').focus();
        return;
      }
      if (q1 === q2) {
        showObErr('Choose two different recovery questions.');
        return;
      }
      if (a1.length < 2 || a2.length < 2) {
        showObErr('Recovery answers must be at least 2 characters.');
        return;
      }

      if (obSubmitBtn) obSubmitBtn.disabled = true;
      try {
        const masterSalt = LatchCrypto.generateSalt();
        const masterHash = await LatchCrypto.hashSecret(newVal, masterSalt);
        const items = [];
        for (const pair of [{ q: q1, a: a1 }, { q: q2, a: a2 }]) {
          const salt = LatchCrypto.generateSalt();
          const hash = await LatchCrypto.hashSecret(pair.a, salt);
          items.push({ question: pair.q, answerHash: hash, answerSalt: salt });
        }
        config.auth.masterSalt = masterSalt;
        config.auth.masterHash = masterHash;
        config.auth.securityQuestions = items;
        await LatchCrypto.saveState(config);
        savedConfig = JSON.parse(JSON.stringify(config));
        await chrome.runtime.sendMessage({ type: 'GRANT_UNLOCK', grantKey: 'settings-console' }).catch(() => {});

        document.getElementById('obMasterNew').value = '';
        document.getElementById('obMasterConf').value = '';
        document.getElementById('obSq1Answer').value = '';
        document.getElementById('obSq2Answer').value = '';
        sq1Select.value = q1;
        sq2Select.value = q2;
        document.body.classList.remove('needs-setup');
        syncSecurityControls();
        syncAddRuleDefaultsUi();
        syncSecurityUi();
        renderGuards();
        renderRules();
        applyAppearancePreview();
        updateSaveBar();
        const rulesDockBtn = document.querySelector('.dock-btn[data-sec="rules"]');
        if (rulesDockBtn) rulesDockBtn.click();
        requestAnimationFrame(positionDockPill);
      } finally {
        if (obSubmitBtn) obSubmitBtn.disabled = false;
      }
    });
  }

  document.getElementById('saveMasterOptionsBtn').addEventListener('click', async () => {
    const status = document.getElementById('masterStatus');
    const curVal = document.getElementById('curMasterPass').value;
    const newVal = document.getElementById('newMasterPass').value.trim();
    const confVal = document.getElementById('confMasterPass').value;
    if (config.auth.masterHash) {
      const valid = await LatchCrypto.verifySecret(curVal, config.auth.masterHash, config.auth.masterSalt);
      if (!valid) {
        status.className = 'status-text';
        status.textContent = 'Current Password is incorrect.';
        status.style.color = '#ef4444';
        return;
      }
    }
    if (newVal.length < 4) {
      status.className = 'status-text';
      status.textContent = 'Minimum 4 characters.';
      status.style.color = '#ef4444';
      return;
    }
    if (newVal !== confVal) {
      status.className = 'status-text';
      status.textContent = 'Passwords do not match.';
      status.style.color = '#ef4444';
      return;
    }
    const salt = LatchCrypto.generateSalt();
    config.auth.masterSalt = salt;
    config.auth.masterHash = await LatchCrypto.hashSecret(newVal, salt);
    document.getElementById('curMasterPass').value = '';
    document.getElementById('newMasterPass').value = '';
    document.getElementById('confMasterPass').value = '';
    status.className = 'status-text';
    status.textContent = '';
    status.style.color = '';
    syncSecurityUi();
    updateSaveBar();
  });

  document.getElementById('forgotMasterBtn').addEventListener('click', () => {
    const list = document.getElementById('masterRecQuestions');
    list.innerHTML = '';
    (config.auth.securityQuestions || []).forEach((q, idx) => {
      const box = document.createElement('div');
      box.className = 'rec-pair';
      const lbl = document.createElement('div');
      lbl.className = 'rec-pair-label';
      lbl.textContent = q.question;
      const inp = document.createElement('input');
      inp.type = 'text';
      inp.placeholder = 'Answer ' + (idx + 1);
      inp.dataset.qIdx = String(idx);
      inp.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          document.getElementById('confirmRecMasterBtn').click();
        }
      });
      box.appendChild(lbl);
      box.appendChild(inp);
      list.appendChild(box);
    });
    document.getElementById('masterStandardBox').style.display = 'none';
    document.getElementById('masterRecoveryBox').style.display = 'flex';
  });

  document.getElementById('cancelRecMasterBtn').addEventListener('click', () => {
    document.getElementById('masterRecoveryBox').style.display = 'none';
    document.getElementById('masterStandardBox').style.display = 'flex';
  });

  document.getElementById('confirmRecMasterBtn').addEventListener('click', async () => {
    const status = document.getElementById('recMasterStatus');
    status.textContent = '';
    const questions = config.auth.securityQuestions || [];
    const inputs = document.getElementById('masterRecQuestions').querySelectorAll('input');
    for (let i = 0; i < questions.length; i++) {
      const val = (inputs[i] ? inputs[i].value : '').trim().toLowerCase();
      const ok = await LatchCrypto.verifySecret(val, questions[i].answerHash, questions[i].answerSalt);
      if (!ok) {
        status.textContent = 'One or more answers do not match.';
        return;
      }
    }
    const newVal = document.getElementById('recMasterNew').value.trim();
    const confVal = document.getElementById('recMasterConf').value;
    if (newVal.length < 4 || newVal !== confVal) {
      status.textContent = 'Enter matching passwords (4+ chars).';
      return;
    }
    const salt = LatchCrypto.generateSalt();
    config.auth.masterSalt = salt;
    config.auth.masterHash = await LatchCrypto.hashSecret(newVal, salt);
    document.getElementById('recMasterNew').value = '';
    document.getElementById('recMasterConf').value = '';
    document.getElementById('masterRecoveryBox').style.display = 'none';
    document.getElementById('masterStandardBox').style.display = 'flex';
    const masterStatusEl = document.getElementById('masterStatus');
    masterStatusEl.className = 'status-text';
    masterStatusEl.textContent = '';
    masterStatusEl.style.color = '';
    syncSecurityUi();
    updateSaveBar();
  });

  document.getElementById('saveSqBtn').addEventListener('click', async () => {
    const status = document.getElementById('sqStatus');
    const q1 = sq1Select.value;
    const q2 = sq2Select.value;
    const a1 = document.getElementById('sq1Answer').value.trim().toLowerCase();
    const a2 = document.getElementById('sq2Answer').value.trim().toLowerCase();
    const hasMaster = Boolean(config.auth.masterHash);
    const hasQuestions = config.auth.securityQuestions && config.auth.securityQuestions.length > 0;
    if (hasMaster && hasQuestions) {
      const ok = await LatchCrypto.verifySecret(
        document.getElementById('sqMasterCheck').value,
        config.auth.masterHash,
        config.auth.masterSalt
      );
      if (!ok) {
        status.className = 'status-text';
        status.textContent = 'Enter your current Master Password to update questions.';
        status.style.color = '#ef4444';
        return;
      }
    }
    if (q1 === q2) {
      status.className = 'status-text';
      status.textContent = 'Choose two different questions.';
      status.style.color = '#ef4444';
      return;
    }
    if (a1.length < 2 || a2.length < 2) {
      status.className = 'status-text';
      status.textContent = 'Answers must be at least 2 characters.';
      status.style.color = '#ef4444';
      return;
    }
    const items = [];
    for (const pair of [{ q: q1, a: a1 }, { q: q2, a: a2 }]) {
      const salt = LatchCrypto.generateSalt();
      const hash = await LatchCrypto.hashSecret(pair.a, salt);
      items.push({ question: pair.q, answerHash: hash, answerSalt: salt });
    }
    config.auth.securityQuestions = items;
    document.getElementById('sq1Answer').value = '';
    document.getElementById('sq2Answer').value = '';
    document.getElementById('sqMasterCheck').value = '';
    status.className = 'status-text';
    status.textContent = '';
    status.style.color = '';
    syncSecurityUi();
    updateSaveBar();
  });

  const idleMount = document.getElementById('idleControl');
  const idleCtrl = createIdleControl({
    value: config.settings.globalIdleMinutes,
    allowGlobal: false,
    ariaLabel: 'Auto-lock after inactivity',
    onChange: (val) => {
      config.settings.globalIdleMinutes = val;
      syncAddRuleDefaultsUi();
      renderGuards();
      renderRules();
      updateSaveBar();
    },
  });
  if (idleMount) idleMount.appendChild(idleCtrl);
  const lockNewTabsCheck = document.getElementById('lockNewTabsCheck');
  const lockOnTabSwitchCheck = document.getElementById('lockOnTabSwitchCheck');
  const screenLockCheck = document.getElementById('screenLockCheck');
  const profileStartupCheck = document.getElementById('profileStartupCheck');
  const lockSettingsCheck = document.getElementById('lockSettingsCheck');
  const guardCheck = document.getElementById('guardCheck');
  const muteCheck = document.getElementById('muteCheck');
  const cloakGlobalCheck = document.getElementById('cloakGlobalCheck');

  const syncSecurityControls = () => {
    idleCtrl.setValue(config.settings.globalIdleMinutes);
    if (lockNewTabsCheck) lockNewTabsCheck.checked = Boolean(config.settings.lockNewTabsForRules);
    if (lockOnTabSwitchCheck) lockOnTabSwitchCheck.checked = Boolean(config.settings.lockOnTabSwitch);
    screenLockCheck.checked = config.settings.lockOnScreenLock !== false;
    if (profileStartupCheck) profileStartupCheck.checked = Boolean(config.settings.lockProfileOnStartup);
    lockSettingsCheck.checked = Boolean(config.settings.lockSettingsWithMaster);
    guardCheck.checked = Boolean(config.settings.guardExtensionsPage);
    muteCheck.checked = Boolean(config.settings.muteAndPauseOnLock);
    cloakGlobalCheck.checked = Boolean(config.settings.stealthCloakGlobal || config.settings.stealthHideDomain);
  };
  syncSecurityControls();
  if (lockNewTabsCheck) {
    lockNewTabsCheck.addEventListener('change', () => {
      config.settings.lockNewTabsForRules = lockNewTabsCheck.checked;
      updateSaveBar();
    });
  }
  if (lockOnTabSwitchCheck) {
    lockOnTabSwitchCheck.addEventListener('change', () => {
      config.settings.lockOnTabSwitch = lockOnTabSwitchCheck.checked;
      syncAddRuleDefaultsUi();
      renderGuards();
      renderRules();
      updateSaveBar();
    });
  }
  screenLockCheck.addEventListener('change', () => {
    config.settings.lockOnScreenLock = screenLockCheck.checked;
    updateSaveBar();
  });
  if (profileStartupCheck) {
    profileStartupCheck.addEventListener('change', () => {
      config.settings.lockProfileOnStartup = profileStartupCheck.checked;
      syncSecurityUi();
      renderGuards();
      updateSaveBar();
    });
  }
  lockSettingsCheck.addEventListener('change', () => {
    config.settings.lockSettingsWithMaster = lockSettingsCheck.checked;
    syncSecurityUi();
    renderGuards();
    updateSaveBar();
  });
  guardCheck.addEventListener('change', () => {
    config.settings.guardExtensionsPage = guardCheck.checked;
    syncSecurityUi();
    renderGuards();
    updateSaveBar();
  });
  muteCheck.addEventListener('change', () => {
    config.settings.muteAndPauseOnLock = muteCheck.checked;
    syncAddRuleDefaultsUi();
    renderRules();
    updateSaveBar();
  });
  cloakGlobalCheck.addEventListener('change', () => {
    config.settings.stealthCloakGlobal = cloakGlobalCheck.checked;
    config.settings.stealthHideDomain = cloakGlobalCheck.checked;
    syncAddRuleDefaultsUi();
    renderGuards();
    renderRules();
    updateSaveBar();
  });

  // OS policy fields
  const CHROME_WEBSTORE_UPDATE_URL = 'https://clients2.google.com/service/update2/crx';
  const CHROMIUM_POLICY_TARGETS = {
    chrome: {
      label: 'Google Chrome',
      regKey: 'HKEY_LOCAL_MACHINE\\\\SOFTWARE\\\\Policies\\\\Google\\\\Chrome',
      psPath: 'HKLM:\\\\SOFTWARE\\\\Policies\\\\Google\\\\Chrome',
      processName: 'chrome',
      macAppName: 'Google Chrome',
      linuxProcessNames: ['chrome', 'google-chrome'],
      policyUrl: 'chrome://policy',
      plistName: 'com.google.Chrome.plist',
      payloadType: 'com.google.Chrome',
      linuxDir: '/etc/opt/chrome/policies/managed',
      linuxPolicyFile: 'latch-chrome-policy.json',
      regFile: 'latch-chrome-windows-policy.reg',
      psFile: 'latch-chrome-lock.ps1',
      macShFile: 'latch-chrome-macos-lock.sh',
      linuxShFile: 'latch-chrome-linux-lock.sh',
    },
    edge: {
      label: 'Microsoft Edge',
      regKey: 'HKEY_LOCAL_MACHINE\\\\SOFTWARE\\\\Policies\\\\Microsoft\\\\Edge',
      psPath: 'HKLM:\\\\SOFTWARE\\\\Policies\\\\Microsoft\\\\Edge',
      processName: 'msedge',
      macAppName: 'Microsoft Edge',
      linuxProcessNames: ['msedge', 'microsoft-edge'],
      policyUrl: 'edge://policy',
      plistName: 'com.microsoft.Edge.plist',
      payloadType: 'com.microsoft.Edge',
      linuxDir: '/etc/opt/edge/policies/managed',
      linuxPolicyFile: 'latch-edge-policy.json',
      regFile: 'latch-edge-windows-policy.reg',
      psFile: 'latch-edge-lock.ps1',
      macShFile: 'latch-edge-macos-lock.sh',
      linuxShFile: 'latch-edge-linux-lock.sh',
    },
    brave: {
      label: 'Brave',
      regKey: 'HKEY_LOCAL_MACHINE\\\\SOFTWARE\\\\Policies\\\\BraveSoftware\\\\Brave',
      psPath: 'HKLM:\\\\SOFTWARE\\\\Policies\\\\BraveSoftware\\\\Brave',
      processName: 'brave',
      macAppName: 'Brave Browser',
      linuxProcessNames: ['brave', 'brave-browser'],
      policyUrl: 'brave://policy',
      plistName: 'com.brave.Browser.plist',
      payloadType: 'com.brave.Browser',
      linuxDir: '/etc/brave/policies/managed',
      linuxPolicyFile: 'latch-brave-policy.json',
      regFile: 'latch-brave-windows-policy.reg',
      psFile: 'latch-brave-lock.ps1',
      macShFile: 'latch-brave-macos-lock.sh',
      linuxShFile: 'latch-brave-linux-lock.sh',
    },
    vivaldi: {
      label: 'Vivaldi',
      regKey: 'HKEY_LOCAL_MACHINE\\\\SOFTWARE\\\\Policies\\\\Vivaldi',
      psPath: 'HKLM:\\\\SOFTWARE\\\\Policies\\\\Vivaldi',
      processName: 'vivaldi',
      macAppName: 'Vivaldi',
      linuxProcessNames: ['vivaldi-bin', 'vivaldi'],
      policyUrl: 'vivaldi://policy',
      plistName: 'com.vivaldi.Vivaldi.plist',
      payloadType: 'com.vivaldi.Vivaldi',
      linuxDir: '/etc/vivaldi/policies/managed',
      linuxPolicyFile: 'latch-vivaldi-policy.json',
      regFile: 'latch-vivaldi-windows-policy.reg',
      psFile: 'latch-vivaldi-lock.ps1',
      macShFile: 'latch-vivaldi-macos-lock.sh',
      linuxShFile: 'latch-vivaldi-linux-lock.sh',
    },
    opera: {
      label: 'Opera / Opera GX',
      regKey: 'HKEY_LOCAL_MACHINE\\\\SOFTWARE\\\\Policies\\\\Opera Software',
      psPath: 'HKLM:\\\\SOFTWARE\\\\Policies\\\\Opera Software',
      processName: 'opera',
      macAppName: 'Opera',
      linuxProcessNames: ['opera'],
      policyUrl: 'opera://policy',
      plistName: 'com.operasoftware.Opera.plist',
      payloadType: 'com.operasoftware.Opera',
      linuxDir: '/etc/opera/policies/managed',
      linuxPolicyFile: 'latch-opera-policy.json',
      regFile: 'latch-opera-windows-policy.reg',
      psFile: 'latch-opera-lock.ps1',
      macShFile: 'latch-opera-macos-lock.sh',
      linuxShFile: 'latch-opera-linux-lock.sh',
    },
    chromium: {
      label: 'Chromium',
      regKey: 'HKEY_LOCAL_MACHINE\\\\SOFTWARE\\\\Policies\\\\Chromium',
      psPath: 'HKLM:\\\\SOFTWARE\\\\Policies\\\\Chromium',
      processName: 'chrome',
      macAppName: 'Chromium',
      linuxProcessNames: ['chromium', 'chromium-browser'],
      policyUrl: 'chrome://policy',
      plistName: 'org.chromium.Chromium.plist',
      payloadType: 'org.chromium.Chromium',
      linuxDir: '/etc/chromium/policies/managed',
      linuxPolicyFile: 'latch-chromium-policy.json',
      regFile: 'latch-chromium-windows-policy.reg',
      psFile: 'latch-chromium-lock.ps1',
      macShFile: 'latch-chromium-macos-lock.sh',
      linuxShFile: 'latch-chromium-linux-lock.sh',
    },
  };
  const policyOsSelect = document.getElementById('policyOsSelect');
  const policyBrowserSelect = document.getElementById('policyBrowserSelect');
  const policyOperaNote = document.getElementById('policyOperaNote');
  const policyDetectedIdNote = document.getElementById('policyDetectedIdNote');
  const policyValidationError = document.getElementById('policyValidationError');
  const openOsLockHelpLink = document.getElementById('openOsLockHelpLink');
  const copyPolicyScriptBtn = document.getElementById('copyPolicyScriptBtn');
  const copyPolicyScriptLabel = document.getElementById('copyPolicyScriptLabel');
  const copyRemovePolicyBtn = document.getElementById('copyRemovePolicyBtn');
  const copyRemovePolicyLabel = document.getElementById('copyRemovePolicyLabel');
  const policyScriptPreviewWrap = document.getElementById('policyScriptModal');
  const policyScriptModalHeading = document.getElementById('policyScriptModalHeading');
  const policyScriptModalIcon = document.getElementById('policyScriptModalIcon');
  const copyPolicyModalAgainBtn = document.getElementById('copyPolicyModalAgainBtn');
  const copyPolicyModalAgainLabel = document.getElementById('copyPolicyModalAgainLabel');
  const policyScriptModalDoneBtn = document.getElementById('policyScriptModalDoneBtn');
  const policyScriptPreviewTitle = document.getElementById('policyScriptPreviewTitle');
  const policyScriptPreviewCode = document.getElementById('policyScriptPreviewCode');
  const hidePolicyScriptPreviewBtn = document.getElementById('hidePolicyScriptPreviewBtn');
  const policyOsButtons = document.querySelectorAll('[data-os-group]');

  const encodeUtf16LeWithBom = (text) => {
    const bytes = new Uint8Array(2 + text.length * 2);
    bytes[0] = 0xff;
    bytes[1] = 0xfe;
    for (let i = 0; i < text.length; i++) {
      const code = text.charCodeAt(i);
      bytes[2 + i * 2] = code & 0xff;
      bytes[2 + i * 2 + 1] = (code >> 8) & 0xff;
    }
    return bytes;
  };

  const buildPolicyRuleEntry = (updateUrl) => ({
    installation_mode: 'force_installed',
    update_url: updateUrl,
  });

  const buildWindowsPowerShellScript = (targetCfg, extId, updateUrl, forFile) => {
    const ruleEntry = buildPolicyRuleEntry(updateUrl);
    const jsonStr = JSON.stringify({ [extId]: ruleEntry }).replace(/'/g, "''");
    const lines = [];
    if (forFile) {
      lines.push('#Requires -RunAsAdministrator', '');
    }
    lines.push(
      '$path = "' + targetCfg.psPath + '"',
      "$json = '" + jsonStr + "'",
      '',
      '# Make sure the key exists',
      'New-Item -Path $path -Force | Out-Null',
      '',
      '# Write the value as a string',
      'New-ItemProperty -Path $path -Name "ExtensionSettings" -PropertyType String -Value $json -Force | Out-Null',
      '',
      '# Verify what was written',
      '(Get-ItemProperty -Path $path).ExtensionSettings',
      '',
      '# Fully close ' + targetCfg.label + ', including background processes',
      'Get-Process ' + targetCfg.processName + ' -ErrorAction SilentlyContinue | Stop-Process -Force'
    );
    if (forFile) {
      lines.push(
        '',
        'Write-Host "Done. Reopen ' + targetCfg.label + ' and check ' + targetCfg.policyUrl + ' (Status: OK)." -ForegroundColor Green'
      );
    }
    return lines.join('\\r\\n');
  };

  const buildMacOsPlistXml = (extId, updateUrl) => {
    return '<?xml version="1.0" encoding="UTF-8"?>\\n' +
      '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\\n' +
      '<plist version="1.0">\\n' +
      '<dict>\\n' +
      '  <key>ExtensionSettings</key>\\n' +
      '  <dict>\\n' +
      '    <key>' + extId + '</key>\\n' +
      '    <dict>\\n' +
      '      <key>installation_mode</key>\\n' +
      '      <string>force_installed</string>\\n' +
      '      <key>update_url</key>\\n' +
      '      <string>' + updateUrl + '</string>\\n' +
      '    </dict>\\n' +
      '  </dict>\\n' +
      '</dict>\\n' +
      '</plist>';
  };

  const buildMacOsShellScript = (targetCfg, extId, updateUrl, forFile) => {
    const plistPath = '/Library/Managed Preferences/' + targetCfg.plistName;
    const plistXml = buildMacOsPlistXml(extId, updateUrl);
    const lines = [];
    if (forFile) {
      lines.push('#!/usr/bin/env bash', 'set -euo pipefail', '');
    }
    lines.push(
      'PLIST_PATH="' + plistPath + '"',
      '',
      '# Make sure Managed Preferences exists',
      'sudo mkdir -p "/Library/Managed Preferences"',
      '',
      '# Write the policy plist',
      "sudo tee \\"$PLIST_PATH\\" > /dev/null <<'EOF'",
      plistXml,
      'EOF',
      '',
      '# Set permissions and refresh macOS preferences cache',
      'sudo chown root:wheel "$PLIST_PATH"',
      'sudo chmod 644 "$PLIST_PATH"',
      'sudo killall cfprefsd 2>/dev/null || true',
      '',
      '# Verify what was written',
      'plutil -p "$PLIST_PATH"',
      '',
      '# Quit ' + targetCfg.label + ' so the policy loads on next launch',
      'osascript -e \\'tell application "' + targetCfg.macAppName + '" to quit\\' 2>/dev/null || true'
    );
    if (forFile) {
      lines.push('', 'echo "Done. Reopen ' + targetCfg.label + ' and check ' + targetCfg.policyUrl + ' (Status: OK)."');
    }
    return lines.join('\\n');
  };

  const buildLinuxShellScript = (targetCfg, extId, updateUrl, forFile) => {
    const ruleEntry = buildPolicyRuleEntry(updateUrl);
    const jsonContent = JSON.stringify({ ExtensionSettings: { [extId]: ruleEntry } }, null, 2);
    const policyPath = targetCfg.linuxDir + '/' + targetCfg.linuxPolicyFile;
    const closeCmd = targetCfg.linuxProcessNames.map((p) => 'pkill -x "' + p + '" 2>/dev/null').join(' || ') + ' || true';
    const lines = [];
    if (forFile) {
      lines.push('#!/usr/bin/env bash', 'set -euo pipefail', '');
    }
    lines.push(
      'POLICY_DIR="' + targetCfg.linuxDir + '"',
      'POLICY_FILE="' + policyPath + '"',
      '',
      '# Make sure the managed policy folder exists',
      'sudo mkdir -p "$POLICY_DIR"',
      '',
      '# Write the policy JSON',
      "sudo tee \\"$POLICY_FILE\\" > /dev/null <<'EOF'",
      jsonContent,
      'EOF',
      'sudo chmod 644 "$POLICY_FILE"',
      '',
      '# Verify what was written',
      'cat "$POLICY_FILE"',
      '',
      '# Close ' + targetCfg.label + ', including background processes',
      closeCmd
    );
    if (forFile) {
      lines.push('', 'echo "Done. Reopen ' + targetCfg.label + ' and check ' + targetCfg.policyUrl + ' (Status: OK)."');
    }
    return lines.join('\\n');
  };

  const buildPolicyCommandScript = (os, targetCfg, extId, updateUrl, forFile) => {
    if (os === 'macos') return buildMacOsShellScript(targetCfg, extId, updateUrl, forFile);
    if (os === 'linux') return buildLinuxShellScript(targetCfg, extId, updateUrl, forFile);
    return buildWindowsPowerShellScript(targetCfg, extId, updateUrl, forFile);
  };
  const buildPolicyRemoveScript = (os, targetCfg) => {
    if (os === 'macos') {
      const plistPath = '/Library/Managed Preferences/' + targetCfg.plistName;
      return [
        'PLIST_PATH="' + plistPath + '"',
        '',
        '# Remove the managed policy plist',
        'sudo rm -f "$PLIST_PATH"',
        '',
        '# Refresh macOS preferences cache',
        'sudo killall cfprefsd 2>/dev/null || true',
        '',
        '# Verify it was removed',
        'test -f "$PLIST_PATH" && echo "Still exists" || echo "Removed."',
        '',
        '# Quit ' + targetCfg.label + ' so the change applies on next launch',
        'osascript -e \\'tell application "' + targetCfg.macAppName + '" to quit\\' 2>/dev/null || true',
      ].join('\\n');
    }
    if (os === 'linux') {
      const policyPath = targetCfg.linuxDir + '/' + targetCfg.linuxPolicyFile;
      const closeCmd = targetCfg.linuxProcessNames.map((p) => 'pkill -x "' + p + '" 2>/dev/null').join(' || ') + ' || true';
      return [
        'POLICY_FILE="' + policyPath + '"',
        '',
        '# Remove the managed policy JSON',
        'sudo rm -f "$POLICY_FILE"',
        '',
        '# Verify it was removed',
        'test -f "$POLICY_FILE" && echo "Still exists" || echo "Removed."',
        '',
        '# Close ' + targetCfg.label + ', including background processes',
        closeCmd,
      ].join('\\n');
    }
    return [
      '$path = "' + targetCfg.psPath + '"',
      '',
      '# Remove the ExtensionSettings policy',
      'Remove-ItemProperty -Path $path -Name "ExtensionSettings" -ErrorAction SilentlyContinue',
      '',
      '# Verify it was removed (empty output means removed)',
      '(Get-ItemProperty -Path $path -ErrorAction SilentlyContinue).ExtensionSettings',
      '',
      '# Fully close ' + targetCfg.label + ', including background processes',
      'Get-Process ' + targetCfg.processName + ' -ErrorAction SilentlyContinue | Stop-Process -Force',
    ].join('\\r\\n');
  };

  const normalizeExtId = (raw) => {
    const trimmed = String(raw || '').trim();
    const match = trimmed.match(/\\b([a-p]{32})\\b/i);
    return match ? match[1].toLowerCase() : trimmed;
  };
  const genUuidV4 = () => {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID().toUpperCase();
    }
    return 'XXXXXXXX-XXXX-4XXX-8XXX-XXXXXXXXXXXX'.replace(/[X]/g, () =>
      Math.floor(Math.random() * 16).toString(16).toUpperCase()
    );
  };
  const detectDefaultPolicyTarget = () => {
    const ua = (typeof navigator !== 'undefined' && navigator.userAgent) || '';
    if (/Edg\\//i.test(ua)) return 'edge';
    if (/OPR\\//i.test(ua)) return 'opera';
    if (/Vivaldi/i.test(ua)) return 'vivaldi';
    if (typeof navigator !== 'undefined' && navigator.brave) return 'brave';
    if (/Chromium/i.test(ua)) return 'chromium';
    return 'chrome';
  };
  const detectDefaultHelpOs = () => {
    if (typeof navigator === 'undefined') return 'windows';
    const hint = ((navigator.platform || '') + ' ' + (navigator.userAgent || '')).trim();
    if (/Mac|Darwin/i.test(hint)) return 'macos';
    if (/Linux|X11/i.test(hint) && !/Android/i.test(hint)) return 'linux';
    return 'windows';
  };
  const getCopyButtonDefaultLabel = (os) => (os === 'windows' ? 'Copy PowerShell' : 'Copy Terminal Script');
  const getPreviewTitle = (os, label) => {
    if (os === 'macos') return 'Run in macOS Terminal (prompts for password) — quits ' + label + ' when applied';
    if (os === 'linux') return 'Run in Linux Terminal (prompts for sudo) — closes ' + label + ' when applied';
    return 'Run in Windows PowerShell (as Administrator) — closes ' + label + ' when applied';
  };
  const syncPolicyOsButtons = () => {
    const os = (policyOsSelect && policyOsSelect.value) || 'windows';
    policyOsButtons.forEach((btn) => {
      btn.style.display = btn.getAttribute('data-os-group') === os ? 'inline-flex' : 'none';
    });
    if (copyPolicyScriptLabel) {
      copyPolicyScriptLabel.textContent = getCopyButtonDefaultLabel(os);
    }
  };
  const updatePolicyOperaState = () => {
    const key = (policyBrowserSelect && policyBrowserSelect.value) || 'chrome';
    if (policyOperaNote) {
      policyOperaNote.style.display = key === 'opera' ? 'block' : 'none';
    }
  };
  if (policyOsSelect) {
    policyOsSelect.value = detectDefaultHelpOs();
    syncPolicyOsButtons();
    if (window.LatchDropdown) {
      window.LatchDropdown.enhance(policyOsSelect, {
        variant: 'default',
        menuAlign: 'right',
        minMenuWidth: 128,
      });
    }
  }
  if (policyBrowserSelect) {
    policyBrowserSelect.value = detectDefaultPolicyTarget();
    updatePolicyOperaState();
    policyBrowserSelect.addEventListener('change', updatePolicyOperaState);
  }

  const osLockHelpOsSelect = document.getElementById('osLockHelpOsSelect');
  const osLockHelpBrowserSelect = document.getElementById('osLockHelpBrowserSelect');
  const osLockHelpOperaNote = document.getElementById('osLockHelpOperaNote');
  const osGuideBlocks = document.querySelectorAll('[data-os-guide]');
  const syncOsGuideVisibility = () => {
    const selectedOs = (osLockHelpOsSelect && osLockHelpOsSelect.value) || 'windows';
    const selectedBrowserKey = (osLockHelpBrowserSelect && osLockHelpBrowserSelect.value) || 'chrome';
    const cfg = CHROMIUM_POLICY_TARGETS[selectedBrowserKey] || CHROMIUM_POLICY_TARGETS.chrome;
    const osLabel = selectedOs === 'macos' ? 'macOS' : selectedOs === 'linux' ? 'Linux' : 'Windows';
    const extUrl =
      selectedBrowserKey === 'edge'
        ? 'edge://extensions'
        : selectedBrowserKey === 'brave'
        ? 'brave://extensions'
        : selectedBrowserKey === 'vivaldi'
        ? 'vivaldi://extensions'
        : selectedBrowserKey === 'opera'
        ? 'opera://extensions'
        : 'chrome://extensions';

    osGuideBlocks.forEach((el) => {
      el.style.display = el.getAttribute('data-os-guide') === selectedOs ? 'flex' : 'none';
    });
    if (osLockHelpOperaNote) {
      osLockHelpOperaNote.style.display = selectedBrowserKey === 'opera' ? 'block' : 'none';
    }
    const setTextAll = (selector, text) => {
      document.querySelectorAll(selector).forEach((node) => {
        node.textContent = text;
      });
    };
    setTextAll('[data-help-os-label]', osLabel);
    setTextAll('[data-help-browser-label]', cfg.label);
    setTextAll('[data-help-policy-url]', cfg.policyUrl);
    setTextAll('[data-help-extensions-url]', extUrl);
    setTextAll('[data-help-reg-file]', cfg.regFile);
    setTextAll('[data-help-win-remove]', 'Remove-ItemProperty -Path "' + cfg.psPath + '" -Name "ExtensionSettings" -ErrorAction SilentlyContinue');
    setTextAll('[data-help-mac-sh]', cfg.macShFile);
    setTextAll('[data-help-plist-path]', '/Library/Managed Preferences/' + cfg.plistName);
    setTextAll('[data-help-mac-remove]', 'sudo rm -f "/Library/Managed Preferences/' + cfg.plistName + '" && sudo killall cfprefsd');
    setTextAll('[data-help-linux-sh]', cfg.linuxShFile);
    setTextAll('[data-help-linux-dir]', cfg.linuxDir);
    setTextAll('[data-help-linux-file]', cfg.linuxPolicyFile);
    setTextAll('[data-help-linux-remove]', 'sudo rm -f "' + cfg.linuxDir + '/' + cfg.linuxPolicyFile + '"');
    document.querySelectorAll('[data-help-linux-row]').forEach((row) => {
      const isMatch = row.getAttribute('data-help-linux-row') === selectedBrowserKey;
      row.style.outline = isMatch ? '1px solid var(--accent)' : 'none';
      row.style.opacity = isMatch ? '1' : '0.82';
    });
  };
  if (osLockHelpOsSelect) {
    osLockHelpOsSelect.value = detectDefaultHelpOs();
    osLockHelpOsSelect.addEventListener('change', syncOsGuideVisibility);
    if (window.LatchDropdown) {
      window.LatchDropdown.enhance(osLockHelpOsSelect, {
        variant: 'default',
        menuAlign: 'right',
        minMenuWidth: 128,
      });
    }
  }
  if (osLockHelpBrowserSelect) {
    osLockHelpBrowserSelect.value = detectDefaultPolicyTarget();
    osLockHelpBrowserSelect.addEventListener('change', syncOsGuideVisibility);
    if (window.LatchDropdown) {
      window.LatchDropdown.enhance(osLockHelpBrowserSelect, {
        variant: 'default',
        menuAlign: 'right',
        minMenuWidth: 172,
      });
    }
  }
  syncOsGuideVisibility();
  if (openOsLockHelpLink) {
    openOsLockHelpLink.addEventListener('click', () => {
      if (osLockHelpOsSelect && policyOsSelect) {
        osLockHelpOsSelect.value = policyOsSelect.value;
        osLockHelpOsSelect.dispatchEvent(new Event('change'));
      }
      if (osLockHelpBrowserSelect && policyBrowserSelect) {
        osLockHelpBrowserSelect.value = policyBrowserSelect.value;
        osLockHelpBrowserSelect.dispatchEvent(new Event('change'));
      }
      syncOsGuideVisibility();
      const helpDockBtn = document.querySelector('.dock-btn[data-sec="how-it-works"]');
      if (helpDockBtn) helpDockBtn.click();
      requestAnimationFrame(() => {
        const card = document.getElementById('osLockHelpCard');
        if (card && typeof card.scrollIntoView === 'function') {
          card.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      });
    });
  }

  const runtimeManifest =
    typeof chrome !== 'undefined' && chrome.runtime && typeof chrome.runtime.getManifest === 'function'
      ? chrome.runtime.getManifest()
      : null;
  const detectedManifestUpdateUrl =
    runtimeManifest && typeof runtimeManifest.update_url === 'string' && runtimeManifest.update_url.trim()
      ? runtimeManifest.update_url.trim()
      : CHROME_WEBSTORE_UPDATE_URL;
  const detectedRuntimeExtId =
    typeof chrome !== 'undefined' && chrome.runtime && typeof chrome.runtime.id === 'string'
      ? normalizeExtId(chrome.runtime.id)
      : '';

  if (policyDetectedIdNote) {
    if (/^[a-p]{32}$/.test(detectedRuntimeExtId)) {
      policyDetectedIdNote.innerHTML =
        'Detected Extension ID: <span style="color:var(--text);font-family:monospace;">' +
        escapeHtml(detectedRuntimeExtId) +
        '</span>';
    } else {
      policyDetectedIdNote.textContent = 'Extension ID could not be detected automatically.';
    }
  }

  const getValidatedPolicyVars = () => {
    if (!/^[a-p]{32}$/.test(detectedRuntimeExtId)) {
      if (policyValidationError) {
        policyValidationError.textContent =
          'Could not detect a valid 32-character Extension ID from this browser install.';
        policyValidationError.style.display = 'block';
      }
      return null;
    }
    if (policyValidationError) policyValidationError.style.display = 'none';
    return { extId: detectedRuntimeExtId, updateUrl: detectedManifestUpdateUrl };
  };

  let activePolicyScriptMode = 'install';
  let activePolicyScriptText = '';
  const openPolicyScriptModal = (mode, os, targetCfg, script) => {
    activePolicyScriptMode = mode;
    activePolicyScriptText = script;
    if (policyScriptModalHeading) {
      policyScriptModalHeading.textContent =
        mode === 'remove'
          ? 'Remove Policy Script — ' + targetCfg.label
          : (os === 'windows' ? 'PowerShell' : 'Terminal') + ' Script — ' + targetCfg.label;
    }
    if (policyScriptModalIcon) {
      if (mode === 'remove') {
        policyScriptModalIcon.style.background = 'rgba(239,68,68,0.12)';
        policyScriptModalIcon.style.color = '#ef4444';
        policyScriptModalIcon.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/></svg>';
      } else {
        policyScriptModalIcon.style.background = '';
        policyScriptModalIcon.style.color = '';
        policyScriptModalIcon.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="4 17 10 11 4 5"/><line x1="12" x2="20" y1="19" y2="19"/></svg>';
      }
    }
    if (policyScriptPreviewTitle) {
      policyScriptPreviewTitle.textContent =
        'Copied to clipboard · ' +
        (mode === 'remove' ? getRemovePreviewTitle(os, targetCfg.label) : getPreviewTitle(os, targetCfg.label));
    }
    if (policyScriptPreviewCode) {
      policyScriptPreviewCode.textContent = script;
    }
    if (policyScriptPreviewWrap) {
      policyScriptPreviewWrap.classList.add('open');
    }
  };
  const closePolicyScriptModal = () => {
    if (policyScriptPreviewWrap) {
      policyScriptPreviewWrap.classList.remove('open');
    }
  };
  const getRemovePreviewTitle = (os, label) => {
    if (os === 'macos') return 'Run in macOS Terminal (prompts for password) to remove ' + label + "'s policy";
    if (os === 'linux') return 'Run in Linux Terminal (prompts for sudo) to remove ' + label + "'s policy";
    return 'Run in Windows PowerShell (as Administrator) to remove ' + label + "'s policy";
  };
  const refreshScriptPreviewIfOpen = () => {
    if (!policyScriptPreviewWrap || !policyScriptPreviewWrap.classList.contains('open')) return;
    const os = (policyOsSelect && policyOsSelect.value) || 'windows';
    const browserKey = (policyBrowserSelect && policyBrowserSelect.value) || 'chrome';
    const targetCfg = CHROMIUM_POLICY_TARGETS[browserKey] || CHROMIUM_POLICY_TARGETS.chrome;
    if (activePolicyScriptMode === 'remove') {
      openPolicyScriptModal('remove', os, targetCfg, buildPolicyRemoveScript(os, targetCfg));
      return;
    }
    if (!/^[a-p]{32}$/.test(detectedRuntimeExtId)) return;
    openPolicyScriptModal(
      'install',
      os,
      targetCfg,
      buildPolicyCommandScript(
        os,
        targetCfg,
        detectedRuntimeExtId,
        detectedManifestUpdateUrl,
        false
      )
    );
  };
  if (policyOsSelect) {
    policyOsSelect.addEventListener('change', () => {
      syncPolicyOsButtons();
      refreshScriptPreviewIfOpen();
    });
  }
  if (policyBrowserSelect) {
    policyBrowserSelect.addEventListener('change', refreshScriptPreviewIfOpen);
  }
  if (hidePolicyScriptPreviewBtn) {
    hidePolicyScriptPreviewBtn.addEventListener('click', closePolicyScriptModal);
  }
  if (policyScriptModalDoneBtn) {
    policyScriptModalDoneBtn.addEventListener('click', closePolicyScriptModal);
  }
  if (policyScriptPreviewWrap) {
    policyScriptPreviewWrap.addEventListener('click', (e) => {
      if (e.target === policyScriptPreviewWrap) closePolicyScriptModal();
    });
  }
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && policyScriptPreviewWrap && policyScriptPreviewWrap.classList.contains('open')) {
      closePolicyScriptModal();
    }
  });
  if (copyPolicyModalAgainBtn) {
    copyPolicyModalAgainBtn.addEventListener('click', async () => {
      if (!activePolicyScriptText) return;
      try {
        await navigator.clipboard.writeText(activePolicyScriptText);
        if (copyPolicyModalAgainLabel) {
          copyPolicyModalAgainLabel.textContent = 'Copied';
          setTimeout(() => {
            copyPolicyModalAgainLabel.textContent = 'Copy Again';
          }, 2000);
        }
      } catch {}
    });
  }
  if (copyRemovePolicyBtn) {
    copyRemovePolicyBtn.addEventListener('click', async () => {
      const os = (policyOsSelect && policyOsSelect.value) || 'windows';
      const browserKey = (policyBrowserSelect && policyBrowserSelect.value) || 'chrome';
      const targetCfg = CHROMIUM_POLICY_TARGETS[browserKey] || CHROMIUM_POLICY_TARGETS.chrome;
      const script = buildPolicyRemoveScript(os, targetCfg);
      if (policyValidationError) policyValidationError.style.display = 'none';
      openPolicyScriptModal('remove', os, targetCfg, script);
      try {
        await navigator.clipboard.writeText(script);
        if (copyRemovePolicyLabel) {
          copyRemovePolicyLabel.textContent = 'Copied Remove Script';
          setTimeout(() => {
            copyRemovePolicyLabel.textContent = 'Copy Remove Script';
          }, 2000);
        }
      } catch {}
    });
  }
  if (copyPolicyScriptBtn) {
    copyPolicyScriptBtn.addEventListener('click', async () => {
      const vars = getValidatedPolicyVars();
      if (!vars) return;
      const os = (policyOsSelect && policyOsSelect.value) || 'windows';
      const browserKey = (policyBrowserSelect && policyBrowserSelect.value) || 'chrome';
      const targetCfg = CHROMIUM_POLICY_TARGETS[browserKey] || CHROMIUM_POLICY_TARGETS.chrome;
      const script = buildPolicyCommandScript(
        os,
        targetCfg,
        vars.extId,
        vars.updateUrl,
        false
      );
      openPolicyScriptModal('install', os, targetCfg, script);
      try {
        await navigator.clipboard.writeText(script);
        if (copyPolicyScriptLabel) {
          copyPolicyScriptLabel.textContent = os === 'windows' ? 'Copied PowerShell' : 'Copied Terminal Script';
          setTimeout(() => {
            copyPolicyScriptLabel.textContent = getCopyButtonDefaultLabel(
              (policyOsSelect && policyOsSelect.value) || 'windows'
            );
          }, 2000);
        }
      } catch {}
    });
  }

  // Policy downloads
  document.querySelectorAll('.policy-dl').forEach((btn) => {
    btn.addEventListener('click', () => {
      const vars = getValidatedPolicyVars();
      if (!vars) return;
      const os = btn.dataset.os;
      const browserKey = (policyBrowserSelect && policyBrowserSelect.value) || 'chrome';
      const targetCfg = CHROMIUM_POLICY_TARGETS[browserKey] || CHROMIUM_POLICY_TARGETS.chrome;
      const { extId, updateUrl } = vars;
      const ruleEntry = buildPolicyRuleEntry(updateUrl);
      const policyObj = { [extId]: ruleEntry };
      let name = targetCfg.linuxPolicyFile;
      let content = JSON.stringify({ ExtensionSettings: policyObj }, null, 2);
      if (os === 'windows-ps1') {
        name = targetCfg.psFile;
        content = buildWindowsPowerShellScript(targetCfg, extId, updateUrl, true);
      } else if (os === 'macos-sh') {
        name = targetCfg.macShFile;
        content = buildMacOsShellScript(targetCfg, extId, updateUrl, true);
      } else if (os === 'linux-sh') {
        name = targetCfg.linuxShFile;
        content = buildLinuxShellScript(targetCfg, extId, updateUrl, true);
      } else if (os === 'windows') {
        name = targetCfg.regFile;
        const escapedJson = JSON.stringify(policyObj).replace(/\\\\/g, '\\\\\\\\').replace(/"/g, '\\\\"');
        content = 'Windows Registry Editor Version 5.00\\r\\n\\r\\n[' + targetCfg.regKey + ']\\r\\n"ExtensionSettings"="' + escapedJson + '"\\r\\n';
      } else if (os === 'macos-mobileconfig') {
        name = 'latch-' + browserKey + '-policy.mobileconfig';
        content = '<?xml version="1.0" encoding="UTF-8"?>\\n' +
          '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\\n' +
          '<plist version="1.0">\\n' +
          '<dict>\\n' +
          '  <key>PayloadContent</key>\\n' +
          '  <array>\\n' +
          '    <dict>\\n' +
          '      <key>ExtensionSettings</key>\\n' +
          '      <dict>\\n' +
          '        <key>' + extId + '</key>\\n' +
          '        <dict>\\n' +
          '          <key>installation_mode</key>\\n' +
          '          <string>force_installed</string>\\n' +
          '          <key>update_url</key>\\n' +
          '          <string>' + updateUrl + '</string>\\n' +
          '        </dict>\\n' +
          '      </dict>\\n' +
          '      <key>PayloadDisplayName</key>\\n' +
          '      <string>Latch Removal Lock (' + targetCfg.label + ')</string>\\n' +
          '      <key>PayloadIdentifier</key>\\n' +
          '      <string>com.latch.policy.' + targetCfg.payloadType + '</string>\\n' +
          '      <key>PayloadType</key>\\n' +
          '      <string>' + targetCfg.payloadType + '</string>\\n' +
          '      <key>PayloadUUID</key>\\n' +
          '      <string>' + genUuidV4() + '</string>\\n' +
          '      <key>PayloadVersion</key>\\n' +
          '      <integer>1</integer>\\n' +
          '    </dict>\\n' +
          '  </array>\\n' +
          '  <key>PayloadDisplayName</key>\\n' +
          '  <string>Latch Extension Lock Policy</string>\\n' +
          '  <key>PayloadIdentifier</key>\\n' +
          '  <string>com.latch.profile.' + browserKey + '</string>\\n' +
          '  <key>PayloadScope</key>\\n' +
          '  <string>System</string>\\n' +
          '  <key>PayloadType</key>\\n' +
          '  <string>Configuration</string>\\n' +
          '  <key>PayloadUUID</key>\\n' +
          '  <string>' + genUuidV4() + '</string>\\n' +
          '  <key>PayloadVersion</key>\\n' +
          '  <integer>1</integer>\\n' +
          '</dict>\\n' +
          '</plist>\\n';
      } else if (os === 'macos-plist') {
        name = targetCfg.plistName;
        content = buildMacOsPlistXml(extId, updateUrl) + '\\n';
      }
      const blob = os === 'windows'
        ? new Blob([encodeUtf16LeWithBom(content)], { type: 'text/plain;charset=utf-16le' })
        : new Blob([content], { type: 'text/plain;charset=utf-8' });
      const u = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = u;
      a.download = name;
      a.click();
      URL.revokeObjectURL(u);
    });
  });

  // Backup & Restore (.json)
  const exportBackupBtn = document.getElementById('exportBackupBtn');
  const importBackupBtn = document.getElementById('importBackupBtn');
  const importBackupInput = document.getElementById('importBackupInput');
  const backupStatus = document.getElementById('backupStatus');
  const obImportBackupBtn = document.getElementById('obImportBackupBtn');
  const obImportBackupInput = document.getElementById('obImportBackupInput');

  if (exportBackupBtn) {
    exportBackupBtn.addEventListener('click', () => {
      if (backupStatus) backupStatus.textContent = '';
      const payload = {
        latchBackupVersion: 1,
        exportedAt: new Date().toISOString(),
        config: {
          auth: config.auth,
          appearance: config.appearance,
          rules: config.rules,
          settings: config.settings,
        },
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
      const u = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = u;
      a.download = 'latch-backup-' + new Date().toISOString().slice(0, 10) + '.json';
      a.click();
      URL.revokeObjectURL(u);
      if (backupStatus) {
        backupStatus.textContent = 'Backup downloaded.';
        backupStatus.style.color = '#10b981';
      }
    });
  }

  const applyImportedBackupFile = async (file, onFeedback) => {
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      const rawCfg = parsed && parsed.config && typeof parsed.config === 'object' ? parsed.config : parsed;
      if (!rawCfg || typeof rawCfg !== 'object' || !rawCfg.auth || !rawCfg.settings || !Array.isArray(rawCfg.rules)) {
        throw new Error('Missing fields');
      }
      const defaults = LatchCrypto.DEFAULT_CONFIG;
      const discreet = Boolean(rawCfg.settings.stealthCloakGlobal || rawCfg.settings.stealthHideDomain);
      const validLayouts = ['glass-card', 'editorial-split', 'minimal-spotlight', 'compact-bar', 'side-sheet', 'corner-dock', 'top-ribbon', 'inset-banner'];
      const validPatterns = ['none', 'grain', 'grid', 'dots', 'diagonal', 'crosshatch', 'rings', 'plus', 'waves'];
      const nextApp = rawCfg.appearance || {};
      config = {
        auth: {
          masterHash: typeof rawCfg.auth.masterHash === 'string' ? rawCfg.auth.masterHash : null,
          masterSalt: typeof rawCfg.auth.masterSalt === 'string' ? rawCfg.auth.masterSalt : null,
          profileLockAuthType: rawCfg.auth.profileLockAuthType === 'custom-pin' ? 'custom-pin' : 'master',
          profileLockPinHash: typeof rawCfg.auth.profileLockPinHash === 'string' ? rawCfg.auth.profileLockPinHash : null,
          profileLockPinSalt: typeof rawCfg.auth.profileLockPinSalt === 'string' ? rawCfg.auth.profileLockPinSalt : null,
          settingsLockAuthType: rawCfg.auth.settingsLockAuthType === 'custom-pin' ? 'custom-pin' : 'master',
          settingsLockPinHash: typeof rawCfg.auth.settingsLockPinHash === 'string' ? rawCfg.auth.settingsLockPinHash : null,
          settingsLockPinSalt: typeof rawCfg.auth.settingsLockPinSalt === 'string' ? rawCfg.auth.settingsLockPinSalt : null,
          extensionsGuardAuthType: rawCfg.auth.extensionsGuardAuthType === 'custom-pin' ? 'custom-pin' : 'master',
          extensionsGuardPinHash: typeof rawCfg.auth.extensionsGuardPinHash === 'string' ? rawCfg.auth.extensionsGuardPinHash : null,
          extensionsGuardPinSalt: typeof rawCfg.auth.extensionsGuardPinSalt === 'string' ? rawCfg.auth.extensionsGuardPinSalt : null,
          securityQuestions: Array.isArray(rawCfg.auth.securityQuestions)
            ? rawCfg.auth.securityQuestions.filter((q) => q && typeof q.question === 'string' && typeof q.answerHash === 'string' && typeof q.answerSalt === 'string')
            : [],
        },
        appearance: {
          theme: nextApp.theme === 'light' ? 'light' : 'dark',
          darkBgColor: LatchCrypto.resolveDarkBgPalette(nextApp.darkBgColor).bg,
          lightBgColor: LatchCrypto.resolveLightBgPalette(nextApp.lightBgColor).bg,
          glowIntensity: nextApp.glowIntensity === 'soft' ? 'soft' : 'vivid',
          animateGlow: nextApp.animateGlow !== false,
          accentColor: typeof nextApp.accentColor === 'string' && nextApp.accentColor.startsWith('#') ? nextApp.accentColor : '#E07A4B',
          useAccentOnly: Boolean(nextApp.useAccentOnly),
          lockLayout: validLayouts.includes(nextApp.lockLayout) ? nextApp.lockLayout : 'compact-bar',
          bgPattern: validPatterns.includes(nextApp.bgPattern) ? nextApp.bgPattern : 'dots',
          bgPatternOpacity: typeof nextApp.bgPatternOpacity === 'number' && Number.isFinite(nextApp.bgPatternOpacity) ? Math.max(0, Math.min(100, nextApp.bgPatternOpacity)) : 40,
          lockScale: typeof nextApp.lockScale === 'number' && Number.isFinite(nextApp.lockScale) ? Math.max(0.5, Math.min(2.5, nextApp.lockScale)) : 1,
          showLockClock: nextApp.showLockClock !== undefined ? Boolean(nextApp.showLockClock) : true,
        },
        rules: rawCfg.rules
          .filter((r) => r && typeof r === 'object' && typeof r.id === 'string' && typeof r.pattern === 'string')
          .map((r) => ({
            ...r,
            enabled: Boolean(r.enabled),
            useThemeColor: Boolean(r.useThemeColor),
            authType: r.authType === 'custom-pin' ? 'custom-pin' : 'master',
            pinHash: typeof r.pinHash === 'string' ? r.pinHash : null,
            pinSalt: typeof r.pinSalt === 'string' ? r.pinSalt : null,
            inactivityMinutes: typeof r.inactivityMinutes === 'number' ? r.inactivityMinutes : 0,
            exceptions: Array.isArray(r.exceptions) ? r.exceptions : [],
            stealthMode: r.stealthMode === 'hide' || r.stealthMode === 'show' || r.stealthMode === 'default'
              ? r.stealthMode
              : (r.stealthCloak ? 'hide' : 'default'),
            stealthCloak: r.stealthMode === 'hide' || (!r.stealthMode && Boolean(r.stealthCloak)),
            lockOnTabSwitchMode:
              r.lockOnTabSwitchMode === 'on' || r.lockOnTabSwitchMode === 'off' || r.lockOnTabSwitchMode === 'default'
                ? r.lockOnTabSwitchMode
                : 'default',
            muteAndPauseMode:
              r.muteAndPauseMode === 'on' || r.muteAndPauseMode === 'off' || r.muteAndPauseMode === 'default'
                ? r.muteAndPauseMode
                : 'default',
          })),
        settings: {
          ...defaults.settings,
          ...rawCfg.settings,
          globalIdleMinutes: typeof rawCfg.settings.globalIdleMinutes === 'number' ? rawCfg.settings.globalIdleMinutes : defaults.settings.globalIdleMinutes,
          lockNewTabsForRules: Boolean(rawCfg.settings.lockNewTabsForRules),
          lockOnTabSwitch: Boolean(rawCfg.settings.lockOnTabSwitch),
          lockProfileOnStartup: Boolean(rawCfg.settings.lockProfileOnStartup),
          profileLockColor: typeof rawCfg.settings.profileLockColor === 'string' && rawCfg.settings.profileLockColor.startsWith('#') ? rawCfg.settings.profileLockColor : null,
          lockOnStartup: true,
          lockOnScreenLock: rawCfg.settings.lockOnScreenLock !== false,
          lockSettingsWithMaster: rawCfg.settings.lockSettingsWithMaster !== false,
          settingsLockColor: typeof rawCfg.settings.settingsLockColor === 'string' && rawCfg.settings.settingsLockColor.startsWith('#') ? rawCfg.settings.settingsLockColor : null,
          settingsLockIdleMinutes: typeof rawCfg.settings.settingsLockIdleMinutes === 'number' ? rawCfg.settings.settingsLockIdleMinutes : 0,
          settingsLockStealthMode:
            rawCfg.settings.settingsLockStealthMode === 'hide' ||
            rawCfg.settings.settingsLockStealthMode === 'show' ||
            rawCfg.settings.settingsLockStealthMode === 'default'
              ? rawCfg.settings.settingsLockStealthMode
              : 'default',
          settingsLockOnTabSwitchMode:
            rawCfg.settings.settingsLockOnTabSwitchMode === 'on' ||
            rawCfg.settings.settingsLockOnTabSwitchMode === 'off' ||
            rawCfg.settings.settingsLockOnTabSwitchMode === 'default'
              ? rawCfg.settings.settingsLockOnTabSwitchMode
              : 'default',
          guardExtensionsPage: Boolean(rawCfg.settings.guardExtensionsPage),
          extensionsGuardColor: typeof rawCfg.settings.extensionsGuardColor === 'string' && rawCfg.settings.extensionsGuardColor.startsWith('#') ? rawCfg.settings.extensionsGuardColor : null,
          extensionsGuardIdleMinutes: typeof rawCfg.settings.extensionsGuardIdleMinutes === 'number' ? rawCfg.settings.extensionsGuardIdleMinutes : 0,
          extensionsGuardStealthMode:
            rawCfg.settings.extensionsGuardStealthMode === 'hide' ||
            rawCfg.settings.extensionsGuardStealthMode === 'show' ||
            rawCfg.settings.extensionsGuardStealthMode === 'default'
              ? rawCfg.settings.extensionsGuardStealthMode
              : 'default',
          extensionsGuardOnTabSwitchMode:
            rawCfg.settings.extensionsGuardOnTabSwitchMode === 'on' ||
            rawCfg.settings.extensionsGuardOnTabSwitchMode === 'off' ||
            rawCfg.settings.extensionsGuardOnTabSwitchMode === 'default'
              ? rawCfg.settings.extensionsGuardOnTabSwitchMode
              : 'default',
          muteAndPauseOnLock: Boolean(rawCfg.settings.muteAndPauseOnLock),
          stealthCloakGlobal: discreet,
          stealthHideDomain: discreet,
        },
      };
      await LatchCrypto.saveState(config);
      savedConfig = JSON.parse(JSON.stringify(config));
      expandedRuleId = null;
      editingPinId = null;
      expandedGuardId = null;
      editingGuardPinId = null;
      sq1Select.value = (config.auth.securityQuestions && config.auth.securityQuestions[0]?.question) || QUESTION_PRESETS[0];
      sq2Select.value = (config.auth.securityQuestions && config.auth.securityQuestions[1]?.question) || QUESTION_PRESETS[1];
      document.body.classList.toggle('needs-setup', !LatchCrypto.isSetupComplete(savedConfig));
      syncSecurityControls();
      syncAddRuleDefaultsUi();
      accentOnlyCheck.checked = Boolean(config.appearance.useAccentOnly);
      animateGlowCheck.checked = config.appearance.animateGlow !== false;
      lockClockCheck.checked = Boolean(config.appearance.showLockClock);
      syncScaleUi();
      renderBgSwatches();
      applyAppearancePreview();
      applyThemeAndAccent(true);
      syncNewRuleColorBtn();
      renderGuards();
      renderRules();
      syncSecurityUi();
      syncPatternUi();
      renderLayouts();
      renderPreviewSites();
      refreshLivePreview();
      updateSaveBar();
      requestAnimationFrame(positionDockPill);
      if (onFeedback) onFeedback(true, LatchCrypto.isSetupComplete(savedConfig));
    } catch {
      if (onFeedback) onFeedback(false, false);
    }
  };

  if (importBackupBtn && importBackupInput) {
    importBackupBtn.addEventListener('click', () => importBackupInput.click());
    importBackupInput.addEventListener('change', async () => {
      const file = importBackupInput.files && importBackupInput.files[0];
      importBackupInput.value = '';
      await applyImportedBackupFile(file, (ok) => {
        if (!backupStatus) return;
        backupStatus.textContent = ok ? 'Backup restored.' : 'Invalid Latch backup file.';
        backupStatus.style.color = ok ? '#10b981' : '#ef4444';
      });
    });
  }

  if (obImportBackupBtn && obImportBackupInput) {
    obImportBackupBtn.addEventListener('click', () => obImportBackupInput.click());
    obImportBackupInput.addEventListener('change', async () => {
      const file = obImportBackupInput.files && obImportBackupInput.files[0];
      obImportBackupInput.value = '';
      await applyImportedBackupFile(file, (ok, isDone) => {
        if (!obErr) return;
        if (!ok) {
          obErr.textContent = 'Invalid Latch backup file.';
          obErr.style.color = '#ef4444';
          obErr.style.display = 'block';
        } else if (!isDone) {
          obErr.textContent = 'Backup loaded. Complete your Master Password & 2 Recovery Questions above.';
          obErr.style.color = '#10b981';
          obErr.style.display = 'block';
        } else {
          obErr.style.display = 'none';
        }
      });
    });
  }

  // Theme Section: Theme-Aware Background Swatches + Accent Swatches + Custom Color Studio
  const darkBgSwatchesWrap = document.getElementById('darkBgSwatches');
  const renderBgSwatches = () => {
    if (!darkBgSwatchesWrap) return;
    darkBgSwatchesWrap.innerHTML = '';
    const isDarkActive = config.appearance && config.appearance.theme === 'dark';
    const presets = isDarkActive ? LatchCrypto.DARK_BG_PRESETS : LatchCrypto.LIGHT_BG_PRESETS;
    const activeBgHex = getActiveBgPalette().bg.toUpperCase();
    presets.forEach((p) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'swatch bg-swatch' + (p.bg.toUpperCase() === activeBgHex ? ' active' : '');
      b.dataset.hex = p.bg;
      b.style.backgroundColor = p.bg;
      b.style.border = isDarkActive ? '1px solid rgba(255, 255, 255, 0.22)' : '1px solid rgba(24, 25, 28, 0.2)';
      b.setAttribute('title', p.name + ' · ' + p.bg);
      b.setAttribute('aria-label', 'Select ' + p.name + ' (' + p.bg + ') background');
      b.onclick = () => {
        if (isDarkActive) {
          config.appearance.theme = 'dark';
          config.appearance.darkBgColor = p.bg;
        } else {
          config.appearance.theme = 'light';
          config.appearance.lightBgColor = p.bg;
        }
        applyThemeAndAccent(true);
        applyAppearancePreview();
        renderLayouts();
        refreshLivePreview();
      };
      darkBgSwatchesWrap.appendChild(b);
    });
  };
  renderBgSwatches();

  const darkBgPickerTrigger = document.getElementById('darkBgPickerTrigger');
  const darkBgPopover = document.getElementById('darkBgPopover');
  const darkBgSvPad = document.getElementById('darkBgSvPad');
  const darkBgHueSlider = document.getElementById('darkBgHueSlider');
  const darkBgHexCodeInput = document.getElementById('darkBgHexCodeInput');

  if (darkBgPopover && darkBgPickerTrigger) {
    darkBgPopover.classList.add('portal-pop');
    darkBgPopover.dataset.alignRight = '1';
    darkBgPopover._triggerEl = darkBgPickerTrigger;
    darkBgPopover.addEventListener('mousedown', (e) => e.stopPropagation());
    document.body.appendChild(darkBgPopover);
  }

  if (darkBgPickerTrigger && darkBgPopover) {
    darkBgPickerTrigger.addEventListener('click', (e) => {
      e.stopPropagation();
      const wasOpen = darkBgPopover.classList.contains('open');
      closeAllColorPopovers();
      if (!wasOpen) {
        syncDarkBgPickerUi(true);
        positionPopoverEl(darkBgPopover, darkBgPickerTrigger, true, false);
        darkBgPopover.classList.add('open');
        darkBgPickerTrigger.classList.add('open');
      }
    });

    const updateDarkBgFromHsv = (nextHex, liveOnly = false) => {
      const prevTheme = config.appearance.theme;
      if (LatchCrypto.isLightHexColor(nextHex)) {
        config.appearance.theme = 'light';
        config.appearance.lightBgColor = nextHex;
      } else {
        config.appearance.theme = 'dark';
        config.appearance.darkBgColor = nextHex;
      }
      if (prevTheme !== config.appearance.theme) {
        renderBgSwatches();
      }
      applyThemeAndAccent(false);
      applyAppearancePreview();
      if (liveOnly) {
        scheduleLivePreview(110);
      } else {
        renderLayouts();
        refreshLivePreview();
      }
    };

    let isDraggingDarkBgPad = false;
    const updateDarkBgFromSvPad = (clientX, clientY, liveOnly = true) => {
      const rect = darkBgSvPad.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const s = Math.max(0, Math.min(100, ((clientX - rect.left) / rect.width) * 100));
      const v = Math.max(0, Math.min(100, (1 - (clientY - rect.top) / rect.height) * 100));
      darkBgHsv = { h: darkBgHsv.h, s: Math.round(s), v: Math.round(v) };
      updateDarkBgFromHsv(hsvToHex(darkBgHsv.h, darkBgHsv.s, darkBgHsv.v), liveOnly);
    };

    darkBgSvPad.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (document.activeElement === darkBgHexCodeInput) darkBgHexCodeInput.blur();
      isDraggingDarkBgPad = true;
      try { darkBgSvPad.setPointerCapture(e.pointerId); } catch (_) {}
      updateDarkBgFromSvPad(e.clientX, e.clientY, true);
    });
    darkBgSvPad.addEventListener('pointermove', (e) => {
      if (!isDraggingDarkBgPad && (e.buttons & 1) !== 1) return;
      updateDarkBgFromSvPad(e.clientX, e.clientY, true);
    });
    const endDarkBgDrag = (e) => {
      if (!isDraggingDarkBgPad) return;
      isDraggingDarkBgPad = false;
      try {
        if (darkBgSvPad.hasPointerCapture(e.pointerId)) darkBgSvPad.releasePointerCapture(e.pointerId);
      } catch (_) {}
      renderLayouts();
      refreshLivePreview();
    };
    darkBgSvPad.addEventListener('pointerup', endDarkBgDrag);
    darkBgSvPad.addEventListener('pointercancel', endDarkBgDrag);
    darkBgHueSlider.addEventListener('input', () => {
      darkBgHsv = { ...darkBgHsv, h: Number(darkBgHueSlider.value) };
      updateDarkBgFromHsv(hsvToHex(darkBgHsv.h, darkBgHsv.s, darkBgHsv.v), true);
    });
    darkBgHueSlider.addEventListener('change', () => {
      renderLayouts();
      refreshLivePreview();
    });
    darkBgHexCodeInput.addEventListener('input', () => {
      const upper = darkBgHexCodeInput.value.toUpperCase();
      darkBgHexCodeInput.value = upper;
      if (/^#[0-9A-F]{6}$/.test(upper)) {
        const parsed = hexToHsv(upper);
        darkBgHsv = parsed.s === 0 ? { ...parsed, h: darkBgHsv.h } : parsed;
        updateDarkBgFromHsv(upper, false);
      }
    });
  }

  const swatchesWrap = document.getElementById('accentSwatches');
  ACCENT_PRESETS.forEach((p) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'swatch';
    b.dataset.hex = p.hex;
    b.style.backgroundColor = p.hex;
    b.setAttribute('aria-label', 'Select ' + p.name + ' accent');
    b.onclick = () => {
      config.appearance.accentColor = p.hex;
      applyThemeAndAccent(true);
      applyAppearancePreview();
      syncNewRuleColorBtn();
      renderGuards();
      renderRules();
      renderLayouts();
      renderPreviewSites();
      refreshLivePreview();
    };
    swatchesWrap.appendChild(b);
  });

  const colorPickerWrap = document.getElementById('colorPickerWrap');
  const colorPickerTrigger = document.getElementById('colorPickerTrigger');
  const colorPopover = document.getElementById('colorPopover');
  const svPad = document.getElementById('svPad');
  const hueSlider = document.getElementById('hueSlider');
  const hexCodeInput = document.getElementById('hexCodeInput');

  if (colorPopover && colorPickerTrigger) {
    colorPopover.classList.add('portal-pop');
    colorPopover.dataset.alignRight = '1';
    colorPopover._triggerEl = colorPickerTrigger;
    colorPopover.addEventListener('mousedown', (e) => e.stopPropagation());
    document.body.appendChild(colorPopover);
  }

  colorPickerTrigger.addEventListener('click', (e) => {
    e.stopPropagation();
    const wasOpen = colorPopover.classList.contains('open');
    closeAllColorPopovers();
    if (!wasOpen) {
      syncColorPickerUi(true);
      positionPopoverEl(colorPopover, colorPickerTrigger, true, false);
      colorPopover.classList.add('open');
      colorPickerTrigger.classList.add('open');
    }
  });

  const updateColorFromHsv = (nextHex, liveOnly = false) => {
    config.appearance.accentColor = nextHex;
    applyThemeAndAccent(false);
    applyAppearancePreview();
    syncNewRuleColorBtn();
    if (liveOnly) {
      scheduleLivePreview(110);
    } else {
      renderGuards();
      renderRules();
      renderLayouts();
      renderPreviewSites();
      refreshLivePreview();
    }
  };

  let isDraggingSvPad = false;
  const updateFromSvPad = (clientX, clientY, liveOnly = true) => {
    const rect = svPad.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const s = Math.max(0, Math.min(100, ((clientX - rect.left) / rect.width) * 100));
    const v = Math.max(0, Math.min(100, (1 - (clientY - rect.top) / rect.height) * 100));
    pickerHsv = { h: pickerHsv.h, s: Math.round(s), v: Math.round(v) };
    updateColorFromHsv(hsvToHex(pickerHsv.h, pickerHsv.s, pickerHsv.v), liveOnly);
  };

  svPad.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    if (document.activeElement === hexCodeInput) hexCodeInput.blur();
    isDraggingSvPad = true;
    try { svPad.setPointerCapture(e.pointerId); } catch (_) {}
    updateFromSvPad(e.clientX, e.clientY, true);
  });
  svPad.addEventListener('pointermove', (e) => {
    if (!isDraggingSvPad && (e.buttons & 1) !== 1) return;
    updateFromSvPad(e.clientX, e.clientY, true);
  });
  const endSvDrag = (e) => {
    if (!isDraggingSvPad) return;
    isDraggingSvPad = false;
    try {
      if (svPad.hasPointerCapture(e.pointerId)) svPad.releasePointerCapture(e.pointerId);
    } catch (_) {}
    renderGuards();
    renderRules();
    renderLayouts();
    renderPreviewSites();
    refreshLivePreview();
  };
  svPad.addEventListener('pointerup', endSvDrag);
  svPad.addEventListener('pointercancel', endSvDrag);
  hueSlider.addEventListener('input', () => {
    pickerHsv = { ...pickerHsv, h: Number(hueSlider.value) };
    updateColorFromHsv(hsvToHex(pickerHsv.h, pickerHsv.s, pickerHsv.v), true);
  });
  hueSlider.addEventListener('change', () => {
    renderGuards();
    renderRules();
    renderLayouts();
    renderPreviewSites();
    refreshLivePreview();
  });
  hexCodeInput.addEventListener('input', () => {
    const upper = hexCodeInput.value.toUpperCase();
    hexCodeInput.value = upper;
    if (/^#[0-9A-F]{6}$/.test(upper)) {
      const parsed = hexToHsv(upper);
      pickerHsv = parsed.s === 0 ? { ...parsed, h: pickerHsv.h } : parsed;
      updateColorFromHsv(upper, false);
    }
  });

  const accentOnlyCheck = document.getElementById('accentOnlyCheck');
  accentOnlyCheck.checked = Boolean(config.appearance.useAccentOnly);
  accentOnlyCheck.addEventListener('change', () => {
    config.appearance.useAccentOnly = accentOnlyCheck.checked;
    renderPreviewSites();
    refreshLivePreview();
    updateSaveBar();
  });

  document.querySelectorAll('.theme-opt').forEach((btn) => {
    btn.addEventListener('click', () => {
      config.appearance.theme = btn.dataset.theme;
      renderBgSwatches();
      applyThemeAndAccent(true);
      applyAppearancePreview();
      renderLayouts();
      refreshLivePreview();
    });
  });

  document.querySelectorAll('.glow-opt').forEach((btn) => {
    btn.addEventListener('click', () => {
      config.appearance.glowIntensity = btn.dataset.glow;
      applyThemeAndAccent(false);
      applyAppearancePreview();
      refreshLivePreview();
    });
  });

  const animateGlowCheck = document.getElementById('animateGlowCheck');
  animateGlowCheck.checked = config.appearance.animateGlow !== false;
  animateGlowCheck.addEventListener('change', () => {
    config.appearance.animateGlow = animateGlowCheck.checked;
    applyAppearancePreview();
    refreshLivePreview();
    updateSaveBar();
  });

  const lockClockCheck = document.getElementById('lockClockCheck');
  lockClockCheck.checked = Boolean(config.appearance.showLockClock);
  lockClockCheck.addEventListener('change', () => {
    config.appearance.showLockClock = lockClockCheck.checked;
    refreshLivePreview();
    updateSaveBar();
  });

  // Custom Background Pattern Dropdown + Opacity Slider
  const updateSliderFill = (el, value, min, max) => {
    if (!el) return;
    const pct = Math.max(0, Math.min(100, ((value - min) / (max - min)) * 100));
    el.style.background = 'linear-gradient(to right, var(--accent) 0%, var(--accent) ' + pct + '%, var(--surface-2) ' + pct + '%, var(--surface-2) 100%)';
  };

  const patternTipWrap = document.getElementById('patternTipWrap');
  const patternDropdownWrap = document.getElementById('patternDropdownWrap');
  const patternTrigger = document.getElementById('patternTrigger');
  const patternMenu = document.getElementById('patternMenu');
  const patternOpacityTipWrap = document.getElementById('patternOpacityTipWrap');
  const patternOpacitySlider = document.getElementById('patternOpacitySlider');
  const patternOpacityInput = document.getElementById('patternOpacityInput');
  const patternOpacityCard = document.getElementById('patternOpacityCard');

  function syncPatternUi() {
    const activeId = (config.appearance && config.appearance.bgPattern) || 'dots';
    const activePat = PATTERN_OPTIONS.find((p) => p.id === activeId) || PATTERN_OPTIONS[0];
    document.getElementById('patActiveLabel').textContent = activePat.label;
    const sw = document.getElementById('patActiveSwatch');
    sw.setAttribute('style', 'width:20px;height:20px;' + activePat.css);

    const isNone = activeId === 'none';
    const opVal = Math.max(0, Math.min(100, Math.round(config.appearance.bgPatternOpacity ?? 40)));
    patternOpacitySlider.value = String(opVal);
    patternOpacitySlider.disabled = isNone;
    patternOpacityInput.value = String(opVal);
    patternOpacityInput.disabled = isNone;
    patternOpacityCard.style.opacity = isNone ? '0.45' : '1';
    if (patternOpacityTipWrap) patternOpacityTipWrap.dataset.tipDisabled = isNone ? 'true' : 'false';
    updateSliderFill(patternOpacitySlider, opVal, 0, 100);

    patternMenu.innerHTML = '';
    PATTERN_OPTIONS.forEach((pat) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pat-opt' + (pat.id === activeId ? ' selected' : '');
      btn.setAttribute('role', 'option');
      btn.setAttribute('aria-selected', String(pat.id === activeId));

      const left = document.createElement('span');
      left.style.display = 'inline-flex';
      left.style.alignItems = 'center';
      left.style.gap = '10px';
      left.style.minWidth = '0';

      const thumb = document.createElement('span');
      thumb.className = 'pat-swatch';
      if (pat.css) thumb.setAttribute('style', pat.css);

      const lbl = document.createElement('span');
      lbl.textContent = pat.label;
      left.appendChild(thumb);
      left.appendChild(lbl);
      btn.appendChild(left);

      if (pat.id === activeId) {
        const chkWrap = document.createElement('span');
        chkWrap.style.color = 'var(--accent)';
        chkWrap.style.display = 'inline-flex';
        chkWrap.innerHTML = CHECK_SVG;
        btn.appendChild(chkWrap);
      }

      btn.onclick = () => {
        config.appearance.bgPattern = pat.id;
        patternMenu.classList.remove('open');
        patternTrigger.setAttribute('aria-expanded', 'false');
        if (patternTipWrap) patternTipWrap.dataset.tipDisabled = 'false';
        document.getElementById('patChevron').style.transform = 'rotate(0deg)';
        syncPatternUi();
        applyAppearancePreview();
        refreshLivePreview();
        updateSaveBar();
      };
      patternMenu.appendChild(btn);
    });
  }

  patternTrigger.addEventListener('click', (e) => {
    e.stopPropagation();
    const isOpen = patternMenu.classList.toggle('open');
    patternTrigger.setAttribute('aria-expanded', String(isOpen));
    if (patternTipWrap) patternTipWrap.dataset.tipDisabled = isOpen ? 'true' : 'false';
    document.getElementById('patChevron').style.transform = isOpen ? 'rotate(180deg)' : 'rotate(0deg)';
  });

  patternOpacitySlider.addEventListener('input', () => {
    const val = Number(patternOpacitySlider.value);
    config.appearance.bgPatternOpacity = val;
    patternOpacityInput.value = String(val);
    updateSliderFill(patternOpacitySlider, val, 0, 100);
    applyAppearancePreview();
    updateSaveBar();
    scheduleLivePreview(80);
  });

  patternOpacityInput.addEventListener('input', () => {
    const parsed = parseInt(patternOpacityInput.value, 10);
    if (!Number.isNaN(parsed) && parsed >= 0 && parsed <= 100) {
      config.appearance.bgPatternOpacity = parsed;
      patternOpacitySlider.value = String(parsed);
      updateSliderFill(patternOpacitySlider, parsed, 0, 100);
      applyAppearancePreview();
      updateSaveBar();
      scheduleLivePreview(80);
    }
  });

  const commitOpacityInput = () => {
    const parsed = parseInt(patternOpacityInput.value, 10);
    const clamped = Number.isNaN(parsed) ? (config.appearance.bgPatternOpacity ?? 40) : Math.max(0, Math.min(100, parsed));
    config.appearance.bgPatternOpacity = clamped;
    patternOpacityInput.value = String(clamped);
    patternOpacitySlider.value = String(clamped);
    updateSliderFill(patternOpacitySlider, clamped, 0, 100);
    applyAppearancePreview();
    updateSaveBar();
    scheduleLivePreview(20);
  };
  patternOpacityInput.addEventListener('blur', commitOpacityInput);
  patternOpacityInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      commitOpacityInput();
      patternOpacityInput.blur();
    }
  });

  // Lock Screen Scale Slider + Manual Input (50% - 250%)
  const scaleSlider = document.getElementById('scaleSlider');
  const scaleInput = document.getElementById('scaleInput');
  const syncScaleUi = () => {
    const scalePct = Math.max(50, Math.min(250, Math.round((config.appearance.lockScale ?? 1) * 100)));
    scaleSlider.value = String(scalePct);
    scaleInput.value = String(scalePct);
    updateSliderFill(scaleSlider, scalePct, 50, 250);
  };
  syncScaleUi();

  scaleSlider.addEventListener('input', () => {
    const pct = Number(scaleSlider.value);
    config.appearance.lockScale = pct / 100;
    scaleInput.value = String(pct);
    updateSliderFill(scaleSlider, pct, 50, 250);
    updateSaveBar();
    scheduleLivePreview(80);
  });

  scaleInput.addEventListener('input', () => {
    const parsed = parseInt(scaleInput.value, 10);
    if (!Number.isNaN(parsed) && parsed >= 50 && parsed <= 250) {
      config.appearance.lockScale = parsed / 100;
      scaleSlider.value = String(parsed);
      updateSliderFill(scaleSlider, parsed, 50, 250);
      updateSaveBar();
      scheduleLivePreview(80);
    }
  });

  const commitScaleInput = () => {
    const parsed = parseInt(scaleInput.value, 10);
    const clamped = Number.isNaN(parsed)
      ? Math.round((config.appearance.lockScale ?? 1) * 100)
      : Math.max(50, Math.min(250, parsed));
    config.appearance.lockScale = clamped / 100;
    scaleInput.value = String(clamped);
    scaleSlider.value = String(clamped);
    updateSliderFill(scaleSlider, clamped, 50, 250);
    updateSaveBar();
    scheduleLivePreview(20);
  };
  scaleInput.addEventListener('blur', commitScaleInput);
  scaleInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      commitScaleInput();
      scaleInput.blur();
    }
  });

  // Global dismiss for popovers (Color Pickers, Pattern Dropdown, and Save Changes menu)
  document.addEventListener('mousedown', (e) => {
    document.querySelectorAll('.color-popover.open').forEach((pop) => {
      const trig = pop._triggerEl || (pop.parentElement && pop.parentElement.querySelector('.site-color-pill, .inline-color-btn, #colorPickerTrigger, #darkBgPickerTrigger'));
      if (!pop.contains(e.target) && (!trig || !trig.contains(e.target))) {
        closeColorPopover(pop);
      }
    });
    if (patternMenu.classList.contains('open') && !patternDropdownWrap.contains(e.target)) {
      patternMenu.classList.remove('open');
      patternTrigger.setAttribute('aria-expanded', 'false');
      if (patternTipWrap) patternTipWrap.dataset.tipDisabled = 'false';
      document.getElementById('patChevron').style.transform = 'rotate(0deg)';
    }
    if (saveChangesMenu && saveChangesMenu.classList.contains('open') && saveDockWrap && !saveDockWrap.contains(e.target)) {
      closeSaveMenu();
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeAllColorPopovers();
      patternMenu.classList.remove('open');
      patternTrigger.setAttribute('aria-expanded', 'false');
      if (patternTipWrap) patternTipWrap.dataset.tipDisabled = 'false';
      document.getElementById('patChevron').style.transform = 'rotate(0deg)';
      closeSaveMenu();
    }
  });

  function buildWireframeHtml(id, accent) {
    const btn = (w = '100%') => '<div style="height:6px;width:' + w + ';border-radius:999px;background:' + accent + ';opacity:0.9;flex-shrink:0;"></div>';
    const inp = (extra = '') => '<div style="height:6px;border-radius:999px;background:rgba(147,151,161,0.26);border:1px solid var(--border);' + extra + '"></div>';
    const dom = (w, light = false) => '<div style="height:5px;width:' + w + ';border-radius:999px;background:' + (light ? 'rgba(255,255,255,0.88)' : 'var(--text)') + ';opacity:' + (light ? '1' : '0.58') + ';flex-shrink:0;"></div>';

    if (id === 'glass-card') {
      return '<div style="width:100%;height:100%;display:flex;align-items:center;justify-content:center;padding:8px;">' +
        '<div style="width:46%;border-radius:6px;border:1px solid var(--border);background:var(--surface);padding:8px;display:flex;flex-direction:column;align-items:center;gap:8px;box-shadow:0 1px 3px rgba(0,0,0,0.12);">' +
        dom('58%') +
        '<div style="width:100%;display:flex;flex-direction:column;gap:5px;">' + inp('width:100%;') + btn() + '</div>' +
        '</div></div>';
    }
    if (id === 'editorial-split') {
      return '<div style="width:100%;height:100%;display:flex;align-items:center;justify-content:center;padding:8px;">' +
        '<div style="width:74%;height:62%;border-radius:6px;border:1px solid var(--border);background:var(--surface);padding:4px;display:flex;align-items:stretch;gap:6px;box-shadow:0 1px 3px rgba(0,0,0,0.12);">' +
        '<div style="width:44%;border-radius:4px;background:linear-gradient(145deg,' + accent + 'cc,' + accent + '77);padding:6px;display:flex;align-items:flex-end;">' +
        dom('72%', true) + '</div>' +
        '<div style="flex:1;display:flex;flex-direction:column;justify-content:center;gap:5px;padding:0 4px;">' +
        inp('width:100%;') + btn() + '</div></div></div>';
    }
    if (id === 'minimal-spotlight') {
      return '<div style="width:100%;height:100%;display:flex;align-items:center;justify-content:center;padding:8px;">' +
        '<div style="width:46%;display:flex;flex-direction:column;align-items:center;gap:6px;">' +
        dom('58%') +
        '<div style="height:6px;width:100%;border-radius:999px;background:var(--surface);border:1px solid var(--border);margin-top:2px;"></div>' +
        btn() + '</div></div>';
    }
    if (id === 'compact-bar') {
      return '<div style="width:100%;height:100%;display:flex;flex-direction:column;align-items:center;justify-content:space-between;padding:10px 12px;">' +
        '<div style="margin:auto 0;">' + dom('46px') + '</div>' +
        '<div style="width:78%;border-radius:999px;border:1px solid var(--border);background:var(--surface);padding:4px;display:flex;align-items:center;gap:5px;">' +
        inp('flex:1;min-width:0;') + btn('28%') + '</div></div>';
    }
    if (id === 'side-sheet') {
      return '<div style="width:100%;height:100%;display:flex;align-items:stretch;">' +
        '<div style="flex:1;display:flex;align-items:center;padding:0 12px;">' + dom('64%') + '</div>' +
        '<div style="width:42%;background:var(--surface);border-left:1px solid var(--border);padding:8px;display:flex;flex-direction:column;justify-content:center;gap:5px;">' +
        inp('width:100%;') + btn() + '</div></div>';
    }
    if (id === 'corner-dock') {
      return '<div style="width:100%;height:100%;display:flex;flex-direction:column;justify-content:space-between;padding:10px;">' +
        dom('32%') +
        '<div style="align-self:flex-end;width:46%;border-radius:6px;border:1px solid var(--border);background:var(--surface);padding:7px;display:flex;flex-direction:column;gap:5px;box-shadow:0 1px 3px rgba(0,0,0,0.12);">' +
        inp('width:100%;') + btn() + '</div></div>';
    }
    if (id === 'top-ribbon') {
      return '<div style="width:100%;height:100%;padding:10px;display:flex;align-items:flex-start;justify-content:center;">' +
        '<div style="width:92%;border-radius:999px;border:1px solid var(--border);background:var(--surface);padding:4px 8px;display:flex;align-items:center;justify-content:space-between;gap:8px;">' +
        dom('28%') +
        '<div style="display:flex;gap:4px;align-items:center;width:46%;">' + inp('flex:1;min-width:0;') + btn('38%') + '</div></div></div>';
    }
    return '<div style="width:100%;height:100%;display:flex;align-items:center;justify-content:center;padding:8px;">' +
      '<div style="width:46%;border-radius:6px;border:1px solid var(--border);background:var(--surface);overflow:hidden;padding:4px;display:flex;flex-direction:column;gap:6px;box-shadow:0 1px 3px rgba(0,0,0,0.12);">' +
      '<div style="height:22px;border-radius:4px;background:linear-gradient(135deg,' + accent + 'cc,' + accent + '77);display:flex;align-items:center;justify-content:center;padding:0 6px;">' +
      dom('58%', true) + '</div>' +
      '<div style="display:flex;flex-direction:column;gap:5px;padding:0 4px 4px;">' + inp('width:100%;') + btn() + '</div></div></div>';
  }

  const layoutGrid = document.getElementById('layoutGrid');
  function renderLayouts() {
    layoutGrid.innerHTML = '';
    const activeLayout = config.appearance.lockLayout || 'compact-bar';
    const accent = (config.appearance && config.appearance.accentColor) || '#E07A4B';
    LAYOUT_OPTIONS.forEach((opt) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'layout-card' + (opt.id === activeLayout ? ' active' : '');
      const wire = document.createElement('div');
      wire.className = 'wire-frame';
      if (opt.id !== 'inset-banner') {
        wire.style.background = 'radial-gradient(circle at 75% 20%, ' + accent + '44 0%, transparent 62%), radial-gradient(circle at 20% 85%, ' + accent + '2a 0%, transparent 55%), var(--bg)';
      }
      wire.innerHTML = buildWireframeHtml(opt.id, accent);
      const lbl = document.createElement('span');
      lbl.textContent = opt.label;
      b.appendChild(wire);
      b.appendChild(lbl);
      b.onclick = () => {
        config.appearance.lockLayout = opt.id;
        renderLayouts();
        refreshLivePreview();
        updateSaveBar();
      };
      layoutGrid.appendChild(b);
    });
  }

  const previewSitesWrap = document.getElementById('previewSites');
  function renderPreviewSites() {
    previewSitesWrap.innerHTML = '';
    const accent = ((config.appearance && config.appearance.accentColor) || '#E07A4B').toUpperCase();
    const useAccentOnly = Boolean(config.appearance && config.appearance.useAccentOnly);
    const activeCols = useAccentOnly ? [accent, accent] : LatchCrypto.deriveSiteColors(previewSite);
    document.getElementById('previewHexNote').textContent = activeCols[0].toUpperCase();

    SAMPLE_SITES.forEach((site) => {
      const [c1, c2] = useAccentOnly ? [accent, accent] : LatchCrypto.deriveSiteColors(site);
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'site-chip' + (previewSite === site ? ' active' : '');

      const dot = document.createElement('span');
      dot.style.width = '8px';
      dot.style.height = '8px';
      dot.style.borderRadius = '999px';
      dot.style.flexShrink = '0';
      dot.style.background = 'linear-gradient(135deg, ' + c1 + ', ' + c2 + ')';

      const lbl = document.createElement('span');
      lbl.textContent = site;

      b.appendChild(dot);
      b.appendChild(lbl);
      b.onclick = () => {
        previewSite = site;
        renderPreviewSites();
        refreshLivePreview();
      };
      previewSitesWrap.appendChild(b);
    });
  }

  const mergeExternalLatchConfig = (latest) => {
    if (!latest || typeof latest !== 'object') return false;
    if (JSON.stringify(latest) === JSON.stringify(savedConfig)) return false;

    if (!isDirty()) {
      savedConfig = JSON.parse(JSON.stringify(latest));
      config = JSON.parse(JSON.stringify(latest));
    } else {
      if (JSON.stringify(config.auth) === JSON.stringify(savedConfig.auth)) {
        config.auth = JSON.parse(JSON.stringify(latest.auth));
      }
      if (
        config.settings &&
        savedConfig.settings &&
        latest.settings &&
        config.settings.stealthCloakGlobal === savedConfig.settings.stealthCloakGlobal &&
        config.settings.stealthHideDomain === savedConfig.settings.stealthHideDomain
      ) {
        config.settings.stealthCloakGlobal = Boolean(latest.settings.stealthCloakGlobal);
        config.settings.stealthHideDomain = Boolean(latest.settings.stealthHideDomain);
      }
      if (Array.isArray(latest.rules) && Array.isArray(config.rules) && Array.isArray(savedConfig.rules)) {
        const savedById = new Map(savedConfig.rules.map((r) => [r.id, r]));
        const latestById = new Map(latest.rules.map((r) => [r.id, r]));
        config.rules.forEach((cr) => {
          const sr = savedById.get(cr.id);
          const lr = latestById.get(cr.id);
          if (!sr || !lr) return;
          if (cr.stealthMode === sr.stealthMode && Boolean(cr.stealthCloak) === Boolean(sr.stealthCloak)) {
            cr.stealthMode = lr.stealthMode;
            cr.stealthCloak = lr.stealthCloak;
          }
          if (cr.pinHash === sr.pinHash && cr.pinSalt === sr.pinSalt) {
            cr.pinHash = lr.pinHash;
            cr.pinSalt = lr.pinSalt;
          }
        });
        const configIds = new Set(config.rules.map((r) => r.id));
        const savedIds = new Set(savedConfig.rules.map((r) => r.id));
        latest.rules.forEach((lr) => {
          if (!configIds.has(lr.id) && !savedIds.has(lr.id)) {
            config.rules.unshift(JSON.parse(JSON.stringify(lr)));
          }
        });
      }
      savedConfig = JSON.parse(JSON.stringify(latest));
    }

    syncSecurityControls();
    syncAddRuleDefaultsUi();
    syncNewRuleColorBtn();
    renderGuards();
    renderRules();
    syncSecurityUi();
    updateSaveBar();
    return true;
  };

  chrome.storage.onChanged.addListener((changes, namespace) => {
    if (namespace === 'local' && changes.latchConfig && changes.latchConfig.newValue) {
      LatchCrypto.loadState().then((latest) => {
        mergeExternalLatchConfig(latest);
      }).catch(() => {});
    }
  });

  saveChangesBtn.addEventListener('click', async () => {
    if (!isDirty()) return;
    closeSaveMenu();
    const latestRemote = await LatchCrypto.loadState();
    mergeExternalLatchConfig(latestRemote);
    const turnedOnLockSettings =
      Boolean(config.settings && config.settings.lockSettingsWithMaster) &&
      !(savedConfig.settings && savedConfig.settings.lockSettingsWithMaster);
    savedConfig = JSON.parse(JSON.stringify(config));
    await LatchCrypto.saveState(config);
    if (turnedOnLockSettings) {
      await chrome.runtime.sendMessage({ type: 'GRANT_UNLOCK', grantKey: 'settings-console' }).catch(() => {});
    }
    applyAppearancePreview();
    applyThemeAndAccent(true);
    clearStagedFeedback();
    syncSecurityUi();
    renderGuards();
    renderRules();
    isShowingSaved = true;
    if (justSavedTimer) clearTimeout(justSavedTimer);
    updateSaveBar();
    justSavedTimer = setTimeout(() => {
      isShowingSaved = false;
      updateSaveBar();
    }, 1200);
  });

  discardChangesBtn.addEventListener('click', () => {
    closeSaveMenu();
    config = JSON.parse(JSON.stringify(savedConfig));
    expandedRuleId = null;
    editingPinId = null;
    expandedGuardId = null;
    editingGuardPinId = null;
    newRuleColorMode = 'auto';
    newRuleCustomColor = null;
    document.getElementById('ruleFormErr').textContent = '';
    const newPinHintEl = document.getElementById('newPinHint');
    if (newPinHintEl) newPinHintEl.style.display = 'none';
    const masterStatusEl = document.getElementById('masterStatus');
    if (masterStatusEl) {
      masterStatusEl.className = 'status-text';
      masterStatusEl.textContent = '';
      masterStatusEl.style.color = '';
    }
    const sqStatusEl = document.getElementById('sqStatus');
    if (sqStatusEl) {
      sqStatusEl.className = 'status-text';
      sqStatusEl.textContent = '';
      sqStatusEl.style.color = '';
    }
    clearStagedFeedback();
    sq1Select.value = (config.auth.securityQuestions && config.auth.securityQuestions[0]?.question) || QUESTION_PRESETS[0];
    sq2Select.value = (config.auth.securityQuestions && config.auth.securityQuestions[1]?.question) || QUESTION_PRESETS[1];
    syncSecurityControls();
    syncAddRuleDefaultsUi();
    accentOnlyCheck.checked = Boolean(config.appearance.useAccentOnly);
    animateGlowCheck.checked = config.appearance.animateGlow !== false;
    lockClockCheck.checked = Boolean(config.appearance.showLockClock);
    syncScaleUi();
    renderBgSwatches();
    applyAppearancePreview();
    applyThemeAndAccent(true);
    syncNewRuleColorBtn();
    renderGuards();
    renderRules();
    syncSecurityUi();
    syncPatternUi();
    renderLayouts();
    renderPreviewSites();
    refreshLivePreview();
    updateSaveBar();
  });

  let lastTouch = 0;
  const touchActivity = () => {
    const now = Date.now();
    if (now - lastTouch < 5000) return;
    lastTouch = now;
    chrome.runtime.sendMessage({ type: 'TOUCH_SETTINGS_GRANT' }).catch(() => {});
  };
  document.addEventListener('pointerdown', touchActivity, { passive: true });
  document.addEventListener('pointermove', touchActivity, { passive: true });
  document.addEventListener('keydown', touchActivity, { passive: true });
  window.addEventListener('scroll', touchActivity, { passive: true });
  window.addEventListener('wheel', touchActivity, { passive: true });

  renderBgSwatches();
  applyAppearancePreview();
  applyThemeAndAccent(true);
  syncAddRuleDefaultsUi();
  syncNewRuleColorBtn();
  syncClearPatternBtn();
  renderGuards();
  renderRules();
  syncSecurityUi();
  syncPatternUi();
  renderLayouts();
  renderPreviewSites();
  refreshLivePreview();
  updateSaveBar();

  const launchParams = new URLSearchParams(window.location.search);
  const reqSection = launchParams.get('section');
  if (reqSection && ['rules', 'security', 'theme', 'how-it-works'].includes(reqSection)) {
    const targetDockBtn = document.querySelector('.dock-btn[data-sec="' + reqSection + '"]');
    if (targetDockBtn) targetDockBtn.click();
  }
  if (launchParams.get('focus') === 'master') {
    setTimeout(() => {
      const masterInp = document.getElementById('newMasterPass');
      if (masterInp) masterInp.focus();
    }, 80);
  }
  requestAnimationFrame(positionDockPill);

  const optionsUpdateModal = document.getElementById('optionsUpdateNoticeModal');
  const optionsUpdateTitle = document.getElementById('optionsUpdateNoticeTitle');
  const optionsUpdateSub = document.getElementById('optionsUpdateNoticeSub');
  const optionsUpdateList = document.getElementById('optionsUpdateNoticeList');
  const optionsUpdateClose = document.getElementById('optionsUpdateNoticeClose');
  const optionsUpdateAck = document.getElementById('optionsUpdateNoticeAck');

  const dismissOptionsUpdateNotice = async () => {
    if (optionsUpdateModal) optionsUpdateModal.classList.remove('open');
    await chrome.storage.local.remove('latchPendingUpdateNotice').catch(() => {});
    chrome.action.setBadgeText({ text: '' }).catch(() => {});
  };

  try {
    const noticeRes = await chrome.storage.local.get(['latchPendingUpdateNotice']);
    const notice = noticeRes && noticeRes.latchPendingUpdateNotice;
    if (notice && notice.version && optionsUpdateModal && !document.body.classList.contains('needs-setup')) {
      const notes = Array.isArray(notice.notes) && notice.notes.length
        ? notice.notes
        : (Array.isArray(LatchCrypto.RELEASE_NOTES) ? LatchCrypto.RELEASE_NOTES : []);
      if (optionsUpdateTitle) {
        optionsUpdateTitle.textContent = 'Latch updated to v' + notice.version;
      }
      if (optionsUpdateSub) {
        optionsUpdateSub.textContent = notice.previousVersion
          ? 'Updated from v' + notice.previousVersion + ' · Your passwords, rules & theme are preserved'
          : 'Changes since the previous build';
      }
      if (optionsUpdateList) {
        optionsUpdateList.innerHTML = '';
        notes.forEach((item) => {
          const li = document.createElement('li');
          const dot = document.createElement('span');
          dot.className = 'update-modal-dot';
          const txt = document.createElement('span');
          txt.textContent = String(item);
          li.appendChild(dot);
          li.appendChild(txt);
          optionsUpdateList.appendChild(li);
        });
      }
      optionsUpdateModal.classList.add('open');
    }
  } catch {}

  if (optionsUpdateClose) optionsUpdateClose.addEventListener('click', dismissOptionsUpdateNotice);
  if (optionsUpdateAck) optionsUpdateAck.addEventListener('click', dismissOptionsUpdateNotice);
  if (optionsUpdateModal) {
    optionsUpdateModal.addEventListener('click', (e) => {
      if (e.target === optionsUpdateModal) dismissOptionsUpdateNotice();
    });
  }
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && optionsUpdateModal && optionsUpdateModal.classList.contains('open')) {
      dismissOptionsUpdateNotice();
    }
  });
  chrome.storage.onChanged.addListener((changes, ns) => {
    if (ns === 'local' && changes.latchPendingUpdateNotice && !changes.latchPendingUpdateNotice.newValue) {
      if (optionsUpdateModal) optionsUpdateModal.classList.remove('open');
    }
  });
})();
`;

  return [
    {
      path: 'manifest.json',
      description: 'Manifest V3 configuration',
      content: manifestJson,
    },
    {
      path: 'crypto.js',
      description: 'Web Crypto hashing, site palettes & unified idle resolution',
      content: cryptoJs,
    },
    {
      path: 'background.js',
      description: 'Service worker locks, tab activity suspension, internal page guards & inactivity timers',
      content: backgroundJs,
    },
    {
      path: 'activity.js',
      description: 'Lightweight content script tracking page interaction & active media playback',
      content: activityJs,
    },
    {
      path: 'styles.css',
      description: 'Matte charcoal / light palette, ambient animations, patterns & split capsules',
      content: stylesCss,
    },
    {
      path: 'lock.html',
      description: 'Multi-layout site-colored noisy gradient lock screen',
      content: lockHtml,
    },
    {
      path: 'lock.js',
      description: 'Lock screen layout rendering, verification & unlock handler',
      content: lockJs,
    },
    {
      path: 'popup.html',
      description: 'Centered toolbar popup',
      content: popupHtml,
    },
    {
      path: 'popup.js',
      description: 'Toolbar quick-lock actions',
      content: popupJs,
    },
    {
      path: 'options.html',
      description: 'Standalone extension settings',
      content: optionsHtml,
    },
    {
      path: 'options.js',
      description: 'Rules & security controls',
      content: optionsJs,
    },
  ];
}

export async function generateExtensionZipBlob(
  state: LatchState,
  manifestVersion = '1.1.0',
  releaseNotes: string[] = DEFAULT_RELEASE_NOTES
): Promise<Blob> {
  const textFiles = buildExtensionTextFiles(state, manifestVersion, releaseNotes);
  const prefersDark =
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
      : state.appearance.theme === 'dark';
  const actionAccent = state.appearance.accentColor || '#E07A4B';
  const actionLockColor = getContrastText(actionAccent);
  const [icon16, icon32, icon48, icon128, action16, action32, action48] = await Promise.all([
    createExtensionIconPng(16, prefersDark),
    createExtensionIconPng(32, prefersDark),
    createExtensionIconPng(48, prefersDark),
    createExtensionIconPng(128, prefersDark),
    createPopupActionIconPng(16, actionAccent, actionLockColor),
    createPopupActionIconPng(32, actionAccent, actionLockColor),
    createPopupActionIconPng(48, actionAccent, actionLockColor),
  ]);

  const entries: ZipFileEntry[] = [
    ...textFiles.map((f) => ({ path: f.path, data: f.content })),
    { path: 'icons/icon16.png', data: icon16 },
    { path: 'icons/icon32.png', data: icon32 },
    { path: 'icons/icon48.png', data: icon48 },
    { path: 'icons/icon128.png', data: icon128 },
    { path: 'icons/action16.png', data: action16 },
    { path: 'icons/action32.png', data: action32 },
    { path: 'icons/action48.png', data: action48 },
  ];

  return createZipBlob(entries);
}
