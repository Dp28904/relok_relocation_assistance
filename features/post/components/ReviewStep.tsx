"use client";

import React from 'react';
import { CheckCircle2, Pencil } from 'lucide-react';
import { buildDetails, effectiveAddress, effectiveTitle, formKindName, parseAmount, problems, type PostingForm } from '../lib/form';
import { placeFacts } from '@/lib/listing-options';
import type { Step } from '../hooks/usePostingWizard';
import { Button, ButtonLink } from '@/components/ui/Button';
import { FormAlert } from '@/components/ui/Input';
import { rupees } from '@/lib/format';
import { formatRupees, type BillingConfig } from '@/lib/billing';
import { PaymentPanel } from '@/features/billing/PaymentPanel';

export function ReviewStep({
  form,
  onEdit,
  onPublish,
  onFinish,
  busy,
  error,
  progress,
  listingId,
  billing,
}: {
  form: PostingForm;
  onEdit: (step: Step) => void;
  onPublish: () => void;
  onFinish: () => void;
  busy: boolean;
  error: string;
  progress: { done: number; total: number } | null;
  listingId: string | null;
  /** Paid-listing settings; null while loading or when the owner has no fee to pay. */
  billing?: BillingConfig | null;
}) {
  const issues = problems(form);
  const billable = !!billing?.enabled && form.postedBy !== 'tenant' && !listingId;
  const failed = form.photos.filter((p) => p.status === 'failed').length;
  const cover = form.photos[0];
  const sections = Array.from(new Set(form.photos.map((p) => p.category)));

  const placeRows: [string, string, Step][] = placeFacts(buildDetails(form), form.gender)
    .filter(([label]) => label !== 'Type')
    .map(([label, value]) => [label, value, (label === 'Posted by' ? 1 : 2) as Step]);

  const rows: [string, string, Step][] = [
    ['Type', formKindName(form), 1],
    ['Rent', `${rupees(parseAmount(form.rent))} per month`, 1],
    ['Deposit', parseAmount(form.deposit) ? rupees(parseAmount(form.deposit)) : 'None', 1],
    ['Available', form.availableFrom || 'Now', 1],
    ['Place', `${form.locality || 'No area chosen'}, ${form.city}`, 5],
    ['Address', effectiveAddress(form), 5],
    ...placeRows,
    ['Amenities', form.amenities.length ? form.amenities.join(', ') : 'None selected', 3],
    ['Who can stay', form.gender === 'Any' ? 'Anyone' : form.gender === 'Female' ? 'Women only' : 'Men only', 4],
  ];

  return (
    <div className="space-y-6">
      <div className="overflow-hidden rounded-xl border border-line">
        {cover?.preview && (
          // (plain img: this is a local preview URL)
          <img src={cover.preview} alt="Cover photo" className="aspect-[16/7] w-full object-cover" />
        )}
        <div className="p-4">
          <h3 className="text-base font-semibold text-ink">{effectiveTitle(form)}</h3>
          <p className="mt-1 text-sm text-muted">
            {form.photos.length === 0
              ? 'No photos yet. You can still publish, but people look at photos first.'
              : `${form.photos.length} photo${form.photos.length === 1 ? '' : 's'} in ${sections.length} area${sections.length === 1 ? '' : 's'}: ${sections.join(', ')}`}
          </p>
        </div>
      </div>

      <dl className="divide-y divide-line rounded-xl border border-line">
        {rows.map(([label, value, step]) => (
          <div key={label} className="flex items-start justify-between gap-4 px-4 py-3 text-sm">
            <dt className="w-28 shrink-0 text-muted">{label}</dt>
            <dd className="min-w-0 flex-1 break-words text-ink">{value}</dd>
            {!listingId && (
              <button type="button" onClick={() => onEdit(step)} aria-label={`Edit ${label}`} className="text-muted hover:text-ink cursor-pointer">
                <Pencil className="size-4" aria-hidden />
              </button>
            )}
          </div>
        ))}
      </dl>

      {issues.length > 0 && !listingId && (
        <FormAlert>
          {issues[0].message}{' '}
          <button type="button" className="font-medium underline cursor-pointer" onClick={() => onEdit(issues[0].step)}>
            Fix it
          </button>
        </FormAlert>
      )}
      {error && <FormAlert tone={listingId ? 'info' : 'error'}>{error}</FormAlert>}

      {progress && (
        <div aria-live="polite">
          <div className="h-2 overflow-hidden rounded-full bg-canvas">
            <div className="h-full rounded-full bg-brand transition-all" style={{ width: `${(progress.done / progress.total) * 100}%` }} />
          </div>
          <p className="mt-1.5 text-sm text-muted">
            Uploading photos: {progress.done} of {progress.total}
          </p>
        </div>
      )}

      {billable && billing && (
        <p role="note" className="rounded-lg border border-line bg-canvas px-4 py-3 text-sm text-body">
          {billing.free_slot_available ? (
            <>
              <strong className="text-ink">Your first listing is free for {billing.period_days} days.</strong> After that, keeping a listing live costs{' '}
              {formatRupees(billing.price_paise)} for each {billing.period_days} days. Any further listing is {formatRupees(billing.price_paise)} before it goes live.
            </>
          ) : (
            <>
              <strong className="text-ink">This listing goes live after a payment of {formatRupees(billing.price_paise)}</strong> for {billing.period_days} days. You will pay on the next screen
              and it goes live once we confirm the payment.
            </>
          )}
        </p>
      )}

      <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
        {listingId && failed > 0 && !busy && (
          <Button variant="secondary" fullWidth={false} onClick={onFinish}>
            Finish without {failed === 1 ? 'that photo' : 'those photos'}
          </Button>
        )}
        <Button size="lg" fullWidth={false} isLoading={busy} disabled={!listingId && issues.length > 0} onClick={onPublish}>
          {listingId ? 'Retry photos' : 'Publish listing'}
        </Button>
      </div>
    </div>
  );
}

export function PublishedView({
  listingId,
  photoCount,
  onAnother,
  needsPayment = false,
  billing,
}: {
  listingId: string | null;
  photoCount: number;
  onAnother: () => void;
  /** Saved but not live: waiting for its payment. */
  needsPayment?: boolean;
  billing?: BillingConfig | null;
}) {
  if (needsPayment && listingId && billing) {
    return (
      <div className="mx-auto flex max-w-xl flex-col gap-5 px-4 py-10">
        <div className="text-center">
          <h2 className="text-xl font-semibold text-ink">Saved. One step left to go live</h2>
          <p className="mt-1 text-sm text-muted">
            Your listing is saved{photoCount > 0 ? ` with ${photoCount} photo${photoCount === 1 ? '' : 's'}` : ''} but nobody can see it until the {formatRupees(billing.price_paise)} payment is confirmed.
            You can leave and pay later from My places.
          </p>
        </div>
        <PaymentPanel propertyId={listingId} billing={billing} payment={null} />
        <div className="flex flex-col gap-2 sm:flex-row sm:justify-center">
          <ButtonLink href="/places" variant="secondary" size="lg">
            Go to My places
          </ButtonLink>
          <Button variant="secondary" size="lg" fullWidth={false} onClick={onAnother}>
            Post another room
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center px-4 py-10 text-center">
      <span className="flex size-12 items-center justify-center rounded-full bg-brand-soft text-brand">
        <CheckCircle2 className="size-6" aria-hidden />
      </span>
      <h2 className="mt-4 text-xl font-semibold text-ink">Your listing is live</h2>
      <p className="mt-1 max-w-sm text-sm text-muted">
        People in your city can now find it
        {photoCount > 0 ? ` with ${photoCount} photo${photoCount === 1 ? '' : 's'}` : ''}. When someone is interested,
        they&apos;ll message you in Messages.
      </p>
      <div className="mt-6 flex flex-col gap-2 sm:flex-row">
        {listingId && (
          <ButtonLink href={`/rooms/${listingId}`} size="lg">
            View my listing
          </ButtonLink>
        )}
        <Button variant="secondary" size="lg" fullWidth={false} onClick={onAnother}>
          Post another room
        </Button>
      </div>
    </div>
  );
}
