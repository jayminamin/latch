import React, { useState } from 'react';
import { EyeOff, KeyRound, Layers, Lock, PauseCircle, ShieldCheck } from 'lucide-react';

type LayerId = 'triggers' | 'engine' | 'crypto' | 'surface';

const LAYERS: {
  id: LayerId;
  index: string;
  title: string;
  subtitle: string;
  files: string;
  detail: string;
  points: string[];
  icon: typeof Layers;
}[] = [
  {
    id: 'triggers',
    index: '01',
    title: 'Tab, Profile & Activity Listeners',
    subtitle: 'Browser events + lightweight page heartbeat',
    files: 'activity.js · background.js',
    detail:
      'Monitors tab creation, URL navigation, window focus, browser startup, OS sleep/screen-lock state (chrome.idle), and real user activity (scroll, pointer, keyboard, or active media playback).',
    points: [
      'Detects matching domain, wildcard (*.domain.com), or URL path rules',
      'Honors Always Open exceptions (e.g. music.youtube.com or /messages)',
      'Tracks active video/audio so media never locks mid-playback',
    ],
    icon: Layers,
  },
  {
    id: 'engine',
    index: '02',
    title: 'Suspension & Access Guard Engine',
    subtitle: 'Immediate media pause & multi-window control',
    files: 'background.js · chrome.scripting',
    detail:
      'Before redirecting a tab to the lock screen, Latch executes a frame-wide suspension script and checks whether Profile Lock, Settings Lock, or the Extensions page Admin Guard is triggered.',
    points: [
      'Halts page load via window.stop() and cancels speechSynthesis',
      'Pauses HTML5 video/audio, stops MediaStream tracks, and mutes the tab',
      'Minimizes all main browser windows behind a standalone Profile Lock window',
    ],
    icon: PauseCircle,
  },
  {
    id: 'crypto',
    index: '03',
    title: 'Local Web Crypto & Grant Store',
    subtitle: 'Zero-network SHA-256 verification',
    files: 'crypto.js · chrome.storage.local & session',
    detail:
      'Every credential and recovery answer is salted with 96-bit random bytes and hashed with SHA-256 inside the browser. Temporary unlock grants live strictly in chrome.storage.session.',
    points: [
      'Constant-time hash comparison prevents timing leaks',
      'Per-rule Custom Passwords (4+ chars) with Master Password fallback',
      'Two locally hashed Recovery Questions reset passwords 100% offline',
    ],
    icon: KeyRound,
  },
  {
    id: 'surface',
    index: '04',
    title: 'Liquid Glass Lock Gate & Stealth Cloaking',
    subtitle: 'Dynamic site-color backdrop + tab masking',
    files: 'lock.html · lock.js · popup.html',
    detail:
      'Paints an ambient gradient matched to the locked site’s favicon or your theme accent, applies your chosen layout and texture, and optionally masks tab titles and domains.',
    points: [
      '8 lock screen layouts, 9 geometric/grain patterns, 50%–250% UI scale',
      'Stealth mode renames tab title to "Locked Tab" and hides the URL',
      'One-click "Unlock for 15 min" grants an exact, non-extending pass',
    ],
    icon: EyeOff,
  },
];

export const LatchArchitectureDiagram: React.FC = () => {
  const [activeLayer, setActiveLayer] = useState<LayerId>('triggers');
  const current = LAYERS.find((l) => l.id === activeLayer) || LAYERS[0];

  return (
    <div className="rounded-2xl border border-[var(--latch-border)] bg-[var(--latch-surface)]/92 backdrop-blur-xl overflow-hidden">
      <div className="px-6 py-5 border-b border-[var(--latch-border)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="font-display font-semibold text-base">
            Inside Latch: 4-Stage Local Protection Pipeline
          </h3>
          <p className="text-xs text-[var(--latch-muted)] mt-0.5">
            Select any stage below to inspect how extension APIs, tab suspension, and local hashing work together.
          </p>
        </div>
        <span className="text-xs text-[var(--latch-muted)] tabular-nums whitespace-nowrap">
          0 external servers · Manifest V3
        </span>
      </div>

      {/* Interactive SVG Flow Diagram */}
      <div className="p-6 border-b border-[var(--latch-border)] bg-[var(--latch-bg)]/55">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3 relative">
          {LAYERS.map((layer, idx) => {
            const Icon = layer.icon;
            const selected = layer.id === activeLayer;
            return (
              <button
                key={layer.id}
                type="button"
                onClick={() => setActiveLayer(layer.id)}
                className={`group relative text-left rounded-xl border p-4 transition-all duration-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--latch-accent)] ${
                  selected
                    ? 'bg-[var(--latch-surface)] border-[var(--latch-accent)] shadow-sm'
                    : 'bg-[var(--latch-surface)]/55 border-[var(--latch-border)] hover:bg-[var(--latch-surface)]'
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-3">
                  <span
                    className="text-xs font-semibold tabular-nums"
                    style={{ color: selected ? 'var(--latch-accent)' : 'var(--latch-muted)' }}
                  >
                    {layer.index}
                  </span>
                  <div
                    className="w-8 h-8 rounded-lg flex items-center justify-center transition-colors"
                    style={{
                      backgroundColor: selected
                        ? 'color-mix(in srgb, var(--latch-accent) 16%, transparent)'
                        : 'var(--latch-surface-2)',
                      color: selected ? 'var(--latch-accent)' : 'var(--latch-muted)',
                    }}
                  >
                    <Icon className="w-4 h-4" />
                  </div>
                </div>
                <div className="font-display font-semibold text-sm leading-snug text-[var(--latch-text)]">
                  {layer.title}
                </div>
                <div className="text-xs text-[var(--latch-muted)] mt-1 leading-relaxed">
                  {layer.subtitle}
                </div>
                {idx < LAYERS.length - 1 && (
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 24 24"
                    className="hidden md:block absolute -right-3 top-1/2 -translate-y-1/2 w-5 h-5 z-10 text-[var(--latch-muted)]/60"
                    fill="none"
                  >
                    <circle cx="12" cy="12" r="10" fill="var(--latch-surface)" stroke="var(--latch-border)" strokeWidth="1.2" />
                    <path d="M10 8l4 4-4 4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Selected Stage Deep-Dive */}
      <div className="p-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 space-y-3">
          <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--latch-muted)]">
            <span className="font-semibold tabular-nums" style={{ color: 'var(--latch-accent)' }}>
              Stage {current.index}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono text-[11px] text-[var(--latch-text)]">{current.files}</span>
          </div>
          <h4 className="font-display font-semibold text-lg text-[var(--latch-text)]">
            {current.title}
          </h4>
          <p className="text-sm leading-relaxed text-[var(--latch-muted)]">
            {current.detail}
          </p>
        </div>

        <div className="lg:col-span-5 rounded-xl bg-[var(--latch-surface-2)]/65 p-4 space-y-2.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-[var(--latch-text)]">
            {current.id === 'crypto' ? (
              <ShieldCheck className="w-4 h-4 shrink-0" style={{ color: 'var(--latch-accent)' }} />
            ) : (
              <Lock className="w-4 h-4 shrink-0" style={{ color: 'var(--latch-accent)' }} />
            )}
            <span>Key Mechanics</span>
          </div>
          <ul className="space-y-2">
            {current.points.map((pt) => (
              <li key={pt} className="flex items-start gap-2.5 text-xs leading-relaxed text-[var(--latch-muted)]">
                <span
                  aria-hidden="true"
                  className="mt-1.5 w-1.5 h-1.5 rounded-full shrink-0"
                  style={{ backgroundColor: 'var(--latch-accent)' }}
                />
                <span>{pt}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
};
