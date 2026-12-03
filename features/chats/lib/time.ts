const IN = 'en-IN';

export const clock = (iso: string) =>
  new Date(iso).toLocaleTimeString(IN, { hour: 'numeric', minute: '2-digit' });

/** "Today", "Yesterday" or "12 Mar" (with the year when it is not this year). */
export function dayLabel(iso: string) {
  const d = new Date(iso);
  const today = new Date();
  const days = Math.round((startOfDay(today) - startOfDay(d)) / 86_400_000);
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  return d.toLocaleDateString(IN, { day: 'numeric', month: 'short', ...(d.getFullYear() !== today.getFullYear() && { year: 'numeric' }) });
}

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

export const sameDay = (a: string, b: string) => startOfDay(new Date(a)) === startOfDay(new Date(b));

/** Compact stamp for the conversation list: time today, otherwise the day. */
export const listStamp = (iso: string | null) => (!iso ? '' : dayLabel(iso) === 'Today' ? clock(iso) : dayLabel(iso));
