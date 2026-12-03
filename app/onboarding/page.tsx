import React from 'react';
import { redirect } from 'next/navigation';
import { getViewer } from '@/lib/viewer';
import { OnboardingFlow } from '@/features/onboarding/OnboardingFlow';

export const metadata = { title: 'Set up your profile · Relok' };
export const dynamic = 'force-dynamic';

export default async function OnboardingPage() {
  const viewer = await getViewer();
  if (!viewer) redirect('/login');
  return <OnboardingFlow initialName={viewer.name === 'You' ? '' : viewer.name} />;
}
