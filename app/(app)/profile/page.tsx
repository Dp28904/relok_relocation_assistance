import React from 'react';
import { PageContainer } from '@/components/layout/PageContainer';
import { ProfileView } from '@/features/profile/ProfileView';
import { getProfileOverview } from '@/actions/profile.actions';
import { getMyVerifications } from '@/actions/verification.actions';
import { featureOn } from '@/lib/features';
import { getViewer } from '@/lib/viewer';

export const metadata = {
  title: 'Profile · Relok',
  description: 'Your details, ID verification, living preferences, listings and saved rooms.',
};

export const dynamic = 'force-dynamic';

export default async function ProfilePage() {
  // Fetched here with the same actions the browser would call, so the page opens with its data.
  // ID verification (Aadhaar, PAN, ownership papers) lives here while the 'verification' switch is on.
  const [initial, idChecks, viewer] = await Promise.all([getProfileOverview(), featureOn('verification'), getViewer()]);
  const verify = idChecks ? await getMyVerifications() : null;
  return (
    <PageContainer>
      <ProfileView initial={initial} verify={verify} isBroker={viewer?.role === 'broker'} />
    </PageContainer>
  );
}
