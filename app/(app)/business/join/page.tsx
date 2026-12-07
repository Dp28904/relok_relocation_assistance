import { notFound } from 'next/navigation';
import { PageContainer, PageHeader } from '@/components/layout/PageContainer';
import { featureOn } from '@/lib/features';
import { previewOrgInvite } from '@/actions/business.actions';
import { getViewer } from '@/lib/viewer';
import { JoinOrg } from '@/features/business/JoinOrg';

export const metadata = { title: 'Join your company on Relok' };
export const dynamic = 'force-dynamic';

/** The invite link (migration 040). Signed-in only (the proxy sends others to sign in and back here). */
export default async function JoinPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  if (!(await featureOn('business'))) notFound();
  const token = (await searchParams).token ?? '';
  const [preview, viewer] = await Promise.all([/^[0-9a-f]{64}$/.test(token) ? previewOrgInvite({ token }) : null, getViewer()]);
  const invite = preview?.success ? preview.data : null;
  return (
    <PageContainer width="narrow">
      <PageHeader title="Join your company on Relok" />
      <JoinOrg token={token} invite={invite} myEmail={viewer?.email ?? ''} />
    </PageContainer>
  );
}
