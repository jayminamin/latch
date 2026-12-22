import React, { useMemo, useState } from 'react';
import { Check, Download, FileCode2, RotateCcw, X } from 'lucide-react';
import { DEFAULT_LATCH_STATE } from '../data/presets';
import {
  buildExtensionTextFiles,
  DEFAULT_RELEASE_NOTES,
  generateExtensionZipBlob,
} from '../extension/bundleGenerator';
import { getContrastText } from '../utils/crypto';
import { LatchLogo, LatchToolbarIcon } from './LatchLogo';

const VERSION_STORAGE_KEY = 'latch_export_manifest_version';
const RELEASE_NOTES_STORAGE_KEY = 'latch_export_release_notes';
const DEFAULT_MANIFEST_VERSION = '1.1.0';

interface ExportPanelProps {
  accentColor?: string;
}

export const ExportPanel: React.FC<ExportPanelProps> = ({
  accentColor = DEFAULT_LATCH_STATE.appearance.accentColor,
}) => {
  const [manifestVersion, setManifestVersion] = useState<string>(() => {
    try {
      const saved = localStorage.getItem(VERSION_STORAGE_KEY);
      if (saved && /^\d+(\.\d+){0,3}$/.test(saved.trim())) {
        return saved.trim();
      }
    } catch {}
    return DEFAULT_MANIFEST_VERSION;
  });
  const [releaseNotesText, setReleaseNotesText] = useState<string>(() => {
    try {
      const saved = localStorage.getItem(RELEASE_NOTES_STORAGE_KEY);
      if (saved && saved.trim()) return saved;
    } catch {}
    return DEFAULT_RELEASE_NOTES.join('\n');
  });

  const validVersion = /^\d+(\.\d+){0,3}$/.test(manifestVersion.trim())
    ? manifestVersion.trim()
    : DEFAULT_MANIFEST_VERSION;

  const releaseNotesList = useMemo(() => {
    const lines = releaseNotesText
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    return lines.length > 0 ? lines : DEFAULT_RELEASE_NOTES;
  }, [releaseNotesText]);

  const files = useMemo(
    () => buildExtensionTextFiles(DEFAULT_LATCH_STATE, validVersion, releaseNotesList),
    [validVersion, releaseNotesList]
  );
  const [selectedPath, setSelectedPath] = useState(files[0]?.path || 'manifest.json');
  const [downloading, setDownloading] = useState(false);
  const [downloadedOnce, setDownloadedOnce] = useState(false);
  const [previewNoticeActive, setPreviewNoticeActive] = useState(true);

  const selectedFile = files.find((f) => f.path === selectedPath) || files[0];
  const badgeFg = getContrastText(accentColor);

  const handleVersionChange = (next: string) => {
    setManifestVersion(next);
    const trimmed = next.trim();
    if (/^\d+(\.\d+){0,3}$/.test(trimmed)) {
      try {
        localStorage.setItem(VERSION_STORAGE_KEY, trimmed);
      } catch {}
    }
  };

  const handleReleaseNotesChange = (next: string) => {
    setReleaseNotesText(next);
    try {
      localStorage.setItem(RELEASE_NOTES_STORAGE_KEY, next);
    } catch {}
  };

  const handleDownloadZip = async () => {
    setDownloading(true);
    try {
      const blob = await generateExtensionZipBlob(
        DEFAULT_LATCH_STATE,
        validVersion,
        releaseNotesList
      );
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `latch-browser-extension-v${validVersion}.zip`;
      a.click();
      URL.revokeObjectURL(url);
      setDownloadedOnce(true);
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-[var(--latch-border)] bg-[var(--latch-surface)] p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h3 className="font-display text-lg font-semibold">Manifest V3 Package</h3>
          <p className="text-xs text-[var(--latch-muted)] mt-1">
            Client-only Chromium bundle · Chrome Web Store &amp; Chromium browsers (v{validVersion})
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0 flex-wrap">
          <label className="inline-flex items-center gap-2 rounded-full border border-[var(--latch-border)] bg-[var(--latch-surface-2)] px-3.5 py-2 text-xs">
            <span className="text-[var(--latch-muted)]">Version</span>
            <input
              type="text"
              value={manifestVersion}
              onChange={(e) => handleVersionChange(e.target.value)}
              placeholder="1.1.0"
              aria-label="Extension manifest version"
              className="w-16 bg-transparent font-medium text-[var(--latch-text)] outline-none"
            />
          </label>
          <button
            type="button"
            onClick={handleDownloadZip}
            disabled={downloading}
            style={{
              backgroundColor: 'var(--latch-accent)',
              color: 'var(--latch-accent-fg)',
            }}
            className="inline-flex items-center justify-center gap-2 rounded-full px-5 py-2.5 text-xs font-semibold hover:brightness-110 transition-all shrink-0 cursor-pointer disabled:opacity-60 whitespace-nowrap"
          >
            {downloadedOnce ? <Check className="w-4 h-4" /> : <Download className="w-4 h-4" />}
            <span>{downloading ? 'Packaging...' : 'Download .zip'}</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {[
          { step: '01', title: 'Download .zip (v' + validVersion + ')' },
          { step: '02', title: 'Upload to your existing Store listing' },
          { step: '03', title: 'Users update automatically with data kept' },
        ].map((item) => (
          <div
            key={item.step}
            className="rounded-2xl border border-[var(--latch-border)] bg-[var(--latch-surface)] p-4 flex items-center gap-3"
          >
            <span
              className="text-xs font-semibold"
              style={{ color: 'var(--latch-accent)' }}
            >
              {item.step}
            </span>
            <span className="text-sm font-medium">{item.title}</span>
          </div>
        ))}
      </div>

      <div className="rounded-2xl border border-[var(--latch-border)] bg-[var(--latch-surface)] p-4 text-xs text-[var(--latch-muted)] leading-relaxed">
        <strong className="text-[var(--latch-text)] font-semibold">Updating your published Chrome Web Store extension?</strong>{' '}
        Upload this package (version <span className="text-[var(--latch-text)]">{validVersion}</span>, higher than <span className="text-[var(--latch-text)]">1.0.0</span>) to your <strong className="text-[var(--latch-text)] font-medium">existing</strong> listing in the Chrome Web Store Developer Dashboard instead of creating a new item. Existing users receive the update automatically while keeping all saved passwords, recovery questions, rules, and theme settings intact without setting up Latch again.
      </div>

      <div className="rounded-2xl border border-[var(--latch-border)] bg-[var(--latch-surface)] p-5 grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-6 flex flex-col gap-2.5">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="exportReleaseNotes"
              className="text-xs font-semibold text-[var(--latch-text)]"
            >
              Update Popup Summary (What&rsquo;s New in v{validVersion})
            </label>
            <span className="text-[11px] text-[var(--latch-muted)]">One change per line</span>
          </div>
          <textarea
            id="exportReleaseNotes"
            rows={7}
            value={releaseNotesText}
            onChange={(e) => handleReleaseNotesChange(e.target.value)}
            className="w-full flex-1 min-h-[160px] rounded-xl border border-transparent bg-[var(--latch-surface-2)] px-3.5 py-2.5 text-xs text-[var(--latch-text)] leading-relaxed outline-none focus:border-[var(--latch-accent)]/70 resize-y"
          />
          <p className="text-[11px] text-[var(--latch-muted)] leading-relaxed">
            Opens automatically in a standalone popup once existing users update (no icon click needed), and keeps a <strong className="text-[var(--latch-text)] font-medium">NEW</strong> badge on the toolbar icon until dismissed.
          </p>
        </div>

        <div className="lg:col-span-6 flex flex-col gap-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[var(--latch-text)]">
              Toolbar Badge &amp; Update Popup Preview
            </span>
            <button
              type="button"
              onClick={() => setPreviewNoticeActive((v) => !v)}
              className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--latch-muted)] hover:text-[var(--latch-text)] cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>{previewNoticeActive ? 'Simulate dismissed' : 'Replay update badge'}</span>
            </button>
          </div>

          <div className="rounded-2xl border border-[var(--latch-border)] bg-[var(--latch-surface-2)]/70 overflow-hidden">
            {/* Simulated Chrome Toolbar Strip */}
            <div className="px-3.5 py-2.5 border-b border-[var(--latch-border)] bg-[var(--latch-surface)] flex items-center gap-2.5">
              <div className="flex items-center gap-1.5 shrink-0 opacity-50" aria-hidden="true">
                <span className="w-2.5 h-2.5 rounded-full bg-zinc-400/50" />
                <span className="w-2.5 h-2.5 rounded-full bg-zinc-400/50" />
                <span className="w-2.5 h-2.5 rounded-full bg-zinc-400/50" />
              </div>
              <div className="flex-1 min-w-0 rounded-full bg-[var(--latch-surface-2)] px-3 py-1 text-[11px] text-[var(--latch-muted)] truncate">
                chrome://extensions
              </div>
              {/* Simulated Chrome Extension Action Icon + Badge */}
              <button
                type="button"
                onClick={() => setPreviewNoticeActive(true)}
                title={previewNoticeActive ? 'Click Got it below to dismiss badge' : 'Click to replay NEW badge'}
                className="relative w-7 h-7 rounded-lg hover:bg-[var(--latch-surface-2)] flex items-center justify-center cursor-pointer shrink-0 transition-colors"
              >
                <LatchToolbarIcon
                  size={22}
                  accentColor={accentColor}
                  lockColor={badgeFg}
                />
                {previewNoticeActive && (
                  <span
                    style={{
                      backgroundColor: accentColor,
                      color: badgeFg,
                    }}
                    className="absolute -bottom-0.5 -right-1 px-1 py-[1px] rounded-[3px] text-[8px] font-bold leading-none tracking-tight ring-[1.5px] ring-[var(--latch-surface)] shadow-sm pointer-events-none select-none"
                  >
                    NEW
                  </span>
                )}
              </button>
            </div>

            {/* Simulated Toolbar Popup with Update Notice */}
            <div className="p-3.5 flex justify-end">
              {previewNoticeActive ? (
                <div className="w-full max-w-[320px] rounded-2xl border border-[var(--latch-border)] bg-[var(--latch-surface)] p-4 shadow-xl space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        style={{
                          backgroundColor: `${accentColor}26`,
                          color: accentColor,
                        }}
                        className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0"
                      >
                        <LatchLogo size={16} color={accentColor} />
                      </span>
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-[var(--latch-text)] leading-tight truncate">
                          Latch updated to v{validVersion}
                        </div>
                        <div className="text-[10.5px] text-[var(--latch-muted)] mt-0.5 truncate">
                          Updated from v1.0.0 · Your setup is preserved
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setPreviewNoticeActive(false)}
                      aria-label="Close preview update popup"
                      className="w-6 h-6 rounded-md text-[var(--latch-muted)] hover:bg-[var(--latch-surface-2)] hover:text-[var(--latch-text)] inline-flex items-center justify-center cursor-pointer shrink-0"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <ul className="rounded-xl bg-[var(--latch-surface-2)] p-2.5 space-y-1.5 text-[11px] leading-snug text-[var(--latch-muted)]">
                    {releaseNotesList.map((note, idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <span
                          style={{ backgroundColor: accentColor }}
                          className="w-1.5 h-1.5 rounded-full mt-1.5 shrink-0"
                        />
                        <span>{note}</span>
                      </li>
                    ))}
                  </ul>

                  <button
                    type="button"
                    onClick={() => setPreviewNoticeActive(false)}
                    style={{
                      backgroundColor: accentColor,
                      color: badgeFg,
                    }}
                    className="w-full h-8 rounded-full text-xs font-semibold hover:brightness-110 transition-all cursor-pointer"
                  >
                    Got it
                  </button>
                </div>
              ) : (
                <div className="w-full py-8 flex flex-col items-center justify-center gap-2 text-center">
                  <p className="text-[11.5px] text-[var(--latch-muted)]">
                    Badge cleared and update popup dismissed.
                  </p>
                  <button
                    type="button"
                    onClick={() => setPreviewNoticeActive(true)}
                    style={{ color: accentColor }}
                    className="text-xs font-medium hover:underline cursor-pointer"
                  >
                    Replay update preview
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="rounded-2xl border border-[var(--latch-border)] bg-[var(--latch-surface)] overflow-hidden grid grid-cols-1 lg:grid-cols-12">
        <div className="lg:col-span-4 border-b lg:border-b-0 lg:border-r border-[var(--latch-border)] p-3 space-y-1">
          {files.map((file) => {
            const active = file.path === selectedFile.path;
            return (
              <button
                key={file.path}
                type="button"
                onClick={() => setSelectedPath(file.path)}
                className={`w-full text-left px-3 py-2 rounded-xl text-xs transition-colors cursor-pointer flex items-center gap-2 ${
                  active
                    ? 'bg-[var(--latch-surface-2)] text-[var(--latch-text)] font-semibold'
                    : 'text-[var(--latch-muted)] hover:bg-[var(--latch-surface-2)]/50'
                }`}
              >
                <FileCode2 className="w-3.5 h-3.5 shrink-0 opacity-70" />
                <span className="truncate">{file.path}</span>
              </button>
            );
          })}
        </div>

        <div className="lg:col-span-8 flex flex-col">
          <div className="px-4 py-3 border-b border-[var(--latch-border)] text-xs font-semibold">
            {selectedFile.path}
          </div>
          <pre className="p-4 text-xs leading-relaxed overflow-auto max-h-[400px] bg-[var(--latch-surface-2)] text-[var(--latch-text)] font-sans">
            <code className="font-sans">{selectedFile.content}</code>
          </pre>
        </div>
      </div>
    </div>
  );
};
