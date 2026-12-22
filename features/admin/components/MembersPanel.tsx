"use client";

import React, { useState } from 'react';
import { Users as UsersIcon } from 'lucide-react';
import { listUsers, setUserSuspended } from '@/actions/moderation.actions';
import { bulkSetListingsHidden, setModerator } from '@/actions/staff.actions';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { FormAlert } from '@/components/ui/Input';
import { SearchInput } from '@/components/ui/SearchInput';
import { EmptyState } from '@/components/common/EmptyState';
import { shortDate } from '@/lib/format';
import type { AdminDashboard, AdminMember } from '@/lib/types/admin';
import type { Preset, Runner } from '../nav';
import { ExportButton, KindBadge, LoadingBlock, ReasonDialog, SegTabs, ShowMore, useAdminList, useDebounced } from './kit';

type Tab = 'all' | 'tenant' | 'owner' | 'admin' | 'moderator' | 'suspended';
type SubKind = 'all' | 'tenant' | 'owner';

/** Which tab and filter a link from the overview should open. */
function fromPreset(p?: Preset): { tab: Tab; sub: SubKind } {
  if (p?.status === 'suspended') return { tab: 'suspended', sub: (p.kind === 'tenant' || p.kind === 'owner' ? p.kind : 'all') as SubKind };
  if (p?.kind === 'tenant' || p?.kind === 'owner' || p?.kind === 'admin' || p?.kind === 'moderator') return { tab: p.kind, sub: 'all' };
  return { tab: 'all', sub: 'all' };
}

type Dialog =
  | { kind: 'suspend'; member: AdminMember }
  | { kind: 'moderator'; member: AdminMember }
  | { kind: 'hide-all'; member: AdminMember };

export function MembersPanel({ stats, preset, run, isAdmin }: { stats?: AdminDashboard['members']; preset?: Preset; run: Runner; isAdmin: boolean }) {
  const start = fromPreset(preset);
  const [tab, setTab] = useState<Tab>(start.tab);
  const [sub, setSub] = useState<SubKind>(start.sub);
  const [search, setSearch] = useState('');
  const [dialog, setDialog] = useState<Dialog | null>(null);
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
          { id: 'moderator', label: 'Moderators', count: stats?.moderators },
          { id: 'suspended', label: 'Suspended', count: stats?.suspended },
        ]}
      />

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <SearchInput value={search} onChange={setSearch} placeholder="Search by name or email" className="flex-1" />
        {isAdmin && <ExportButton kind="members" />}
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
          : tab === 'moderator'
            ? 'Moderators work reports, members, listings, appeals and feedback. They cannot see the analytics, export data or manage staff.'
            : 'An owner is anyone with the owner role or a live listing; everyone else is a tenant.'}
      </p>

      {list.error && <FormAlert>{list.error}</FormAlert>}
      {list.isLoading ? (
        <LoadingBlock rows={4} />
      ) : list.items.length === 0 && list.error ? null : list.items.length === 0 ? (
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
                  <td className="px-4 py-3"><KindBadge kind={u.kind} moderator={u.isModerator} /></td>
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
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap justify-end gap-2">
                      {u.kind === 'admin' ? (
                        <span className="text-xs text-faint">Administrator</span>
                      ) : (
                        <>
                          {isAdmin && u.isActive && (
                            <Button size="sm" fullWidth={false} variant="secondary" onClick={() => setDialog({ kind: 'moderator', member: u })}>
                              {u.isModerator ? 'Remove moderator' : 'Make moderator'}
                            </Button>
                          )}
                          {u.listings > 0 && (
                            <Button size="sm" fullWidth={false} variant="secondary" onClick={() => setDialog({ kind: 'hide-all', member: u })}>
                              Hide listings
                            </Button>
                          )}
                          {/* Moderators cannot act on other moderators; only an admin can. */}
                          {(isAdmin || !u.isModerator) && (
                            <Button size="sm" fullWidth={false} variant={u.isActive ? 'danger' : 'secondary'} onClick={() => setDialog({ kind: 'suspend', member: u })}>
                              {u.isActive ? 'Suspend' : 'Restore'}
                            </Button>
                          )}
                        </>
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

      {dialog?.kind === 'suspend' && (
        <ReasonDialog
          key={dialog.member.id}
          open
          danger={dialog.member.isActive}
          title={dialog.member.isActive ? `Suspend ${dialog.member.name ?? dialog.member.email}?` : `Restore ${dialog.member.name ?? dialog.member.email}?`}
          description={`${dialog.member.kind === 'owner' ? 'Owner' : 'Tenant'} · ${dialog.member.email}`}
          bullets={
            dialog.member.isActive
              ? [
                  'They are signed out and cannot sign in again.',
                  'Their profile and listings disappear for everyone else, and they cannot send messages.',
                  'They can ask for a review from the sign-in page; you will see it in the Inbox.',
                  'You can restore them at any time.',
                ]
              : ['They can sign in again.', 'Their profile and listings become visible again.']
          }
          confirmLabel={dialog.member.isActive ? 'Suspend' : 'Restore'}
          noteLabel={dialog.member.isActive ? 'Why? (kept in the admin log, shown to whoever reviews an appeal)' : 'Note (optional)'}
          onClose={() => setDialog(null)}
          onConfirm={(note) => run(() => setUserSuspended({ userId: dialog.member.id, suspended: dialog.member.isActive, note: note || undefined }), list.reload)}
        />
      )}

      {dialog?.kind === 'moderator' && (
        <ReasonDialog
          key={`mod-${dialog.member.id}`}
          open
          danger={dialog.member.isModerator}
          title={dialog.member.isModerator ? `Remove moderator access from ${dialog.member.name ?? dialog.member.email}?` : `Make ${dialog.member.name ?? dialog.member.email} a moderator?`}
          description={dialog.member.email}
          bullets={
            dialog.member.isModerator
              ? ['They lose access to the admin area straight away.']
              : [
                  'They can work reports, members, listings, appeals and feedback.',
                  'They cannot see the analytics, export data or manage staff.',
                  'They must set up two-step verification before they can open the admin area.',
                ]
          }
          confirmLabel={dialog.member.isModerator ? 'Remove access' : 'Make moderator'}
          noteLabel="Note (optional)"
          onClose={() => setDialog(null)}
          onConfirm={() => run(() => setModerator({ userId: dialog.member.id, moderator: !dialog.member.isModerator }), list.reload)}
        />
      )}

      {dialog?.kind === 'hide-all' && (
        <ReasonDialog
          key={`hide-${dialog.member.id}`}
          open
          danger
          title={`Hide all listings by ${dialog.member.name ?? dialog.member.email}?`}
          description={`${dialog.member.listings} listing${dialog.member.listings === 1 ? '' : 's'}`}
          bullets={['Members can no longer see them. The owner cannot undo it.', 'Use this for spam or scams when you do not want to suspend the person yet.']}
          confirmLabel="Hide all"
          onClose={() => setDialog(null)}
          onConfirm={(note) => run(() => bulkSetListingsHidden({ ownerId: dialog.member.id, hidden: true, note: note || undefined }), list.reload)}
        />
      )}
    </section>
  );
}
