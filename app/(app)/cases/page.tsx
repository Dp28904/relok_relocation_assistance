import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Route } from 'lucide-react';
import { PageContainer, PageHeader } from '@/components/layout/PageContainer';
import { EmptyState } from '@/components/common/EmptyState';
import { Badge } from '@/components/ui/Badge';
import { FormAlert } from '@/components/ui/Input';
import { featureOn } from '@/lib/features';
import { listMyCases } from '@/actions/cases.actions';
import { STAGE_LABEL } from '@/features/cases/CaseView';
import { shortDate } from '@/lib/format';

export const metadata = { title: 'Moves' };
export const dynamic = 'force-dynamic';

/** Moves the viewer is part of: their own, their company's (HR), or all (staff). */
export default async function CasesPage() {
  if (!(await featureOn('cases'))) notFound();
  const res = await listMyCases();
  const cases = res.success ? res.data : [];
  return (
    <PageContainer width="narrow">
      <PageHeader title="Moves" description="Step-by-step trackers for relocations Relok is handling." />
      {!res.success ? (
        <FormAlert>{res.error}</FormAlert>
      ) : cases.length === 0 ? (
        <EmptyState icon={Route} title="No moves yet" description="When Relok handles a move for you or your company, its checklist appears here." />
      ) : (
        <ul className="divide-y divide-line rounded-xl border border-line bg-white">
          {cases.map((c) => (
            <li key={c.id}>
              <Link href={`/cases/${c.id}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3.5 text-sm hover:bg-canvas">
                <span className="min-w-0 flex-1">
                  <span className="block font-medium text-ink">{c.title}</span>
                  <span className="block text-xs text-muted">
                    {[c.org_name, c.employee_name, c.arrival_date ? `arriving ${shortDate(c.arrival_date)}` : null].filter(Boolean).join(' · ')}
                  </span>
                </span>
                <span className="text-xs text-muted">{c.tasks_done}/{c.tasks_total} done</span>
                <Badge tone={c.stage === 'moved_in' ? 'brand' : c.stage === 'closed' ? 'neutral' : 'warn'}>{STAGE_LABEL[c.stage]}</Badge>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </PageContainer>
  );
}
