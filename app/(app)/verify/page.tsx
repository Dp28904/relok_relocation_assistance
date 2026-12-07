import { notFound } from 'next/navigation';
import { PageContainer, PageHeader } from '@/components/layout/PageContainer';
import { featureOn } from '@/lib/features';
import { getViewer } from '@/lib/viewer';
import { getMyVerifications } from '@/actions/verification.actions';
import { VerifyView } from '@/features/verify/VerifyView';

export const metadata = { title: 'Get verified · Relok' };
export const dynamic = 'force-dynamic';

/** Verification (MASTER_PLAN.md step 5.1). Hidden until the 'verification' switch is on. */
export default async function VerifyPage() {
  if (!(await featureOn('verification'))) notFound();
  const [initial, viewer] = await Promise.all([getMyVerifications(), getViewer()]);
  return (
    <PageContainer width="narrow">
      <PageHeader title="Get verified" description="Verified members get more replies: tenants trust a checked owner, owners trust a checked tenant." />
      <VerifyView initial={initial} isBroker={viewer?.role === 'broker'} />
    </PageContainer>
  );
}
