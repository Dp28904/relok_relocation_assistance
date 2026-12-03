import React from 'react';
import { redirect } from 'next/navigation';
import { getViewer } from '@/lib/viewer';
import { PageContainer } from '@/components/layout/PageContainer';
import { AdminDashboardView } from '@/features/admin/components/AdminDashboardView';

export const metadata = { title: 'Admin · Relok' };
export const dynamic = 'force-dynamic';

/**
 * Admin dashboard. Non-admins are sent to Explore before anything renders;
 * every admin action also checks the role again on the server.
 */
export default async function AdminPage() {
  const viewer = await getViewer();
  if (!viewer?.isAdmin) redirect('/home');

  return (
    <PageContainer>
      <AdminDashboardView />
    </PageContainer>
  );
}
