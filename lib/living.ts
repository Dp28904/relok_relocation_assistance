// lib/living.ts
// Answers about how someone lives, beyond food, smoking and tidiness. All optional. Shared by the
// profile form, the roommate cards and pages, and the match score.
import { CITY_DATA, type CityName } from '@/lib/cities';

export const ROUTINES = [
  { value: 'early', label: 'Early riser', hint: 'Up early, quiet nights' },
  { value: 'night', label: 'Night owl', hint: 'Late nights, slow mornings' },
  { value: 'shifts', label: 'Shift work', hint: 'Hours change week to week' },
  { value: 'flexible', label: 'Flexible', hint: 'Fits in with others' },
] as const;
export type Routine = (typeof ROUTINES)[number]['value'];
export const ROUTINE_LABEL: Record<string, string> = Object.fromEntries(ROUTINES.map((r) => [r.value, r.label]));

export const GUESTS = [
  { value: 'rarely', label: 'Rarely' },
  { value: 'sometimes', label: 'Sometimes' },
  { value: 'often', label: 'Often' },
] as const;
export type Guests = (typeof GUESTS)[number]['value'];
export const GUESTS_LABEL: Record<string, string> = { rarely: 'Guests rarely', sometimes: 'Guests sometimes', often: 'Guests often' };

/** 1 = needs it quiet … 5 = noise is fine. */
export const NOISE: Record<number, string> = { 1: 'Needs quiet', 2: 'Mostly quiet', 3: 'Some noise is fine', 4: 'Lively is fine', 5: 'Noise never bothers me' };

export const PETS_LABEL = (v: boolean | null | undefined) => (v == null ? null : v ? 'Fine with pets' : 'Prefers no pets');

/** Common places to work or study in each city, offered as suggestions (anything can be typed). */
const WORKPLACES: Partial<Record<CityName, string[]>> = {
  Gandhinagar: ['GIFT City', 'Infocity', 'Sachivalaya (Secretariat)', 'Gandhinagar Civil Hospital', 'Mahatma Mandir', 'Work from home'],
  Ahmedabad: ['SG Highway offices', 'Prahlad Nagar offices', 'GIDC', 'Work from home'],
};

export function workplaceSuggestions(city: string): string[] {
  const c = city as CityName;
  return [...(WORKPLACES[c] ?? []), ...(CITY_DATA[c]?.colleges ?? [])];
}
