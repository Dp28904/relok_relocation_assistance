"use client";

import React, { useState } from 'react';
import { Users as UsersIcon } from 'lucide-react';
import { listUsers, setUserSuspended } from '@/actions/moderation.actions';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { SearchInput } from '@/components/ui/SearchInput';
import { EmptyState } from '@/components/common/EmptyState';
import { shortDate } from '@/lib/format';
import type { AdminDashboard, AdminMember } from '@/lib/types/admin';
import type { Preset, Runner } from '../nav';
import { KindBadge, LoadingBlock, ReasonDialog, SegTabs, ShowMore, useAdminList, useDebounced } from './kit';

type Tab = 'all' | 'tenant' | 'owner' | 'admin' | 'suspended';
type SubKind = 'all' | 'tenant' | 'owner';

/** Which tab and filter a link from the overview should open. */
function fromPreset(p?: Preset): { tab: Tab; sub: SubKind } {
  if (p?.status === 'suspended') return { tab: 'suspended', sub: (p.kind === 'tenant' || p.kind === 'owner' ? p.kind : 'all') as SubKind };
  if (p?.kind === 'tenant' || p?.kind === 'owner' || p?.kind === 'admin') return { tab: p.kind, sub: 'all' };
  return { tab: 'all', sub: 'all' };
}

export function MembersPanel({ stats, preset, run }: { stats?: AdminDashboard['members']; preset?: Preset; run: Runner }) {
  const start = fromPreset(preset);
  const [tab, setTab] = useState<Tab>(start.tab);
  const [sub, setSub] = useState<SubKind>(start.sub);
  const [search, setSearch] = useState('');
  const [dialog, setDialog] = useState<AdminMember | null>(null);
  const q = useDebounced(search.trim());

  // Tenants and Owners show active people; suspended people live under Suspended, with their type shown.
  const kind = tab === 'suspended' ? sub : tab;
  const status = tab === 'suspended' ? 'suspended' : tab === 'tenant' || tab === 'owner' ? 'active' : 'all';

  const list = useAdminList(
    (offset) => listUsers({ kind, status, search: q || undefined, limit: 50, offset }),
    [kind, status, q]
  );

  return (
    <section className="space-y-4">
      <SegTabs
        label="Member type"
        value={tab}
        onChange={(t) => { setTab(t); setSub('all'); }}
        items={[
          { id: 'all', label: 'Everyone', count: stats?.total },
          { id: 'tenant', label: 'Tenants', count: stats?.tenants },
          { id: 'owner', label: 'Owners', count: stats?.owners },
          { id: 'admin', label: 'Admins', count: stats?.admins },
          { id: 'suspended', label: 'Suspended', count: stats?.suspended },
        ]}
      />

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <SearchInput value={search} onChange={setSearch} placeholder="Search by name or email" className="flex-1" />
        {tab === 'suspended' && (
          <SegTabs
            label="Suspended people by type"
            value={sub}
            onChange={setSub}
            items={[
              { id: 'all', label: 'All', count: stats?.suspended },
              { id: 'tenant', label: 'Tenants', count: stats?.tenants_suspended },
              { id: 'owner', label: 'Owners', count: stats?.owners_suspended },
            ]}
          />
        )}
      </div>

      <p className="text-xs text-faint">
        {tab === 'tenant' || tab === 'owner'
          ? `Active ${tab === 'tenant' ? 'tenants' : 'owners'} only. Suspended people are listed under Suspended.`
          : 'An owner is anyone with the owner role or a live listing; everyone else is a tenant.'}
      </p>

      {list.isLoading ? (
        <LoadingBlock rows={4} />
      ) : list.items.length === 0 ? (
        <EmptyState icon={UsersIcon} title="Nobody here" description="No members match this filter." />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-line bg-white">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-line text-xs text-muted">
              <tr>
                <th className="px-4 py-3 font-medium">Person</th>
                <th className="px-4 py-3 font-medium">Type</th>
                <th className="px-4 py-3 font-medium">City</th>
                <th className="px-4 py-3 font-medium">Joined</th>
                <th className="px-4 py-3 font-medium">Activity</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {list.items.map((u) => (
                <tr key={u.id}>
                  <td className="px-4 py-3">
                    <p className="font-medium text-ink">{u.name ?? '–'}</p>
                    <p className="text-xs text-muted">{u.email}</p>
                  </td>
                  <td className="px-4 py-3"><KindBadge kind={u.kind} /></td>
                  <td className="px-4 py-3 text-body">{u.city ?? '–'}</td>
                  <td className="px-4 py-3 text-body">{shortDate(u.createdAt)}</td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-1.5">
                      {u.listings > 0 && <Badge tone="neutral">{u.listings} listing{u.listings === 1 ? '' : 's'}</Badge>}
                      {u.openReports > 0 && <Badge tone="danger">{u.openReports} open report{u.openReports === 1 ? '' : 's'}</Badge>}
                      {!u.onboarded && u.kind !== 'admin' && <Badge tone="warn">Profile unfinished</Badge>}
                      {u.listings === 0 && u.openReports === 0 && u.onboarded && <span className="text-xs text-faint">–</span>}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <Badge tone={u.isActive ? 'brand' : 'danger'}>{u.isActive ? 'Active' : 'Suspended'}</Badge>
                  </td>
                  <td className="px-4 py-3 text-right">
                    {u.kind === 'admin' ? (
                      <span className="text-xs text-faint">Administrator</span>
                    ) : (
                      <Button size="sm" fullWidth={false} variant={u.isActive ? 'danger' : 'secondary'} onClick={() => setDialog(u)}>
                        {u.isActive ? 'Suspend' : 'Restore'}
                      </Button>
                    )}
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
          danger={dialog.isActive}
          title={dialog.isActive ? `Suspend ${dialog.name ?? dialog.email}?` : `Restore ${dialog.name ?? dialog.email}?`}
          description={`${dialog.kind === 'owner' ? 'Owner' : 'Tenant'} · ${dialog.email}`}
          bullets={
            dialog.isActive
              ? [
                  'They are signed out and cannot sign in again.',
                  'Their profile and listings disappear for everyone else.',
                  'You can restore them at any time.',
                ]
              : ['They can sign in again.', 'Their profile and listings become visible again.']
          }
          confirmLabel={dialog.isActive ? 'Suspend' : 'Restore'}
          noteLabel={dialog.isActive ? 'Why? (kept in the admin log)' : 'Note (optional)'}
          onClose={() => setDialog(null)}
          onConfirm={(note) => run(() => setUserSuspended({ userId: dialog.id, suspended: dialog.isActive, note: note || undefined }), list.reload)}
        />
      )}
    </section>
  );
}
