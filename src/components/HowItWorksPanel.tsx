import React, { useEffect, useRef, useState } from 'react';
import {
  Clock,
  Download,
  Globe,
  HelpCircle,
  KeyRound,
  Lock,
  Palette,
  PauseCircle,
  ShieldAlert,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import {
  AppearanceConfig,
  AuthConfig,
  SecuritySettings,
  SiteRule,
} from '../types/latch';
import { LatchSelect } from './LatchSelect';
import {
  CHROMIUM_POLICY_TARGETS,
  ChromiumPolicyTarget,
  detectDefaultPolicyBrowser,
} from './SecurityPanel';

type HelpPolicyOs = 'windows' | 'macos' | 'linux';

function detectDefaultHelpOs(): HelpPolicyOs {
  if (typeof navigator === 'undefined') return 'windows';
  const hint = `${navigator.platform || ''} ${navigator.userAgent || ''}`;
  if (/Mac|Darwin/i.test(hint)) return 'macos';
  if (/Linux|X11/i.test(hint) && !/Android/i.test(hint)) return 'linux';
  return 'windows';
}

interface ConfigBackupSnapshot {
  auth: AuthConfig;
  appearance: AppearanceConfig;
  rules: SiteRule[];
  settings: SecuritySettings;
}

interface HowItWorksPanelProps {
  backupSnapshot: ConfigBackupSnapshot;
  onImportBackup: (raw: unknown) => { ok: boolean; message: string };
  focusOsLockTrigger?: number;
  preferredOs?: HelpPolicyOs;
  preferredBrowser?: ChromiumPolicyTarget;
}

const USER_GUIDE_STEPS = [
  {
    num: 'Step 01',
    title: 'Complete your Master Password & Recovery Questions',
    desc: 'On first install, Latch requires setting your Master Password (minimum 4 characters) and two Recovery Questions before locking activates. Your two questions let you reset a forgotten Master Password or site Custom Password completely offline.',
    icon: KeyRound,
  },
  {
    num: 'Step 02',
    title: 'Enable or add websites & guards in Rules & Passwords',
    desc: 'All example rules (such as mail.google.com and youtube.com) start turned off by default. Flip any rule on or add your own with a site color right from the input bar, and configure Access Guards (Profile Lock, Extension Settings, and your browser’s Extensions page) with custom passwords, timers, or colors.',
    icon: Globe,
  },
  {
    num: 'Step 03',
    title: 'Lock tabs or your entire browser profile',
    desc: 'Click the Latch toolbar icon to Lock this tab only, Lock All (Alt+Shift+L), or Lock Profile. Enable Lock browser profile on startup in Security or Rules & Passwords to open a standalone password window and suspend all main windows whenever the profile launches.',
    icon: Lock,
  },
  {
    num: 'Step 04',
    title: 'Enable OS-Level Removal Lock',
    desc: 'In Security, download your browser’s Windows, macOS, or Linux policy and follow the setup steps below so your browser locks the Remove and Disable controls.',
    icon: ShieldAlert,
  },
  {
    num: 'Step 05',
    title: 'Customize Theme, Clock, Layout & Scale',
    desc: 'Use Theme to pick Light or Dark mode, custom accent colors, gradient glow, background patterns with opacity, one of 8 lock screen layouts, a large phone-style lock screen clock, and 50%–250% scale. Click Save Changes beside the bottom menu when ready.',
    icon: Palette,
  },
];

const PROTECTION_CARDS = [
  {
    num: '01',
    title: 'Full tab suspension on lock',
    desc: 'When a site or tab locks with pause enabled, active page scripts, timers, background requests, and media streams halt cleanly before replacing the tab with the lock screen.',
    icon: PauseCircle,
  },
  {
    num: '02',
    title: 'Auto-lock & fixed 15-minute timers',
    desc: 'Once unlocked, sites stay open while you read, scroll, type, or play video/audio, and re-lock based on your rule or global inactivity timer, OS screen lock, or an exact 15-minute countdown.',
    icon: Clock,
  },
  {
    num: '03',
    title: '100% private & local',
    desc: 'Every password and recovery answer is salted and SHA-256 hashed inside your browser’s local storage. Nothing ever touches a remote server.',
    icon: ShieldCheck,
  },
];

export const HowItWorksPanel: React.FC<HowItWorksPanelProps> = ({
  backupSnapshot,
  onImportBackup,
  focusOsLockTrigger = 0,
  preferredOs,
  preferredBrowser,
}) => {
  const backupFileInputRef = useRef<HTMLInputElement | null>(null);
  const osLockSectionRef = useRef<HTMLDivElement | null>(null);
  const [backupMsg, setBackupMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [selectedPolicyOs, setSelectedPolicyOs] = useState<HelpPolicyOs>(
    () => preferredOs || detectDefaultHelpOs()
  );
  const [selectedPolicyBrowser, setSelectedPolicyBrowser] = useState<ChromiumPolicyTarget>(
    () => preferredBrowser || detectDefaultPolicyBrowser()
  );

  const selectedBrowserCfg = CHROMIUM_POLICY_TARGETS[selectedPolicyBrowser];
  const selectedExtensionsUrl =
    selectedPolicyBrowser === 'edge'
      ? 'edge://extensions'
      : selectedPolicyBrowser === 'brave'
      ? 'brave://extensions'
      : selectedPolicyBrowser === 'vivaldi'
      ? 'vivaldi://extensions'
      : selectedPolicyBrowser === 'opera'
      ? 'opera://extensions'
      : 'chrome://extensions';

  useEffect(() => {
    if (focusOsLockTrigger <= 0) return;
    if (preferredOs) {
      setSelectedPolicyOs(preferredOs);
    }
    if (preferredBrowser) {
      setSelectedPolicyBrowser(preferredBrowser);
    }
    const timer = window.setTimeout(() => {
      osLockSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 80);
    return () => window.clearTimeout(timer);
  }, [focusOsLockTrigger, preferredOs, preferredBrowser]);

  const handleExportBackup = () => {
    setBackupMsg(null);
    const payload = {
      latchBackupVersion: 1,
      exportedAt: new Date().toISOString(),
      config: backupSnapshot,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `latch-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setBackupMsg({ ok: true, text: 'Backup downloaded.' });
  };

  const handleImportBackupFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const res = onImportBackup(parsed);
      setBackupMsg({ ok: res.ok, text: res.message });
    } catch {
      setBackupMsg({ ok: false, text: 'Invalid JSON backup file.' });
    }
  };

  return (
    <div className="space-y-6">
      {/* Step-by-step Help */}
      <div className="rounded-2xl border border-[var(--latch-border)] bg-[var(--latch-surface)]/90 backdrop-blur-xl divide-y divide-[var(--latch-border)]">
        <div className="px-6 py-4 flex items-center justify-between gap-3">
          <div>
            <h2 className="font-display font-semibold text-base">Help</h2>
            <p className="text-xs text-[var(--latch-muted)] mt-0.5">
              Step-by-step instructions to configure rules, enforce OS-level protection, and understand every Latch setting across Chromium browsers.
            </p>
          </div>
        </div>
        {USER_GUIDE_STEPS.map((step) => {
          const Icon = step.icon;
          return (
            <div key={step.num} className="px-6 py-4 flex items-start gap-4">
              <div className="mt-0.5 w-8 h-8 rounded-xl bg-[var(--latch-surface-2)] flex items-center justify-center shrink-0">
                <Icon className="w-4 h-4" style={{ color: 'var(--latch-accent)' }} />
              </div>
              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-2">
                  <span
                    className="text-[11px] font-semibold uppercase tracking-wider"
                    style={{ color: 'var(--latch-accent)' }}
                  >
                    {step.num}
                  </span>
                  <h3 className="font-display font-semibold text-sm">{step.title}</h3>
                </div>
                <p className="text-xs leading-relaxed text-[var(--latch-muted)]">{step.desc}</p>
              </div>
            </div>
          );
        })}
      </div>

      {/* Backup & Restore */}
      <div className="rounded-2xl border border-[var(--latch-border)] bg-[var(--latch-surface)]/90 backdrop-blur-xl p-6 space-y-3.5 text-xs text-[var(--latch-muted)]">
        <div className="space-y-1">
          <h3 className="font-display font-semibold text-base text-[var(--latch-text)]">
            Backup &amp; Restore
          </h3>
          <p className="leading-relaxed">
            Export your Rules &amp; Passwords, Master Password, Recovery Questions, Theme, and Security settings to a local .json file before moving folders, switching browsers, or reinstalling Latch.
          </p>
        </div>

        <input
          ref={backupFileInputRef}
          type="file"
          accept=".json,application/json"
          onChange={handleImportBackupFile}
          className="hidden"
          aria-label="Import Latch backup JSON file"
        />

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportBackup}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-[var(--latch-border)] font-medium text-[var(--latch-text)] hover:bg-[var(--latch-surface-2)] cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export Backup (.json)</span>
          </button>
          <button
            type="button"
            onClick={() => backupFileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-[var(--latch-border)] font-medium text-[var(--latch-text)] hover:bg-[var(--latch-surface-2)] cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Import Backup (.json)</span>
          </button>
          {backupMsg && (
            <span className={`text-xs font-medium pl-1 ${backupMsg.ok ? 'text-emerald-500' : 'text-red-500'}`}>
              {backupMsg.text}
            </span>
          )}
        </div>
      </div>

      {/* OS-Level Extension Removal Lock Instructions */}
      <div
        id="os-lock-help"
        ref={osLockSectionRef}
        className="scroll-mt-6 rounded-2xl border border-[var(--latch-border)] bg-[var(--latch-surface)]/90 backdrop-blur-xl divide-y divide-[var(--latch-border)] text-xs text-[var(--latch-muted)]"
      >
        <div className="px-6 py-4 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="font-display font-semibold text-base text-[var(--latch-text)]">
              OS-Level Extension Removal Lock
            </h3>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <LatchSelect<HelpPolicyOs>
                value={selectedPolicyOs}
                options={[
                  { value: 'windows', label: 'Windows' },
                  { value: 'macos', label: 'macOS' },
                  { value: 'linux', label: 'Linux' },
                ]}
                onChange={setSelectedPolicyOs}
                ariaLabel="Select operating system for OS lock instructions"
                menuAlign="right"
                className="w-[132px] h-[34px] py-0 px-3"
              />
              <LatchSelect<ChromiumPolicyTarget>
                value={selectedPolicyBrowser}
                options={[
                  { value: 'chrome', label: 'Google Chrome' },
                  { value: 'edge', label: 'Microsoft Edge' },
                  { value: 'brave', label: 'Brave' },
                  { value: 'vivaldi', label: 'Vivaldi' },
                  { value: 'opera', label: 'Opera / Opera GX' },
                  { value: 'chromium', label: 'Chromium' },
                ]}
                onChange={setSelectedPolicyBrowser}
                ariaLabel="Select browser for OS lock instructions"
                menuAlign="right"
                className="w-[180px] h-[34px] py-0 px-3"
              />
            </div>
          </div>
          <p className="leading-relaxed">
            Enforce Latch via your browser&rsquo;s <strong className="text-[var(--latch-text)] font-medium">ExtensionSettings</strong> OS policy so Remove and Disable controls stay locked.
          </p>
        </div>

        {/* Overview Steps: Download & Verify */}
        <div className="px-6 py-4 space-y-3">
          {selectedPolicyBrowser === 'opera' && (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-[11.5px] text-amber-600 dark:text-amber-400">
              Note: Opera / Opera GX does not support Chromium enterprise ExtensionSettings OS policies. Select Google Chrome, Microsoft Edge, Brave, Vivaldi, or Chromium for OS-level removal locking.
            </div>
          )}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="rounded-xl bg-[var(--latch-surface-2)]/65 p-4 space-y-1.5 leading-relaxed">
              <div className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--latch-accent)' }}>
                1. Download or Copy Policy
              </div>
              <p>
                Open <strong className="text-[var(--latch-text)] font-medium">Security</strong>, select{' '}
                <strong className="text-[var(--latch-text)] font-medium">
                  {selectedPolicyOs === 'macos' ? 'macOS' : selectedPolicyOs === 'linux' ? 'Linux' : 'Windows'}
                </strong>{' '}
                and <strong className="text-[var(--latch-text)] font-medium">{selectedBrowserCfg.label}</strong>, then copy the script or download the policy file. Inside the installed extension, Latch retrieves its 32-character Store ID and update URL automatically.
              </p>
            </div>

            <div className="rounded-xl bg-[var(--latch-surface-2)]/65 p-4 space-y-1.5 leading-relaxed">
              <div className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--latch-accent)' }}>
                2. Restart &amp; Verify
              </div>
              <p>
                After applying, restart {selectedBrowserCfg.label} completely and check{' '}
                <span className="text-[var(--latch-text)]">{selectedBrowserCfg.policyUrl}</span> (Status:{' '}
                <strong className="text-[var(--latch-text)] font-medium">OK</strong>). On{' '}
                <span className="text-[var(--latch-text)]">{selectedExtensionsUrl}</span>, Latch will show &ldquo;Installed by your organization&rdquo;.
              </p>
            </div>
          </div>
        </div>

        {/* Selected OS Instructions */}
        {selectedPolicyOs === 'windows' && (
          <div className="px-6 py-4 space-y-2.5 leading-relaxed">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-medium text-[var(--latch-text)]">
                Windows &middot; {selectedBrowserCfg.label}
              </span>
              <span className="text-[11px] text-[var(--latch-muted)]">PowerShell (recommended) or .reg</span>
            </div>
            <div className="rounded-xl bg-[var(--latch-surface-2)]/55 p-3.5 space-y-2">
              <p>
                <strong className="text-[var(--latch-text)] font-medium">Install (recommended — PowerShell):</strong>{' '}
                In <strong className="text-[var(--latch-text)] font-medium">Security</strong>, select <span className="text-[var(--latch-text)]">Windows</span> and <span className="text-[var(--latch-text)]">{selectedBrowserCfg.label}</span>, click <span className="text-[var(--latch-text)]">Copy PowerShell</span> (or download <span className="text-[var(--latch-text)]">.ps1</span>), open <strong className="text-[var(--latch-text)] font-medium">PowerShell as Administrator</strong>, and paste &amp; run it. It ensures the registry key exists, writes <span className="text-[var(--latch-text)]">ExtensionSettings</span> as a string, verifies the value, and closes all background {selectedBrowserCfg.label} processes so the policy loads on next launch.
              </p>
              <p>
                <strong className="text-[var(--latch-text)] font-medium">Alternative (.reg):</strong>{' '}
                Double-click <span className="text-[var(--latch-text)]">{selectedBrowserCfg.regFile}</span> to merge it into Registry Editor as Administrator, then fully quit {selectedBrowserCfg.label} (including any background tray icon) and reopen it.
              </p>
              <p>
                <strong className="text-[var(--latch-text)] font-medium">Non-domain PCs:</strong>{' '}
                On non-domain Windows PCs, if {selectedBrowserCfg.label} ignores local <span className="text-[var(--latch-text)]">force_installed</span> policies, enroll the browser in free cloud browser management (such as Chrome Enterprise Core).
              </p>
              <p>
                <strong className="text-[var(--latch-text)] font-medium">Remove later:</strong>{' '}
                In <strong className="text-[var(--latch-text)] font-medium">PowerShell as Administrator</strong>, run{' '}
                <code className="rounded bg-[var(--latch-surface)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--latch-text)]">
                  Remove-ItemProperty -Path &quot;{selectedBrowserCfg.psPath}&quot; -Name &quot;ExtensionSettings&quot; -ErrorAction SilentlyContinue
                </code>
                , then fully close and reopen {selectedBrowserCfg.label}.
              </p>
            </div>
          </div>
        )}

        {selectedPolicyOs === 'macos' && (
          <div className="px-6 py-4 space-y-2.5 leading-relaxed">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-medium text-[var(--latch-text)]">
                macOS &middot; {selectedBrowserCfg.label}
              </span>
              <span className="text-[11px] text-[var(--latch-muted)]">Terminal script, .mobileconfig, or .plist</span>
            </div>
            <div className="rounded-xl bg-[var(--latch-surface-2)]/55 p-3.5 space-y-2">
              <p>
                <strong className="text-[var(--latch-text)] font-medium">Install (recommended &mdash; Terminal):</strong>{' '}
                In <strong className="text-[var(--latch-text)] font-medium">Security</strong>, select <span className="text-[var(--latch-text)]">macOS</span> and <span className="text-[var(--latch-text)]">{selectedBrowserCfg.label}</span>, click <span className="text-[var(--latch-text)]">Copy Terminal Script</span> (or download <span className="text-[var(--latch-text)]">{selectedBrowserCfg.macShFile}</span>), and paste &amp; run it in <strong className="text-[var(--latch-text)] font-medium">Terminal</strong>. It writes <span className="font-mono text-[11px] text-[var(--latch-text)]">/Library/Managed Preferences/{selectedBrowserCfg.plistName}</span>, refreshes preferences, verifies it with <span className="text-[var(--latch-text)]">plutil</span>, and quits {selectedBrowserCfg.label} so the policy loads on next launch.
              </p>
              <p>
                <strong className="text-[var(--latch-text)] font-medium">Alternative (.mobileconfig):</strong>{' '}
                Download <span className="text-[var(--latch-text)]">Profile (.mobileconfig)</span>, double-click it, and install it under <strong className="text-[var(--latch-text)] font-medium">System Settings &rarr; Privacy &amp; Security &rarr; Profiles / Device Management</strong>, then quit and reopen {selectedBrowserCfg.label}.
              </p>
              <p>
                <strong className="text-[var(--latch-text)] font-medium">Remove later:</strong>{' '}
                Remove <span className="text-[var(--latch-text)]">Latch Extension Lock Policy</span> in <strong className="text-[var(--latch-text)] font-medium">System Settings &rarr; Profiles</strong>, or run{' '}
                <code className="rounded bg-[var(--latch-surface)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--latch-text)]">
                  sudo rm -f &quot;/Library/Managed Preferences/{selectedBrowserCfg.plistName}&quot; &amp;&amp; sudo killall cfprefsd
                </code>{' '}
                in Terminal, then reopen {selectedBrowserCfg.label}.
              </p>
            </div>
          </div>
        )}

        {selectedPolicyOs === 'linux' && (
          <div className="px-6 py-4 space-y-2.5 leading-relaxed">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-medium text-[var(--latch-text)]">
                Linux &middot; {selectedBrowserCfg.label}
              </span>
              <span className="text-[11px] text-[var(--latch-muted)]">Terminal script or policies.json</span>
            </div>
            <div className="rounded-xl bg-[var(--latch-surface-2)]/55 p-3.5 space-y-2.5">
              <p>
                <strong className="text-[var(--latch-text)] font-medium">Install (recommended &mdash; Terminal):</strong>{' '}
                In <strong className="text-[var(--latch-text)] font-medium">Security</strong>, select <span className="text-[var(--latch-text)]">Linux</span> and <span className="text-[var(--latch-text)]">{selectedBrowserCfg.label}</span>, click <span className="text-[var(--latch-text)]">Copy Terminal Script</span> (or download <span className="text-[var(--latch-text)]">{selectedBrowserCfg.linuxShFile}</span>), and paste &amp; run it in <strong className="text-[var(--latch-text)] font-medium">Terminal</strong>. It creates <span className="font-mono text-[11px] text-[var(--latch-text)]">{selectedBrowserCfg.linuxDir}</span>, writes &amp; verifies <span className="font-mono text-[11px] text-[var(--latch-text)]">{selectedBrowserCfg.linuxPolicyFile}</span>, and closes {selectedBrowserCfg.label} so the policy loads on next launch.
              </p>
              <p>
                <strong className="text-[var(--latch-text)] font-medium">Manual alternative (policies.json):</strong>{' '}
                Copy <span className="text-[var(--latch-text)]">{selectedBrowserCfg.linuxPolicyFile}</span> into{' '}
                <code className="rounded bg-[var(--latch-surface)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--latch-text)]">
                  {selectedBrowserCfg.linuxDir}
                </code>{' '}
                (create with <span className="text-[var(--latch-text)]">sudo mkdir -p</span> if needed), then restart {selectedBrowserCfg.label} completely and check <span className="text-[var(--latch-text)]">{selectedBrowserCfg.policyUrl}</span> (Status: <span className="text-[var(--latch-text)]">OK</span>).
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px]">
                {(['chrome', 'edge', 'brave', 'vivaldi', 'chromium'] as ChromiumPolicyTarget[]).map((bKey) => {
                  const cfg = CHROMIUM_POLICY_TARGETS[bKey];
                  const isActive = selectedPolicyBrowser === bKey;
                  return (
                    <div
                      key={bKey}
                      className={`rounded-lg px-3 py-2 flex items-center justify-between gap-2 ${
                        bKey === 'chromium' ? 'sm:col-span-2' : ''
                      } ${
                        isActive
                          ? 'bg-[var(--latch-surface)] ring-1 ring-[var(--latch-accent)]/60'
                          : 'bg-[var(--latch-surface)]/70'
                      }`}
                    >
                      <span className="font-medium text-[var(--latch-text)]">{cfg.label}</span>
                      <span className="font-mono text-[var(--latch-muted)]">{cfg.linuxDir}</span>
                    </div>
                  );
                })}
              </div>
              <p>
                <strong className="text-[var(--latch-text)] font-medium">Remove later:</strong>{' '}
                Run{' '}
                <code className="rounded bg-[var(--latch-surface)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--latch-text)]">
                  sudo rm -f &quot;{selectedBrowserCfg.linuxDir}/{selectedBrowserCfg.linuxPolicyFile}&quot;
                </code>{' '}
                in Terminal and restart {selectedBrowserCfg.label}.
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Updating Latch Without Losing Setup */}
      <div className="rounded-2xl border border-[var(--latch-border)] bg-[var(--latch-surface)]/90 backdrop-blur-xl p-6 space-y-3 text-xs text-[var(--latch-muted)]">
        <h3 className="font-display font-semibold text-base text-[var(--latch-text)]">
          Updating Latch Without Losing Setup
        </h3>
        <p className="leading-relaxed">
          When Latch updates through the Chrome Web Store, Chrome preserves your Extension ID and local storage automatically&mdash;your Master Password, Recovery Questions, rules, and theme stay intact with no re-setup needed.
        </p>
        <div className="rounded-xl bg-[var(--latch-surface-2)]/70 p-4 space-y-2 leading-relaxed">
          <div>
            <strong className="text-[var(--latch-text)] font-medium">1. Automatic Store updates:</strong>{' '}
            New Chrome Web Store releases update seamlessly in place without resetting your configuration.
          </div>
          <div>
            <strong className="text-[var(--latch-text)] font-medium">2. Unpacked testing:</strong>{' '}
            If loading an unpacked folder locally, overwrite the same folder and click <strong className="text-[var(--latch-text)] font-medium">Reload (&#8635;)</strong> on <span className="text-[var(--latch-text)]">chrome://extensions</span> instead of loading a new folder.
          </div>
          <div>
            <strong className="text-[var(--latch-text)] font-medium">3. Moving browsers or devices:</strong>{' '}
            Use <strong className="text-[var(--latch-text)] font-medium">Backup &amp; Restore</strong> right above to export your setup to a .json file and import it anywhere in one click.
          </div>
        </div>
      </div>

      {/* Emergency Recovery */}
      <div className="rounded-2xl border border-[var(--latch-border)] bg-[var(--latch-surface)]/90 backdrop-blur-xl divide-y divide-[var(--latch-border)]">
        <div className="px-6 py-4 flex items-start gap-3">
          <HelpCircle className="w-4 h-4 mt-0.5 shrink-0" style={{ color: 'var(--latch-accent)' }} />
          <div>
            <h3 className="font-display font-semibold text-base">
              What if you forget all passwords and recovery questions?
            </h3>
            <p className="text-xs text-[var(--latch-muted)] mt-1 leading-relaxed">
              Latch encrypts every password and recovery answer locally with one-way SHA-256 hashing and zero servers—so there is no cloud reset or backdoor. Here is how to regain access depending on your setup:
            </p>
          </div>
        </div>
        <div className="px-6 py-4 space-y-1">
          <div className="text-sm font-medium">Forgot a Site Custom Password (but still know your Master Password)</div>
          <p className="text-xs text-[var(--latch-muted)] leading-relaxed">
            Enter your Master Password directly into the locked site&rsquo;s password box—it always acts as a master fallback to unlock any custom-password site.
          </p>
        </div>
        <div className="px-6 py-4 space-y-1">
          <div className="text-sm font-medium">Forgot Master Password &amp; Recovery Questions (OS lock not installed)</div>
          <p className="text-xs text-[var(--latch-muted)] leading-relaxed">
            Open your browser&rsquo;s Extensions page and click Remove on Latch to wipe all local hashes and rules, then reinstall the extension to start fresh. If Admin Guard blocks the Extensions page, use a secondary browser profile to manage extensions, or remove the extension folder on disk and restart your browser.
          </p>
        </div>
        <div className="px-6 py-4 space-y-1">
          <div className="text-sm font-medium">Forgot everything while OS-Level Removal Lock is active</div>
          <p className="text-xs text-[var(--latch-muted)] leading-relaxed">
            First remove the OS-level browser policy using your Administrator / sudo steps in &ldquo;Part C &mdash; Remove the Lock Later&rdquo; above and restart your browser. Once restarted, the Remove button on the Extensions page becomes active again so you can uninstall and reinstall Latch cleanly.
          </p>
        </div>
      </div>

      {/* Core Architecture */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {PROTECTION_CARDS.map((card) => {
          const Icon = card.icon;
          return (
            <div
              key={card.num}
              className="rounded-2xl border border-[var(--latch-border)] bg-[var(--latch-surface)]/90 backdrop-blur-xl p-6 space-y-3"
            >
              <div className="flex items-center justify-between">
                <span
                  className="text-xs font-semibold"
                  style={{ color: 'var(--latch-accent)' }}
                >
                  {card.num}
                </span>
                <Icon className="w-4 h-4 text-[var(--latch-muted)]" />
              </div>
              <h3 className="font-display font-semibold text-base">{card.title}</h3>
              <p className="text-xs leading-relaxed text-[var(--latch-muted)]">{card.desc}</p>
            </div>
          );
        })}
      </div>

      {/* Complete Settings Reference */}
      <div className="rounded-2xl border border-[var(--latch-border)] bg-[var(--latch-surface)]/90 backdrop-blur-xl divide-y divide-[var(--latch-border)]">
        <div className="px-6 py-4">
          <h3 className="font-display font-semibold text-base">All Settings Explained</h3>
          <p className="text-xs text-[var(--latch-muted)] mt-0.5">
            Complete breakdown of every option across Rules &amp; Passwords, Security, Theme, Toolbar Popup, and Backup &amp; Restore.
          </p>
        </div>

        {[
          {
            group: 'Rules & Passwords',
            items: [
              {
                term: 'Access Guards (Profile, Settings & Extensions page)',
                detail:
                  'Toggle and configure Browser Profile Lock, Latch Extension Settings, and your browser’s Extensions page right alongside your websites—including Dedicated/Custom Password, per-guard auto-lock timer, custom lock screen color, and tab stealth.',
              },
              {
                term: 'Domain or URL Pattern & Color Studio',
                detail:
                  'Locks entire sites (youtube.com), all subdomains (*.reddit.com), or specific URLs (github.com/settings/tokens), with an inline color picker that defaults to Auto favicon matching or lets you pick a custom hue before adding.',
              },
              {
                term: 'Unlock with (Master Password vs. Custom Password)',
                detail:
                  'Uses your Master Password by default, or sets a separate 4+ character custom password for a specific site (Master Password still works as fallback).',
              },
              {
                term: 'Auto-lock dropdown',
                detail:
                  'Dropdown that lets a site follow your Security setting ((Global) option) or override it with 1–60 min or Never.',
              },
              {
                term: 'Hide title & domain dropdown',
                detail:
                  'Dropdown ((Global), Off, or Hidden) that masks a site’s browser tab title as "Locked Tab" and domain as "Protected Tab".',
              },
              {
                term: 'Auto-lock on tab switch dropdown',
                detail:
                  'Dropdown ((Global), On, or Off) inside Configure and Add Rule options that chooses whether a site or guard immediately re-locks when you switch away to another tab.',
              },
              {
                term: 'Pause & silence audio dropdown',
                detail:
                  'Dropdown ((Global), On, or Off) inside Configure and Add Rule options that chooses whether a locked site halts active scripts and mutes tab audio.',
              },
              {
                term: 'Site Color',
                detail:
                  'Automatically extracts brand colors from the site’s logo or favicon when added, or lets you pick any custom hue in Configure.',
              },
              {
                term: 'Exceptions (always open)',
                detail:
                  'Whitelists specific subdomains (e.g. music.youtube.com) or exact paths (e.g. /messages) to stay open while the rest of the site stays locked.',
              },
            ],
          },
          {
            group: 'Security & Privacy',
            items: [
              {
                term: 'Auto-lock after inactivity (Global Default)',
                detail:
                  'Off (Never) by default. Global idle timer (Never, 1–60 min) that resets automatically while you move the mouse, scroll, type, or play video/audio, and re-locks unlocked websites and Latch Settings once idle.',
              },
              {
                term: 'Lock newly opened tabs for rules',
                detail:
                  'Off by default. When enabled, opening any website from your rules in a new tab locks that new tab automatically, even if the website is already unlocked in another tab.',
              },
              {
                term: 'Auto-lock tab when switching away (Global Default)',
                detail:
                  'Off by default. Immediately locks an unlocked protected tab or guard page when you switch away to another tab, unless overridden inside Configure.',
              },
              {
                term: 'Lock browser profile on startup',
                detail:
                  'Off by default. When enabled, launching this browser profile suspends and minimizes all main browser windows behind a dedicated standalone password window until unlocked.',
              },
              {
                term: 'Auto-lock on OS sleep / screen lock',
                detail:
                  'Immediately locks all protected tabs and clears active unlock timers when your computer sleeps, closes its lid, or locks its OS screen.',
              },
              {
                term: 'Lock extension settings with Master Password',
                detail:
                  'Requires your password before opening Latch Settings and automatically re-locks settings using its configured or global inactivity timeout.',
              },
              {
                term: "Password-protect browser's Extensions page",
                detail:
                  "Off by default. When enabled, redirects your browser's Extensions page to your lock screen to deter casual disabling.",
              },
              {
                term: 'Pause tab activity & silence audio when locked (Global Default)',
                detail:
                  'Off by default. Halts page loading, cancels media playback, and mutes tab audio the moment a tab locks unless overridden per rule.',
              },
              {
                term: 'Hide tab titles & domain names (Global Default)',
                detail:
                  'Off by default. Replaces locked tab titles with "Locked Tab" and hides domains behind "Protected Tab" for every rule set to follow global.',
              },
              {
                term: 'Master Password & Recovery Questions',
                detail:
                  'Your main credential plus two locally hashed fallback questions that reset your Master Password or a site Custom Password completely offline.',
              },
              {
                term: 'OS-Level Extension Removal Lock',
                detail:
                  'Generates OS-specific Chromium ExtensionSettings scripts and policy files (PowerShell .ps1/.reg for Windows, .sh/.mobileconfig/.plist for macOS, .sh/policies.json for Linux) for Chrome, Edge, Brave, Vivaldi, and Chromium so store-installed Latch extensions lock Remove and Disable controls.',
              },
            ],
          },
          {
            group: 'Theme & Lock Screen',
            items: [
              {
                term: 'Theme (Light / Dark)',
                detail:
                  'Switches Latch Settings, the toolbar popup, and all lock screens between light and dark themes.',
              },
              {
                term: 'Background Color (Light & Dark Surfaces)',
                detail:
                  'Choose from 6 Light or 6 Dark surface presets or pick any custom color. Selecting a light color automatically switches to Light mode with light presets; selecting a dark color switches to Dark mode.',
              },
              {
                term: 'Accent Color & Use accent color only',
                detail:
                  'Sets your accent color across buttons and navigation, and optionally overrides each site’s automatic gradient on locked screens.',
              },
              {
                term: 'Gradient Glow & Animate background glow',
                detail:
                  'Switches ambient background glow between Soft and Vivid intensity, and toggles smooth animated orb motion on or off.',
              },
              {
                term: 'Background Pattern & Pattern Opacity',
                detail:
                  'Overlays None, Film Grain, or 7 geometric textures (Grid, Dots, Diagonal, Crosshatch, Rings, Plus, Waves) adjustable from 0% to 100%.',
              },
              {
                term: 'Lock Screen Layout & Scale',
                detail:
                  'Picks one of 8 lock screen layouts (Frosted Card, Split Card, Minimal, Bottom Bar, Side Panel, Corner Card, Top Bar, Banner Card) and scales UI size from 50% to 250%.',
              },
              {
                term: 'Large clock on lock screen',
                detail:
                  'Displays the current time and date in large phone-lock-screen typography directly on lock screens across every layout.',
              },
              {
                term: 'Save Changes & Discard',
                detail:
                  'Previews Theme and configuration edits live before committing them; Discard reverts any unsaved edits back to your last saved state.',
              },
            ],
          },
          {
            group: 'Popup, Lock Screen & Backup Tools',
            items: [
              {
                term: 'Hide title button & Title hidden tag',
                detail:
                  'Clicking Hide title immediately hides a site’s tab title and domain with no password needed. When already hidden, Latch displays "Protected Tab" and shows a non-clickable gray "Title hidden" tag.',
              },
              {
                term: 'Unlock for 15 min toggle',
                detail:
                  'Temporarily grants an exact, fixed 15-minute unlock right from the lock screen or popup; browsing activity never extends or resets this 15-minute countdown.',
              },
              {
                term: 'Lock this tab only, Lock All & Lock Profile',
                detail:
                  'Locks the active tab, locks all open tabs (Alt+Shift+L), or triggers Lock Profile to minimize and suspend all main browser windows behind a dedicated Profile Lock window.',
              },
              {
                term: 'Backup & Restore (.json)',
                detail:
                  'Located above in Help—exports and imports all Rules & Passwords, Master Password, Recovery Questions, Theme, and Security settings in one portable file.',
              },
            ],
          },
        ].map((section) => (
          <div key={section.group} className="divide-y divide-[var(--latch-border)]/70">
            <div className="px-6 py-3 bg-[var(--latch-surface-2)]/45">
              <h4
                className="text-[11px] font-semibold uppercase tracking-wider"
                style={{ color: 'var(--latch-accent)' }}
              >
                {section.group}
              </h4>
            </div>
            {section.items.map((item) => (
              <div
                key={item.term}
                className="px-6 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
              >
                <span className="text-sm font-medium shrink-0 sm:max-w-[260px]">{item.term}</span>
                <span className="text-xs text-[var(--latch-muted)] sm:text-right max-w-md leading-relaxed">
                  {item.detail}
                </span>
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
};
