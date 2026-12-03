"use client";

import React, { useState } from 'react';
import { sendFeedback } from '@/actions/support.actions';
import { Button } from '@/components/ui/Button';
import { FormAlert, inputClasses } from '@/components/ui/Input';

const KINDS = [
  { id: 'problem', label: 'Something is not working' },
  { id: 'idea', label: 'An idea' },
  { id: 'other', label: 'Something else' },
] as const;

/** Signed-in members only. Staff read these in the admin Inbox. */
export function FeedbackForm() {
  const [category, setCategory] = useState<(typeof KINDS)[number]['id']>('problem');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    const res = await sendFeedback({ category, message, page: document.referrer ? new URL(document.referrer).pathname : undefined });
    setBusy(false);
    if (res.success) {
      setSent(true);
      setMessage('');
    } else setError(res.error);
  };

  if (sent) {
    return (
      <div role="status" className="rounded-xl border border-line bg-canvas p-5 text-sm text-body">
        <p className="font-medium text-ink">Thank you, we read every message.</p>
        <button type="button" onClick={() => setSent(false)} className="mt-2 text-brand hover:underline cursor-pointer">
          Send another
        </button>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      {error && <FormAlert>{error}</FormAlert>}
      <fieldset>
        <legend className="mb-2 text-sm font-medium text-ink">What is it about?</legend>
        <div className="flex flex-wrap gap-2">
          {KINDS.map((k) => (
            <label key={k.id} className={`cursor-pointer rounded-lg border px-3 py-1.5 text-sm ${category === k.id ? 'border-brand bg-brand-soft text-ink' : 'border-line bg-white text-body hover:bg-canvas'}`}>
              <input type="radio" name="category" value={k.id} checked={category === k.id} onChange={() => setCategory(k.id)} className="sr-only" />
              {k.label}
            </label>
          ))}
        </div>
      </fieldset>
      <label className="flex flex-col gap-1.5 text-sm font-medium text-ink">
        Tell us more
        <textarea
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          rows={4}
          maxLength={2000}
          required
          placeholder="What happened, or what would make Relok better for you?"
          className={`${inputClasses} h-auto py-2 font-normal`}
        />
      </label>
      <Button type="submit" isLoading={busy} fullWidth={false}>
        Send feedback
      </Button>
    </form>
  );
}
