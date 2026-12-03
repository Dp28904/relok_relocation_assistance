"use client";

import React, { useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { MailCheck } from 'lucide-react';
import { signUpWithEmail } from '@/actions/auth.actions';
import { Button } from '@/components/ui/Button';
import { Input, FormAlert } from '@/components/ui/Input';
import { Captcha, captchaEnabled, type CaptchaHandle } from '@/components/auth/Captcha';

/** Same rules as the server (lib/validators/schemas.ts), checked as the user types. */
function passwordProblems(password: string) {
  return [
    { ok: password.length >= 8 && password.length <= 72, text: '8 to 72 characters' },
    { ok: /[A-Za-z]/.test(password) && /\d/.test(password), text: 'At least one letter and one number' },
  ];
}

export function EmailSignupForm() {
  const router = useRouter();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [sentTo, setSentTo] = useState('');
  const [agreed, setAgreed] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const captchaRef = useRef<CaptchaHandle>(null);

  const rules = passwordProblems(password);
  const passwordOk = rules.every((r) => r.ok);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!name.trim()) return setError('Enter your full name.');
    if (!agreed) return setError('Please agree to the Terms and Privacy Policy to continue.');
    if (!passwordOk) return setError('Choose a password that meets the rules below.');

    setIsLoading(true);
    try {
      const res = await signUpWithEmail({
        email,
        password,
        full_name: name,
        captchaToken: captchaToken ?? undefined,
      });
      captchaRef.current?.reset();
      if (!res.success) {
        setError(res.error);
      } else if (res.data.needsVerification) {
        // Same message whether or not the address was already registered.
        setSentTo(email.trim().toLowerCase());
      } else {
        router.replace('/onboarding');
        router.refresh();
        return;
      }
    } catch {
      setError('Could not reach the server. Check your connection and try again.');
    }
    setIsLoading(false);
  };

  if (sentTo) {
    return (
      <div className="rounded-xl border border-line p-6 text-center">
        <span className="mx-auto flex size-11 items-center justify-center rounded-full bg-brand-soft text-brand">
          <MailCheck className="size-5" aria-hidden />
        </span>
        <h2 className="mt-4 text-base font-semibold text-ink">Check your inbox</h2>
        <p className="mt-1.5 text-sm text-muted">
          We sent a link to <span className="font-medium text-ink">{sentTo}</span>. Open it to finish creating your
          account. It can take a minute to arrive; check spam too.
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4" noValidate>
      {error && <FormAlert>{error}</FormAlert>}

      <Input label="Full name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} required />
      <Input
        label="Email"
        type="email"
        autoComplete="email"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        placeholder="you@example.com"
        required
      />
      <div className="space-y-2">
        <Input
          label="Password"
          type={showPassword ? 'text' : 'password'}
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
          trailing={
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              className="rounded px-2 py-1 text-xs font-medium text-muted hover:text-ink cursor-pointer"
            >
              {showPassword ? 'Hide' : 'Show'}
            </button>
          }
        />
        <ul className="space-y-1 text-xs">
          {rules.map((r) => (
            <li key={r.text} className={r.ok ? 'text-brand' : 'text-muted'}>
              {r.ok ? '✓' : '·'} {r.text}
            </li>
          ))}
        </ul>
      </div>

      <label className="flex cursor-pointer items-start gap-2.5 text-sm text-body">
        <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className="mt-0.5 size-4 accent-[var(--color-brand)]" />
        <span>
          I am 18 or older and agree to the{' '}
          <Link href="/terms" target="_blank" className="text-brand underline">Terms</Link> and{' '}
          <Link href="/privacy" target="_blank" className="text-brand underline">Privacy Policy</Link>.
        </span>
      </label>

      <Captcha ref={captchaRef} onToken={setCaptchaToken} />

      <Button
        type="submit"
        size="lg"
        isLoading={isLoading}
        disabled={!name || !email || !password || !agreed || (captchaEnabled && !captchaToken)}
      >
        Create account
      </Button>
    </form>
  );
}
