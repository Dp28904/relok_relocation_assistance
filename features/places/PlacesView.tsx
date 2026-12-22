"use client";

import React, { useState } from 'react';
import Link from 'next/link';
import { Building2, Sparkles, CalendarCheck, CalendarClock, Eye, Heart, KeyRound, MessageSquare, Pencil, Phone, Plus, UserPlus, Wallet } from 'lucide-react';
import { getMyPlaces, setResidentStatus } from '@/actions/residents.actions';
import { setListingLifecycle, updateProperty } from '@/actions/property.actions';
import { freshnessOf } from '@/lib/listing-freshness';
import { formatRupees } from '@/lib/billing';
import { PaymentPanel } from '@/features/billing/PaymentPanel';
import { useServerData } from '@/hooks/useServerData';
import { PageHeader } from '@/components/layout/PageContainer';
import { Badge } from '@/components/ui/Badge';
import { Button, ButtonLink } from '@/components/ui/Button';
import { FormAlert } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { EmptyState, Skeleton } from '@/components/common/EmptyState';
import { SERVICES } from '@/lib/listing-options';
import { rupees, shortDate } from '@/lib/format';
import type { OwnedPlace, PlaceResident } from '@/lib/types/owner';
import { ResidentDialog } from './ResidentDialog';
import { BoostPanel } from './BoostPanel';

const TYPE: Record<string, string> = { PG: 'PG', Hostel: 'Hostel', Apartment: 'Flat', 'Independent Room': 'Private room', 'Co-Living': 'Shared room' };

/** Whole days from today to a date (negative = in the past). */
const daysTo = (iso: string) => Math.round((new Date(`${iso}T00:00:00`).getTime() - new Date(new Date().toDateString()).getTime()) / 86_400_000);

function Lease({ end }: { end: string | null }) {
  if (!end) return <span className="text-faint">No end date</span>;
  const d = daysTo(end);
  if (d < 0) return <Badge tone="danger">Agreement ended {-d} day{-d === 1 ? '' : 's'} ago</Badge>;
  if (d <= 60) return <Badge tone="warn">Ends in {d} day{d === 1 ? '' : 's'}</Badge>;
  return <span className="text-body">Until {shortDate(end)}</span>;
}

function Stat({ icon: Icon, label, value, hint, alert }: { icon: typeof Wallet; label: string; value: React.ReactNode; hint?: string; alert?: boolean }) {
  return (
    <div className="bg-white p-4">
      <p className="flex items-center gap-1.5 text-sm text-muted"><Icon className="size-3.5" aria-hidden /> {label}</p>
      <p className={`mt-1 text-2xl font-semibold tabular-nums ${alert ? 'text-danger' : 'text-ink'}`}>{value}</p>
      {hint && <p className="mt-0.5 text-xs text-faint">{hint}</p>}
    </div>
  );
}

export function PlacesView({ initial }: { initial?: Awaited<ReturnType<typeof getMyPlaces>> }) {
  const overview = useServerData(() => getMyPlaces(), [], initial);
  const [dialog, setDialog] = useState<{ place: OwnedPlace; resident?: PlaceResident } | null>(null);
  const [confirm, setConfirm] = useState<{ resident: PlaceResident; kind: 'remove' | 'decline' } | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busyId, setBusyId] = useState('');
  /** The place whose payment panel is open. */
  const [payFor, setPayFor] = useState<string | null>(null);
  /** The place whose Boost panel is open. */
  const [boostFor, setBoostFor] = useState<string | null>(null);

  const data = overview.data;
  const s = data?.summary;
  const billing = s?.billing;
  /** Fees apply (switched on) to this place: an owner listing. */
  const feeApplies = (p: OwnedPlace) => !!billing?.enabled && p.billable;
  const unpaidCount = data?.places.filter((p) => feeApplies(p) && p.needs_payment).length ?? 0;
  // Free "still available?" confirmations: only places the fee does not apply to.
  const confirmCount =
    data?.places.filter((p) => !feeApplies(p) && ((p.status === 'active' && p.reminded) || (p.status === 'paused' && p.auto_paused_at && !p.filled_at))).length ?? 0;

  /** A refusal because of payment opens the payment panel instead of just showing an error. */
  const failed = (p: OwnedPlace, message: string) => {
    if (/payment/i.test(message)) setPayFor(p.id);
    else setError(message);
  };

  const act = async (id: string, status: 'active' | 'ended' | 'delete') => {
    setBusyId(id);
    setError('');
    const res = await setResidentStatus({ id, status }).catch(() => ({ success: false as const, error: 'Could not reach the server. Check your connection and try again.' }));
    setBusyId('');
    if (!res.success) setError(res.error);
    else overview.reload();
  };

  const toggleListing = async (p: OwnedPlace) => {
    setBusyId(p.id);
    setError('');
    const res = await updateProperty({ id: p.id, changes: { status: p.status === 'active' ? 'paused' : 'active' } }).catch(() => ({ success: false as const, error: 'Could not reach the server. Check your connection and try again.' }));
    setBusyId('');
    if (!res.success) failed(p, res.error);
    else overview.reload();
  };

  const lifecycle = async (p: OwnedPlace, action: 'renew' | 'rented') => {
    setBusyId(p.id);
    setError('');
    const res = await setListingLifecycle({ id: p.id, action }).catch(() => ({ success: false as const, error: 'Could not reach the server. Check your connection and try again.' }));
    setBusyId('');
    if (!res.success) failed(p, res.error);
    else overview.reload();
  };

  return (
    <>
      <PageHeader
        title="My places"
        description="Everything about the places you rent out: who lives in each, when agreements end, what you offer and who is asking."
        action={<ButtonLink href="/post?as=owner" size="md" fullWidth={false} icon={<Plus className="size-4" aria-hidden />}>Add a place</ButtonLink>}
      />

      {overview.error && !data && <FormAlert>{overview.error}</FormAlert>}
      {error && <FormAlert>{error}</FormAlert>}
      {notice && <FormAlert tone="success">{notice}</FormAlert>}

      {!data ? (
        <div className="space-y-4"><Skeleton className="h-24" /><Skeleton className="h-64" /></div>
      ) : data.places.length === 0 ? (
        <EmptyState
          icon={Building2}
          title="You haven't added a place yet"
          description="Add a room, flat or PG. Then you can record who lives there, list your services and see who is interested."
          action={<ButtonLink href="/post?as=owner" fullWidth={false}>Add your first place</ButtonLink>}
        />
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-line bg-line lg:grid-cols-5">
            <Stat icon={Building2} label="Places" value={s!.places} hint={`${s!.live} live`} />
            <Stat icon={UserPlus} label="Living in them" value={s!.residents} hint="people you have recorded" />
            <Stat icon={Wallet} label="Rent you collect" value={rupees(s!.rent_roll)} hint="per month, from the rents you entered" />
            <Stat icon={Eye} label="Interest" value={s!.enquiries} hint={`${s!.enquiries === 1 ? 'conversation' : 'conversations'} · ${s!.saves} saved`} />
            <Stat icon={CalendarClock} label="Agreements ending" value={s!.ending_soon + s!.lease_overdue} alert={s!.ending_soon + s!.lease_overdue > 0} hint="within 60 days or already over" />
          </dl>

          {billing?.enabled && (
            <p className="rounded-xl border border-line bg-white px-4 py-3 text-sm text-body">
              Your first listing is free for {billing.period_days} days. Keeping a listing live after that, and every further listing, costs {formatRupees(billing.price_paise)} for each {billing.period_days} days, paid by UPI.
            </p>
          )}

          {unpaidCount > 0 && billing && (
            <div className="rounded-xl border border-amber-200 bg-warn-soft px-4 py-3 text-sm text-ink">
              <strong>{unpaidCount} {unpaidCount === 1 ? 'place is' : 'places are'} waiting for payment.</strong> {unpaidCount === 1 ? 'It goes' : 'They go'} live for {billing.period_days} days once your {formatRupees(billing.price_paise)} payment is confirmed. Tap &ldquo;Pay {formatRupees(billing.price_paise)}&rdquo; below.
            </div>
          )}

          {confirmCount > 0 && (
            <div className="rounded-xl border border-amber-200 bg-warn-soft px-4 py-3 text-sm text-ink">
              <strong>{confirmCount} {confirmCount === 1 ? 'place needs' : 'places need'} a quick confirmation.</strong> Listings that are not confirmed for 30 days are paused, so people only see places that are really available. Tap &ldquo;Still available&rdquo; below.
            </div>
          )}

          {s!.pending > 0 && (
            <div className="rounded-xl border border-amber-200 bg-warn-soft px-4 py-3 text-sm text-ink">
              <strong>{s!.pending} {s!.pending === 1 ? 'person says' : 'people say'} they live in your places.</strong> Confirm or decline below, so the record is accurate.
            </div>
          )}

          <div className="space-y-6">
            {data.places.map((p) => {
              const fee = feeApplies(p);
              const fresh = freshnessOf({ status: p.status, filledAt: p.filled_at, autoPausedAt: p.auto_paused_at, lastConfirmedAt: p.last_confirmed_at, needsPayment: fee && p.needs_payment });
              const showPay = !!billing && (payFor === p.id || (fee && p.needs_payment && !!p.payment && ['pending', 'submitted', 'rejected'].includes(p.payment.status)));
              const active = p.residents.filter((r) => r.status === 'active');
              const pending = p.residents.filter((r) => r.status === 'pending');
              const past = p.residents.filter((r) => r.status === 'ended');
              const services = SERVICES.filter((o) => p.details?.services?.includes(o.key));
              return (
                <article key={p.id} className="overflow-hidden rounded-xl border border-line bg-white">
                  <div className="flex flex-col gap-4 p-4 sm:flex-row">
                    <div className="h-28 w-full shrink-0 overflow-hidden rounded-lg bg-canvas sm:w-40">
                      {p.cover && <img src={p.cover} alt="" className="size-full object-cover" loading="lazy" />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        {p.hidden ? <Badge tone="danger">Hidden by Relok</Badge> : fresh.state === 'live' ? <Badge tone="brand">Live</Badge> : fresh.state === 'unpaid' ? <Badge tone="warn">Awaiting payment</Badge> : fresh.state === 'rented' ? <Badge>Rented</Badge> : fresh.state === 'expired' ? <Badge tone="warn">Paused: not confirmed</Badge> : <Badge tone="warn">Paused</Badge>}
                        {fee && fresh.state === 'live' && <Badge>{p.has_paid ? 'Paid until' : 'Free until'} {shortDate(p.paid_until)}</Badge>}
                        {fresh.state === 'live' && fresh.expiringSoon && <Badge tone="warn">{fee ? 'Ends' : 'Pauses'} in {fresh.daysLeft} {fresh.daysLeft === 1 ? 'day' : 'days'}</Badge>}
                        {data?.featuredUntil?.[p.id] && (
                          <Badge tone="warn"><Sparkles className="size-3" aria-hidden /> Featured until {shortDate(data.featuredUntil[p.id])}</Badge>
                        )}
                        <Badge>{TYPE[p.type] ?? p.type}</Badge>
                        <span className="text-sm font-semibold text-ink">{rupees(p.rent)}<span className="font-normal text-muted"> /month</span></span>
                      </div>
                      <h2 className="mt-1.5 truncate text-base font-semibold text-ink">{p.title}</h2>
                      <p className="text-sm text-muted">{[p.locality, p.city].filter(Boolean).join(', ')}</p>
                      <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-body">
                        <span className="inline-flex items-center gap-1.5"><MessageSquare className="size-3.5 text-muted" aria-hidden /> {p.enquiries} {p.enquiries === 1 ? 'enquiry' : 'enquiries'}</span>
                        <span className="inline-flex items-center gap-1.5"><Heart className="size-3.5 text-muted" aria-hidden /> {p.saves} saved</span>
                        <span>{active.length} {active.length === 1 ? 'person lives' : 'people live'} here</span>
                      </p>
                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        {services.length > 0 ? (
                          <>
                            <span className="text-xs text-muted">You provide:</span>
                            {services.map((o) => <Badge key={o.key} tone="info">{o.label}</Badge>)}
                          </>
                        ) : (
                          <Link href={`/rooms/${p.id}/edit`} prefetch={false} className="text-xs text-brand hover:underline">
                            Add the services you provide (tiffin, laundry, cleaning…)
                          </Link>
                        )}
                      </div>
                    </div>
                    <div className="flex shrink-0 flex-row flex-wrap gap-2 sm:w-36 sm:flex-col">
                      <ButtonLink href={`/rooms/${p.id}`} prefetch={false} variant="secondary" size="sm" fullWidth>View listing</ButtonLink>
                      <ButtonLink href={`/rooms/${p.id}/edit`} prefetch={false} variant="secondary" size="sm" fullWidth icon={<Pencil className="size-3.5" aria-hidden />}>Edit</ButtonLink>
                      {fresh.state === 'unpaid' && billing && (
                        <Button size="sm" fullWidth onClick={() => setPayFor(showPay ? null : p.id)} icon={<Wallet className="size-3.5" aria-hidden />}>
                          Pay {formatRupees(billing.price_paise)}
                        </Button>
                      )}
                      {fee && billing && fresh.state === 'live' && fresh.expiringSoon && (
                        <Button size="sm" fullWidth onClick={() => setPayFor(showPay ? null : p.id)} icon={<CalendarCheck className="size-3.5" aria-hidden />}>
                          Renew for {formatRupees(billing.price_paise)}
                        </Button>
                      )}
                      {(fresh.state === 'expired' || fresh.state === 'rented' || (!fee && fresh.state === 'live' && fresh.expiringSoon)) && (
                        <Button size="sm" fullWidth isLoading={busyId === p.id} onClick={() => lifecycle(p, 'renew')} icon={<CalendarCheck className="size-3.5" aria-hidden />}>
                          {fresh.state === 'live' ? 'Still available' : fresh.state === 'rented' ? 'Available again' : 'Renew listing'}
                        </Button>
                      )}
                      {fresh.state === 'live' && data?.canBoost && (
                        <Button size="sm" fullWidth onClick={() => setBoostFor(boostFor === p.id ? null : p.id)} icon={<Sparkles className="size-3.5" aria-hidden />}>
                          {data.featuredUntil?.[p.id] ? 'Extend boost' : 'Boost'}
                        </Button>
                      )}
                      {fresh.state === 'live' && (
                        <Button variant="secondary" size="sm" fullWidth isLoading={busyId === p.id} onClick={() => lifecycle(p, 'rented')} icon={<KeyRound className="size-3.5" aria-hidden />}>
                          Mark as rented
                        </Button>
                      )}
                      {(fresh.state === 'live' || fresh.state === 'paused') && (
                        <Button variant="secondary" size="sm" fullWidth isLoading={busyId === p.id} onClick={() => toggleListing(p)}>
                          {p.status === 'active' ? 'Pause listing' : 'Resume listing'}
                        </Button>
                      )}
                    </div>
                  </div>

                  {boostFor === p.id && fresh.state === 'live' && (
                    <div className="border-t border-line bg-canvas/50 px-4 py-4">
                      <BoostPanel propertyId={p.id} featuredUntil={data?.featuredUntil?.[p.id]} onDone={overview.reload} />
                    </div>
                  )}

                  {showPay && billing && (
                    <div className="border-t border-line bg-canvas/50 px-4 py-4">
                      <PaymentPanel key={`${p.id}-${p.payment?.id ?? 'new'}-${p.payment?.status ?? ''}`} propertyId={p.id} billing={billing} payment={p.payment} onChanged={overview.reload}
                        onPaid={() => { setPayFor(null); setNotice(`Payment received. ${p.title} is live for ${billing.period_days} days. Your GST invoice is in the email we just sent.`); }} />
                    </div>
                  )}

                  {/* ------------------------------------------------------------ people living here */}
                  <div className="border-t border-line bg-canvas/50 px-4 py-4">
                    <div className="flex items-center justify-between gap-3">
                      <h3 className="text-sm font-semibold text-ink">Who lives here</h3>
                      <Button variant="secondary" size="sm" fullWidth={false} icon={<UserPlus className="size-3.5" aria-hidden />} onClick={() => setDialog({ place: p })}>
                        Add a person
                      </Button>
                    </div>

                    {pending.map((r) => (
                      <div key={r.id} className="mt-3 flex flex-col gap-2 rounded-lg border border-amber-200 bg-warn-soft p-3 sm:flex-row sm:items-center">
                        <p className="flex-1 text-sm text-ink">
                          <strong>{r.name}</strong>{r.occupation ? ` (${r.occupation})` : ''} says they live here.
                        </p>
                        <div className="flex gap-2">
                          <Button size="sm" fullWidth={false} isLoading={busyId === r.id} onClick={() => act(r.id, 'active')}>Confirm</Button>
                          <Button size="sm" variant="secondary" fullWidth={false} onClick={() => setConfirm({ resident: r, kind: 'decline' })}>Decline</Button>
                        </div>
                      </div>
                    ))}

                    {active.length === 0 && pending.length === 0 ? (
                      <p className="mt-3 text-sm text-muted">
                        No one recorded yet. Add the people living here to keep their details, rent and agreement end dates in one place.
                      </p>
                    ) : (
                      <ul className="mt-3 divide-y divide-line rounded-lg border border-line bg-white">
                        {active.map((r) => (
                          <li key={r.id} className="grid gap-x-4 gap-y-2 p-3 text-sm sm:grid-cols-[1.4fr_1fr_1fr_auto]">
                            <div className="min-w-0">
                              <p className="font-medium text-ink">
                                {r.profile_id ? <Link href={`/roommates/${r.profile_id}`} prefetch={false} className="hover:underline">{r.name}</Link> : r.name}
                                {r.on_relok && <Badge tone="brand" className="ml-2">On Relok</Badge>}
                                {r.on_relok && r.shown && <Badge tone="info" className="ml-1">Shown on listing</Badge>}
                              </p>
                              <p className="text-xs text-muted">{r.occupation || 'Occupation not recorded'}{r.move_in ? ` · since ${shortDate(r.move_in)}` : ''}</p>
                              {r.phone && (
                                <a href={`tel:${r.phone}`} className="mt-1 inline-flex items-center gap-1 text-xs text-brand hover:underline"><Phone className="size-3" aria-hidden /> {r.phone}</a>
                              )}
                            </div>
                            <div>
                              <p className="text-xs text-muted">Agreement</p>
                              <Lease end={r.lease_end} />
                            </div>
                            <div>
                              <p className="text-xs text-muted">Pays</p>
                              <p className="text-body">{r.rent != null ? `${rupees(r.rent)} /month` : '–'}{r.deposit_paid ? ` · deposit ${rupees(r.deposit_paid)}` : ''}</p>
                              {r.notes && <p className="mt-0.5 text-xs text-muted">{r.notes}</p>}
                            </div>
                            <div className="flex items-start gap-1.5 sm:justify-end">
                              <Button size="sm" variant="secondary" fullWidth={false} onClick={() => setDialog({ place: p, resident: r })}>Edit</Button>
                              <Button size="sm" variant="secondary" fullWidth={false} isLoading={busyId === r.id} onClick={() => act(r.id, 'ended')}>Moved out</Button>
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}

                    {past.length > 0 && (
                      <details className="mt-3 text-sm">
                        <summary className="cursor-pointer text-muted hover:text-ink">Past tenants ({past.length})</summary>
                        <ul className="mt-2 divide-y divide-line rounded-lg border border-line bg-white">
                          {past.map((r) => (
                            <li key={r.id} className="flex flex-wrap items-center gap-2 p-3">
                              <span className="flex-1 text-body">{r.name}{r.move_in ? ` · from ${shortDate(r.move_in)}` : ''}</span>
                              <Button size="sm" variant="secondary" fullWidth={false} onClick={() => act(r.id, 'active')}>Reinstate</Button>
                              <Button size="sm" variant="secondary" fullWidth={false} onClick={() => setConfirm({ resident: r, kind: 'remove' })}>Delete record</Button>
                            </li>
                          ))}
                        </ul>
                      </details>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </>
      )}

      {dialog && (
        <ResidentDialog
          key={dialog.resident?.id ?? 'new'}
          propertyId={dialog.place.id}
          placeTitle={dialog.place.title}
          resident={dialog.resident}
          onClose={() => setDialog(null)}
          onSaved={overview.reload}
        />
      )}

      {confirm && (
        <Modal
          open
          onClose={() => setConfirm(null)}
          title={confirm.kind === 'decline' ? `Decline ${confirm.resident.name}?` : `Delete the record for ${confirm.resident.name}?`}
          description={confirm.kind === 'decline' ? 'They will not be listed as living here.' : 'Their details, rent and notes are removed for good.'}
          footer={
            <>
              <Button variant="secondary" fullWidth={false} onClick={() => setConfirm(null)}>Cancel</Button>
              <Button variant="danger" fullWidth={false} onClick={async () => { const id = confirm.resident.id; setConfirm(null); await act(id, 'delete'); }}>
                {confirm.kind === 'decline' ? 'Decline' : 'Delete'}
              </Button>
            </>
          }
        />
      )}
    </>
  );
}
