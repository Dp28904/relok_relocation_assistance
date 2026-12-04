"use client";

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ShieldCheck, Smartphone } from 'lucide-react';
import { sendPhoneCode, verifyPhoneCode } from '@/actions/phone.actions';
import { signOut } from '@/actions/auth.actions';
import { useAction } from '@/hooks/useServerData';
import { Button } from '@/components/ui/Button';
import { FormAlert, inputClasses } from '@/components/ui/Input';
import { Logo } from '@/components/layout/Logo';
import { formatPhone, isOtp, normalizeIndianMobile } from '@/lib/phone';

const RESEND_AFTER = 30; // seconds

/** Two steps: the number, then the 6-digit code sent to it. */
export function VerifyPhoneForm({ next, testMode = false, changing = false }: { next: string; testMode?: boolean; changing?: boolean }) {
  const router = useRouter();
  const [phone, setPhone] = useState('');
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [wait, setWait] = useState(0);
  const send = useAction(sendPhoneCode);
  const verify = useAction(verifyPhoneCode);

  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  const normalized = normalizeIndianMobile(phone);

  const sendCode = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!normalized) return;
    const res = await send.run({ phone: normalized });
    if (res.success) {
      setSentTo(res.data.phone);
      setCode('');
      setWait(RESEND_AFTER);
    }
  };

  const check = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sentTo || !isOtp(code)) return;
    const res = await verify.run({ phone: sentTo, code });
    if (res.success) {
      router.replace(next);
      router.refresh();
    }
  };

  return (
    <div className="min-h-screen bg-canvas">
      <div className="mx-auto max-w-md px-5 py-8 sm:py-12">
        <Logo href="/" />
        <div className="mt-8 space-y-5 rounded-xl border border-line bg-white p-5 sm:p-6">
          <span className="flex size-11 items-center justify-center rounded-full bg-brand-soft text-brand">
            {sentTo ? <ShieldCheck className="size-5" aria-hidden /> : <Smartphone className="size-5" aria-hidden />}
          </span>

          {!sentTo ? (
            <form onSubmit={sendCode} className="space-y-4" noValidate>
              <div>
                <h1 className="text-xl font-semibold text-ink">{changing ? 'Change your mobile number' : 'Verify your mobile number'}</h1>
                <p className="mt-1 text-sm text-muted">
                  {changing ? 'We text a 6-digit code to the new number. Your current number stays until the new one is verified.' : 'One last step. We text you a 6-digit code.'}{' '}
                  Your number is never shown to other members; it keeps Relok free of fake accounts.
                </p>
              </div>
              <label className="flex flex-col gap-1.5">
                <span className="text-sm font-medium text-ink">Mobile number</span>
                <span className="flex items-stretch">
                  <span className="flex items-center rounded-l-lg border border-r-0 border-line bg-canvas px-3 text-sm text-body">+91</span>
                  <input
                    className={`${inputClasses} rounded-l-none`}
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel-national"
                    placeholder="98765 43210"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    maxLength={16}
                    aria-describedby="phone-hint"
                  />
                </span>
                <span id="phone-hint" className="text-xs text-muted">An Indian mobile number, 10 digits.</span>
              </label>
              {phone.trim().length >= 10 && !normalized && <FormAlert>That does not look like an Indian mobile number.</FormAlert>}
              {send.error && <FormAlert>{send.error}</FormAlert>}
              <Button type="submit" size="lg" isLoading={send.isPending} disabled={!normalized}>
                Send code
              </Button>
            </form>
          ) : (
            <form onSubmit={check} className="space-y-4" noValidate>
              <div>
                <h1 className="text-xl font-semibold text-ink">Enter the code</h1>
                <p className="mt-1 text-sm text-muted">
                  We sent a 6-digit code to <span className="font-medium text-ink">{formatPhone(sentTo)}</span>.
                </p>
              </div>
              {testMode && (
                <FormAlert tone="info">Test mode: no SMS is sent. Use the code 123456.</FormAlert>
              )}
              <label className="flex flex-col gap-1.5">
                <span className="text-sm font-medium text-ink">6-digit code</span>
                <input
                  className={`${inputClasses} tracking-[0.4em]`}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  autoFocus
                />
              </label>
              {verify.error && <FormAlert>{verify.error}</FormAlert>}
              {send.error && <FormAlert>{send.error}</FormAlert>}
              <Button type="submit" size="lg" isLoading={verify.isPending} disabled={!isOtp(code)}>
                Verify and continue
              </Button>
              <div className="flex items-center justify-between text-sm">
                <button type="button" className="text-muted hover:text-ink cursor-pointer" onClick={() => { setSentTo(null); setCode(''); }}>
                  Change number
                </button>
                <button
                  type="button"
                  className="font-medium text-brand hover:underline disabled:text-faint disabled:no-underline cursor-pointer"
                  disabled={wait > 0 || send.isPending}
                  onClick={() => sendCode()}
                >
                  {wait > 0 ? `Send again in ${wait}s` : 'Send the code again'}
                </button>
              </div>
            </form>
          )}
        </div>
        {changing ? (
          <button type="button" onClick={() => router.replace('/profile')} className="mt-4 text-sm text-muted hover:text-ink cursor-pointer">
            Back to profile
          </button>
        ) : (
          <button
            type="button"
            onClick={async () => { await signOut(); router.replace('/login'); router.refresh(); }}
            className="mt-4 text-sm text-muted hover:text-ink cursor-pointer"
          >
            Sign out
          </button>
        )}
      </div>
    </div>
  );
}
