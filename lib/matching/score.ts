// lib/matching/score.ts
// Roommate compatibility from the preferences both people saved during
// onboarding. Pure function: runs on the server when cards are built, and the
// detail page uses the same breakdown, so the number on a card is always explainable.

export interface MatchPrefs {
  budget_min?: number | null
  budget_max?: number | null
  food_preference?: 'Veg' | 'Non-Veg' | 'Both' | null
  smoking_preference?: 'Allowed' | 'Not Allowed' | 'Occasional' | null
  cleanliness_level?: number | null
  city?: string | null
  /** YYYY-MM-DD */
  move_in_date?: string | null
  daily_routine?: string | null
  noise_tolerance?: number | null
  guest_policy?: string | null
  pets_allowed?: boolean | null
  workplace?: string | null
}

export interface MatchFactor {
  label: string
  /** 0..1 how well this factor matches */
  fit: number
  /** Short phrase for chips, shown when fit is high */
  reason: string
  /** Plain-language detail for the breakdown */
  detail: string
}

export interface MatchResult {
  /** 0–100, or null when either person hasn't shared enough preferences */
  score: number | null
  reasons: string[]
  factors: MatchFactor[]
}

const WEIGHTS = {
  budget: 30, food: 20, smoking: 20, tidiness: 20, city: 10,
  moveIn: 10, routine: 10, noise: 10, guests: 10, pets: 5, workplace: 10,
}

const ROUTINE_NAME: Record<string, string> = { early: 'early riser', night: 'night owl', shifts: 'shift work', flexible: 'flexible' }
const ROUTINE_SAME: Record<string, string> = { early: 'Both early risers', night: 'Both night owls', shifts: 'Both on shift work', flexible: 'Both flexible' }
const GUEST_ORDER = ['rarely', 'sometimes', 'often']
const DAY = 86_400_000

const rupees = (n: number) => `₹${n.toLocaleString('en-IN')}`

export function computeMatch(me: MatchPrefs | null | undefined, them: MatchPrefs | null | undefined): MatchResult {
  if (!me || !them) return { score: null, reasons: [], factors: [] }

  const factors: (MatchFactor & { weight: number })[] = []

  if (me.budget_min != null && me.budget_max != null && them.budget_min != null && them.budget_max != null) {
    const overlap = Math.max(0, Math.min(me.budget_max, them.budget_max) - Math.max(me.budget_min, them.budget_min))
    const span = Math.max(1, Math.min(me.budget_max - me.budget_min, them.budget_max - them.budget_min))
    const fit = Math.min(1, overlap / span)
    factors.push({
      label: 'Budget',
      weight: WEIGHTS.budget,
      fit,
      reason: 'Similar budget',
      detail: `You: ${rupees(me.budget_min)}–${rupees(me.budget_max)} · Them: ${rupees(them.budget_min)}–${rupees(them.budget_max)}`,
    })
  }

  if (me.food_preference && them.food_preference) {
    const same = me.food_preference === them.food_preference
    const fit = same ? 1 : me.food_preference === 'Both' || them.food_preference === 'Both' ? 0.5 : 0
    factors.push({
      label: 'Food',
      weight: WEIGHTS.food,
      fit,
      reason: same && me.food_preference === 'Veg' ? 'Both vegetarian' : 'Same food habits',
      detail: `You: ${me.food_preference} · Them: ${them.food_preference}`,
    })
  }

  if (me.smoking_preference && them.smoking_preference) {
    const same = me.smoking_preference === them.smoking_preference
    const fit = same ? 1 : me.smoking_preference === 'Occasional' || them.smoking_preference === 'Occasional' ? 0.4 : 0
    factors.push({
      label: 'Smoking',
      weight: WEIGHTS.smoking,
      fit,
      reason: same && me.smoking_preference === 'Not Allowed' ? 'Both non-smokers' : 'Same smoking rules',
      detail: `You: ${me.smoking_preference} · Them: ${them.smoking_preference}`,
    })
  }

  if (me.cleanliness_level != null && them.cleanliness_level != null) {
    const diff = Math.abs(me.cleanliness_level - them.cleanliness_level)
    factors.push({
      label: 'Tidiness',
      weight: WEIGHTS.tidiness,
      fit: [1, 0.7, 0.3][diff] ?? 0,
      reason: 'Similar tidiness',
      detail: `You: ${me.cleanliness_level}/5 · Them: ${them.cleanliness_level}/5`,
    })
  }

  if (me.move_in_date && them.move_in_date) {
    const days = Math.abs(new Date(me.move_in_date).getTime() - new Date(them.move_in_date).getTime()) / DAY
    if (Number.isFinite(days)) {
      factors.push({
        label: 'Move-in',
        weight: WEIGHTS.moveIn,
        fit: days <= 30 ? 1 : days <= 60 ? 0.5 : 0,
        reason: 'Moving in around the same time',
        detail: `You: ${me.move_in_date} · Them: ${them.move_in_date}`,
      })
    }
  }

  if (me.daily_routine && them.daily_routine) {
    const a = me.daily_routine
    const b = them.daily_routine
    const fit = a === b ? 1 : a === 'flexible' || b === 'flexible' ? 0.7 : a === 'shifts' || b === 'shifts' ? 0.4 : 0
    factors.push({
      label: 'Routine',
      weight: WEIGHTS.routine,
      fit,
      reason: a === b ? ROUTINE_SAME[a] ?? 'Same routine' : 'Routines fit',
      detail: `You: ${ROUTINE_NAME[a] ?? a} · Them: ${ROUTINE_NAME[b] ?? b}`,
    })
  }

  if (me.noise_tolerance && them.noise_tolerance) {
    const diff = Math.abs(me.noise_tolerance - them.noise_tolerance)
    factors.push({
      label: 'Noise',
      weight: WEIGHTS.noise,
      fit: [1, 0.7, 0.3][diff] ?? 0,
      reason: 'Same idea of quiet',
      detail: `You: ${me.noise_tolerance}/5 · Them: ${them.noise_tolerance}/5`,
    })
  }

  const ga = GUEST_ORDER.indexOf(me.guest_policy ?? '')
  const gb = GUEST_ORDER.indexOf(them.guest_policy ?? '')
  if (ga >= 0 && gb >= 0) {
    factors.push({
      label: 'Guests',
      weight: WEIGHTS.guests,
      fit: [1, 0.5, 0][Math.abs(ga - gb)],
      reason: 'Same view on guests',
      detail: `You: ${GUEST_ORDER[ga]} · Them: ${GUEST_ORDER[gb]}`,
    })
  }

  if (me.pets_allowed != null && them.pets_allowed != null) {
    factors.push({
      label: 'Pets',
      weight: WEIGHTS.pets,
      fit: me.pets_allowed === them.pets_allowed ? 1 : 0.2,
      reason: me.pets_allowed ? 'Both fine with pets' : 'Both prefer no pets',
      detail: `You: ${me.pets_allowed ? 'fine with pets' : 'no pets'} · Them: ${them.pets_allowed ? 'fine with pets' : 'no pets'}`,
    })
  }

  // Only a shared place counts (as a bonus): different offices say nothing about living together.
  if (me.workplace && them.workplace && me.workplace.trim().toLowerCase() === them.workplace.trim().toLowerCase()) {
    factors.push({
      label: 'Work or study',
      weight: WEIGHTS.workplace,
      fit: 1,
      reason: `Both at ${them.workplace.trim()}`,
      detail: `You both work or study at ${them.workplace.trim()}`,
    })
  }

  if (me.city && them.city) {
    factors.push({
      label: 'City',
      weight: WEIGHTS.city,
      fit: me.city === them.city ? 1 : 0,
      reason: `Both in ${them.city}`,
      detail: `You: ${me.city} · Them: ${them.city}`,
    })
  }

  // Need at least two lifestyle factors besides city (and the shared-workplace bonus) for a meaningful score.
  if (factors.filter((f) => f.label !== 'City' && f.label !== 'Work or study').length < 2) {
    return { score: null, reasons: [], factors }
  }

  const total = factors.reduce((s, f) => s + f.weight, 0)
  const score = Math.round((factors.reduce((s, f) => s + f.weight * f.fit, 0) / total) * 100)
  const reasons = factors
    .filter((f) => f.fit >= 0.7 && f.label !== 'City')
    .sort((a, b) => b.weight - a.weight)
    .map((f) => f.reason)
    .slice(0, 3)

  return { score, reasons, factors: factors.map(({ weight: _w, ...f }) => f) }
}
