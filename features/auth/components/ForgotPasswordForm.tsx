"use client";

import React, { useRef, useState } from 'react';
import { MailCheck } from 'lucide-react';
import { requestPasswordReset } from '@/actions/auth.actions';
import { Button, ButtonLink } from '@/components/ui/Button';
import { Input, FormAlert } from '@/components/ui/Input';
import { Captcha, captchaEnabled, type CaptchaHandle } from '@/components/auth/Captcha';

export function ForgotPasswordForm() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const captchaRef = useRef<CaptchaHandle>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setIsLoading(true);
    try {
      const res = await requestPasswordReset({ email, captchaToken: captchaToken ?? undefined });
      captchaRef.current?.reset();
      if (res.success) setSent(true);
      else setError(res.error);
    } catch {
      setError('Could not reach the server. Check your connection and try again.');
    }
    setIsLoading(false);
  };

  if (sent) {
    return (
      <div className="space-y-6">
        <div className="rounded-xl border border-line p-6 text-center">
          <span className="mx-auto flex size-11 items-center justify-center rounded-full bg-brand-soft text-brand">
            <MailCheck className="size-5" aria-hidden />
          </span>
          <h2 className="mt-4 text-base font-semibold text-ink">Check your inbox</h2>
          <p className="mt-1.5 text-sm text-muted">
            If an account exists for <span className="font-medium text-ink">{email}</span>, we sent a link to set a new
            password. The link works once.
          </p>
        </div>
        <ButtonLink href="/login" variant="secondary" size="lg" fullWidth>
          Back to sign in
        </ButtonLink>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4" noValidate>
      {error && <FormAlert>{error}</FormAlert>}
      <Input
        label="Email"
        type="email"
        autoComplete="email"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        placeholder="you@example.com"
        required
      />
      <Captcha ref={captchaRef} onToken={setCaptchaToken} />
      <Button type="submit" size="lg" isLoading={isLoading} disabled={!email || (captchaEnabled && !captchaToken)}>
        Send reset link
      </Button>
    </form>
  );
}
