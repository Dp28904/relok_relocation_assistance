"use client";

import React, { useState } from 'react';
import Link from 'next/link';
import { Home } from 'lucide-react';
import { listListings, setListingHidden } from '@/actions/moderation.actions';
import { featureListingFree } from '@/actions/billing.actions';
import { bulkSetListingsHidden } from '@/actions/staff.actions';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { FormAlert } from '@/components/ui/Input';
import { SearchInput } from '@/components/ui/SearchInput';
import { EmptyState } from '@/components/common/EmptyState';
import { rupees, shortDate } from '@/lib/format';
import type { AdminDashboard, AdminListing } from '@/lib/types/admin';
import type { Preset, Runner } from '../nav';
import { ExportButton, LoadingBlock, ReasonDialog, SegTabs, ShowMore, useAdminList, useDebounced } from './kit';

type Tab = 'live' | 'paused' | 'rented' | 'expired' | 'deleted' | 'hidden' | 'all';

const TYPE: Record<string, string> = { PG: 'PG', Hostel: 'Hostel', Apartment: 'Flat', 'Independent Room': 'Private room', 'Co-Living': 'Shared room' };

const BLURB: Record<Tab, string> = {
  live: 'Active listings members can see right now.',
  paused: 'Everything not live: switched off by the owner, rented, or expired.',
  rented: 'The owner marked these as rented. Kept on record; hidden from search.',
  expired: 'Paused automatically because the owner did not confirm they are still available for 30 days.',
  deleted: 'Previous listings: removed by their owner. Kept for history; members cannot see them.',
  hidden: 'Hidden by a moderator. Only the owner and admins can see them, and the owner cannot undo it.',
  all: 'Every listing ever posted.',
};

export function ListingsPanel({ stats, preset, run, isAdmin }: { stats?: AdminDashboard['listings']; preset?: Preset; run: Runner; isAdmin: boolean }) {
  const initial = (['live', 'paused', 'rented', 'expired', 'deleted', 'hidden', 'all'] as Tab[]).find((t) => t === preset?.status) ?? 'live';
  const [tab, setTab] = useState<Tab>(initial);
  const [search, setSearch] = useState('');
  const [dialog, setDialog] = useState<AdminListing | null>(null);
  const [feature, setFeature] = useState<AdminListing | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [bulk, setBulk] = useState<'hide' | 'show' | null>(null);
  const q = useDebounced(search.trim());

  const list = useAdminList((offset) => listListings({ status: tab, search: q || undefined, limit: 50, offset }), [tab, q]);
  const selectable = list.items.filter((l) => l.status !== 'deleted');

  return (
    <section className="space-y-4">
      <SegTabs
        label="Listing state"
        value={tab}
        onChange={(t) => { setTab(t); setPicked(new Set()); }}
        items={[
          { id: 'live', label: 'Live', count: stats?.live },
          { id: 'paused', label: 'Paused', count: stats?.paused },
          { id: 'rented', label: 'Rented', count: stats?.rented },
          { id: 'expired', label: 'Expired', count: stats?.expired },
          { id: 'deleted', label: 'Previous', count: stats?.deleted },
          { id: 'hidden', label: 'Hidden', count: stats?.hidden },
          { id: 'all', label: 'All', count: stats?.total },
        ]}
      />
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <SearchInput value={search} onChange={(v) => { setSearch(v); setPicked(new Set()); }} placeholder="Search by title, area, owner name or email" className="flex-1" />
        {isAdmin && <ExportButton kind="listings" />}
      </div>

      {picked.size > 0 && (
        <div role="region" aria-label="Bulk actions" className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-white px-4 py-2.5 text-sm">
          <span className="font-medium text-ink">{picked.size} selected</span>
          <Button size="sm" fullWidth={false} variant="danger" onClick={() => setBulk('hide')}>Hide selected</Button>
          <Button size="sm" fullWidth={false} variant="secondary" onClick={() => setBulk('show')}>Show selected</Button>
          <button type="button" onClick={() => setPicked(new Set())} className="ml-auto text-xs text-muted hover:text-ink cursor-pointer">Clear</button>
        </div>
      )}
      <p className="text-xs text-faint">{BLURB[tab]}</p>

      {list.error && <FormAlert>{list.error}</FormAlert>}
      {list.isLoading ? (
        <LoadingBlock rows={4} />
      ) : list.items.length === 0 && list.error ? null : list.items.length === 0 ? (
        <EmptyState icon={Home} title="No listings here" description="No listings match this filter." />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-line bg-white">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-line text-xs text-muted">
              <tr>
                <th className="w-10 px-4 py-3">
                  <input
                    type="checkbox"
                    aria-label="Select every listing on this page"
                    checked={selectable.length > 0 && selectable.every((l) => picked.has(l.id))}
                    onChange={(e) => setPicked(e.target.checked ? new Set(selectable.map((l) => l.id)) : new Set())}
                    className="size-4 accent-[var(--color-brand)]"
                  />
                </th>
                <th className="px-4 py-3 font-medium">Listing</th>
                <th className="px-4 py-3 font-medium">Owner</th>
                <th className="px-4 py-3 font-medium">Rent</th>
                <th className="px-4 py-3 font-medium">Posted</th>
                <th className="px-4 py-3 font-medium">Interest</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {list.items.map((l) => (
                <tr key={l.id}>
                  <td className="px-4 py-3">
                    {l.status !== 'deleted' && (
                      <input
                        type="checkbox"
                        aria-label={`Select ${l.title}`}
                        checked={picked.has(l.id)}
                        onChange={(e) => setPicked((prev) => { const next = new Set(prev); if (e.target.checked) next.add(l.id); else next.delete(l.id); return next; })}
                        className="size-4 accent-[var(--color-brand)]"
                      />
                    )}
                  </td>
                  <td className="max-w-xs px-4 py-3">
                    <p className="truncate font-medium text-ink">{l.title}</p>
                    <p className="text-xs text-muted">{[TYPE[l.type] ?? l.type, l.locality, l.city].filter(Boolean).join(' · ')}</p>
                  </td>
                  <td className="px-4 py-3">
                    <p className="text-ink">{l.ownerName ?? '–'}</p>
                    <p className="text-xs text-muted">{l.ownerEmail}</p>
                  </td>
                  <td className="px-4 py-3 tabular-nums text-body">{rupees(l.rent)}</td>
                  <td className="px-4 py-3 text-body">{shortDate(l.createdAt)}</td>
                  <td className="px-4 py-3 text-xs text-muted">
                    {l.photos} photo{l.photos === 1 ? '' : 's'}
                    <br />
                    {l.saves} save{l.saves === 1 ? '' : 's'}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-1.5">
                      {l.status === 'deleted' ? <Badge tone="neutral">Previous</Badge> : l.status === 'paused' ? (l.filledAt ? <Badge tone="neutral">Rented</Badge> : l.autoPausedAt ? <Badge tone="warn">Expired</Badge> : <Badge tone="warn">Paused</Badge>) : <Badge tone="brand">Active</Badge>}
                      {l.hidden && <Badge tone="danger">Hidden</Badge>}
                      {l.openReports > 0 && <Badge tone="danger">{l.openReports} report{l.openReports === 1 ? '' : 's'}</Badge>}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex justify-end gap-2">
                      {l.status !== 'deleted' && (
                        <Link href={`/rooms/${l.id}`} prefetch={false} className="inline-flex h-8 items-center rounded-lg border border-line bg-white px-3 text-[13px] font-medium text-ink hover:bg-canvas">
                          View
                        </Link>
                      )}
                      {isAdmin && l.status === 'active' && !l.hidden && (
                        <Button size="sm" fullWidth={false} variant="secondary" onClick={() => setFeature(l)}>Feature free</Button>
                      )}
                      {l.status !== 'deleted' && (
                        <Button size="sm" fullWidth={false} variant={l.hidden ? 'secondary' : 'danger'} onClick={() => setDialog(l)}>
                          {l.hidden ? 'Show' : 'Hide'}
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <ShowMore hasMore={list.hasMore} loading={list.loadingMore} onClick={list.showMore} />

      {bulk && (
        <ReasonDialog
          key={`bulk-${bulk}`}
          open
          danger={bulk === 'hide'}
          title={bulk === 'hide' ? `Hide ${picked.size} listing${picked.size === 1 ? '' : 's'}?` : `Show ${picked.size} listing${picked.size === 1 ? '' : 's'} again?`}
          bullets={bulk === 'hide' ? ['Members can no longer see them. Owners cannot undo it.', 'Each one is written to the admin log.'] : ['They become visible again, if their owners have them switched on.']}
          confirmLabel={bulk === 'hide' ? 'Hide them' : 'Show them'}
          noteLabel={bulk === 'hide' ? 'Why? (kept in the admin log)' : 'Note (optional)'}
          onClose={() => setBulk(null)}
          onConfirm={(note) =>
            run(() => bulkSetListingsHidden({ ids: [...picked], hidden: bulk === 'hide', note: note || undefined }), () => { setPicked(new Set()); list.reload(); })
          }
        />
      )}

      {feature && (
        <ReasonDialog
          key={`feature-${feature.id}`}
          open
          title="Feature this listing for 7 days, free?"
          description={feature.title}
          bullets={['It shows first in Explore with a Featured badge.', 'If it is already featured, the 7 days are added after the current end.', 'Written to the admin log.']}
          confirmLabel="Feature for 7 days"
          noteLabel="Why? (for example: launch offer, support)"
          onClose={() => setFeature(null)}
          onConfirm={(note) => run(() => featureListingFree({ listingId: feature.id, ownerId: feature.ownerId, days: 7, note: note || 'Free feature' }), list.reload)}
        />
      )}

      {dialog && (
        <ReasonDialog
          key={dialog.id}
          open
          danger={!dialog.hidden}
          title={dialog.hidden ? 'Show this listing again?' : 'Hide this listing?'}
          description={dialog.title}
          bullets={
            dialog.hidden
              ? ['It becomes visible to members again (if the owner has it switched on).']
              : ['Members can no longer see it or message about it.', 'The owner and admins still see it, and the owner cannot undo this.']
          }
          confirmLabel={dialog.hidden ? 'Show listing' : 'Hide listing'}
          noteLabel={dialog.hidden ? 'Note (optional)' : 'Why? (kept in the admin log)'}
          onClose={() => setDialog(null)}
          onConfirm={(note) => run(() => setListingHidden({ listingId: dialog.id, hidden: !dialog.hidden, note: note || undefined }), list.reload)}
        />
      )}
    </section>
  );
}
