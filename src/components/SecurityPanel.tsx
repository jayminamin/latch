import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowUpRight, Check, Copy, Download, Eye, EyeOff, HelpCircle, KeyRound, Terminal, Trash2, X } from 'lucide-react';
import { AuthConfig, SecurityQuestionItem, SecuritySettings } from '../types/latch';
import { SECURITY_QUESTION_PRESETS } from '../data/presets';
import { generateSalt, hashSecret, verifySecret } from '../utils/crypto';
import { isSecurityFieldEdited } from '../utils/pendingChanges';
import { ToggleSwitch } from './ToggleSwitch';
import { HoverTip } from './HoverTip';
import { LatchSelect } from './LatchSelect';
import { IdleMinutesSelector } from './MinutesInput';

export type ChromiumPolicyTarget = 'chrome' | 'edge' | 'brave' | 'vivaldi' | 'opera' | 'chromium';
export type PolicyOs = 'windows' | 'macos' | 'linux';

const CHROME_WEBSTORE_UPDATE_URL = 'https://clients2.google.com/service/update2/crx';

interface ChromiumPolicyConfig {
  label: string;
  regKey: string;
  psPath: string;
  processName: string;
  macAppName: string;
  linuxProcessNames: string[];
  policyUrl: string;
  plistName: string;
  payloadType: string;
  linuxDir: string;
  linuxPolicyFile: string;
  regFile: string;
  psFile: string;
  macShFile: string;
  linuxShFile: string;
}

export const CHROMIUM_POLICY_TARGETS: Record<ChromiumPolicyTarget, ChromiumPolicyConfig> = {
  chrome: {
    label: 'Google Chrome',
    regKey: 'HKEY_LOCAL_MACHINE\\SOFTWARE\\Policies\\Google\\Chrome',
    psPath: 'HKLM:\\SOFTWARE\\Policies\\Google\\Chrome',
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
    regKey: 'HKEY_LOCAL_MACHINE\\SOFTWARE\\Policies\\Microsoft\\Edge',
    psPath: 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Edge',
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
    regKey: 'HKEY_LOCAL_MACHINE\\SOFTWARE\\Policies\\BraveSoftware\\Brave',
    psPath: 'HKLM:\\SOFTWARE\\Policies\\BraveSoftware\\Brave',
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
    regKey: 'HKEY_LOCAL_MACHINE\\SOFTWARE\\Policies\\Vivaldi',
    psPath: 'HKLM:\\SOFTWARE\\Policies\\Vivaldi',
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
    regKey: 'HKEY_LOCAL_MACHINE\\SOFTWARE\\Policies\\Opera Software',
    psPath: 'HKLM:\\SOFTWARE\\Policies\\Opera Software',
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
    regKey: 'HKEY_LOCAL_MACHINE\\SOFTWARE\\Policies\\Chromium',
    psPath: 'HKLM:\\SOFTWARE\\Policies\\Chromium',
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

function detectDefaultPolicyOs(): PolicyOs {
  if (typeof navigator === 'undefined') return 'windows';
  const hint = `${navigator.platform || ''} ${navigator.userAgent || ''}`;
  if (/Mac|Darwin/i.test(hint)) return 'macos';
  if (/Linux|X11/i.test(hint) && !/Android/i.test(hint)) return 'linux';
  return 'windows';
}

function encodeUtf16LeWithBom(text: string): Uint8Array {
  const bytes = new Uint8Array(2 + text.length * 2);
  bytes[0] = 0xff;
  bytes[1] = 0xfe;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    bytes[2 + i * 2] = code & 0xff;
    bytes[2 + i * 2 + 1] = (code >> 8) & 0xff;
  }
  return bytes;
}

function buildPolicyRuleEntry(updateUrl: string): Record<string, string> {
  return {
    installation_mode: 'force_installed',
    update_url: updateUrl,
  };
}

function buildWindowsPowerShellScript(
  targetCfg: { label: string; psPath: string; processName: string; policyUrl: string },
  extId: string,
  updateUrl: string,
  forFile: boolean
): string {
  const ruleEntry = buildPolicyRuleEntry(updateUrl);
  const jsonStr = JSON.stringify({ [extId]: ruleEntry }).replace(/'/g, "''");
  const lines = [
    ...(forFile ? ['#Requires -RunAsAdministrator', ''] : []),
    `$path = "${targetCfg.psPath}"`,
    `$json = '${jsonStr}'`,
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
    `# Fully close ${targetCfg.label}, including background processes`,
    `Get-Process ${targetCfg.processName} -ErrorAction SilentlyContinue | Stop-Process -Force`,
    ...(forFile
      ? [
          '',
          `Write-Host "Done. Reopen ${targetCfg.label} and check ${targetCfg.policyUrl} (Status: OK)." -ForegroundColor Green`,
        ]
      : []),
  ];
  return lines.join('\r\n');
}

function buildMacOsPlistXml(extId: string, updateUrl: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>ExtensionSettings</key>
  <dict>
    <key>${extId}</key>
    <dict>
      <key>installation_mode</key>
      <string>force_installed</string>
      <key>update_url</key>
      <string>${updateUrl}</string>
    </dict>
  </dict>
</dict>
</plist>`;
}

function buildMacOsShellScript(
  targetCfg: ChromiumPolicyConfig,
  extId: string,
  updateUrl: string,
  forFile: boolean
): string {
  const plistPath = `/Library/Managed Preferences/${targetCfg.plistName}`;
  const plistXml = buildMacOsPlistXml(extId, updateUrl);
  const lines = [
    ...(forFile ? ['#!/usr/bin/env bash', 'set -euo pipefail', ''] : []),
    `PLIST_PATH="${plistPath}"`,
    '',
    '# Make sure Managed Preferences exists',
    'sudo mkdir -p "/Library/Managed Preferences"',
    '',
    '# Write the policy plist',
    `sudo tee "$PLIST_PATH" > /dev/null <<'EOF'`,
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
    `# Quit ${targetCfg.label} so the policy loads on next launch`,
    `osascript -e 'tell application "${targetCfg.macAppName}" to quit' 2>/dev/null || true`,
    ...(forFile
      ? [
          '',
          `echo "Done. Reopen ${targetCfg.label} and check ${targetCfg.policyUrl} (Status: OK)."`,
        ]
      : []),
  ];
  return lines.join('\n');
}

function buildLinuxShellScript(
  targetCfg: ChromiumPolicyConfig,
  extId: string,
  updateUrl: string,
  forFile: boolean
): string {
  const ruleEntry = buildPolicyRuleEntry(updateUrl);
  const jsonContent = JSON.stringify({ ExtensionSettings: { [extId]: ruleEntry } }, null, 2);
  const policyPath = `${targetCfg.linuxDir}/${targetCfg.linuxPolicyFile}`;
  const closeCmd =
    targetCfg.linuxProcessNames.map((p) => `pkill -x "${p}" 2>/dev/null`).join(' || ') + ' || true';
  const lines = [
    ...(forFile ? ['#!/usr/bin/env bash', 'set -euo pipefail', ''] : []),
    `POLICY_DIR="${targetCfg.linuxDir}"`,
    `POLICY_FILE="${policyPath}"`,
    '',
    '# Make sure the managed policy folder exists',
    'sudo mkdir -p "$POLICY_DIR"',
    '',
    '# Write the policy JSON',
    `sudo tee "$POLICY_FILE" > /dev/null <<'EOF'`,
    jsonContent,
    'EOF',
    'sudo chmod 644 "$POLICY_FILE"',
    '',
    '# Verify what was written',
    'cat "$POLICY_FILE"',
    '',
    `# Close ${targetCfg.label}, including background processes`,
    closeCmd,
    ...(forFile
      ? [
          '',
          `echo "Done. Reopen ${targetCfg.label} and check ${targetCfg.policyUrl} (Status: OK)."`,
        ]
      : []),
  ];
  return lines.join('\n');
}

function buildPolicyCommandScript(
  os: PolicyOs,
  targetCfg: ChromiumPolicyConfig,
  extId: string,
  updateUrl: string,
  forFile: boolean
): string {
  if (os === 'macos') {
    return buildMacOsShellScript(targetCfg, extId, updateUrl, forFile);
  }
  if (os === 'linux') {
    return buildLinuxShellScript(targetCfg, extId, updateUrl, forFile);
  }
  return buildWindowsPowerShellScript(targetCfg, extId, updateUrl, forFile);
}

function buildPolicyRemoveScript(os: PolicyOs, targetCfg: ChromiumPolicyConfig): string {
  if (os === 'macos') {
    const plistPath = `/Library/Managed Preferences/${targetCfg.plistName}`;
    return [
      `PLIST_PATH="${plistPath}"`,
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
      `# Quit ${targetCfg.label} so the change applies on next launch`,
      `osascript -e 'tell application "${targetCfg.macAppName}" to quit' 2>/dev/null || true`,
    ].join('\n');
  }
  if (os === 'linux') {
    const policyPath = `${targetCfg.linuxDir}/${targetCfg.linuxPolicyFile}`;
    const closeCmd =
      targetCfg.linuxProcessNames.map((p) => `pkill -x "${p}" 2>/dev/null`).join(' || ') + ' || true';
    return [
      `POLICY_FILE="${policyPath}"`,
      '',
      '# Remove the managed policy JSON',
      'sudo rm -f "$POLICY_FILE"',
      '',
      '# Verify it was removed',
      'test -f "$POLICY_FILE" && echo "Still exists" || echo "Removed."',
      '',
      `# Close ${targetCfg.label}, including background processes`,
      closeCmd,
    ].join('\n');
  }
  return [
    `$path = "${targetCfg.psPath}"`,
    '',
    '# Remove the ExtensionSettings policy',
    'Remove-ItemProperty -Path $path -Name "ExtensionSettings" -ErrorAction SilentlyContinue',
    '',
    '# Verify it was removed (empty output means removed)',
    '(Get-ItemProperty -Path $path -ErrorAction SilentlyContinue).ExtensionSettings',
    '',
    `# Fully close ${targetCfg.label}, including background processes`,
    `Get-Process ${targetCfg.processName} -ErrorAction SilentlyContinue | Stop-Process -Force`,
  ].join('\r\n');
}

function normalizeExtensionId(raw: string): string {
  const trimmed = raw.trim();
  const match = trimmed.match(/\b([a-p]{32})\b/i);
  return match ? match[1].toLowerCase() : trimmed;
}

function generateUuidV4(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID().toUpperCase();
  }
  return 'XXXXXXXX-XXXX-4XXX-8XXX-XXXXXXXXXXXX'.replace(/[X]/g, () =>
    Math.floor(Math.random() * 16).toString(16).toUpperCase()
  );
}

export function detectDefaultPolicyBrowser(): ChromiumPolicyTarget {
  if (typeof navigator === 'undefined') return 'chrome';
  const ua = navigator.userAgent || '';
  if (/Edg\//i.test(ua)) return 'edge';
  if (/OPR\//i.test(ua)) return 'opera';
  if (/Vivaldi/i.test(ua)) return 'vivaldi';
  if ((navigator as { brave?: unknown }).brave) return 'brave';
  if (/Chromium/i.test(ua)) return 'chromium';
  return 'chrome';
}

const EditedTag: React.FC = () => (
  <span className="inline-flex items-center rounded-md border border-emerald-500/25 bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-emerald-600 dark:text-emerald-400 shrink-0">
    Edited
  </span>
);

interface SecurityPanelProps {
  auth: AuthConfig;
  settings: SecuritySettings;
  savedAuth?: AuthConfig;
  savedSettings?: SecuritySettings;
  focusMasterTrigger?: number;
  hasUnsavedChanges?: boolean;
  discardSignal?: number;
  onSetMasterPassword: (password: string) => Promise<void>;
  onUpdateAuth: (patch: Partial<AuthConfig>) => void;
  onUpdateSettings: (patch: Partial<SecuritySettings>) => void;
  onOpenOsLockHelp?: (selectedOs?: PolicyOs, selectedBrowser?: ChromiumPolicyTarget) => void;
}

interface CompactPasswordFieldProps {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  ariaLabel?: string;
  inputRef?: React.RefObject<HTMLInputElement | null>;
  grouped?: boolean;
}

const CompactPasswordField: React.FC<CompactPasswordFieldProps> = ({
  value,
  onChange,
  placeholder,
  ariaLabel,
  inputRef,
  grouped = false,
}) => {
  const [visible, setVisible] = useState(false);

  return (
    <div
      className={
        grouped
          ? 'w-full flex items-center bg-transparent'
          : 'w-full rounded-xl border border-transparent bg-[var(--latch-surface-2)] flex items-center focus-within:border-[var(--latch-accent)]/70 transition-colors'
      }
    >
      <input
        ref={inputRef}
        type={visible ? 'text' : 'password'}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={ariaLabel || placeholder}
        className="flex-1 min-w-0 bg-transparent pl-3.5 pr-1.5 py-2.5 text-sm outline-none"
      />
      <button
        type="button"
        onClick={() => setVisible((v) => !v)}
        aria-label={visible ? `Hide ${placeholder}` : `Show ${placeholder}`}
        className="px-3 py-2.5 text-[var(--latch-muted)] hover:text-[var(--latch-text)] transition-colors cursor-pointer shrink-0"
      >
        {visible ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
      </button>
    </div>
  );
};

export const SecurityPanel: React.FC<SecurityPanelProps> = ({
  auth,
  settings,
  savedAuth,
  savedSettings,
  focusMasterTrigger = 0,
  hasUnsavedChanges = true,
  discardSignal = 0,
  onSetMasterPassword,
  onUpdateAuth,
  onUpdateSettings,
  onOpenOsLockHelp,
}) => {
  const newMasterInputRef = useRef<HTMLInputElement | null>(null);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [recoveringMaster, setRecoveringMaster] = useState(false);
  const [recoveryAnswers, setRecoveryAnswers] = useState<string[]>([]);
  const [recoveryError, setRecoveryError] = useState<string | null>(null);

  const [q1, setQ1] = useState(
    auth.securityQuestions[0]?.question || SECURITY_QUESTION_PRESETS[0]
  );
  const [q2, setQ2] = useState(
    auth.securityQuestions[1]?.question || SECURITY_QUESTION_PRESETS[1]
  );
  const [a1, setA1] = useState('');
  const [a2, setA2] = useState('');
  const [sqMasterCheck, setSqMasterCheck] = useState('');
  const [sqError, setSqError] = useState<string | null>(null);
  const [extensionIdInput, setExtensionIdInput] = useState('');
  const [policyBrowser, setPolicyBrowser] = useState<ChromiumPolicyTarget>(detectDefaultPolicyBrowser);
  const [policyOs, setPolicyOs] = useState<PolicyOs>(detectDefaultPolicyOs);
  const [policyError, setPolicyError] = useState<string | null>(null);
  const [scriptCopied, setScriptCopied] = useState(false);
  const [removeScriptCopied, setRemoveScriptCopied] = useState(false);
  const [modalScriptCopied, setModalScriptCopied] = useState(false);
  const [scriptMode, setScriptMode] = useState<'install' | 'remove'>('install');
  const [showScriptPreview, setShowScriptPreview] = useState(false);

  useEffect(() => {
    if (!showScriptPreview) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowScriptPreview(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showScriptPreview]);

  const hasMaster = Boolean(auth.masterHash);
  const hasQuestions = auth.securityQuestions && auth.securityQuestions.length > 0;

  useEffect(() => {
    setQ1(auth.securityQuestions[0]?.question || SECURITY_QUESTION_PRESETS[0]);
    setQ2(auth.securityQuestions[1]?.question || SECURITY_QUESTION_PRESETS[1]);
  }, [auth.securityQuestions]);

  useEffect(() => {
    if (discardSignal <= 0) return;
    setErrorMsg(null);
    setSqError(null);
    setRecoveryError(null);
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setA1('');
    setA2('');
    setSqMasterCheck('');
    setRecoveryAnswers([]);
  }, [discardSignal]);

  useEffect(() => {
    if (focusMasterTrigger > 0) {
      window.setTimeout(() => {
        newMasterInputRef.current?.focus();
      }, 60);
    }
  }, [focusMasterTrigger]);

  const resolveValidatedPolicyInputs = (): { extId: string; updateUrl: string } | null => {
    const extId = normalizeExtensionId(extensionIdInput);
    if (!/^[a-p]{32}$/.test(extId)) {
      setPolicyError(
        'Enter your 32-character Extension ID from chrome://extensions (or paste the Chrome Web Store URL).'
      );
      return null;
    }
    setPolicyError(null);
    return { extId, updateUrl: CHROME_WEBSTORE_UPDATE_URL };
  };

  const handleCopyPolicyScript = async () => {
    const validated = resolveValidatedPolicyInputs();
    if (!validated) return;
    const targetCfg = CHROMIUM_POLICY_TARGETS[policyBrowser];
    const script = buildPolicyCommandScript(
      policyOs,
      targetCfg,
      validated.extId,
      validated.updateUrl,
      false
    );
    setScriptMode('install');
    setRemoveScriptCopied(false);
    setShowScriptPreview(true);
    try {
      await navigator.clipboard.writeText(script);
      setScriptCopied(true);
      window.setTimeout(() => setScriptCopied(false), 2000);
    } catch {
      setScriptCopied(false);
    }
  };

  const handleCopyRemoveScript = async () => {
    const targetCfg = CHROMIUM_POLICY_TARGETS[policyBrowser];
    const script = buildPolicyRemoveScript(policyOs, targetCfg);
    setPolicyError(null);
    setScriptMode('remove');
    setScriptCopied(false);
    setShowScriptPreview(true);
    try {
      await navigator.clipboard.writeText(script);
      setRemoveScriptCopied(true);
      window.setTimeout(() => setRemoveScriptCopied(false), 2000);
    } catch {
      setRemoveScriptCopied(false);
    }
  };

  const downloadPolicyTemplate = (
    platform: 'windows-ps1' | 'windows' | 'macos-sh' | 'macos-mobileconfig' | 'macos-plist' | 'linux-sh' | 'linux'
  ) => {
    const validated = resolveValidatedPolicyInputs();
    if (!validated) return;
    const { extId, updateUrl } = validated;
    const targetCfg = CHROMIUM_POLICY_TARGETS[policyBrowser];
    const ruleEntry = buildPolicyRuleEntry(updateUrl);
    const policyObj = { [extId]: ruleEntry };

    let filename = 'latch-linux-policy.json';
    let content = '';
    if (platform === 'windows-ps1') {
      filename = targetCfg.psFile;
      content = buildWindowsPowerShellScript(targetCfg, extId, updateUrl, true);
    } else if (platform === 'macos-sh') {
      filename = targetCfg.macShFile;
      content = buildMacOsShellScript(targetCfg, extId, updateUrl, true);
    } else if (platform === 'linux-sh') {
      filename = targetCfg.linuxShFile;
      content = buildLinuxShellScript(targetCfg, extId, updateUrl, true);
    } else if (platform === 'windows') {
      filename = targetCfg.regFile;
      const escapedJson = JSON.stringify(policyObj).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
      content = `Windows Registry Editor Version 5.00\r\n\r\n[${targetCfg.regKey}]\r\n"ExtensionSettings"="${escapedJson}"\r\n`;
    } else if (platform === 'macos-mobileconfig') {
      filename = `latch-${policyBrowser}-policy.mobileconfig`;
      content = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>PayloadContent</key>
  <array>
    <dict>
      <key>ExtensionSettings</key>
      <dict>
        <key>${extId}</key>
        <dict>
          <key>installation_mode</key>
          <string>force_installed</string>
          <key>update_url</key>
          <string>${updateUrl}</string>
        </dict>
      </dict>
      <key>PayloadDisplayName</key>
      <string>Latch Removal Lock (${targetCfg.label})</string>
      <key>PayloadIdentifier</key>
      <string>com.latch.policy.${targetCfg.payloadType}</string>
      <key>PayloadType</key>
      <string>${targetCfg.payloadType}</string>
      <key>PayloadUUID</key>
      <string>${generateUuidV4()}</string>
      <key>PayloadVersion</key>
      <integer>1</integer>
    </dict>
  </array>
  <key>PayloadDisplayName</key>
  <string>Latch Extension Lock Policy</string>
  <key>PayloadIdentifier</key>
  <string>com.latch.profile.${policyBrowser}</string>
  <key>PayloadScope</key>
  <string>System</string>
  <key>PayloadType</key>
  <string>Configuration</string>
  <key>PayloadUUID</key>
  <string>${generateUuidV4()}</string>
  <key>PayloadVersion</key>
  <integer>1</integer>
</dict>
</plist>
`;
    } else if (platform === 'macos-plist') {
      filename = targetCfg.plistName;
      content = `${buildMacOsPlistXml(extId, updateUrl)}\n`;
    } else {
      filename = targetCfg.linuxPolicyFile;
      content = JSON.stringify({ ExtensionSettings: policyObj }, null, 2);
    }

    const blob =
      platform === 'windows'
        ? new Blob([encodeUtf16LeWithBom(content) as BlobPart], {
            type: 'text/plain;charset=utf-16le',
          })
        : new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSaveMaster = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (hasMaster) {
      if (!currentPassword.trim()) {
        setErrorMsg('Enter your current Master Password.');
        return;
      }
      const validCurrent = await verifySecret(
        currentPassword,
        auth.masterHash,
        auth.masterSalt
      );
      if (!validCurrent) {
        setErrorMsg('Current Master Password is incorrect.');
        return;
      }
    }

    if (newPassword.trim().length < 4) {
      setErrorMsg('Minimum 4 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorMsg('Passwords do not match.');
      return;
    }

    await onSetMasterPassword(newPassword.trim());
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
  };

  const handleRecoverMasterWithQuestions = async (e: React.FormEvent) => {
    e.preventDefault();
    setRecoveryError(null);

    for (let i = 0; i < auth.securityQuestions.length; i++) {
      const normalized = (recoveryAnswers[i] || '').trim().toLowerCase();
      const ok = await verifySecret(
        normalized,
        auth.securityQuestions[i].answerHash,
        auth.securityQuestions[i].answerSalt
      );
      if (!ok) {
        setRecoveryError('One or more answers do not match.');
        return;
      }
    }

    if (newPassword.trim().length < 4) {
      setRecoveryError('New password must be 4+ characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setRecoveryError('New passwords do not match.');
      return;
    }

    await onSetMasterPassword(newPassword.trim());
    setRecoveryAnswers([]);
    setNewPassword('');
    setConfirmPassword('');
    setRecoveringMaster(false);
  };

  const handleSaveQuestions = async (e: React.FormEvent) => {
    e.preventDefault();
    setSqError(null);

    if (hasMaster && hasQuestions) {
      const ok = await verifySecret(sqMasterCheck, auth.masterHash, auth.masterSalt);
      if (!ok) {
        setSqError('Enter your current Master Password to update questions.');
        return;
      }
    }

    if (!q1.trim() || !q2.trim() || q1.trim() === q2.trim()) {
      setSqError('Choose two different questions.');
      return;
    }
    if (a1.trim().length < 2 || a2.trim().length < 2) {
      setSqError('Answers must be at least 2 characters.');
      return;
    }

    const items: SecurityQuestionItem[] = await Promise.all(
      [
        { q: q1.trim(), a: a1.trim().toLowerCase() },
        { q: q2.trim(), a: a2.trim().toLowerCase() },
      ].map(async ({ q, a }) => {
        const salt = generateSalt();
        const hash = await hashSecret(a, salt);
        return {
          question: q,
          answerHash: hash,
          answerSalt: salt,
        };
      })
    );

    onUpdateAuth({ securityQuestions: items });
    setA1('');
    setA2('');
    setSqMasterCheck('');
  };

  const globalBadge = (
    <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[var(--latch-surface-2)] border border-[var(--latch-border)] text-[var(--latch-muted)] shrink-0">
      Global Default
    </span>
  );

  return (
    <div className="w-full space-y-6">
      {/* 1. Locking & Timing */}
      <div className="rounded-2xl border border-[var(--latch-border)] bg-[var(--latch-surface)]/90 backdrop-blur-xl divide-y divide-[var(--latch-border)]">
        <div className="px-5 py-3.5 flex items-center justify-between gap-3">
          <h3 className="font-display font-semibold text-base">Locking &amp; Timing</h3>
          <span className="text-[11px] text-[var(--latch-muted)]">
            Global defaults apply to all rules unless overridden
          </span>
        </div>

        <div className="px-5 py-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-sm font-medium">Auto-lock after inactivity</span>
            {globalBadge}
            {isSecurityFieldEdited(savedAuth, savedSettings, auth, settings, 'globalIdleMinutes') && (
              <EditedTag />
            )}
          </div>
          <HoverTip
            tip="Global default: automatically re-locks unlocked sites and Latch Settings after this many minutes with no activity."
            align="right"
          >
            <IdleMinutesSelector
              value={settings.globalIdleMinutes}
              onChange={(val) => onUpdateSettings({ globalIdleMinutes: val })}
              ariaLabel="Global default auto-lock after inactivity"
            />
          </HoverTip>
        </div>

        <div className="px-5 py-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-sm font-medium">
              Lock newly opened tabs for rules
            </span>
            {isSecurityFieldEdited(savedAuth, savedSettings, auth, settings, 'lockNewTabsForRules') && (
              <EditedTag />
            )}
          </div>
          <HoverTip
            tip="Automatically locks any newly opened tab for a website in your rules, even if that website is already unlocked in another tab."
            align="right"
          >
            <ToggleSwitch
              checked={Boolean(settings.lockNewTabsForRules)}
              onChange={(v) => onUpdateSettings({ lockNewTabsForRules: v })}
              ariaLabel="Lock newly opened tabs for rules"
            />
          </HoverTip>
        </div>

        <div className="px-5 py-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-sm font-medium">
              Auto-lock tab when switching away
            </span>
            {globalBadge}
            {isSecurityFieldEdited(savedAuth, savedSettings, auth, settings, 'lockOnTabSwitch') && (
              <EditedTag />
            )}
          </div>
          <HoverTip
            tip="Global default: immediately locks an unlocked protected tab or guard page when you switch to another tab unless overridden per rule."
            align="right"
          >
            <ToggleSwitch
              checked={Boolean(settings.lockOnTabSwitch)}
              onChange={(v) => onUpdateSettings({ lockOnTabSwitch: v })}
              ariaLabel="Global default auto-lock tab when switching away"
            />
          </HoverTip>
        </div>

        <div className="px-5 py-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-sm font-medium">
              Auto-lock on OS sleep / screen lock
            </span>
            {isSecurityFieldEdited(savedAuth, savedSettings, auth, settings, 'lockOnScreenLock') && (
              <EditedTag />
            )}
          </div>
          <HoverTip
            tip="Immediately locks all protected tabs and clears unlock timers whenever your computer sleeps or your OS screen locks."
            align="right"
          >
            <ToggleSwitch
              checked={settings.lockOnScreenLock !== false}
              onChange={(v) => onUpdateSettings({ lockOnScreenLock: v })}
              ariaLabel="Auto-lock on OS sleep or screen lock"
            />
          </HoverTip>
        </div>
      </div>

      {/* 2. Access Guards */}
      <div className="rounded-2xl border border-[var(--latch-border)] bg-[var(--latch-surface)]/90 backdrop-blur-xl divide-y divide-[var(--latch-border)]">
        <div className="px-5 py-3.5 flex items-center justify-between gap-3">
          <h3 className="font-display font-semibold text-base">Access Guards</h3>
          <span className="text-[11px] text-[var(--latch-muted)]">
            Configure custom passwords, timers &amp; colors in Rules &amp; Passwords
          </span>
        </div>

        {!hasMaster &&
          (settings.lockProfileOnStartup ||
            settings.lockSettingsWithMaster ||
            settings.guardExtensionsPage) && (
            <div className="px-5 py-3 bg-[var(--latch-surface-2)]/65 text-xs text-[var(--latch-muted)]">
              Create a Master Password below to activate password-protected guards.
            </div>
          )}

        <div className="px-5 py-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-sm font-medium">
              Lock browser profile on startup
            </span>
            {isSecurityFieldEdited(savedAuth, savedSettings, auth, settings, 'lockProfileOnStartup') && (
              <EditedTag />
            )}
          </div>
          <HoverTip
            tip="Opens a dedicated standalone password window and suspends all main browser windows whenever you launch this browser profile."
            align="right"
          >
            <ToggleSwitch
              checked={Boolean(settings.lockProfileOnStartup)}
              onChange={(v) => onUpdateSettings({ lockProfileOnStartup: v })}
              ariaLabel="Lock browser profile on startup"
            />
          </HoverTip>
        </div>

        <div className="px-5 py-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-sm font-medium">
              Lock extension settings with Master Password
            </span>
            {isSecurityFieldEdited(savedAuth, savedSettings, auth, settings, 'lockSettingsWithMaster') && (
              <EditedTag />
            )}
          </div>
          <HoverTip
            tip="Requires your password to open Latch Settings and automatically re-locks settings using its inactivity timer."
            align="right"
          >
            <ToggleSwitch
              checked={Boolean(settings.lockSettingsWithMaster)}
              onChange={(v) => onUpdateSettings({ lockSettingsWithMaster: v })}
              ariaLabel="Lock extension settings with Master Password"
            />
          </HoverTip>
        </div>

        <div className="px-5 py-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-sm font-medium">
              Password-protect browser&rsquo;s Extensions page
            </span>
            {isSecurityFieldEdited(savedAuth, savedSettings, auth, settings, 'guardExtensionsPage') && (
              <EditedTag />
            )}
          </div>
          <HoverTip
            tip="Redirects your browser’s Extensions page to your lock screen to stop casual removal."
            align="right"
          >
            <ToggleSwitch
              checked={settings.guardExtensionsPage}
              onChange={(v) => onUpdateSettings({ guardExtensionsPage: v })}
              ariaLabel="Password-protect browser's Extensions page"
            />
          </HoverTip>
        </div>
      </div>

      {/* 3. Privacy */}
      <div className="rounded-2xl border border-[var(--latch-border)] bg-[var(--latch-surface)]/90 backdrop-blur-xl divide-y divide-[var(--latch-border)]">
        <div className="px-5 py-3.5 flex items-center justify-between gap-3">
          <h3 className="font-display font-semibold text-base">Privacy</h3>
        </div>

        <div className="px-5 py-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-sm font-medium">
              Pause tab activity &amp; silence audio when locked
            </span>
            {globalBadge}
            {isSecurityFieldEdited(savedAuth, savedSettings, auth, settings, 'muteAndPauseOnLock') && (
              <EditedTag />
            )}
          </div>
          <HoverTip
            tip="Global default: halts active page scripts, timers, background operations, and tab audio when a tab locks unless overridden per rule."
            align="right"
          >
            <ToggleSwitch
              checked={settings.muteAndPauseOnLock}
              onChange={(v) => onUpdateSettings({ muteAndPauseOnLock: v })}
              ariaLabel="Global default pause tab activity and silence audio when locked"
            />
          </HoverTip>
        </div>

        <div className="px-5 py-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-sm font-medium">
              Hide tab titles &amp; domain names
            </span>
            {globalBadge}
            {isSecurityFieldEdited(savedAuth, savedSettings, auth, settings, 'stealthGlobal') && (
              <EditedTag />
            )}
          </div>
          <HoverTip
            tip='Global default: replaces locked browser tab titles with "Locked Tab" and hides the website domain behind "Protected Tab" unless overridden per rule.'
            align="right"
          >
            <ToggleSwitch
              checked={Boolean(settings.stealthCloakGlobal || settings.stealthHideDomain)}
              onChange={(v) =>
                onUpdateSettings({ stealthCloakGlobal: v, stealthHideDomain: v })
              }
              ariaLabel="Global default hide tab titles and domain names"
            />
          </HoverTip>
        </div>
      </div>

      {/* 3. Master Password */}
      {!recoveringMaster ? (
        <form
          onSubmit={handleSaveMaster}
          className="rounded-2xl border border-[var(--latch-border)] bg-[var(--latch-surface)]/90 backdrop-blur-xl p-5 space-y-3.5"
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="font-display font-semibold text-base">Master Password</h3>
              {isSecurityFieldEdited(savedAuth, savedSettings, auth, settings, 'masterPassword') && (
                <EditedTag />
              )}
            </div>
            <div className="flex items-center gap-3">
              {hasMaster && hasQuestions && (
                <button
                  type="button"
                  onClick={() => {
                    setErrorMsg(null);
                    setRecoveryError(null);
                    setRecoveryAnswers(auth.securityQuestions.map(() => ''));
                    setRecoveringMaster(true);
                  }}
                  className="text-xs font-medium text-[var(--latch-muted)] hover:text-[var(--latch-text)] cursor-pointer"
                >
                  Forgot password?
                </button>
              )}
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--latch-muted)]">
                <KeyRound className="w-3.5 h-3.5" />
                {hasMaster ? 'Configured' : 'Not Set'}
              </span>
            </div>
          </div>

          <div className="w-full max-w-lg mx-auto space-y-3 pt-1">
            <div className="w-full flex flex-col gap-2.5">
              {hasMaster && (
                <HoverTip
                  tip="Your main password that unlocks any protected website, tab, or settings page."
                  className="w-full"
                >
                  <div className="w-full">
                    <CompactPasswordField
                      value={currentPassword}
                      onChange={setCurrentPassword}
                      placeholder="Current Password"
                    />
                  </div>
                </HoverTip>
              )}
              <HoverTip
                tip="Your main password that unlocks any protected website, tab, or settings page."
                className="w-full"
              >
                <div className="w-full rounded-xl border border-transparent bg-[var(--latch-surface-2)] divide-y divide-[var(--latch-border)] overflow-hidden focus-within:border-[var(--latch-accent)]/70 transition-colors">
                  <CompactPasswordField
                    grouped
                    value={newPassword}
                    onChange={setNewPassword}
                    placeholder={hasMaster ? 'New Password' : 'Create Password'}
                    inputRef={newMasterInputRef}
                  />
                  <CompactPasswordField
                    grouped
                    value={confirmPassword}
                    onChange={setConfirmPassword}
                    placeholder="Confirm Password"
                  />
                </div>
              </HoverTip>
            </div>

            <div className="flex items-center justify-between gap-3 pt-0.5">
              <div>
                {errorMsg && <p className="text-xs text-red-500">{errorMsg}</p>}
              </div>
              <button
                type="submit"
                style={{
                  backgroundColor: 'var(--latch-accent)',
                  color: 'var(--latch-accent-fg)',
                }}
                className="rounded-full py-2 px-5 text-xs font-semibold hover:brightness-110 transition-all cursor-pointer"
              >
                {hasMaster ? 'Update' : 'Save'}
              </button>
            </div>
          </div>
        </form>
      ) : (
        <form
          onSubmit={handleRecoverMasterWithQuestions}
          className="rounded-2xl border border-[var(--latch-border)] bg-[var(--latch-surface)]/90 backdrop-blur-xl p-5 space-y-3.5"
        >
          <div className="flex items-center justify-between">
            <h3 className="font-display font-semibold text-base">Reset Master Password</h3>
            <button
              type="button"
              onClick={() => setRecoveringMaster(false)}
              className="text-xs font-medium text-[var(--latch-muted)] hover:text-[var(--latch-text)] cursor-pointer"
            >
              Cancel
            </button>
          </div>

          <div className="w-full max-w-lg mx-auto space-y-3 pt-1">
            <div className="flex flex-col gap-3">
              {auth.securityQuestions.map((item, idx) => (
                <div key={idx} className="space-y-1.5">
                  <div className="px-1 text-xs text-[var(--latch-muted)] font-medium">
                    {item.question}
                  </div>
                  <input
                    type="text"
                    value={recoveryAnswers[idx] || ''}
                    onChange={(e) => {
                      const next = [...recoveryAnswers];
                      next[idx] = e.target.value;
                      setRecoveryAnswers(next);
                    }}
                    placeholder="Answer"
                    className="w-full rounded-xl border border-transparent bg-[var(--latch-surface-2)] px-3.5 py-2.5 text-sm outline-none focus:border-[var(--latch-accent)]/70 transition-colors"
                  />
                </div>
              ))}
            </div>

            <div className="rounded-xl border border-transparent bg-[var(--latch-surface-2)] divide-y divide-[var(--latch-border)] overflow-hidden focus-within:border-[var(--latch-accent)]/70 transition-colors">
              <CompactPasswordField
                grouped
                value={newPassword}
                onChange={setNewPassword}
                placeholder="New Master Password"
              />
              <CompactPasswordField
                grouped
                value={confirmPassword}
                onChange={setConfirmPassword}
                placeholder="Confirm New Password"
              />
            </div>

            <div className="flex items-center justify-between gap-3 pt-0.5">
              <div>{recoveryError && <p className="text-xs text-red-500">{recoveryError}</p>}</div>
              <button
                type="submit"
                style={{
                  backgroundColor: 'var(--latch-accent)',
                  color: 'var(--latch-accent-fg)',
                }}
                className="rounded-full py-2 px-5 text-xs font-semibold hover:brightness-110 transition-all cursor-pointer"
              >
                Verify &amp; Reset
              </button>
            </div>
          </div>
        </form>
      )}

      {/* 4. Recovery Questions */}
      <form
        onSubmit={handleSaveQuestions}
        className="rounded-2xl border border-[var(--latch-border)] bg-[var(--latch-surface)]/90 backdrop-blur-xl p-5 space-y-3.5"
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="font-display font-semibold text-base">
              Recovery Questions
            </h3>
            {isSecurityFieldEdited(savedAuth, savedSettings, auth, settings, 'securityQuestions') && (
              <EditedTag />
            )}
          </div>
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--latch-muted)]">
            <HelpCircle className="w-3.5 h-3.5" />
            {hasQuestions ? '2 Questions Set' : 'Not Set'}
          </span>
        </div>

        <div className="w-full max-w-lg mx-auto space-y-4 pt-1">
          <div className="w-full space-y-4">
            <HoverTip
              tip="Fallback recovery if you ever forget your Master Password or a website's Custom Password. Answers are salted and hashed locally."
              className="w-full"
            >
              <div className="w-full rounded-xl border border-transparent bg-[var(--latch-surface-2)] divide-y divide-[var(--latch-border)] overflow-hidden focus-within:border-[var(--latch-accent)]/70 transition-colors">
                <LatchSelect
                  value={q1}
                  options={SECURITY_QUESTION_PRESETS.map((preset) => ({
                    value: preset,
                    label: preset,
                  }))}
                  onChange={setQ1}
                  ariaLabel="Recovery Question 1"
                  variant="grouped"
                />
                <input
                  type="text"
                  value={a1}
                  onChange={(e) => setA1(e.target.value)}
                  placeholder={hasQuestions ? 'New answer 1' : 'Answer 1'}
                  className="w-full bg-transparent px-3.5 py-2.5 text-sm outline-none"
                />
              </div>
            </HoverTip>

            <HoverTip
              tip="Fallback recovery if you ever forget your Master Password or a website's Custom Password. Answers are salted and hashed locally."
              className="w-full"
            >
              <div className="w-full rounded-xl border border-transparent bg-[var(--latch-surface-2)] divide-y divide-[var(--latch-border)] overflow-hidden focus-within:border-[var(--latch-accent)]/70 transition-colors">
                <LatchSelect
                  value={q2}
                  options={SECURITY_QUESTION_PRESETS.map((preset) => ({
                    value: preset,
                    label: preset,
                  }))}
                  onChange={setQ2}
                  ariaLabel="Recovery Question 2"
                  variant="grouped"
                />
                <input
                  type="text"
                  value={a2}
                  onChange={(e) => setA2(e.target.value)}
                  placeholder={hasQuestions ? 'New answer 2' : 'Answer 2'}
                  className="w-full bg-transparent px-3.5 py-2.5 text-sm outline-none"
                />
              </div>
            </HoverTip>
          </div>

          {hasMaster && hasQuestions && (
            <CompactPasswordField
              value={sqMasterCheck}
              onChange={setSqMasterCheck}
              placeholder="Current Password"
            />
          )}

          <div className="flex items-center justify-between gap-3 pt-0.5">
            <div>
              {sqError && <p className="text-xs text-red-500">{sqError}</p>}
            </div>
            <button
              type="submit"
              style={{
                backgroundColor: 'var(--latch-accent)',
                color: 'var(--latch-accent-fg)',
              }}
              className="rounded-full py-2 px-5 text-xs font-semibold hover:brightness-110 transition-all cursor-pointer"
            >
              {hasQuestions ? 'Update Questions' : 'Save Questions'}
            </button>
          </div>
        </div>
      </form>

      {/* 5. OS-Level Extension Removal Lock */}
      <div className="rounded-2xl border border-[var(--latch-border)] bg-[var(--latch-surface)]/90 backdrop-blur-xl p-5 space-y-3.5 text-xs text-[var(--latch-muted)]">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="font-display font-semibold text-base text-[var(--latch-text)]">
              OS-Level Extension Removal Lock
            </h3>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <LatchSelect<PolicyOs>
                value={policyOs}
                options={[
                  { value: 'windows', label: 'Windows' },
                  { value: 'macos', label: 'macOS' },
                  { value: 'linux', label: 'Linux' },
                ]}
                onChange={(nextOs) => {
                  setPolicyOs(nextOs);
                  setScriptCopied(false);
                  setRemoveScriptCopied(false);
                }}
                ariaLabel="Select operating system for OS policy"
                menuAlign="right"
                className="w-[132px] h-[34px] py-0 px-3"
              />
              <LatchSelect<ChromiumPolicyTarget>
                value={policyBrowser}
                options={[
                  { value: 'chrome', label: 'Google Chrome' },
                  { value: 'edge', label: 'Microsoft Edge' },
                  { value: 'brave', label: 'Brave' },
                  { value: 'vivaldi', label: 'Vivaldi' },
                  { value: 'opera', label: 'Opera / Opera GX' },
                  { value: 'chromium', label: 'Chromium' },
                ]}
                onChange={(nextBrowser) => {
                  setPolicyBrowser(nextBrowser);
                  setScriptCopied(false);
                  setRemoveScriptCopied(false);
                }}
                ariaLabel="Target Chromium browser for OS policy"
                menuAlign="right"
                className="w-[180px] h-[34px] py-0 px-3"
              />
            </div>
          </div>
          <p className="leading-relaxed">
            Enforce Latch with your browser&rsquo;s <strong className="text-[var(--latch-text)] font-medium">ExtensionSettings</strong> OS policy so &ldquo;Remove&rdquo; and the disable toggle stay locked. Inside the installed extension&rsquo;s Settings page, Latch detects its 32-character Store ID automatically; in this web preview, enter your Store Extension ID or URL below.
          </p>
        </div>

        <input
          type="text"
          value={extensionIdInput}
          onChange={(e) => {
            setExtensionIdInput(normalizeExtensionId(e.target.value));
            setPolicyError(null);
          }}
          placeholder="Store Extension ID (32 chars) or Chrome Web Store URL"
          className="w-full rounded-xl border border-transparent bg-[var(--latch-surface-2)] px-3.5 py-2 text-xs text-[var(--latch-text)] outline-none focus:border-[var(--latch-accent)]/70"
        />

        {policyError && (
          <p className="text-[11px] font-medium text-red-500">{policyError}</p>
        )}

        {policyBrowser === 'opera' && (
          <p className="text-[11px] text-amber-500">
            Note: Opera / Opera GX does not support Chromium enterprise ExtensionSettings OS policies. Use Chrome, Edge, Brave, Vivaldi, or Chromium for OS-level removal locking.
          </p>
        )}

        <div className="flex flex-wrap gap-2">
          {policyOs === 'windows' && (
            <>
              <button
                type="button"
                onClick={handleCopyPolicyScript}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-[var(--latch-border)] font-medium text-[var(--latch-text)] hover:bg-[var(--latch-surface-2)] cursor-pointer"
              >
                {scriptCopied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{scriptCopied ? 'Copied PowerShell' : 'Copy PowerShell'}</span>
              </button>
              <button
                type="button"
                onClick={() => downloadPolicyTemplate('windows-ps1')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-[var(--latch-border)] font-medium text-[var(--latch-text)] hover:bg-[var(--latch-surface-2)] cursor-pointer"
              >
                <Terminal className="w-3.5 h-3.5" />
                <span>PowerShell (.ps1)</span>
              </button>
              <button
                type="button"
                onClick={() => downloadPolicyTemplate('windows')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-[var(--latch-border)] font-medium text-[var(--latch-text)] hover:bg-[var(--latch-surface-2)] cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Registry (.reg)</span>
              </button>
            </>
          )}

          {policyOs === 'macos' && (
            <>
              <button
                type="button"
                onClick={handleCopyPolicyScript}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-[var(--latch-border)] font-medium text-[var(--latch-text)] hover:bg-[var(--latch-surface-2)] cursor-pointer"
              >
                {scriptCopied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{scriptCopied ? 'Copied Terminal Script' : 'Copy Terminal Script'}</span>
              </button>
              <button
                type="button"
                onClick={() => downloadPolicyTemplate('macos-sh')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-[var(--latch-border)] font-medium text-[var(--latch-text)] hover:bg-[var(--latch-surface-2)] cursor-pointer"
              >
                <Terminal className="w-3.5 h-3.5" />
                <span>Script (.sh)</span>
              </button>
              <button
                type="button"
                onClick={() => downloadPolicyTemplate('macos-mobileconfig')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-[var(--latch-border)] font-medium text-[var(--latch-text)] hover:bg-[var(--latch-surface-2)] cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Profile (.mobileconfig)</span>
              </button>
              <button
                type="button"
                onClick={() => downloadPolicyTemplate('macos-plist')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-[var(--latch-border)] font-medium text-[var(--latch-text)] hover:bg-[var(--latch-surface-2)] cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Plist (.plist)</span>
              </button>
            </>
          )}

          {policyOs === 'linux' && (
            <>
              <button
                type="button"
                onClick={handleCopyPolicyScript}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-[var(--latch-border)] font-medium text-[var(--latch-text)] hover:bg-[var(--latch-surface-2)] cursor-pointer"
              >
                {scriptCopied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{scriptCopied ? 'Copied Terminal Script' : 'Copy Terminal Script'}</span>
              </button>
              <button
                type="button"
                onClick={() => downloadPolicyTemplate('linux-sh')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-[var(--latch-border)] font-medium text-[var(--latch-text)] hover:bg-[var(--latch-surface-2)] cursor-pointer"
              >
                <Terminal className="w-3.5 h-3.5" />
                <span>Script (.sh)</span>
              </button>
              <button
                type="button"
                onClick={() => downloadPolicyTemplate('linux')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-[var(--latch-border)] font-medium text-[var(--latch-text)] hover:bg-[var(--latch-surface-2)] cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Policy (policies.json)</span>
              </button>
            </>
          )}
          <button
            type="button"
            onClick={handleCopyRemoveScript}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-[var(--latch-border)] font-medium text-[var(--latch-muted)] hover:border-red-500/40 hover:bg-red-500/10 hover:text-red-500 cursor-pointer transition-colors"
          >
            {removeScriptCopied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Trash2 className="w-3.5 h-3.5" />}
            <span>{removeScriptCopied ? 'Copied Remove Script' : 'Copy Remove Script'}</span>
          </button>
        </div>

        {showScriptPreview &&
          (scriptMode === 'remove' || /^[a-p]{32}$/.test(normalizeExtensionId(extensionIdInput))) &&
          typeof document !== 'undefined' &&
          createPortal(
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="policy-script-modal-title"
              onClick={() => setShowScriptPreview(false)}
              className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-black/50 backdrop-blur-md"
            >
              <div
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-[640px] max-h-[85vh] flex flex-col gap-3.5 rounded-2xl border border-[var(--latch-border)] bg-[var(--latch-surface)] p-5 shadow-2xl text-xs text-[var(--latch-muted)]"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className={`w-8 h-8 rounded-xl inline-flex items-center justify-center shrink-0 ${
                        scriptMode === 'remove'
                          ? 'bg-red-500/10 text-red-500'
                          : 'bg-[var(--latch-surface-2)] text-[var(--latch-accent)]'
                      }`}
                    >
                      {scriptMode === 'remove' ? (
                        <Trash2 className="w-4 h-4" />
                      ) : (
                        <Terminal className="w-4 h-4" />
                      )}
                    </span>
                    <div className="min-w-0">
                      <h4
                        id="policy-script-modal-title"
                        className="font-display font-semibold text-sm text-[var(--latch-text)] leading-tight"
                      >
                        {scriptMode === 'remove'
                          ? `Remove Policy Script — ${CHROMIUM_POLICY_TARGETS[policyBrowser].label}`
                          : `${policyOs === 'windows' ? 'PowerShell' : 'Terminal'} Script — ${CHROMIUM_POLICY_TARGETS[policyBrowser].label}`}
                      </h4>
                      <p className="text-[11px] text-[var(--latch-muted)] mt-0.5">
                        {scriptMode === 'remove'
                          ? policyOs === 'windows'
                            ? `Copied to clipboard · Run in Windows PowerShell (as Administrator) to remove ${CHROMIUM_POLICY_TARGETS[policyBrowser].label}'s policy`
                            : policyOs === 'macos'
                              ? `Copied to clipboard · Run in macOS Terminal (prompts for password) to remove ${CHROMIUM_POLICY_TARGETS[policyBrowser].label}'s policy`
                              : `Copied to clipboard · Run in Linux Terminal (prompts for sudo) to remove ${CHROMIUM_POLICY_TARGETS[policyBrowser].label}'s policy`
                          : policyOs === 'windows'
                            ? `Copied to clipboard · Run in Windows PowerShell (as Administrator) — closes ${CHROMIUM_POLICY_TARGETS[policyBrowser].label} when applied`
                            : policyOs === 'macos'
                              ? `Copied to clipboard · Run in macOS Terminal (prompts for password) — quits ${CHROMIUM_POLICY_TARGETS[policyBrowser].label} when applied`
                              : `Copied to clipboard · Run in Linux Terminal (prompts for sudo) — closes ${CHROMIUM_POLICY_TARGETS[policyBrowser].label} when applied`}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowScriptPreview(false)}
                    aria-label="Close script popup"
                    className="w-7 h-7 rounded-lg inline-flex items-center justify-center text-[var(--latch-muted)] hover:bg-[var(--latch-surface-2)] hover:text-[var(--latch-text)] cursor-pointer shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <pre className="m-0 flex-1 min-h-0 overflow-auto rounded-xl border border-[var(--latch-border)] bg-[var(--latch-surface-2)] p-3.5 font-mono text-[11.5px] leading-relaxed text-[var(--latch-text)] select-all">
                  <code>
                    {scriptMode === 'remove'
                      ? buildPolicyRemoveScript(policyOs, CHROMIUM_POLICY_TARGETS[policyBrowser])
                      : buildPolicyCommandScript(
                          policyOs,
                          CHROMIUM_POLICY_TARGETS[policyBrowser],
                          normalizeExtensionId(extensionIdInput),
                          CHROME_WEBSTORE_UPDATE_URL,
                          false
                        )}
                  </code>
                </pre>

                <div className="flex items-center justify-end gap-2 pt-0.5">
                  <button
                    type="button"
                    onClick={async () => {
                      const targetCfg = CHROMIUM_POLICY_TARGETS[policyBrowser];
                      const script =
                        scriptMode === 'remove'
                          ? buildPolicyRemoveScript(policyOs, targetCfg)
                          : buildPolicyCommandScript(
                              policyOs,
                              targetCfg,
                              normalizeExtensionId(extensionIdInput),
                              CHROME_WEBSTORE_UPDATE_URL,
                              false
                            );
                      try {
                        await navigator.clipboard.writeText(script);
                        setModalScriptCopied(true);
                        window.setTimeout(() => setModalScriptCopied(false), 2000);
                      } catch {}
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-[var(--latch-border)] font-medium text-[var(--latch-text)] hover:bg-[var(--latch-surface-2)] cursor-pointer"
                  >
                    {modalScriptCopied ? (
                      <Check className="w-3.5 h-3.5 text-emerald-500" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span>{modalScriptCopied ? 'Copied' : 'Copy Again'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowScriptPreview(false)}
                    style={{
                      backgroundColor: 'var(--latch-accent)',
                      color: 'var(--latch-accent-fg)',
                    }}
                    className="inline-flex items-center px-4 py-2 rounded-full font-semibold cursor-pointer"
                  >
                    Done
                  </button>
                </div>
              </div>
            </div>,
            document.body
          )}

        {onOpenOsLockHelp && (
          <div className="pt-1 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => onOpenOsLockHelp(policyOs, policyBrowser)}
              style={{ color: 'var(--latch-accent)' }}
              className="inline-flex items-center gap-1 text-xs font-medium hover:underline cursor-pointer"
            >
              <span>View OS lock setup instructions in Help</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
