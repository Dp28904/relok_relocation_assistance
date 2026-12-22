import React, { cache } from 'react';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { ArrowLeft, Briefcase, MapPin } from 'lucide-react';
import { createClient } from '@/lib/supabase/server';
import { getViewerId } from '@/lib/viewer';
import { ProfilesRepository } from '@/lib/repositories/profiles.repository';
import { Id } from '@/lib/validators/common';
import { NotFoundError } from '@/lib/errors';
import { one } from '@/lib/mappers';
import type { PreferenceSummary } from '@/lib/types/rows';
import { computeMatch } from '@/lib/matching/score';
import { rupees, monthYear, shortDate, FOOD, SMOKING, TIDINESS } from '@/lib/format';
import { GUESTS_LABEL, NOISE, PETS_LABEL, ROUTINE_LABEL } from '@/lib/living';
import { PageContainer } from '@/components/layout/PageContainer';
import { Avatar } from '@/components/ui/Avatar';
import { ButtonLink } from '@/components/ui/Button';
import { MatchScore } from '@/components/common/MatchScore';
import { PersonActions } from '@/features/marketplace/components/PersonActions';

export const dynamic = 'force-dynamic';

const NO_PREFS: PreferenceSummary = {
  budget_min: null,
  budget_max: null,
  food_preference: null,
  smoking_preference: null,
  cleanliness_level: null,
};

function age(dob?: string | null) {
  if (!dob) return null;
  const d = new Date(dob);
  const n = new Date();
  return n.getFullYear() - d.getFullYear() - (n < new Date(n.getFullYear(), d.getMonth(), d.getDate()) ? 1 : 0);
}

/** Starts both queries at once using the id from the verified token; shared by metadata and page. */
const loadPerson = cache(async (id: string) => {
  if (!Id.safeParse(id).success) return null;
  const viewerId = await getViewerId();
  if (!viewerId) return null;
  const repo = new ProfilesRepository(await createClient());
  try {
    const [person, myPrefs] = await Promise.all([repo.findCardById(id), repo.findMatchPrefs(viewerId)]);
    return { person, myPrefs, viewerId };
  } catch (e) {
    // Only a missing (or hidden) one is a 404. A database problem shows the error page, with a way to try again.
    if (e instanceof NotFoundError) return null;
    throw e;
  }
});

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const data = await loadPerson((await params).id);
  return { title: data ? `${data.person.full_name}` : 'Profile not found' };
}

export default async function RoommatePage({ params }: { params: Promise<{ id: string }> }) {
  const data = await loadPerson((await params).id);
  if (!data) notFound();
  const { person, myPrefs, viewerId } = data;
  if (person.user_id === viewerId) redirect('/profile');

  const prefs = one(person.user_preferences) ?? NO_PREFS;
  const match = computeMatch(myPrefs, { ...prefs, city: person.city });
  const years = age(person.date_of_birth);

  const lifestyle = [
    ['Budget', prefs.budget_min != null && prefs.budget_max != null ? `${rupees(prefs.budget_min)} – ${rupees(prefs.budget_max)} /month` : 'Not shared'],
    ['Food', (prefs.food_preference && FOOD[prefs.food_preference]) || 'Not shared'],
    ['Smoking', (prefs.smoking_preference && SMOKING[prefs.smoking_preference]) || 'Not shared'],
    ['Tidiness', prefs.cleanliness_level ? `${TIDINESS[prefs.cleanliness_level]} (${prefs.cleanliness_level}/5)` : 'Not shared'],
    ['Wants to move in', prefs.move_in_date ? shortDate(prefs.move_in_date) : 'Not shared'],
    ['Works or studies at', prefs.workplace || 'Not shared'],
    ['Daily routine', (prefs.daily_routine && ROUTINE_LABEL[prefs.daily_routine]) || 'Not shared'],
    ['Noise', prefs.noise_tolerance ? NOISE[prefs.noise_tolerance] : 'Not shared'],
    ['Guests', (prefs.guest_policy && GUESTS_LABEL[prefs.guest_policy]) || 'Not shared'],
    ['Pets', PETS_LABEL(prefs.pets_allowed) ?? 'Not shared'],
  ];

  return (
    <PageContainer width="narrow">
      <Link href="/home?tab=people" className="inline-flex w-fit items-center gap-1.5 text-sm text-muted hover:text-ink">
        <ArrowLeft className="size-4" aria-hidden /> Back to roommates
      </Link>

      <div className="grid grid-cols-1 gap-6 md:grid-cols-[1fr_280px]">
        <div className="space-y-6">
          <section className="flex items-start gap-4 rounded-xl border border-line bg-white p-5">
            <Avatar name={person.full_name} src={person.avatar_url} size="xl" />
            <div className="min-w-0">
              <h1 className="text-xl font-semibold tracking-tight text-ink">
                {person.full_name}
                {years ? <span className="font-normal text-muted">, {years}</span> : null}
              </h1>
              <p className="mt-1 flex items-center gap-1.5 text-sm text-muted">
                <Briefcase className="size-4" aria-hidden /> {person.occupation || 'Occupation not shared'}
              </p>
              <p className="mt-0.5 flex items-center gap-1.5 text-sm text-muted">
                <MapPin className="size-4" aria-hidden />
                {person.locality ? `${person.locality}, ` : ''}
                {person.city}
              </p>
              <p className="mt-2 text-xs text-faint">On Relok since {monthYear(person.created_at)}</p>
            </div>
          </section>

          {person.bio && (
            <section className="rounded-xl border border-line bg-white p-5">
              <h2 className="text-base font-semibold text-ink">About</h2>
              <p className="mt-2 text-sm leading-relaxed text-body">{person.bio}</p>
            </section>
          )}

          <section className="rounded-xl border border-line bg-white p-5">
            <h2 className="text-base font-semibold text-ink">Living preferences</h2>
            <dl className="mt-3 divide-y divide-line">
              {lifestyle.map(([label, value]) => (
                <div key={label} className="flex justify-between gap-4 py-2.5 text-sm">
                  <dt className="text-muted">{label}</dt>
                  <dd className="text-right font-medium text-ink">{value}</dd>
                </div>
              ))}
            </dl>
          </section>
        </div>

        <aside className="space-y-4 md:sticky md:top-6 md:self-start">
          <section className="rounded-xl border border-line bg-white p-5">
            <h2 className="text-sm font-semibold text-ink">How well you match</h2>
            <div className="mt-3">
              <MatchScore score={match.score} size="lg" />
            </div>
            {match.score == null ? (
              <div className="mt-3 space-y-3">
                <p className="text-sm text-muted">
                  We need your budget, food, smoking and tidiness preferences to compare you.
                </p>
                <ButtonLink href="/profile" variant="secondary" size="sm" fullWidth>
                  Add my preferences
                </ButtonLink>
              </div>
            ) : (
              <ul className="mt-4 space-y-3">
                {match.factors.map((f) => (
                  <li key={f.label}>
                    <div className="flex justify-between text-sm">
                      <span className="font-medium text-ink">{f.label}</span>
                      <span className="text-muted">{Math.round(f.fit * 100)}%</span>
                    </div>
                    <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-canvas">
                      <div
                        className={`h-full rounded-full ${f.fit >= 0.7 ? 'bg-brand' : f.fit >= 0.4 ? 'bg-amber-500' : 'bg-slate-300'}`}
                        style={{ width: `${Math.max(4, f.fit * 100)}%` }}
                      />
                    </div>
                    <p className="mt-1 text-xs text-muted">{f.detail}</p>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <div className="rounded-xl border border-line bg-white p-5">
            <PersonActions userId={person.user_id} name={person.full_name} />
          </div>
        </aside>
      </div>
    </PageContainer>
  );
}
