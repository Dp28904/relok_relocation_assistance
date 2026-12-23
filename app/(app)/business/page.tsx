import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Building2 } from 'lucide-react';
import { PageContainer, PageHeader } from '@/components/layout/PageContainer';
import { ButtonLink } from '@/components/ui/Button';
import { featureOn } from '@/lib/features';
import { getOrgDashboard, myOrganizations } from '@/actions/business.actions';
import { OrgDashboardView } from '@/features/business/OrgDashboardView';

export const metadata = { title: 'Company account' };
export const dynamic = 'force-dynamic';

/** Company accounts (MASTER_PLAN.md step 4.1). HR sees the dashboard; employees see their company; others a short pitch. */
export default async function BusinessPage({ searchParams }: { searchParams: Promise<{ org?: string }> }) {
  if (!(await featureOn('business'))) notFound();
  const orgs = await myOrganizations();
  if (!orgs.success) throw new Error(orgs.error); // not "no company": the error page offers to try again
  const mine = orgs.data;
  const wanted = (await searchParams).org;
  const hrOrg = mine.find((o) => o.role !== 'employee' && (!wanted || o.org_id === wanted));

  if (hrOrg) {
    const initial = await getOrgDashboard({ orgId: hrOrg.org_id });
    return (
      <PageContainer>
        <PageHeader title={hrOrg.name} description="Your company account: invite the people you are relocating and follow each move." />
        <OrgDashboardView orgId={hrOrg.org_id} initial={initial} />
      </PageContainer>
    );
  }

  const employeeOf = mine.find((o) => o.role === 'employee');
  return (
    <PageContainer width="narrow">
      <PageHeader title="Company account" />
      <div className="rounded-xl border border-line bg-white p-5 text-sm">
        <Building2 className="size-6 text-brand" aria-hidden />
        {employeeOf ? (
          <>
            <p className="mt-3 text-base font-medium text-ink">{employeeOf.name} is helping you move.</p>
            <p className="mt-1 text-body">Find a place, book visits and sign your agreement on Relok. Your HR team sees how your move is going, not your messages or payments.</p>
            <div className="mt-4 flex flex-wrap gap-2">
              <ButtonLink href="/home?stays=1" fullWidth={false}>Find a place</ButtonLink>
              <ButtonLink href="/relocate?src=company" variant="secondary" fullWidth={false}>Ask Relok to find one for me</ButtonLink>
            </div>
          </>
        ) : (
          <>
            <p className="mt-3 text-base font-medium text-ink">Relocating staff to Gandhinagar or Ahmedabad?</p>
            <p className="mt-1 text-body">A company account lets your HR team invite people, set budgets and follow every move: homes near your office, visits, rent agreements and move-in, with one point of contact.</p>
            <ButtonLink href="/relocate?src=business" className="mt-4" fullWidth={false}>Talk to us</ButtonLink>
            <p className="mt-3 text-xs text-muted">Already invited? Open the link in your invite email. <Link href="/help" className="text-brand hover:underline">Help</Link></p>
          </>
        )}
      </div>
    </PageContainer>
  );
}
