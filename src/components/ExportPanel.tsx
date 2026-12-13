import React, { useMemo, useState } from 'react';
import { Check, Download, FileCode2 } from 'lucide-react';
import { LatchState } from '../types/latch';
import { buildExtensionTextFiles, generateExtensionZipBlob } from '../extension/bundleGenerator';

interface ExportPanelProps {
  state: LatchState;
}

export const ExportPanel: React.FC<ExportPanelProps> = ({ state }) => {
  const files = useMemo(() => buildExtensionTextFiles(state), [state]);
  const [selectedPath, setSelectedPath] = useState(files[0]?.path || 'manifest.json');
  const [downloading, setDownloading] = useState(false);
  const [downloadedOnce, setDownloadedOnce] = useState(false);

  const selectedFile = files.find((f) => f.path === selectedPath) || files[0];

  const handleDownloadZip = async () => {
    setDownloading(true);
    try {
      const blob = await generateExtensionZipBlob(state);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'latch-browser-extension.zip';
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
            Client-only Chromium bundle · Load unpacked in Chrome, Edge, Brave, Opera, Vivaldi, or Arc
          </p>
        </div>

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

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {[
          { step: '01', title: 'Unzip archive' },
          { step: '02', title: 'Open your browser\u2019s Extensions page' },
          { step: '03', title: 'Enable Developer mode → Load unpacked' },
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
        <strong className="text-[var(--latch-text)] font-semibold">Updating an existing install?</strong>{' '}
        Chromium browsers assign an unpacked extension&rsquo;s ID from its folder path. Replace the files inside your <strong className="text-[var(--latch-text)] font-medium">existing</strong> Latch folder and click <strong className="text-[var(--latch-text)] font-medium">Reload (&#8635;)</strong> on Latch in your Extensions page (<span className="text-[var(--latch-text)]">chrome://extensions</span>, <span className="text-[var(--latch-text)]">edge://extensions</span>, <span className="text-[var(--latch-text)]">brave://extensions</span>, etc.) instead of loading a new folder&mdash;this keeps your rules, passwords, and settings intact with no duplicate copy. You can also export/import a <span className="text-[var(--latch-text)]">.json</span> backup in Help.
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
