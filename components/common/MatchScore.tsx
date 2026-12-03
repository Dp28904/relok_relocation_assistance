import React from 'react';

/**
 * Compatibility score from lib/matching/score.ts.
 * null means one of you hasn't shared enough preferences, so we say so
 * instead of showing an invented number.
 */
export function MatchScore({ score, size = 'sm' }: { score: number | null; size?: 'sm' | 'lg' }) {
  if (score == null) {
    return size === 'lg' ? (
      <span className="text-sm text-muted">No score yet</span>
    ) : (
      <span className="shrink-0 rounded-md border border-line px-2 py-1 text-xs text-muted" title="Add your preferences in Profile to see match scores">
        No score
      </span>
    );
  }

  const tone =
    score >= 75 ? 'bg-brand-soft text-brand-ink border-brand/15' : score >= 50 ? 'bg-amber-50 text-amber-800 border-amber-200' : 'bg-canvas text-body border-line';

  return size === 'lg' ? (
    <span className={`inline-flex items-baseline gap-1 rounded-lg border px-3 py-1.5 ${tone}`}>
      <span className="text-2xl font-semibold">{score}%</span>
      <span className="text-sm">match</span>
    </span>
  ) : (
    <span className={`shrink-0 rounded-md border px-2 py-1 text-xs font-semibold ${tone}`} title="How well your preferences fit">
      {score}% match
    </span>
  );
}
