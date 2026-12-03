"use client";

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ShieldCheck } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { Button } from '@/components/ui/Button';
import { FormAlert, inputClasses } from '@/components/ui/Input';

type Step =
  | { kind: 'loading' }
  | { kind: 'verify'; factorId: string }
  | { kind: 'enroll'; factorId: string; qr: string; secret: string }
  | { kind: 'failed'; message: string };

/**
 * Two-step verification for admins and moderators, with an authenticator app (Google Authenticator,
 * Microsoft Authenticator, Authy, 1Password…). First visit: scan a QR code and enter the first code.
 * After that: enter the 6-digit code each time you sign in. The server and the database both refuse
 * the admin area until the session has passed this step.
 */
export function MfaGate() {
  const router = useRouter();
  const [step, setStep] = useState<Step>({ kind: 'loading' });
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const started = useRef(false);

  const start = useCallback(async () => {
    setStep({ kind: 'loading' });
    const supabase = createClient();
    const { data, error: listError } = await supabase.auth.mfa.listFactors();
    if (listError || !data) return setStep({ kind: 'failed', message: 'Could not check two-step verification. Please reload the page.' });

    const verified = data.totp[0];
    if (verified) return setStep({ kind: 'verify', factorId: verified.id });

    // A half-finished set-up from an earlier visit would block a new one: remove it first.
    for (const f of data.all.filter((x) => x.factor_type === 'totp' && x.status === 'unverified')) {
      await supabase.auth.mfa.unenroll({ factorId: f.id });
    }
    const { data: enrolled, error: enrollError } = await supabase.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'Relok staff' });
    if (enrollError || !enrolled) {
      return setStep({
        kind: 'failed',
        message: /disabled|not enabled/i.test(enrollError?.message ?? '')
          ? 'Two-step verification is switched off for this project. Turn on TOTP under Authentication → Multi-factor in the Supabase dashboard.'
          : 'Could not start the set-up. Please reload the page.',
      });
    }
    setStep({ kind: 'enroll', factorId: enrolled.id, qr: `data:image/svg+xml;utf-8,${enrolled.totp.qr_code}`, secret: enrolled.totp.secret });
  }, []);

  useEffect(() => {
    // Once only: two overlapping set-ups would each delete the other's half-finished factor.
    if (started.current) return;
    started.current = true;
    void start();
  }, [start]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (step.kind !== 'verify' && step.kind !== 'enroll') return;
    setBusy(true);
    setError('');
    const { error: verifyError } = await createClient().auth.mfa.challengeAndVerify({ factorId: step.factorId, code: code.replace(/\s/g, '') });
    setBusy(false);
    if (verifyError) {
      setError('That code did not work. Check the time on your phone and try the newest code.');
      setCode('');
      return;
    }
    router.replace('/admin');
    router.refresh();
  };

  return (
    <div className="mx-auto max-w-md space-y-5 rounded-xl border border-line bg-white p-6">
      <div className="flex items-center gap-3">
        <span className="grid size-10 place-items-center rounded-full bg-brand-soft text-brand"><ShieldCheck className="size-5" aria-hidden /></span>
        <div>
          <h1 className="text-lg font-semibold text-ink">{step.kind === 'enroll' ? 'Set up two-step verification' : 'Enter your code'}</h1>
          <p className="text-sm text-muted">The admin area needs a second step, because it can see and change everything.</p>
        </div>
      </div>

      {step.kind === 'loading' && <p className="text-sm text-muted">One moment…</p>}
      {step.kind === 'failed' && (
        <>
          <FormAlert>{step.message}</FormAlert>
          <Button variant="secondary" fullWidth={false} onClick={() => void start()}>Try again</Button>
        </>
      )}

      {step.kind === 'enroll' && (
        <ol className="list-decimal space-y-3 pl-5 text-sm text-body">
          <li>Install an authenticator app on your phone, such as Google Authenticator or Authy.</li>
          <li>
            Scan this code with the app.
            <div className="mt-2 inline-block rounded-lg border border-line bg-white p-2">
              <img src={step.qr} alt="QR code for your authenticator app" className="size-40" />
            </div>
            <details className="mt-2 text-xs text-muted">
              <summary className="cursor-pointer">Can&rsquo;t scan? Enter the key by hand</summary>
              <code className="mt-1 block select-all break-all rounded bg-canvas p-2 font-mono text-ink">{step.secret}</code>
            </details>
          </li>
          <li>Type the 6-digit code the app shows.</li>
        </ol>
      )}

      {(step.kind === 'verify' || step.kind === 'enroll') && (
        <form onSubmit={submit} className="space-y-3" noValidate>
          {error && <FormAlert>{error}</FormAlert>}
          <label className="flex flex-col gap-1.5 text-sm font-medium text-ink">
            6-digit code
            <input
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/[^\d\s]/g, '').slice(0, 7))}
              inputMode="numeric"
              autoComplete="one-time-code"
              autoFocus
              placeholder="123456"
              className={`${inputClasses} text-center font-mono text-lg tracking-[0.3em]`}
            />
          </label>
          <Button type="submit" isLoading={busy} disabled={code.replace(/\s/g, '').length < 6}>
            {step.kind === 'enroll' ? 'Turn on and continue' : 'Verify and continue'}
          </Button>
        </form>
      )}
    </div>
  );
}
