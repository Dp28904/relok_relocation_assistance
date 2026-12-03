"use client";

import React, { useState } from 'react';
import { signInWithProvider } from '@/actions/auth.actions';
import { Button } from '@/components/ui/Button';
import { FormAlert } from '@/components/ui/Input';

function GoogleMark() {
  return (
    <svg className="size-4" viewBox="0 0 24 24" aria-hidden>
      <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
      <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84A11 11 0 0 0 12 23z" />
      <path fill="#FBBC05" d="M5.84 14.09A6.6 6.6 0 0 1 5.49 12c0-.73.13-1.43.35-2.09V7.07H2.18a11 11 0 0 0 0 9.86l3.66-2.84z" />
      <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15A10.6 10.6 0 0 0 12 1 11 11 0 0 0 2.18 7.07l3.66 2.84C6.71 7.31 9.14 5.38 12 5.38z" />
    </svg>
  );
}

function FacebookMark() {
  return (
    <svg className="size-4" viewBox="0 0 24 24" fill="#1877F2" aria-hidden>
      <path d="M24 12.07C24 5.41 18.63 0 12 0S0 5.41 0 12.07C0 18.1 4.39 23.1 10.13 24v-8.44H7.08v-3.49h3.04V9.41c0-3.02 1.8-4.7 4.54-4.7 1.31 0 2.68.24 2.68.24v2.97h-1.5c-1.5 0-1.96.93-1.96 1.89v2.26h3.33l-.53 3.5h-2.8V24C19.62 23.1 24 18.1 24 12.07z" />
    </svg>
  );
}

/** Google / Facebook sign-in. Errors appear inline (e.g. provider not enabled yet). */
export function SocialAuthButtons() {
  const [pending, setPending] = useState<'google' | 'facebook' | null>(null);
  const [error, setError] = useState('');

  const start = async (provider: 'google' | 'facebook') => {
    setPending(provider);
    setError('');
    try {
      const res = await signInWithProvider({ provider });
      if (res.success) {
        window.location.href = res.data.url; // leaving the app for the provider
        return;
      }
      setError(res.error);
    } catch {
      setError('Could not reach the server. Check your connection and try again.');
    }
    setPending(null);
  };

  return (
    <div className="space-y-3">
      {error && <FormAlert>{error}</FormAlert>}
      <div className="grid grid-cols-2 gap-3">
        <Button variant="secondary" icon={<GoogleMark />} isLoading={pending === 'google'} disabled={!!pending} onClick={() => start('google')}>
          Google
        </Button>
        <Button variant="secondary" icon={<FacebookMark />} isLoading={pending === 'facebook'} disabled={!!pending} onClick={() => start('facebook')}>
          Facebook
        </Button>
      </div>
    </div>
  );
}
