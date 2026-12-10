import React, { useRef, useState } from 'react';
import { ArrowRight, Eye, EyeOff, KeyRound, Upload } from 'lucide-react';
import { SECURITY_QUESTION_PRESETS } from '../data/presets';
import { SecurityQuestionItem } from '../types/latch';
import { generateSalt, hashSecret } from '../utils/crypto';
import { LatchLogo } from './LatchLogo';
import { LatchSelect } from './LatchSelect';

interface FirstRunSetupCardProps {
  onCompleteSetup: (password: string, questions: SecurityQuestionItem[]) => Promise<void>;
  onRestoreBackup?: (raw: unknown) => { ok: boolean; message: string };
}

export const FirstRunSetupCard: React.FC<FirstRunSetupCardProps> = ({
  onCompleteSetup,
  onRestoreBackup,
}) => {
  const [masterPass, setMasterPass] = useState('');
  const [confirmPass, setConfirmPass] = useState('');
  const [showPass, setShowPass] = useState(false);

  const [q1, setQ1] = useState(SECURITY_QUESTION_PRESETS[0]);
  const [q2, setQ2] = useState(SECURITY_QUESTION_PRESETS[1]);
  const [a1, setA1] = useState('');
  const [a2, setA2] = useState('');

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const backupInputRef = useRef<HTMLInputElement | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setErrorMsg(null);
    setInfoMsg(null);

    const trimmedPass = masterPass.trim();
    if (trimmedPass.length < 4) {
      setErrorMsg('Master Password must be at least 4 characters.');
      return;
    }
    if (trimmedPass !== confirmPass) {
      setErrorMsg('Passwords do not match.');
      return;
    }
    if (q1 === q2) {
      setErrorMsg('Choose two different recovery questions.');
      return;
    }
    const normA1 = a1.trim().toLowerCase();
    const normA2 = a2.trim().toLowerCase();
    if (normA1.length < 2 || normA2.length < 2) {
      setErrorMsg('Recovery answers must be at least 2 characters.');
      return;
    }

    setSubmitting(true);
    try {
      const items: SecurityQuestionItem[] = await Promise.all(
        [
          { q: q1, a: normA1 },
          { q: q2, a: normA2 },
        ].map(async ({ q, a }) => {
          const salt = generateSalt();
          const answerHash = await hashSecret(a, salt);
          return { question: q, answerHash, answerSalt: salt };
        })
      );
      await onCompleteSetup(trimmedPass, items);
    } finally {
      setSubmitting(false);
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !onRestoreBackup) return;
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      const parsed = JSON.parse(await file.text());
      const res = onRestoreBackup(parsed);
      if (!res.ok) {
        setErrorMsg(res.message);
      } else {
        setInfoMsg('Backup loaded. Set a Master Password & Recovery Questions below if not included.');
      }
    } catch {
      setErrorMsg('Invalid JSON backup file.');
    }
  };

  return (
    <div className="min-h-[calc(100vh-140px)] flex items-center justify-center py-6">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-[520px] rounded-2xl border border-[var(--latch-border)] bg-[var(--latch-surface)]/92 backdrop-blur-2xl p-6 sm:p-8 shadow-[0_24px_64px_rgba(0,0,0,0.22)] space-y-6"
      >
        <div className="flex items-start gap-3.5">
          <LatchLogo size={36} className="shrink-0 mt-0.5" />
          <div className="min-w-0 space-y-1">
            <h1 className="font-display text-lg font-semibold tracking-tight">
              Complete First-Time Setup
            </h1>
            <p className="text-xs leading-relaxed text-[var(--latch-muted)]">
              Create your Master Password and 2 Recovery Questions to activate Latch. All rules start turned off until you enable them.
            </p>
          </div>
        </div>

        {/* Master Password */}
        <div className="space-y-2.5">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[var(--latch-muted)]">
            <KeyRound className="w-3.5 h-3.5" style={{ color: 'var(--latch-accent)' }} />
            <span>Master Password</span>
          </div>
          <div className="space-y-2">
            <div className="w-full rounded-xl border border-transparent bg-[var(--latch-surface-2)] flex items-center focus-within:border-[var(--latch-accent)]/70 transition-colors">
              <input
                type={showPass ? 'text' : 'password'}
                value={masterPass}
                onChange={(e) => {
                  setMasterPass(e.target.value);
                  if (errorMsg) setErrorMsg(null);
                }}
                placeholder="Create Master Password (4+ characters)"
                autoFocus
                className="flex-1 min-w-0 bg-transparent pl-3.5 pr-1.5 py-2.5 text-sm outline-none"
              />
              <button
                type="button"
                onClick={() => setShowPass((v) => !v)}
                aria-label={showPass ? 'Hide password' : 'Show password'}
                className="px-3 py-2.5 text-[var(--latch-muted)] hover:text-[var(--latch-text)] transition-colors cursor-pointer shrink-0"
              >
                {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            <div className="w-full rounded-xl border border-transparent bg-[var(--latch-surface-2)] flex items-center focus-within:border-[var(--latch-accent)]/70 transition-colors">
              <input
                type={showPass ? 'text' : 'password'}
                value={confirmPass}
                onChange={(e) => {
                  setConfirmPass(e.target.value);
                  if (errorMsg) setErrorMsg(null);
                }}
                placeholder="Confirm Master Password"
                className="flex-1 min-w-0 bg-transparent pl-3.5 pr-1.5 py-2.5 text-sm outline-none"
              />
              <button
                type="button"
                onClick={() => setShowPass((v) => !v)}
                aria-label={showPass ? 'Hide password' : 'Show password'}
                className="px-3 py-2.5 text-[var(--latch-muted)] hover:text-[var(--latch-text)] transition-colors cursor-pointer shrink-0"
              >
                {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>
        </div>

        {/* Recovery Questions */}
        <div className="space-y-2.5">
          <div className="text-xs font-semibold uppercase tracking-wider text-[var(--latch-muted)]">
            Recovery Questions
          </div>
          <div className="space-y-3">
            <div className="rounded-xl border border-transparent bg-[var(--latch-surface-2)] divide-y divide-[var(--latch-border)] overflow-hidden focus-within:border-[var(--latch-accent)]/70 transition-colors">
              <LatchSelect
                value={q1}
                options={SECURITY_QUESTION_PRESETS.map((preset) => ({
                  value: preset,
                  label: preset,
                }))}
                onChange={(val) => {
                  setQ1(val);
                  if (errorMsg) setErrorMsg(null);
                }}
                ariaLabel="Recovery Question 1"
                variant="grouped"
              />
              <input
                type="text"
                value={a1}
                onChange={(e) => {
                  setA1(e.target.value);
                  if (errorMsg) setErrorMsg(null);
                }}
                placeholder="Answer 1 (2+ characters)"
                className="w-full bg-transparent px-3.5 py-2.5 text-sm outline-none"
              />
            </div>

            <div className="rounded-xl border border-transparent bg-[var(--latch-surface-2)] divide-y divide-[var(--latch-border)] overflow-hidden focus-within:border-[var(--latch-accent)]/70 transition-colors">
              <LatchSelect
                value={q2}
                options={SECURITY_QUESTION_PRESETS.map((preset) => ({
                  value: preset,
                  label: preset,
                }))}
                onChange={(val) => {
                  setQ2(val);
                  if (errorMsg) setErrorMsg(null);
                }}
                ariaLabel="Recovery Question 2"
                variant="grouped"
              />
              <input
                type="text"
                value={a2}
                onChange={(e) => {
                  setA2(e.target.value);
                  if (errorMsg) setErrorMsg(null);
                }}
                placeholder="Answer 2 (2+ characters)"
                className="w-full bg-transparent px-3.5 py-2.5 text-sm outline-none"
              />
            </div>
          </div>
        </div>

        {(errorMsg || infoMsg) && (
          <p className={`text-xs font-medium ${errorMsg ? 'text-red-500' : 'text-emerald-500'}`}>
            {errorMsg || infoMsg}
          </p>
        )}

        <div className="space-y-3 pt-1">
          <button
            type="submit"
            disabled={submitting}
            style={{
              backgroundColor: 'var(--latch-accent)',
              color: 'var(--latch-accent-fg)',
            }}
            className="w-full inline-flex items-center justify-center gap-2 rounded-full py-3 px-6 text-sm font-semibold hover:brightness-110 transition-all cursor-pointer disabled:opacity-60"
          >
            <span>{submitting ? 'Saving setup...' : 'Complete Setup & Continue'}</span>
            <ArrowRight className="w-4 h-4" />
          </button>

          {onRestoreBackup && (
            <div className="flex justify-center">
              <input
                ref={backupInputRef}
                type="file"
                accept=".json,application/json"
                onChange={handleImportFile}
                className="hidden"
                aria-label="Restore Latch backup JSON"
              />
              <button
                type="button"
                onClick={() => backupInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--latch-muted)] hover:text-[var(--latch-text)] transition-colors cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Restore from backup (.json)</span>
              </button>
            </div>
          )}
        </div>
      </form>
    </div>
  );
};
