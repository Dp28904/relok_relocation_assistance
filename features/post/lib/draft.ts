// features/post/lib/draft.ts
// Saving a half-finished "Post a room" form in the browser, so a refresh, a dropped connection or an
// expired session does not cost someone five steps of typing.
//
// What is saved: the text and choices only, never the photos (files cannot be kept). What is kept per
// person: the key includes the member's id, so two people sharing a computer never see each other's
// draft. A draft older than 14 days is ignored. Everything read back is checked field by field against
// the form's own shape, so a damaged or edited value can never put the wizard into a broken state.

import { EMPTY_FORM, type PostingForm } from './form';

export const DRAFT_VERSION = 1;
export const DRAFT_MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;

export const draftKey = (userId: string) => `relok:post-draft:${userId}`;

export type DraftStep = 1 | 2 | 3 | 4 | 5 | 6 | 'review';
const STEPS: DraftStep[] = [1, 2, 3, 4, 5, 6, 'review'];

export interface Draft {
  form: Partial<PostingForm>;
  step: DraftStep;
  savedAt: number;
}

/** Text fields that show the person actually started: an untouched form is not worth restoring. */
const MEANINGFUL: (keyof PostingForm)[] = ['title', 'rent', 'deposit', 'description', 'locality', 'address', 'landmark', 'houseRules', 'lookingFor'];

export function isMeaningful(form: PostingForm): boolean {
  return MEANINGFUL.some((k) => typeof form[k] === 'string' && (form[k] as string).trim() !== '');
}

export function serializeDraft(form: PostingForm, step: DraftStep, now = Date.now()): string {
  const text = Object.fromEntries(Object.entries(form).filter(([k]) => k !== 'photos'));
  return JSON.stringify({ v: DRAFT_VERSION, savedAt: now, step, form: text });
}

/** The saved draft, or null if there is none, it is too old, or it is not valid. */
export function parseDraft(raw: string | null, now = Date.now()): Draft | null {
  if (!raw) return null;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!data || typeof data !== 'object') return null;
  const d = data as { v?: unknown; savedAt?: unknown; step?: unknown; form?: unknown };
  if (d.v !== DRAFT_VERSION || typeof d.savedAt !== 'number' || !d.form || typeof d.form !== 'object') return null;
  if (now - d.savedAt > DRAFT_MAX_AGE_MS || d.savedAt > now + 60_000) return null;

  const clean: Record<string, unknown> = {};
  for (const [key, fallback] of Object.entries(EMPTY_FORM)) {
    if (key === 'photos') continue;
    const value = (d.form as Record<string, unknown>)[key];
    if (typeof fallback === 'string' && typeof value === 'string') clean[key] = value.slice(0, 5000);
    else if (typeof fallback === 'boolean' && typeof value === 'boolean') clean[key] = value;
    else if (Array.isArray(fallback) && Array.isArray(value) && value.every((x) => typeof x === 'string')) clean[key] = (value as string[]).slice(0, 60).map((x) => x.slice(0, 200));
  }
  // Choice fields must still be one of their allowed values.
  for (const [key, allowed] of [['furnished', ['Full', 'Semi', 'Unfurnished']], ['gender', ['Any', 'Male', 'Female']], ['food', ['Both', 'Veg']], ['agreement', ['', 'yes', 'no']]] as const) {
    if (key in clean && !(allowed as readonly string[]).includes(clean[key] as string)) delete clean[key];
  }

  const merged = { ...EMPTY_FORM, ...clean } as PostingForm;
  if (!isMeaningful(merged)) return null;
  const step = STEPS.includes(d.step as DraftStep) ? (d.step as DraftStep) : 1;
  return { form: clean as Partial<PostingForm>, step, savedAt: d.savedAt };
}
