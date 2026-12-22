"use client";

import React, { useState } from 'react';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { rupees, relativeDay } from '@/lib/format';
import type { AdminDashboard, AuditEntry } from '@/lib/types/admin';
import type { Goto } from '../nav';
import { HBars, TrendBars } from './charts';
import { Panel, Section, Tile, TileGrid } from './kit';

const pct = (n: number, of: number) => (of > 0 ? Math.round((n / of) * 100) : 0);
const dayLabel = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

const ACTION_TEXT: Record<AuditEntry['action'], string> = {
  suspend_user: 'suspended',
  restore_user: 'restored',
  hide_listing: 'hid the listing',
  show_listing: 'showed the listing',
  report_status: 'updated a report',
  make_moderator: 'made a moderator',
  remove_moderator: 'removed moderator access from',
  export_data: 'exported data',
  appeal_granted: 'granted an appeal',
  appeal_declined: 'declined an appeal',
  payment_approved: 'approved a payment for',
  payment_rejected: 'rejected a payment for',
  payments_imported: 'imported a bank statement',
};

const TYPE_LABEL: Record<string, string> = {
  PG: 'PG',
  Hostel: 'Hostel',
  Apartment: 'Flat / apartment',
  'Independent Room': 'Private room',
  'Co-Living': 'Shared / co-living',
};

export function OverviewPanel({ data, go }: { data: AdminDashboard; go: Goto }) {
  const [range, setRange] = useState<7 | 30>(30);
  const { members: m, listings: l, reports: r, engagement: e, funnel: f } = data;

  const days = data.daily.slice(-range);
  const series = (key: 'members' | 'listings' | 'messages') => days.map((d) => ({ label: dayLabel(d.day), value: d[key] }));

  const pendingReports = r.open + r.in_review;
  const attention = [
    pendingReports > 0 && {
      key: 'reports',
      title: `${pendingReports} report${pendingReports === 1 ? '' : 's'} waiting`,
      detail: `${r.open} new, ${r.in_review} in review. The oldest is ${relativeDay(r.oldest_pending)}.`,
      action: () => go('reports', { status: 'pending' }),
    },
    m.suspended > 0 && {
      key: 'suspended',
      title: `${m.suspended} suspended account${m.suspended === 1 ? '' : 's'}`,
      detail: `${m.tenants_suspended} tenant${m.tenants_suspended === 1 ? '' : 's'}, ${m.owners_suspended} owner${m.owners_suspended === 1 ? '' : 's'}. Review if any should be restored.`,
      action: () => go('members', { status: 'suspended' }),
    },
    data.revenue.waiting > 0 && {
      key: 'payments',
      title: `${data.revenue.waiting} payment${data.revenue.waiting === 1 ? '' : 's'} waiting for you`,
      detail: 'Owners have paid by UPI and sent the UTR. Match each in your bank to put the listing live.',
      action: () => go('payments'),
    },
    data.inbox.appeals_open > 0 && {
      key: 'appeals',
      title: `${data.inbox.appeals_open} suspension appeal${data.inbox.appeals_open === 1 ? '' : 's'} waiting`,
      detail: 'Suspended people cannot sign in. They are waiting for a person to read their message.',
      action: () => go('inbox', { section: 'appeals' }),
    },
    data.inbox.feedback_new > 0 && {
      key: 'feedback',
      title: `${data.inbox.feedback_new} new feedback message${data.inbox.feedback_new === 1 ? '' : 's'}`,
      detail: 'Problems and ideas from members.',
      action: () => go('inbox', { section: 'feedback' }),
    },
    l.hidden > 0 && {
      key: 'hidden',
      title: `${l.hidden} listing${l.hidden === 1 ? '' : 's'} hidden by moderators`,
      detail: 'Hidden from everyone except the owner and admins.',
      action: () => go('listings', { status: 'hidden' }),
    },
    m.not_onboarded > 0 && {
      key: 'onboarding',
      title: `${m.not_onboarded} member${m.not_onboarded === 1 ? '' : 's'} haven't finished their profile`,
      detail: 'They signed up but have no preferences, so they get no matches.',
      action: () => go('members', { status: 'active' }),
    },
  ].filter(Boolean) as { key: string; title: string; detail: string; action: () => void }[];

  return (
    <div className="space-y-8">
      {/* ---------------------------------------------------------------- needs attention */}
      <Section title="Needs attention" hint={attention.length ? 'The things worth doing first.' : undefined}>
        {attention.length === 0 ? (
          <div className="flex items-center gap-3 rounded-xl border border-line bg-white p-4 text-sm text-body">
            <CheckCircle2 className="size-5 text-brand" aria-hidden /> All clear: no reports waiting, nobody suspended, nothing hidden.
          </div>
        ) : (
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {attention.map((a) => (
              <li key={a.key}>
                <button
                  type="button"
                  onClick={a.action}
                  className="flex w-full items-start gap-3 rounded-xl border border-line bg-white p-4 text-left transition-shadow hover:shadow-sm cursor-pointer"
                >
                  <AlertTriangle className={`mt-0.5 size-4 shrink-0 ${a.key === 'reports' ? 'text-danger' : 'text-warn'}`} aria-hidden />
                  <span>
                    <span className="block text-sm font-semibold text-ink">{a.title}</span>
                    <span className="mt-0.5 block text-sm text-muted">{a.detail}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Section>

      {/* ---------------------------------------------------------------- members */}
      <Section
        title="Members"
        hint="Owners are people with the owner role or at least one live listing. Everyone else is a tenant."
      >
        <TileGrid cols={6}>
          <Tile label="All members" value={m.total} hint="including admins" onClick={() => go('members', { kind: 'all', status: 'all' })} />
          <Tile label="Tenants" value={m.tenants} hint="active, looking for a room" onClick={() => go('members', { kind: 'tenant', status: 'active' })} />
          <Tile label="Owners" value={m.owners} hint="active, with listings" onClick={() => go('members', { kind: 'owner', status: 'active' })} />
          <Tile label="Staff" value={m.admins + m.moderators} hint={`${m.admins} admin${m.admins === 1 ? '' : 's'}, ${m.moderators} moderator${m.moderators === 1 ? '' : 's'}`} onClick={() => go('members', { kind: 'moderator', status: 'all' })} />
          <Tile label="Suspended" value={m.suspended} tone={m.suspended > 0 ? 'alert' : 'default'} hint="cannot sign in" onClick={() => go('members', { kind: 'all', status: 'suspended' })} />
          <Tile label="Joined this week" value={m.new_7d} delta={{ now: m.new_7d, before: m.prev_7d }} hint={`${m.new_30d} in 30 days`} />
        </TileGrid>
      </Section>

      {/* ---------------------------------------------------------------- listings */}
      <Section title="Listings" hint="Live is what members can see right now.">
        <TileGrid cols={7}>
          <Tile label="Live" value={l.live} hint={l.expiring_soon > 0 ? `${l.expiring_soon} due for confirmation` : 'active and visible'} onClick={() => go('listings', { status: 'live' })} />
          <Tile label="Paused" value={l.paused} hint="owner switched off, rented or expired" onClick={() => go('listings', { status: 'paused' })} />
          <Tile label="Rented" value={l.rented} hint="owner found someone" onClick={() => go('listings', { status: 'rented' })} />
          <Tile label="Expired" value={l.expired} tone={l.expired > 0 ? 'alert' : 'default'} hint="not confirmed in 30 days" onClick={() => go('listings', { status: 'expired' })} />
          <Tile label="Previous" value={l.deleted} hint="deleted by the owner" onClick={() => go('listings', { status: 'deleted' })} />
          <Tile label="Hidden" value={l.hidden} tone={l.hidden > 0 ? 'alert' : 'default'} hint="by a moderator" onClick={() => go('listings', { status: 'hidden' })} />
          <Tile label="Posted this week" value={l.new_7d} delta={{ now: l.new_7d, before: l.prev_7d }} hint={`${l.total} ever`} />
        </TileGrid>
      </Section>

      {/* ---------------------------------------------------------------- money */}
      {data.revenue.enabled && (
        <Section title="Money" hint="Owner listing fees, paid by UPI and approved by you.">
          <TileGrid cols={4}>
            <Tile label="Earned, last 30 days" value={rupees(data.revenue.approved_30d_paise / 100)} hint={`${data.revenue.approved_30d} payment${data.revenue.approved_30d === 1 ? '' : 's'}`} onClick={() => go('payments')} />
            <Tile label="Earned in total" value={rupees(data.revenue.approved_total_paise / 100)} hint={`${data.revenue.approved_total} payment${data.revenue.approved_total === 1 ? '' : 's'}`} onClick={() => go('payments')} />
            <Tile label="Waiting for you" value={data.revenue.waiting} tone={data.revenue.waiting > 0 ? 'alert' : 'default'} hint="UTR sent, not yet matched" onClick={() => go('payments')} />
            <Tile label="Listings unpaid" value={data.revenue.awaiting_payment} hint="saved, waiting for the owner to pay" />
          </TileGrid>
        </Section>
      )}

      {/* ---------------------------------------------------------------- reports */}
      <Section title="Reports" hint="Complaints from members about people and listings.">
        <TileGrid cols={5}>
          <Tile label="Open" value={r.open} tone={r.open > 0 ? 'alert' : 'default'} hint="not looked at yet" onClick={() => go('reports', { status: 'open' })} />
          <Tile label="In review" value={r.in_review} hint="someone is on it" onClick={() => go('reports', { status: 'in_review' })} />
          <Tile label="Resolved" value={r.resolved} hint="action taken" onClick={() => go('reports', { status: 'resolved' })} />
          <Tile label="Dismissed" value={r.rejected} hint="nothing wrong" onClick={() => go('reports', { status: 'rejected' })} />
          <Tile
            label="Time to resolve"
            value={r.avg_resolution_hours == null ? '–' : r.avg_resolution_hours < 48 ? `${r.avg_resolution_hours} h` : `${Math.round(r.avg_resolution_hours / 24)} days`}
            hint="average, closed reports"
          />
        </TileGrid>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Panel title="Pending reports by what was reported">
            <HBars
              rows={[
                { label: 'Listings', value: r.pending_listing },
                { label: 'People', value: r.pending_user },
              ]}
              color="bg-danger"
            />
          </Panel>
          <Panel title="All reports by reason">
            <HBars
              rows={Object.entries(data.report_reasons)
                .map(([label, value]) => ({ label, value }))
                .sort((a, b) => b.value - a.value)}
              empty="No reports yet."
              color="bg-warn"
            />
          </Panel>
        </div>
      </Section>

      {/* ---------------------------------------------------------------- trends */}
      <Section
        title="Growth"
        hint="Per day, India time."
        action={
          <div className="inline-flex rounded-lg border border-line bg-white p-0.5 text-xs" role="group" aria-label="Chart range">
            {([7, 30] as const).map((n) => (
              <button
                key={n}
                onClick={() => setRange(n)}
                aria-pressed={range === n}
                className={`rounded-md px-2.5 py-1 font-medium cursor-pointer ${range === n ? 'bg-ink text-white' : 'text-body hover:bg-canvas'}`}
              >
                {n} days
              </button>
            ))}
          </div>
        }
      >
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <Panel><TrendBars data={series('members')} label="New members" /></Panel>
          <Panel><TrendBars data={series('listings')} label="New listings" /></Panel>
          <Panel><TrendBars data={series('messages')} label="Messages sent" color="#0ea5e9" /></Panel>
        </div>

        <TileGrid cols={4}>
          <Tile label="Conversations" value={e.conversations} hint={`${e.conversations_7d} started this week`} />
          <Tile label="Messages" value={e.messages} hint={`${e.messages_7d} this week`} />
          <Tile label="Active chatters" value={e.chatters_7d} hint="sent a message in 7 days" />
          <Tile label="Saved rooms" value={e.favorites} hint="hearts across all listings" />
        </TileGrid>
      </Section>

      {/* ---------------------------------------------------------------- funnel + cities */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Panel title="From sign-up to conversation">
          <HBars
            max={Math.max(1, f.signed_up)}
            rows={[
              { label: 'Signed up', value: f.signed_up },
              { label: 'Finished their profile', value: f.onboarded, hint: `${pct(f.onboarded, f.signed_up)}%` },
              { label: 'Posted a room', value: f.posted_room, hint: `${pct(f.posted_room, f.signed_up)}%` },
              { label: 'Sent a message', value: f.sent_message, hint: `${pct(f.sent_message, f.signed_up)}%` },
            ]}
          />
          <p className="mt-3 text-xs text-faint">Where people drop off. A big gap after sign-up means onboarding needs work; a small "posted a room" means too little supply.</p>
        </Panel>

        <Panel title="Supply and demand by city">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs text-muted">
                <tr>
                  <th className="py-2 pr-3 font-medium">City</th>
                  <th className="py-2 pr-3 font-medium">Members</th>
                  <th className="py-2 pr-3 font-medium">Live listings</th>
                  <th className="py-2 pr-3 font-medium">Members per listing</th>
                  <th className="py-2 font-medium">Average rent</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {data.by_city.map((c) => (
                  <tr key={c.city}>
                    <td className="py-2.5 pr-3 font-medium text-ink">{c.city}</td>
                    <td className="py-2.5 pr-3 tabular-nums">{c.members}</td>
                    <td className="py-2.5 pr-3 tabular-nums">{c.live_listings}</td>
                    <td className="py-2.5 pr-3 tabular-nums">{c.live_listings > 0 ? (c.members / c.live_listings).toFixed(1) : '–'}</td>
                    <td className="py-2.5 tabular-nums">{c.avg_rent ? rupees(c.avg_rent) : '–'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-xs text-faint">A high "members per listing" means more people looking than rooms: recruit owners there.</p>
        </Panel>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Panel title="Live listings by type">
          <HBars
            rows={data.by_type.map((t) => ({ label: TYPE_LABEL[t.type] ?? t.type, value: t.count, hint: t.avg_rent ? `avg ${rupees(t.avg_rent)}` : undefined }))}
            empty="No live listings yet."
          />
        </Panel>
        <Panel title="Busiest areas">
          <HBars rows={data.top_areas.map((a) => ({ label: `${a.locality}, ${a.city}`, value: a.count }))} empty="No live listings yet." />
        </Panel>
      </div>

      {/* ---------------------------------------------------------------- audit */}
      <Section title="Recent admin activity" hint="Every suspension, restore, hide and report decision is logged with who did it and why.">
        <Panel>
          {data.recent_actions.length === 0 ? (
            <p className="text-sm text-muted">Nothing yet. Actions you take will appear here.</p>
          ) : (
            <ul className="divide-y divide-line">
              {data.recent_actions.map((a) => (
                <li key={a.id} className="flex flex-wrap items-baseline gap-x-2 gap-y-1 py-2.5 text-sm">
                  <span className="font-medium text-ink">{a.admin_name ?? 'An admin'}</span>
                  <span className="text-body">{ACTION_TEXT[a.action] ?? String(a.action).replace(/_/g, ' ')}</span>
                  {a.target_label && <span className="text-ink">{a.target_label}</span>}
                  {a.note && <Badge tone="neutral" className="max-w-full truncate">{a.note}</Badge>}
                  <span className="ml-auto text-xs text-faint">{relativeDay(a.created_at)}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </Section>
    </div>
  );
}
