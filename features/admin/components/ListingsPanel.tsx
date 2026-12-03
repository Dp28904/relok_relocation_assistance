"use client";

import React, { useState } from 'react';
import Link from 'next/link';
import { Home } from 'lucide-react';
import { listListings, setListingHidden } from '@/actions/moderation.actions';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { SearchInput } from '@/components/ui/SearchInput';
import { EmptyState } from '@/components/common/EmptyState';
import { rupees, shortDate } from '@/lib/format';
import type { AdminDashboard, AdminListing } from '@/lib/types/admin';
import type { Preset, Runner } from '../nav';
import { LoadingBlock, ReasonDialog, SegTabs, ShowMore, useAdminList, useDebounced } from './kit';

type Tab = 'live' | 'paused' | 'deleted' | 'hidden' | 'all';

const TYPE: Record<string, string> = { PG: 'PG', Hostel: 'Hostel', Apartment: 'Flat', 'Independent Room': 'Private room', 'Co-Living': 'Shared room' };

const BLURB: Record<Tab, string> = {
  live: 'Active listings members can see right now.',
  paused: 'The owner switched these off. They can switch them back on.',
  deleted: 'Previous listings: removed by their owner. Kept for history; members cannot see them.',
  hidden: 'Hidden by a moderator. Only the owner and admins can see them, and the owner cannot undo it.',
  all: 'Every listing ever posted.',
};

export function ListingsPanel({ stats, preset, run }: { stats?: AdminDashboard['listings']; preset?: Preset; run: Runner }) {
  const initial = (['live', 'paused', 'deleted', 'hidden', 'all'] as Tab[]).find((t) => t === preset?.status) ?? 'live';
  const [tab, setTab] = useState<Tab>(initial);
  const [search, setSearch] = useState('');
  const [dialog, setDialog] = useState<AdminListing | null>(null);
  const q = useDebounced(search.trim());

  const list = useAdminList((offset) => listListings({ status: tab, search: q || undefined, limit: 50, offset }), [tab, q]);

  return (
    <section className="space-y-4">
      <SegTabs
        label="Listing state"
        value={tab}
        onChange={setTab}
        items={[
          { id: 'live', label: 'Live', count: stats?.live },
          { id: 'paused', label: 'Paused', count: stats?.paused },
          { id: 'deleted', label: 'Previous', count: stats?.deleted },
          { id: 'hidden', label: 'Hidden', count: stats?.hidden },
          { id: 'all', label: 'All', count: stats?.total },
        ]}
      />
      <SearchInput value={search} onChange={setSearch} placeholder="Search by title, area, owner name or email" />
      <p className="text-xs text-faint">{BLURB[tab]}</p>

      {list.isLoading ? (
        <LoadingBlock rows={4} />
      ) : list.items.length === 0 ? (
        <EmptyState icon={Home} title="No listings here" description="No listings match this filter." />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-line bg-white">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-line text-xs text-muted">
              <tr>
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
                      {l.status === 'deleted' ? <Badge tone="neutral">Previous</Badge> : l.status === 'paused' ? <Badge tone="warn">Paused</Badge> : <Badge tone="brand">Active</Badge>}
                      {l.hidden && <Badge tone="danger">Hidden</Badge>}
                      {l.openReports > 0 && <Badge tone="danger">{l.openReports} report{l.openReports === 1 ? '' : 's'}</Badge>}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex justify-end gap-2">
                      {l.status !== 'deleted' && (
                        <Link href={`/rooms/${l.id}`} className="inline-flex h-8 items-center rounded-lg border border-line bg-white px-3 text-[13px] font-medium text-ink hover:bg-canvas">
                          View
                        </Link>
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
