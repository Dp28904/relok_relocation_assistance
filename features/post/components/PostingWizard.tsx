"use client";

import React from 'react';
import { Check } from 'lucide-react';
import { usePostingWizard, type Step } from '../hooks/usePostingWizard';
import { problems } from '../lib/form';
import { PageHeader } from '@/components/layout/PageContainer';
import { Button } from '@/components/ui/Button';
import { BasicsStep, DetailsStep, LocationStep, PlaceStep, PreferencesStep } from './Steps';
import { PhotoStep } from './PhotoStep';
import { PublishedView, ReviewStep } from './ReviewStep';
import { getMyBilling } from '@/actions/billing.actions';
import { useServerData } from '@/hooks/useServerData';

const STEPS: { id: Exclude<Step, 'published'>; title: string; hint: string }[] = [
  { id: 1, title: 'Basics', hint: 'What it is, rent and dates' },
  { id: 2, title: 'The place', hint: 'Sharing, bathroom, meals, bills' },
  { id: 3, title: 'Details', hint: 'Description and amenities' },
  { id: 4, title: 'Rules', hint: 'Who can stay, house rules' },
  { id: 5, title: 'Location', hint: 'City, area and address' },
  { id: 6, title: 'Photos', hint: 'As many as you like' },
  { id: 'review', title: 'Review', hint: 'Check and publish' },
];

/**
 * Post a room. Only the monthly rent and the area are required; everything
 * else is optional and free-form. Photos have no limit.
 */
export function PostingWizard({ postedBy, userId }: { postedBy?: 'owner' | 'tenant'; userId?: string }) {
  const w = usePostingWizard(postedBy ? { postedBy } : {}, userId);
  const { step, form, update } = w;
  // Fees for owner listings (null until loaded; billing stays invisible while it is switched off).
  const billingData = useServerData(() => getMyBilling(), []).data;

  if (step === 'published') {
    return (
      <div className="rounded-xl border border-line bg-white">
        <PublishedView listingId={w.listingId} photoCount={form.photos.filter((p) => p.url).length} onAnother={w.reset} needsPayment={w.needsPayment} billing={billingData} />
      </div>
    );
  }

  const index = STEPS.findIndex((s) => s.id === step);
  const current = STEPS[index];
  const issue = problems(form).find((p) => p.step === step);
  // Once the listing exists, only the review step (photo retry) is available.
  const frozen = !!w.listingId;
  const go = (to: Step) => !frozen && w.setStep(to);

  return (
    <>
      <PageHeader
        title="Post a room"
        description="Only the rent and the area are required. Write everything else however you like, and add as many photos as you want."
      />

      {w.pendingDraft && (
        <div role="status" className="mb-5 flex flex-col gap-3 rounded-xl border border-line bg-white p-4 sm:flex-row sm:items-center">
          <p className="flex-1 text-sm text-body">
            <strong className="text-ink">You have an unfinished listing.</strong> Saved {new Date(w.pendingDraft.savedAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}. Photos are not saved, so you will add them again.
          </p>
          <div className="flex gap-2">
            <Button variant="secondary" size="sm" fullWidth={false} onClick={w.discardDraft}>Start fresh</Button>
            <Button size="sm" fullWidth={false} onClick={w.restoreDraft}>Continue where I left off</Button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[220px_1fr]">
        <nav aria-label="Steps" className="lg:sticky lg:top-6 lg:self-start">
          <ol className="flex gap-1 overflow-x-auto lg:flex-col">
            {STEPS.map((s, i) => {
              const active = s.id === step;
              const done = i < index;
              return (
                <li key={s.id} className="shrink-0">
                  <button
                    type="button"
                    onClick={() => go(s.id)}
                    disabled={frozen && !active}
                    aria-current={active ? 'step' : undefined}
                    className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left cursor-pointer disabled:cursor-default ${
                      active ? 'bg-brand-soft' : 'hover:bg-white'
                    }`}
                  >
                    <span
                      className={`flex size-6 shrink-0 items-center justify-center rounded-full border text-xs font-semibold ${
                        done ? 'border-brand bg-brand text-white' : active ? 'border-brand text-brand-ink' : 'border-line-strong text-muted'
                      }`}
                    >
                      {done ? <Check className="size-3.5" aria-hidden /> : i + 1}
                    </span>
                    <span className="min-w-0">
                      <span className={`block text-sm font-medium ${active ? 'text-brand-ink' : 'text-ink'}`}>{s.title}</span>
                      <span className="hidden truncate text-xs text-muted lg:block">{s.hint}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        </nav>

        <section className="rounded-xl border border-line bg-white p-5 sm:p-6">
          <h2 className="text-lg font-semibold text-ink">{current.title}</h2>
          <p className="mb-6 text-sm text-muted">{current.hint}</p>

          {step === 1 && <BasicsStep form={form} update={update} />}
          {step === 2 && <PlaceStep form={form} update={update} />}
          {step === 3 && <DetailsStep form={form} update={update} />}
          {step === 4 && <PreferencesStep form={form} update={update} />}
          {step === 5 && <LocationStep form={form} update={update} />}
          {step === 6 && (
            <PhotoStep photos={form.photos} onAdd={w.addPhotos} onRemove={w.removePhoto} onCover={w.makeCover} locked={w.busy} />
          )}
          {step === 'review' && (
            <ReviewStep
              form={form}
              onEdit={go}
              onPublish={w.publish}
              onFinish={w.finishWithoutFailed}
              busy={w.busy}
              error={w.error}
              progress={w.progress}
              listingId={w.listingId}
              billing={billingData}
            />
          )}

          {step !== 'review' && (
            <div className="mt-8 flex items-center justify-between gap-3 border-t border-line pt-4">
              <Button variant="ghost" fullWidth={false} disabled={index === 0} onClick={() => go(STEPS[index - 1].id)}>
                Back
              </Button>
              <div className="flex items-center gap-3">
                {issue && <span className="hidden text-sm text-muted sm:block">{issue.message}</span>}
                <Button fullWidth={false} disabled={!!issue} onClick={() => go(STEPS[index + 1].id)}>
                  {step === 6 ? (form.photos.length ? 'Review' : 'Skip photos and review') : 'Continue'}
                </Button>
              </div>
            </div>
          )}
          {step !== 'review' && issue && <p className="mt-2 text-sm text-muted sm:hidden">{issue.message}</p>}
        </section>
      </div>
    </>
  );
}
