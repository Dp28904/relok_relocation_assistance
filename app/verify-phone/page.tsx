import React from 'react';
import { redirect } from 'next/navigation';
import { getViewer } from '@/lib/viewer';
import { homeFor } from '@/lib/home';
import { SafePath } from '@/lib/validators/common';
import { VerifyPhoneForm } from '@/features/phone/VerifyPhoneForm';
import { testShortcutsAllowed } from '@/lib/test-shortcuts';

export const metadata = { title: 'Verify your mobile number · Relok' };
export const dynamic = 'force-dynamic';

/**
 * Every member verifies a mobile number once, right after signing up (the app shell sends anyone without one
 * here). `next` is where to continue afterwards, e.g. the post page an owner chose during onboarding.
 */
export default async function VerifyPhonePage({ searchParams }: { searchParams: Promise<{ next?: string; change?: string }> }) {
  const viewer = await getViewer();
  if (!viewer) redirect('/login?next=/verify-phone');
  if (!viewer.isActive) redirect('/auth/signout?reason=suspended');

  const { next, change } = await searchParams;
  const goTo = next && SafePath.safeParse(next).success && !next.startsWith('/verify-phone') ? next : homeFor(viewer.role);
  // A verified member only stays here to change their number (Profile → Change number).
  if (viewer.phoneVerified && change !== '1') redirect(goTo);

  return <VerifyPhoneForm next={change === '1' ? '/profile' : goTo} changing={viewer.phoneVerified} testMode={process.env.PHONE_TEST_MODE === 'on' && testShortcutsAllowed()} />;
}
