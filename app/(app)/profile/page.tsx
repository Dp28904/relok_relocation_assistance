import React from 'react';
import { PageContainer } from '@/components/layout/PageContainer';
import { ProfileView } from '@/features/profile/ProfileView';
import { getProfileOverview } from '@/actions/profile.actions';

export const metadata = {
  title: 'Profile · Relok',
  description: 'Your details, living preferences, listings and saved rooms.',
};

export const dynamic = 'force-dynamic';

export default async function ProfilePage() {
  // Fetched here with the same action the browser would call, so the page opens with its data.
  const initial = await getProfileOverview();
  return (
    <PageContainer>
      <ProfileView initial={initial} />
    </PageContainer>
  );
}
