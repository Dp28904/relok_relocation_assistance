import React from 'react';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import type { profileCompletion } from '@/lib/profile-completion';

/**
 * One line on Explore, Matches and My places until the profile is complete: how far along, and the next thing to add.
 * When the next step is an ID check (Aadhaar or PAN) it opens the ID section of the profile.
 */
export function CompletionBanner({ completion }: { completion: ReturnType<typeof profileCompletion> }) {
  if (completion.percent >= 100 || !completion.next) return null;
  const toId = completion.next.key === 'aadhaar' || completion.next.key === 'pan';
  return (
    <Link
      href={toId ? '/profile#verify' : '/profile'}
      prefetch={false}
      aria-label={`Your profile is ${completion.percent}% complete. Next: ${completion.next.label}`}
      className="flex items-center gap-4 rounded-xl border border-line bg-white px-4 py-3 hover:bg-canvas"
    >
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-ink">
          Your profile is {completion.percent}% complete
          <span className="font-normal text-muted"> · Next: {completion.next.label.charAt(0).toLowerCase() + completion.next.label.slice(1)}</span>
        </p>
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-line" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={completion.percent}>
          <div className="h-full rounded-full bg-brand" style={{ width: `${completion.percent}%` }} />
        </div>
      </div>
      <span className="hidden shrink-0 items-center gap-1 text-sm font-medium text-brand sm:inline-flex">
        Complete <ArrowRight className="size-4" aria-hidden />
      </span>
    </Link>
  );
}
