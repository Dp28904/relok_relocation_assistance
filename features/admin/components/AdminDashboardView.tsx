"use client";

import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { getAdminDashboard } from '@/actions/moderation.actions';
import { getStaffCounts } from '@/actions/staff.actions';
import { useServerData } from '@/hooks/useServerData';
import { PageHeader } from '@/components/layout/PageContainer';
import { Button } from '@/components/ui/Button';
import { FormAlert } from '@/components/ui/Input';
import { relativeDay } from '@/lib/format';
import type { AdminTab, Goto, Preset, Runner } from '../nav';
import { InboxPanel } from './InboxPanel';
import { LeadsPanel } from './LeadsPanel';
import { ListingsPanel } from './ListingsPanel';
import { MembersPanel } from './MembersPanel';
import { OverviewPanel } from './OverviewPanel';
import { OrdersPanel } from './OrdersPanel';
import { CompaniesPanel } from './CompaniesPanel';
import { ServicesPanel } from './ServicesPanel';
import { VerificationsPanel } from './VerificationsPanel';
import { PaymentsPanel } from './PaymentsPanel';
import { ReportsPanel } from './ReportsPanel';
import { LoadingBlock, SegTabs } from './kit';

const ADMIN_TABS: AdminTab[] = ['overview', 'reports', 'members', 'listings', 'payments', 'orders', 'companies', 'services', 'verifications', 'leads', 'inbox'];
// Moderators have no analytics: they land on the report queue.
const MODERATOR_TABS: AdminTab[] = ['reports', 'members', 'listings', 'services', 'verifications', 'leads', 'inbox'];

/**
 * Admin home. One request loads every counter and chart (the SQL function admin_dashboard);
 * each tab then loads its own list when opened. Tiles and attention cards open the matching
 * tab already filtered, so "3 suspended tenants" is one click from the people themselves.
 */
export function AdminDashboardView({ isAdmin }: { isAdmin: boolean }) {
  const TABS = isAdmin ? ADMIN_TABS : MODERATOR_TABS;
  // Admins load the whole dashboard (one request). Moderators load three small counters instead.
  const dash = useServerData(() => (isAdmin ? getAdminDashboard() : Promise.resolve({ success: true as const, data: null })), [isAdmin]);
  const staffCounts = useServerData(() => (isAdmin ? Promise.resolve({ success: true as const, data: null }) : getStaffCounts()), [isAdmin]);
  const [tab, setTab] = useState<AdminTab>(isAdmin ? 'overview' : 'reports');
  const [preset, setPreset] = useState<Preset | undefined>();
  const [epoch, setEpoch] = useState(0); // bumping it remounts the open panel, which reloads its list

  // Keep the tab in the address (#reports) so a refresh or a shared link lands in the same place.
  useEffect(() => {
    const fromHash = window.location.hash.slice(1) as AdminTab;
    if (TABS.includes(fromHash)) setTab(fromHash);
  }, [TABS]);

  const go: Goto = useCallback((next, nextPreset) => {
    setTab(next);
    setPreset(nextPreset);
    setEpoch((n) => n + 1);
    window.history.replaceState(null, '', next === TABS[0] ? window.location.pathname : `#${next}`);
    window.scrollTo({ top: 0 });
  }, []);

  const run: Runner = async (fn, after) => {
    const res = await fn().catch(() => ({ success: false, error: 'Could not reach the server. Check your connection and try again.' }));
    if (!res.success) return res.error ?? 'That did not work. Please try again.';
    after?.();
    dash.reload(); // counters and the activity log change with every action
    staffCounts.reload();
    return null;
  };

  const d = dash.data ?? undefined;
  const c = staffCounts.data ?? undefined;
  const pending = d ? d.reports.open + d.reports.in_review : c?.reports;
  const inbox = d ? { appeals: d.inbox.appeals_open, feedback: d.inbox.feedback_new } : c ? { appeals: c.appeals, feedback: c.feedback } : undefined;

  return (
    <>
      <PageHeader
        title={isAdmin ? 'Admin' : 'Moderation'}
        description={isAdmin ? 'See how Relok is doing, what needs a decision, and act on it. Only staff can see this page.' : 'Work the report queue, members, listings and appeals. Every action is written to the admin log.'}
        action={
          <div className="flex items-center gap-3">
            {d && <span className="hidden text-xs text-faint sm:inline">Updated {relativeDay(d.generated_at)}</span>}
            <Button
              variant="secondary"
              size="sm"
              fullWidth={false}
              isLoading={dash.isLoading}
              icon={<RefreshCw className="size-3.5" aria-hidden />}
              onClick={() => { dash.reload(); staffCounts.reload(); setEpoch((n) => n + 1); }}
            >
              Refresh
            </Button>
          </div>
        }
      />

      <SegTabs<AdminTab>
        label="Admin sections"
        value={tab}
        onChange={(t) => go(t)}
        items={[
          ...(isAdmin ? [{ id: 'overview' as const, label: 'Overview' }] : []),
          { id: 'reports', label: 'Reports', count: pending, alert: true },
          { id: 'members', label: 'Members', count: d?.members.total },
          { id: 'listings', label: 'Listings', count: d?.listings.live },
          ...(isAdmin ? [{ id: 'payments' as const, label: 'Payments', count: d?.revenue.waiting, alert: true }] : []),
          ...(isAdmin ? [{ id: 'orders' as const, label: 'Orders' }, { id: 'companies' as const, label: 'Companies' }] : []),
          { id: 'services', label: 'Services' },
          { id: 'verifications', label: 'Verify' },
          { id: 'leads', label: 'Leads' },
          { id: 'inbox', label: 'Inbox', count: inbox ? inbox.appeals + inbox.feedback : undefined, alert: !!inbox && inbox.appeals > 0 },
        ]}
      />

      {(dash.error || staffCounts.error) && !d && !c && <FormAlert>{dash.error || staffCounts.error}</FormAlert>}

      {tab === 'overview' &&
        (d ? <OverviewPanel data={d} go={go} /> : dash.error ? null : <LoadingBlock rows={4} />)}
      {tab === 'reports' && <ReportsPanel key={`r${epoch}`} stats={d?.reports} preset={preset} run={run} isAdmin={isAdmin} />}
      {tab === 'members' && <MembersPanel key={`m${epoch}`} stats={d?.members} preset={preset} run={run} isAdmin={isAdmin} />}
      {tab === 'listings' && <ListingsPanel key={`l${epoch}`} stats={d?.listings} preset={preset} run={run} isAdmin={isAdmin} />}
      {tab === 'payments' && isAdmin && <PaymentsPanel key={`p${epoch}`} stats={d?.revenue} run={run} />}
      {tab === 'orders' && isAdmin && <OrdersPanel key={`o${epoch}`} run={run} />}
      {tab === 'companies' && isAdmin && <CompaniesPanel key={`c${epoch}`} run={run} />}
      {tab === 'services' && <ServicesPanel key={`s${epoch}`} run={run} />}
      {tab === 'verifications' && <VerificationsPanel key={`v${epoch}`} run={run} />}
      {tab === 'leads' && <LeadsPanel key={`d${epoch}`} run={run} />}
      {tab === 'inbox' && <InboxPanel key={`i${epoch}`} counts={inbox} preset={preset} run={run} />}
    </>
  );
}
