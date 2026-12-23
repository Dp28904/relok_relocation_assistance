import { notFound } from 'next/navigation';
import { PageContainer, PageHeader } from '@/components/layout/PageContainer';
import { featureOn } from '@/lib/features';
import { Id } from '@/lib/validators/common';
import { getCase } from '@/actions/cases.actions';
import { CaseTracker } from '@/features/cases/CaseView';

export const metadata = { title: 'Move tracker' };
export const dynamic = 'force-dynamic';

/** One move's tracker. Only the people on the case (and staff) get it; anyone else gets a 404. */
export default async function CasePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!Id.safeParse(id).success || !(await featureOn('cases'))) notFound();
  const initial = await getCase({ id });
  if (!initial.success) {
    if (initial.code === 'NOT_FOUND') notFound();
    throw new Error(initial.error); // a passing problem: the error page offers to try again
  }
  return (
    <PageContainer width="narrow">
      <PageHeader title={initial.data.title} description="Your move, step by step. Relok, you and your HR team see the same checklist." />
      <CaseTracker id={id} initial={initial} />
    </PageContainer>
  );
}
