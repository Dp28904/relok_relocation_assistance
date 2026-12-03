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

const WEIGHTS = { budget: 30, food: 20, smoking: 20, tidiness: 20, city: 10 }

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

  if (me.city && them.city) {
    factors.push({
      label: 'City',
      weight: WEIGHTS.city,
      fit: me.city === them.city ? 1 : 0,
      reason: `Both in ${them.city}`,
      detail: `You: ${me.city} · Them: ${them.city}`,
    })
  }

  // Need at least two lifestyle factors besides city for a meaningful score.
  if (factors.filter((f) => f.label !== 'City').length < 2) {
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
