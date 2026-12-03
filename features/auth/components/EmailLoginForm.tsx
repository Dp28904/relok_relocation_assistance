"use client";

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { SafePath } from '@/lib/validators/common';
import { useRouter } from 'next/navigation';
import { signInWithEmail } from '@/actions/auth.actions';
import { Button } from '@/components/ui/Button';
import { Input, FormAlert } from '@/components/ui/Input';
import { Captcha, captchaEnabled, type CaptchaHandle } from '@/components/auth/Captcha';

// Messages for errors passed back in the URL by /auth/callback and the app shell.
const URL_ERRORS: Record<string, string> = {
  'link-expired': 'That link has expired or was already used. Sign in, or request a new link.',
  'provider-cancelled': 'Sign-in was cancelled. You can try again.',
  'missing-code': 'Sign-in could not be completed. Please try again.',
  suspended: 'This account is suspended. Contact safety@relok.in if you think this is a mistake.',
};

export function EmailLoginForm() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const captchaRef = useRef<CaptchaHandle>(null);

  useEffect(() => {
    const code = new URLSearchParams(window.location.search).get('error');
    if (code && URL_ERRORS[code]) setError(URL_ERRORS[code]);
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setIsLoading(true);
    try {
      const res = await signInWithEmail({ email, password, captchaToken: captchaToken ?? undefined });
      captchaRef.current?.reset();
      if (!res.success) {
        setError(res.error);
        setIsLoading(false);
        return;
      }
      // Return to the page the visitor came from, if it is a safe same-site path.
      const next = new URLSearchParams(window.location.search).get('next');
      const back = next && SafePath.safeParse(next).success ? next : null;
      router.replace(res.data.isAdmin ? '/admin' : res.data.needsOnboarding ? '/onboarding' : back ?? res.data.home);
      router.refresh();
    } catch {
      setError('Could not reach the server. Check your connection and try again.');
      setIsLoading(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4" noValidate>
      {error && (
        <FormAlert>
          {error}
          {/suspended/i.test(error) && (
            <>
              {' '}
              <Link href="/appeal" className="font-medium underline">Ask us to review it</Link>.
            </>
          )}
        </FormAlert>
      )}

      <Input
        label="Email"
        type="email"
        autoComplete="email"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        placeholder="you@example.com"
        required
      />

      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <label htmlFor="password" className="text-sm font-medium text-ink">
            Password
          </label>
          <Link href="/forgot-password" className="text-sm text-brand hover:underline">
            Forgot password?
          </Link>
        </div>
        <Input
          id="password"
          type={showPassword ? 'text' : 'password'}
          autoComplete="current-password"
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
      </div>

      <Captcha ref={captchaRef} onToken={setCaptchaToken} />

      <Button
        type="submit"
        size="lg"
        isLoading={isLoading}
        disabled={!email || !password || (captchaEnabled && !captchaToken)}
      >
        Sign in
      </Button>
    </form>
  );
}
