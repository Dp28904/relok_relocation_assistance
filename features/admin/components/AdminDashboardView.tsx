"use client";

import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { getAdminDashboard } from '@/actions/moderation.actions';
import { useServerData } from '@/hooks/useServerData';
import { PageHeader } from '@/components/layout/PageContainer';
import { Button } from '@/components/ui/Button';
import { FormAlert } from '@/components/ui/Input';
import { relativeDay } from '@/lib/format';
import type { AdminTab, Goto, Preset, Runner } from '../nav';
import { ListingsPanel } from './ListingsPanel';
import { MembersPanel } from './MembersPanel';
import { OverviewPanel } from './OverviewPanel';
import { ReportsPanel } from './ReportsPanel';
import { LoadingBlock, SegTabs } from './kit';

const TABS: AdminTab[] = ['overview', 'reports', 'members', 'listings'];

/**
 * Admin home. One request loads every counter and chart (the SQL function admin_dashboard);
 * each tab then loads its own list when opened. Tiles and attention cards open the matching
 * tab already filtered, so "3 suspended tenants" is one click from the people themselves.
 */
export function AdminDashboardView() {
  const dash = useServerData(() => getAdminDashboard(), []);
  const [tab, setTab] = useState<AdminTab>('overview');
  const [preset, setPreset] = useState<Preset | undefined>();
  const [epoch, setEpoch] = useState(0); // bumping it remounts the open panel, which reloads its list

  // Keep the tab in the address (#reports) so a refresh or a shared link lands in the same place.
  useEffect(() => {
    const fromHash = window.location.hash.slice(1) as AdminTab;
    if (TABS.includes(fromHash)) setTab(fromHash);
  }, []);

  const go: Goto = useCallback((next, nextPreset) => {
    setTab(next);
    setPreset(nextPreset);
    setEpoch((n) => n + 1);
    window.history.replaceState(null, '', next === 'overview' ? window.location.pathname : `#${next}`);
    window.scrollTo({ top: 0 });
  }, []);

  const run: Runner = async (fn, after) => {
    const res = await fn();
    if (!res.success) return res.error ?? 'That did not work. Please try again.';
    after?.();
    dash.reload(); // counters and the activity log change with every action
    return null;
  };

  const d = dash.data;
  const pending = d ? d.reports.open + d.reports.in_review : undefined;

  return (
    <>
      <PageHeader
        title="Admin"
        description="See how Relok is doing, what needs a decision, and act on it. Only administrators can see this page."
        action={
          <div className="flex items-center gap-3">
            {d && <span className="hidden text-xs text-faint sm:inline">Updated {relativeDay(d.generated_at)}</span>}
            <Button
              variant="secondary"
              size="sm"
              fullWidth={false}
              isLoading={dash.isLoading}
              icon={<RefreshCw className="size-3.5" aria-hidden />}
              onClick={() => { dash.reload(); setEpoch((n) => n + 1); }}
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
          { id: 'overview', label: 'Overview' },
          { id: 'reports', label: 'Reports', count: pending, alert: true },
          { id: 'members', label: 'Members', count: d?.members.total },
          { id: 'listings', label: 'Listings', count: d?.listings.live },
        ]}
      />

      {dash.error && !d && <FormAlert>{dash.error}</FormAlert>}

      {tab === 'overview' &&
        (d ? <OverviewPanel data={d} go={go} /> : dash.error ? null : <LoadingBlock rows={4} />)}
      {tab === 'reports' && <ReportsPanel key={`r${epoch}`} stats={d?.reports} preset={preset} run={run} />}
      {tab === 'members' && <MembersPanel key={`m${epoch}`} stats={d?.members} preset={preset} run={run} />}
      {tab === 'listings' && <ListingsPanel key={`l${epoch}`} stats={d?.listings} preset={preset} run={run} />}
    </>
  );
}
