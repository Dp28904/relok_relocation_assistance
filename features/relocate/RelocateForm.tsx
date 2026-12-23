"use client";

import React, { useState } from 'react';
import Link from 'next/link';
import { Building2, UserRound } from 'lucide-react';
import { submitRelocationRequest } from '@/actions/relocation.actions';
import { Button } from '@/components/ui/Button';
import { FormAlert, Input, inputClasses, selectClasses } from '@/components/ui/Input';
import { parseAmount } from '@/features/post/lib/form';
import { RELOCATION_SERVICES, WORKPLACES, type RelocationService } from '@/lib/relocation';

const toInt = (v: string) => parseAmount(v) ?? undefined;

export interface RelocatePrefill {
  name?: string;
  email?: string;
  phone?: string;
  /** The area they were exploring, e.g. "Sector 21, Gandhinagar". */
  area?: string;
  roomType?: string;
  budget?: number;
}

/** "Request a place" (migration 031), for signed-in members. Filled in from their profile and what they were exploring. */
export function RelocateForm({ source, prefill = {} }: { source?: string; prefill?: RelocatePrefill }) {
  const [kind, setKind] = useState<'employee' | 'hr'>('employee');
  const [name, setName] = useState(prefill.name ?? '');
  const [email, setEmail] = useState(prefill.email ?? '');
  const [phone, setPhone] = useState(prefill.phone ?? '');
  const [company, setCompany] = useState('');
  // Coming from Explore, the area they searched is where they want to live.
  const [workplace, setWorkplace] = useState<string>(prefill.area ? 'Other' : 'GIFT City');
  const [otherWorkplace, setOtherWorkplace] = useState(prefill.area ?? '');
  const [arrival, setArrival] = useState('');
  const [people, setPeople] = useState('1');
  const [family, setFamily] = useState('');
  const [budget, setBudget] = useState(prefill.budget ? String(prefill.budget) : '');
  const [months, setMonths] = useState('');
  const [services, setServices] = useState<RelocationService[]>(['house_search']);
  const [notes, setNotes] = useState(prefill.roomType ? `Looking for: ${prefill.roomType}` : '');
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);

  const toggle = (s: RelocationService) =>
    setServices((all) => (all.includes(s) ? all.filter((x) => x !== s) : [...all, s]));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!consent) return setError('Please agree so we can contact you.');
    setBusy(true);
    const res = await submitRelocationRequest({
      requesterKind: kind,
      contactName: name,
      email,
      phone,
      company: company || undefined,
      workplace: workplace === 'Other' ? otherWorkplace : workplace,
      arrivalDate: arrival || undefined,
      people: kind === 'hr' ? toInt(people) ?? 1 : 1,
      familySize: kind === 'employee' ? toInt(family) : undefined,
      budgetMonthly: toInt(budget),
      stayMonths: toInt(months),
      services,
      notes: notes || undefined,
      source,
      consent: true,
    });
    setBusy(false);
    if (res.success) setSent(true);
    else setError(res.error);
  };

  if (sent) {
    return (
      <div role="status" className="rounded-xl border border-line bg-canvas p-5 text-sm text-body">
        <p className="font-medium text-ink">Thank you. We have your request.</p>
        <p className="mt-1.5">
          Someone from the Relok team will call you within one working day to understand what you need and share a plan and price.
          You do not need to send it again.
        </p>
      </div>
    );
  }

  const today = new Date().toISOString().slice(0, 10);

  return (
    <form onSubmit={submit} className="space-y-5" noValidate>
      {error && <FormAlert>{error}</FormAlert>}

      <div role="radiogroup" aria-label="Who is asking" className="grid grid-cols-2 gap-2">
        {([
          ['employee', 'I am moving', 'For me or my family', UserRound],
          ['hr', 'I am HR or admin', 'Moving staff to the area', Building2],
        ] as const).map(([id, label, hint, Icon]) => (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={kind === id}
            onClick={() => setKind(id)}
            className={`rounded-lg border p-3 text-left text-sm transition-colors cursor-pointer ${kind === id ? 'border-brand bg-brand-soft' : 'border-line hover:bg-canvas'}`}
          >
            <Icon className={`size-4 ${kind === id ? 'text-brand' : 'text-muted'}`} aria-hidden />
            <span className="mt-1.5 block font-medium text-ink">{label}</span>
            <span className="block text-xs text-muted">{hint}</span>
          </button>
        ))}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Input label="Your name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={100} />
        <Input
          label={kind === 'hr' ? 'Company' : 'Company (optional)'}
          autoComplete="organization"
          value={company}
          onChange={(e) => setCompany(e.target.value)}
          maxLength={120}
          required={kind === 'hr'}
        />
        <Input label="Work email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required maxLength={254} />
        <Input label="Mobile number" type="tel" autoComplete="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} required maxLength={20} helperText="Indian or international, with country code" />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <label className="flex flex-col gap-1.5 text-sm font-medium text-ink">
          {prefill.area ? 'Area or workplace' : 'Where you will work'}
          <select value={workplace} onChange={(e) => setWorkplace(e.target.value)} className={`${selectClasses} w-full font-normal`}>
            {WORKPLACES.map((w) => <option key={w} value={w}>{w === 'Other' && prefill.area ? 'Another area' : w}</option>)}
          </select>
        </label>
        {workplace === 'Other' && (
          <Input label={prefill.area ? 'Area you want to live in' : 'Workplace'} value={otherWorkplace} onChange={(e) => setOtherWorkplace(e.target.value)} maxLength={80} required />
        )}
        <Input label="Arriving on (optional)" type="date" min={today} value={arrival} onChange={(e) => setArrival(e.target.value)} />
        {kind === 'hr' ? (
          <Input label="How many people" inputMode="numeric" value={people} onChange={(e) => setPeople(e.target.value)} maxLength={3} />
        ) : (
          <Input label="Family size (optional)" inputMode="numeric" value={family} onChange={(e) => setFamily(e.target.value)} maxLength={2} helperText="Including you" />
        )}
        <Input label="Monthly rent budget, ₹ (optional)" inputMode="numeric" value={budget} onChange={(e) => setBudget(e.target.value)} maxLength={9} />
        <Input label="Stay length in months (optional)" inputMode="numeric" value={months} onChange={(e) => setMonths(e.target.value)} maxLength={2} />
      </div>

      <fieldset>
        <legend className="text-sm font-medium text-ink">What do you need help with?</legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {RELOCATION_SERVICES.map((s) => {
            const on = services.includes(s.key);
            return (
              <button
                key={s.key}
                type="button"
                aria-pressed={on}
                onClick={() => toggle(s.key)}
                className={`rounded-full border px-3 py-1.5 text-sm transition-colors cursor-pointer ${on ? 'border-brand bg-brand-soft text-ink' : 'border-line text-body hover:bg-canvas'}`}
              >
                {s.label}
              </button>
            );
          })}
        </div>
      </fieldset>

      <label className="flex flex-col gap-1.5 text-sm font-medium text-ink">
        Anything else? (optional)
        <textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          rows={3}
          maxLength={1500}
          placeholder="Areas you like, office timings, pets, school needs, languages spoken…"
          className={`${inputClasses} h-auto py-2 font-normal`}
        />
      </label>

      <label className="flex items-start gap-2 text-sm text-body">
        <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-0.5 size-4 accent-brand" />
        <span>
          Relok may call, WhatsApp and email me about this request. My details are used only for this and deleted after 18 months if we do not work together. See the{' '}
          <Link href="/privacy" className="text-brand hover:underline">privacy policy</Link>.
        </span>
      </label>

      <Button type="submit" size="lg" isLoading={busy} fullWidth={false}>
        Send request
      </Button>
    </form>
  );
}
