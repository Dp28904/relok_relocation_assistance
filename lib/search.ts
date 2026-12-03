// lib/search.ts
// Free text typed into a search box, made safe to put inside a PostgREST filter such as
// `.or('title.ilike.%word%,…')`: the characters that have a meaning there (and the LIKE wildcards) are
// replaced by spaces, so someone typing `a,b)` or `100%` cannot change the shape of the query.
export function searchTerm(input: string | null | undefined): string {
  return (input ?? '')
    .replace(/[%_\\,()"*:]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60)
}
