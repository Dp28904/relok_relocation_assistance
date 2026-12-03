// lib/format.ts — small display helpers shared by cards and detail pages (client-safe).

export const rupees = (n: number | null | undefined) =>
  n == null ? '—' : `₹${Math.round(n).toLocaleString('en-IN')}`;

export const shortDate = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';

export const monthYear = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' }) : '—';

/** "Today", "Yesterday", "3 days ago", or a date. */
export function relativeDay(iso: string | null | undefined) {
  if (!iso) return '';
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days < 7) return `${days} days ago`;
  return shortDate(iso);
}

export { CITIES } from '@/lib/cities';

export const TIDINESS: Record<number, string> = {
  1: 'Relaxed',
  2: 'Easy-going',
  3: 'Moderately tidy',
  4: 'Tidy',
  5: 'Very tidy',
};

export const FOOD: Record<string, string> = { Veg: 'Vegetarian', 'Non-Veg': 'Non-vegetarian', Both: 'Veg or non-veg' };
export const SMOKING: Record<string, string> = {
  'Not Allowed': 'Non-smoker',
  Allowed: 'Smoker',
  Occasional: 'Smokes occasionally',
};
