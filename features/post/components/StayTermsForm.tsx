"use client";

import React, { useState } from 'react';
import { Sofa } from 'lucide-react';
import { removeStayTerms, saveStayTerms } from '@/actions/property.actions';
import { Button } from '@/components/ui/Button';
import { FormAlert, Input, selectClasses } from '@/components/ui/Input';
import { HOUSEKEEPING, STAY_INCLUDES, type Housekeeping, type StayInclude, type StayTerms } from '@/lib/stays';

const num = (v: string) => (v.trim() === '' ? null : Number(v.replace(/[^\d]/g, '')));

/**
 * "Offer as a furnished monthly stay" (migration 036). For people relocating for work: one all-inclusive monthly
 * price, what it covers, and the minimum stay. Shows up in Explore under "Furnished monthly stays".
 */
export function StayTermsForm({ propertyId, initial, rent }: { propertyId: string; initial: StayTerms | null; rent: number }) {
  const [on, setOn] = useState(!!initial);
  const [furnished, setFurnished] = useState<'full' | 'semi'>(initial?.furnished_level ?? 'full');
  const [price, setPrice] = useState(String(initial?.monthly_price ?? rent));
  const [includes, setIncludes] = useState<StayInclude[]>(initial?.includes ?? ['electricity', 'water', 'wifi', 'maintenance']);
  const [wifi, setWifi] = useState(initial?.wifi_mbps ? String(initial.wifi_mbps) : '');
  const [power, setPower] = useState(initial?.power_backup ?? false);
  const [housekeeping, setHousekeeping] = useState<Housekeeping>(initial?.housekeeping ?? 'weekly');
  const [kitchen, setKitchen] = useState(initial?.kitchen ?? true);
  const [minMonths, setMinMonths] = useState(String(initial?.min_months ?? 1));
  const [maxMonths, setMaxMonths] = useState(initial?.max_months ? String(initial.max_months) : '');
  const [gst, setGst] = useState(initial?.gst_invoice ?? false);
  const [foreign, setForeign] = useState(initial?.foreign_guests_ok ?? false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');

  const toggle = (k: StayInclude) => setIncludes((all) => (all.includes(k) ? all.filter((x) => x !== k) : [...all, k]));

  const save = async () => {
    setBusy(true);
    setError('');
    setSaved('');
    const res = await saveStayTerms({
      propertyId, furnishedLevel: furnished, monthlyPrice: num(price) ?? 0, includes, wifiMbps: num(wifi), powerBackup: power,
      housekeeping, kitchen, minMonths: num(minMonths) ?? 1, maxMonths: num(maxMonths), gstInvoice: gst, foreignGuestsOk: foreign,
    });
    setBusy(false);
    if (res.success) setSaved('Saved. It now shows under "Furnished monthly stays" in Explore.');
    else setError(res.error);
  };

  const stop = async () => {
    setBusy(true);
    setError('');
    const res = await removeStayTerms({ propertyId });
    setBusy(false);
    if (res.success) {
      setOn(false);
      setSaved('It is no longer offered as a furnished stay.');
    } else setError(res.error);
  };

  const check = 'size-4 accent-brand';

  return (
    <section className="space-y-4 rounded-xl border border-line bg-white p-5">
      <div className="flex items-start gap-3">
        <Sofa className="mt-0.5 size-5 shrink-0 text-brand" aria-hidden />
        <div className="flex-1">
          <h2 className="text-base font-semibold text-ink">Furnished monthly stay</h2>
          <p className="mt-0.5 text-sm text-muted">
            People moving to GIFT City, Infocity or Sanand for work look for a ready home they can rent by the month, with one price that covers everything.
          </p>
        </div>
      </div>
      {saved && <FormAlert tone="success">{saved}</FormAlert>}
      {error && <FormAlert>{error}</FormAlert>}

      {!on ? (
        <Button variant="secondary" fullWidth={false} onClick={() => { setOn(true); setSaved(''); }}>Offer this as a furnished monthly stay</Button>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <Input label="All-inclusive price per month, ₹" inputMode="numeric" value={price} onChange={(e) => setPrice(e.target.value)} maxLength={8} />
            <label className="flex flex-col gap-1.5 text-sm font-medium text-ink">
              Furnishing
              <select value={furnished} onChange={(e) => setFurnished(e.target.value as 'full' | 'semi')} className={`${selectClasses} w-full font-normal`}>
                <option value="full">Fully furnished (move in with a suitcase)</option>
                <option value="semi">Semi-furnished</option>
              </select>
            </label>
            <Input label="Shortest stay, months" inputMode="numeric" value={minMonths} onChange={(e) => setMinMonths(e.target.value)} maxLength={2} helperText="At least 1. Nightly stays are not allowed yet." />
            <Input label="Longest stay, months (optional)" inputMode="numeric" value={maxMonths} onChange={(e) => setMaxMonths(e.target.value)} maxLength={2} />
            <Input label="Wi-Fi speed, Mbps (optional)" inputMode="numeric" value={wifi} onChange={(e) => setWifi(e.target.value)} maxLength={5} />
            <label className="flex flex-col gap-1.5 text-sm font-medium text-ink">
              Housekeeping
              <select value={housekeeping} onChange={(e) => setHousekeeping(e.target.value as Housekeeping)} className={`${selectClasses} w-full font-normal`}>
                {HOUSEKEEPING.map((h) => <option key={h.key} value={h.key}>{h.label}</option>)}
              </select>
            </label>
          </div>

          <fieldset>
            <legend className="text-sm font-medium text-ink">The monthly price includes</legend>
            <div className="mt-2 flex flex-wrap gap-2">
              {STAY_INCLUDES.map((i) => (
                <button key={i.key} type="button" aria-pressed={includes.includes(i.key)} onClick={() => toggle(i.key)}
                  className={`rounded-full border px-3 py-1.5 text-sm transition-colors cursor-pointer ${includes.includes(i.key) ? 'border-brand bg-brand-soft text-ink' : 'border-line text-body hover:bg-canvas'}`}>
                  {i.label}
                </button>
              ))}
            </div>
          </fieldset>

          <div className="grid gap-2 text-sm text-body sm:grid-cols-2">
            <label className="flex items-center gap-2"><input type="checkbox" className={check} checked={kitchen} onChange={(e) => setKitchen(e.target.checked)} /> Kitchen guests can use</label>
            <label className="flex items-center gap-2"><input type="checkbox" className={check} checked={power} onChange={(e) => setPower(e.target.checked)} /> Power backup</label>
            <label className="flex items-center gap-2"><input type="checkbox" className={check} checked={gst} onChange={(e) => setGst(e.target.checked)} /> I can give a GST invoice (companies ask for it)</label>
            <label className="flex items-center gap-2"><input type="checkbox" className={check} checked={foreign} onChange={(e) => setForeign(e.target.checked)} /> Foreign guests welcome (I will do the police form for them)</label>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button fullWidth={false} isLoading={busy} onClick={save}>Save stay details</Button>
            {initial && <Button variant="secondary" fullWidth={false} disabled={busy} onClick={stop}>Stop offering as a stay</Button>}
          </div>
        </>
      )}
    </section>
  );
}
