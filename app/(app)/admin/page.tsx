import React from 'react';
import { redirect } from 'next/navigation';
import { getViewer } from '@/lib/viewer';
import { getAuthUser, staffNeedsMfa } from '@/lib/auth';
import { PageContainer } from '@/components/layout/PageContainer';
import { AdminDashboardView } from '@/features/admin/components/AdminDashboardView';

export const metadata = { title: 'Admin · Relok' };
export const dynamic = 'force-dynamic';

/**
 * Admin and moderation area. Everyone else is sent to Explore before anything renders, and staff who
 * have not passed two-step verification are sent to do it. Every action checks both again on the
 * server, and the database checks them a third time.
 */
export default async function AdminPage() {
  const viewer = await getViewer();
  if (!viewer?.isStaff) redirect('/home');
  const user = await getAuthUser();
  if (user && staffNeedsMfa(user)) redirect('/admin/mfa');

  return (
    <PageContainer>
      <AdminDashboardView isAdmin={viewer.isAdmin} />
    </PageContainer>
  );
}
