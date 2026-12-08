// lib/profile-completion.ts
// How complete a member's profile is, as a percentage with the steps still open. Only the verified
// mobile number is required; everything else is optional and simply raises the score, because each
// answer makes matching and finding a room easier. Pure: the profile page, Explore and the tests use it.

export interface CompletionInput {
  /** Owners and brokers list places ('owner'); roommate questions (budget, habits, routine…) do not apply to them. */
  kind?: 'tenant' | 'owner';
  phoneVerified: boolean;
  /** Whether ID checks are open (the 'verification' switch). When off, the Aadhaar and PAN steps are not counted. */
  idChecks?: boolean;
  /** An approved Aadhaar check (migrations 045 and 049). Asked of every member. */
  aadhaarVerified?: boolean;
  /** An approved PAN check. Asked of owners and brokers only. */
  panVerified?: boolean;
  avatarUrl?: string | null;
  fullName?: string | null;
  occupation?: string | null;
  bio?: string | null;
  gender?: string | null;
  dateOfBirth?: string | null;
  locality?: string | null;
  budgetMin?: number | string | null;
  budgetMax?: number | string | null;
  food?: string | null;
  smoking?: string | null;
  tidiness?: number | null;
  moveIn?: string | null;
  workplace?: string | null;
  routine?: string | null;
  noise?: number | null;
  guests?: string | null;
  pets?: boolean | null;
}

export interface CompletionStep {
  key: string;
  label: string;
  done: boolean;
  /** Points out of 100. */
  weight: number;
  required?: boolean;
}

const has = (v: unknown) => v !== null && v !== undefined && String(v).trim() !== '';

export function profileCompletion(p: CompletionInput): { percent: number; steps: CompletionStep[]; next: CompletionStep | null } {
  const steps: CompletionStep[] = [
    { key: 'phone', label: 'Verify your mobile number', done: p.phoneVerified, weight: 20, required: true },
    { key: 'aadhaar', label: 'Verify your Aadhaar', done: !!p.aadhaarVerified, weight: 20 },
    { key: 'pan', label: 'Verify your PAN', done: !!p.panVerified, weight: 15 },
    { key: 'photo', label: 'Add a profile photo', done: has(p.avatarUrl), weight: 10 },
    { key: 'about', label: 'Your job and a short bio', done: has(p.fullName) && has(p.occupation) && has(p.bio), weight: 10 },
    { key: 'personal', label: 'Gender and date of birth', done: has(p.gender) && has(p.dateOfBirth), weight: 5 },
    { key: 'area', label: 'The area you want to live in', done: has(p.locality), weight: 5 },
    { key: 'budget', label: 'Your budget', done: has(p.budgetMin) && has(p.budgetMax), weight: 10 },
    { key: 'habits', label: 'Food, smoking and tidiness', done: has(p.food) && has(p.smoking) && has(p.tidiness), weight: 15 },
    { key: 'movein', label: 'When you want to move in', done: has(p.moveIn), weight: 5 },
    { key: 'workplace', label: 'Where you work or study', done: has(p.workplace), weight: 5 },
    { key: 'routine', label: 'Your daily routine', done: has(p.routine), weight: 5 },
    { key: 'home', label: 'Noise, guests and pets', done: has(p.noise) && has(p.guests) && p.pets != null, weight: 10 },
  ];
  // Owners and brokers (kind 'owner') answer no roommate questions, and are the only ones asked for a PAN.
  const OWNER_STEPS = ['phone', 'aadhaar', 'pan', 'photo', 'about', 'personal'];
  const ID_STEPS = ['aadhaar', 'pan'];
  const shown = (p.kind === 'owner' ? steps.filter((s) => OWNER_STEPS.includes(s.key)) : steps.filter((s) => s.key !== 'pan'))
    .filter((s) => p.idChecks || !ID_STEPS.includes(s.key));
  const total = shown.reduce((s, x) => s + x.weight, 0);
  const percent = Math.round((shown.reduce((s, x) => s + (x.done ? x.weight : 0), 0) / total) * 100);
  const next = shown.find((s) => !s.done && s.required) ?? shown.find((s) => !s.done) ?? null;
  return { percent, steps: shown, next };
}
