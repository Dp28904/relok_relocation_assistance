// lib/repositories/base.ts
// Shared plumbing for repositories.
// Every repository receives the request's single Supabase client (from
// defineAction) instead of creating its own per method.

import { NotFoundError } from '@/lib/errors'
import type { Db } from '@/lib/server/action'

export abstract class BaseRepository {
  constructor(protected readonly db: Db) {}
}

type QueryResult<T> = { data: T | null; error: unknown }

/**
 * Returns the data or throws the Supabase error (mapped to a user message by
 * defineAction). Pass the row type when the query is a shared select string
 * that supabase-js cannot infer: unwrap<ListingCardRow[]>(await query).
 */
export function unwrap<T>({ data, error }: QueryResult<unknown>): T {
  if (error) throw error
  return data as T
}

/** Like unwrap, but throws NotFoundError when no row came back. */
export function unwrapOne<T>(result: QueryResult<unknown>, notFound = 'Not found.'): T {
  const data = unwrap<T | null>(result)
  if (data == null) throw new NotFoundError(notFound)
  return data
}

/**
 * Cheap pagination without COUNT(*): fetch limit + 1 rows; if the extra row
 * exists there is another page. Saves a full count scan on every request.
 */
export function toPage<T>(rows: T[], limit: number) {
  return { items: rows.slice(0, limit), hasMore: rows.length > limit }
}
