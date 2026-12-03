"use client";

import React, { useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { updatePassword } from '@/actions/auth.actions';
import { Button, ButtonLink } from '@/components/ui/Button';
import { Input, FormAlert } from '@/components/ui/Input';

/** Opened from the reset email (via /auth/callback), which signs the user in for this step. */
export function ResetPasswordForm() {
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (password.length < 8 || password.length > 72) return setError('Use 8 to 72 characters.');
    if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) return setError('Use at least one letter and one number.');
    if (password !== confirmPassword) return setError('The two passwords don’t match.');

    setIsLoading(true);
    try {
      const res = await updatePassword({ password, confirmPassword });
      if (res.success) setDone(true);
      else setError(res.error);
    } catch {
      setError('Could not reach the server. Check your connection and try again.');
    }
    setIsLoading(false);
  };

  if (done) {
    return (
      <div className="space-y-6">
        <div className="rounded-xl border border-line p-6 text-center">
          <span className="mx-auto flex size-11 items-center justify-center rounded-full bg-brand-soft text-brand">
            <CheckCircle2 className="size-5" aria-hidden />
          </span>
          <h2 className="mt-4 text-base font-semibold text-ink">Password updated</h2>
          <p className="mt-1.5 text-sm text-muted">You’ve been signed out on your other devices.</p>
        </div>
        <ButtonLink href="/home" size="lg" fullWidth>
          Continue to Relok
        </ButtonLink>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4" noValidate>
      {error && <FormAlert>{error}</FormAlert>}
      <Input
        label="New password"
        type="password"
        autoComplete="new-password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        helperText="8–72 characters, with at least one letter and one number."
        required
      />
      <Input
        label="Confirm new password"
        type="password"
        autoComplete="new-password"
        value={confirmPassword}
        onChange={(e) => setConfirmPassword(e.target.value)}
        required
      />
      <Button type="submit" size="lg" isLoading={isLoading} disabled={!password || !confirmPassword}>
        Save new password
      </Button>
    </form>
  );
}
