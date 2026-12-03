"use client";

import React, { useState } from 'react';
import { submitAppeal } from '@/actions/support.actions';
import { Button } from '@/components/ui/Button';
import { FormAlert, Input, inputClasses } from '@/components/ui/Input';

/** For someone who is suspended and so cannot sign in. The answer is the same whether or not the email matches an account. */
export function AppealForm({ initialEmail = '' }: { initialEmail?: string }) {
  const [email, setEmail] = useState(initialEmail);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    const res = await submitAppeal({ email, message });
    setBusy(false);
    if (res.success) setSent(true);
    else setError(res.error);
  };

  if (sent) {
    return (
      <div role="status" className="rounded-xl border border-line bg-canvas p-5 text-sm text-body">
        <p className="font-medium text-ink">Thank you. We have your message.</p>
        <p className="mt-1.5">
          If this email belongs to a suspended account, a member of our team will review it and write back to you within two working days.
          You do not need to send it again.
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      {error && <FormAlert>{error}</FormAlert>}
      <Input label="The email you signed up with" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
      <label className="flex flex-col gap-1.5 text-sm font-medium text-ink">
        What should we know?
        <textarea
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          rows={5}
          maxLength={1500}
          required
          placeholder="Tell us what happened and why you think the suspension was a mistake."
          className={`${inputClasses} h-auto py-2 font-normal`}
        />
        <span className="text-xs font-normal text-muted">{message.length}/1500</span>
      </label>
      <Button type="submit" isLoading={busy} fullWidth={false}>
        Send for review
      </Button>
    </form>
  );
}
