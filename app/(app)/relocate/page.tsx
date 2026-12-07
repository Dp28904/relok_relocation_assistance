import { notFound } from 'next/navigation';
import { PageContainer, PageHeader } from '@/components/layout/PageContainer';
import { featureOn } from '@/lib/features';
import { getViewer } from '@/lib/viewer';
import { createClient } from '@/lib/supabase/server';
import { RelocateForm } from '@/features/relocate/RelocateForm';

export const metadata = {
  title: 'Request a place · Relok',
  description: 'Tell us the area, budget and dates. The Relok team finds a home for you.',
};
export const dynamic = 'force-dynamic';

const STEPS = [
  ['Tell us what you need', 'Area or workplace, budget, dates and who is moving.'],
  ['We call you within a day', 'A real person who knows the sectors, GIFT City and Infocity.'],
  ['Shortlist and visits', 'Homes that fit, including ones not listed on Relok yet.'],
  ['Move in', 'Agreement, police registration, movers and furniture arranged.'],
];

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.slice(0, 80);

/**
 * "Request a place" (MASTER_PLAN.md step 1.4). Members only: signed-out visitors are sent to sign in and
 * brought back here. Opened from Explore with the area, room type and budget they were looking at.
 */
export default async function RelocatePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (!(await featureOn('relocate'))) notFound();
  const [viewer, sp, db] = await Promise.all([getViewer(), searchParams, createClient()]);
  if (!viewer) notFound(); // the (app) layout already sent signed-out visitors to sign in
  const { data: account } = await db.from('users').select('phone').eq('id', viewer.id).maybeSingle();

  const area = one(sp.area);
  const city = one(sp.city);
  const type = one(sp.type);
  const budget = Number(one(sp.budget)) || undefined;
  const where = [area, city].filter(Boolean).join(', ');

  return (
    <PageContainer width="narrow">
      <PageHeader
        title={where ? `Request a place in ${where}` : 'Request a place'}
        description="Not finding the right home on Relok? Tell us what you need and our team will find it for you, including places that are not listed yet."
      />
      <ol className="grid gap-3 sm:grid-cols-2">
        {STEPS.map(([title, text], i) => (
          <li key={title} className="rounded-xl border border-line bg-white p-4 text-sm">
            <span className="text-xs font-medium text-brand">Step {i + 1}</span>
            <span className="mt-1 block font-medium text-ink">{title}</span>
            <span className="mt-0.5 block text-muted">{text}</span>
          </li>
        ))}
      </ol>
      <div className="mt-6 rounded-xl border border-line bg-white p-5">
        <h2 className="text-lg font-semibold text-ink">Your request</h2>
        <p className="mt-1 text-sm text-muted">Takes a minute. No payment now: we share options and the price on the call.</p>
        <div className="mt-5">
          <RelocateForm
            source={one(sp.src)}
            prefill={{
              name: viewer.name === 'You' ? '' : viewer.name,
              email: viewer.email,
              phone: account?.phone ? `+${account.phone.replace(/^\+/, '')}` : '',
              area: where || undefined,
              roomType: type,
              budget,
            }}
          />
        </div>
      </div>
    </PageContainer>
  );
}
