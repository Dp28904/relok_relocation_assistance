import React from 'react';
import { redirect } from 'next/navigation';
import { AppShell } from '@/components/layout/AppShell';
import { getViewer } from '@/lib/viewer';
import { enabledFeatures } from '@/lib/features';

export const metadata = {
  title: 'Relok',
  description: 'Find rooms and compatible roommates.',
};

/**
 * Signed-in area. Loads the viewer once on the server: the shell renders
 * admin navigation only for admins, and suspended accounts are signed out.
 */
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const [viewer, features] = await Promise.all([getViewer(), enabledFeatures()]);
  if (!viewer) redirect('/login');
  if (!viewer.isActive) redirect('/auth/signout?reason=suspended');
  // A verified mobile number is required before anything else (actions check it again on the server).
  if (!viewer.phoneVerified) redirect('/verify-phone');

  return (
    <AppShell
      viewer={{
        name: viewer.name,
        email: viewer.email,
        avatarUrl: viewer.avatarUrl,
        city: viewer.city,
        role: viewer.role,
        isAdmin: viewer.isAdmin,
        isStaff: viewer.isStaff,
        isModerator: viewer.isModerator,
        features: [...features],
      }}
    >
      {children}
    </AppShell>
  );
}
