import React from 'react';
import { PageContainer } from '@/components/layout/PageContainer';
import { ProfileView } from '@/features/profile/ProfileView';

export const metadata = {
  title: 'Profile · Relok',
  description: 'Your details, living preferences, listings and saved rooms.',
};

export const dynamic = 'force-dynamic';

export default function ProfilePage() {
  return (
    <PageContainer>
      <ProfileView />
    </PageContainer>
  );
}
