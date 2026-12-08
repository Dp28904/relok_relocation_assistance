// lib/server/completion.ts
// The signed-in member's profile completion, for the banner on Explore, Matches and My places. Profile with
// preferences, and the approved ID checks, run in parallel with the page's own data.
import 'server-only'
import type { Db } from '@/lib/server/action'
import { profileCompletion } from '@/lib/profile-completion'
import type { Viewer } from '@/lib/viewer'
import { featureOn } from '@/lib/features'

export async function viewerCompletion(db: Db, viewer: Viewer) {
  const [{ data }, idChecks, { data: approved }] = await Promise.all([db
    .from('profiles')
    .select('full_name, occupation, bio, gender, date_of_birth, locality, avatar_url, user_preferences(budget_min, budget_max, food_preference, smoking_preference, cleanliness_level, move_in_date, workplace, daily_routine, noise_tolerance, guest_policy, pets_allowed)')
    .eq('user_id', viewer.id)
    .maybeSingle(),
    featureOn('verification'),
    db.from('verifications').select('kind').eq('user_id', viewer.id).eq('status', 'approved').in('kind', ['identity', 'pan']),
  ])
  const kinds = new Set((approved ?? []).map((v) => v.kind))
  const pr = Array.isArray(data?.user_preferences) ? data.user_preferences[0] : data?.user_preferences
  return profileCompletion({
    kind: viewer.role === 'owner' || viewer.role === 'broker' ? 'owner' : 'tenant',
    phoneVerified: viewer.phoneVerified,
    idChecks,
    aadhaarVerified: kinds.has('identity'),
    panVerified: kinds.has('pan'),
    avatarUrl: data?.avatar_url,
    fullName: data?.full_name,
    occupation: data?.occupation,
    bio: data?.bio,
    gender: data?.gender,
    dateOfBirth: data?.date_of_birth,
    locality: data?.locality,
    budgetMin: pr?.budget_min,
    budgetMax: pr?.budget_max,
    food: pr?.food_preference,
    smoking: pr?.smoking_preference,
    tidiness: pr?.cleanliness_level,
    moveIn: pr?.move_in_date,
    workplace: pr?.workplace,
    routine: pr?.daily_routine,
    noise: pr?.noise_tolerance,
    guests: pr?.guest_policy,
    pets: pr?.pets_allowed ?? null,
  })
}
