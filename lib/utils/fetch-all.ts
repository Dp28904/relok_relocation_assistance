// lib/utils/fetch-all.ts
// Supabase answers with at most 1,000 rows however large .limit() is, and does not say it stopped there.

const PAGE = 1000

/**
 * Reads up to `max` rows, 1,000 at a time. `page` must use .range(from, to) and a stable order (end it with the id),
 * or rows can repeat or go missing between pages.
 */
export async function fetchAll<T>(
  max: number,
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>
): Promise<T[]> {
  const all: T[] = []
  while (all.length < max) {
    const size = Math.min(PAGE, max - all.length)
    const { data, error } = await page(all.length, all.length + size - 1)
    if (error) throw error
    all.push(...(data ?? []))
    if ((data?.length ?? 0) < size) break
  }
  return all
}
