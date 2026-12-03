import React from 'react';
import { redirect } from 'next/navigation';
import { getViewer } from '@/lib/viewer';
import { getAuthUser, staffNeedsMfa } from '@/lib/auth';
import { PageContainer } from '@/components/layout/PageContainer';
import { MfaGate } from '@/features/admin/components/MfaGate';

export const metadata = { title: 'Two-step verification · Relok', robots: { index: false } };
export const dynamic = 'force-dynamic';

export default async function AdminMfaPage() {
  const viewer = await getViewer();
  if (!viewer?.isStaff) redirect('/home');
  const user = await getAuthUser();
  if (user && !staffNeedsMfa(user)) redirect('/admin'); // already verified, or not required here

  return (
    <PageContainer>
      <MfaGate />
    </PageContainer>
  );
}
