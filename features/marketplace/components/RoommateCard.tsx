import React from 'react';
import Link from 'next/link';
import { MapPin, Wallet } from 'lucide-react';
import type { RoommateCard as RoommateCardData } from '@/types';
import { Avatar } from '@/components/ui/Avatar';
import { MatchScore } from '@/components/common/MatchScore';
import { ROUTINE_LABEL } from '@/lib/living';

/**
 * A person looking for a roommate: who they are, their budget, and how well
 * they fit you (score + the top reasons). Opens their full profile.
 */
export function RoommateCard({ roommate }: { roommate: RoommateCardData }) {
  const subtitle = [roommate.age > 0 ? `${roommate.age}` : null, roommate.occupation].filter(Boolean).join(' · ');
  const reasons = roommate.match?.reasons ?? [];
  // Only habits the person actually shared. An unanswered question shows nothing, never a guess.
  const habits = [
    roommate.food === 'Veg' ? 'Vegetarian' : roommate.food === 'Non-Veg' ? 'Non-vegetarian' : roommate.food === 'Both' ? 'Veg or non-veg' : null,
    roommate.smoking === 'Not Allowed' ? 'Non-smoker' : roommate.smoking === 'Occasional' ? 'Smokes occasionally' : roommate.smoking === 'Allowed' ? 'Smoker' : null,
    roommate.tidiness == null ? null : roommate.tidiness >= 4 ? 'Very tidy' : roommate.tidiness === 3 ? 'Fairly tidy' : 'Relaxed about tidiness',
    roommate.routine ? ROUTINE_LABEL[roommate.routine] ?? null : null,
    roommate.workplace ? `At ${roommate.workplace}` : null,
  ].filter(Boolean) as string[];

  return (
    <Link
      href={`/roommates/${roommate.id}`}
      prefetch={false}
      className="flex flex-col gap-4 rounded-xl border border-line bg-white p-4 transition-shadow hover:shadow-md"
    >
      <div className="flex items-start gap-3">
        <Avatar name={roommate.name} src={roommate.photoUrl} size="lg" />
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-sm font-semibold text-ink">{roommate.name}</h3>
          {subtitle && <p className="truncate text-sm text-muted">{subtitle}</p>}
          <p className="mt-1 flex items-center gap-1 truncate text-xs text-muted">
            <MapPin className="size-3.5 shrink-0" aria-hidden />
            {roommate.locality ? `${roommate.locality}, ` : ''}
            {roommate.city}
          </p>
        </div>
        <MatchScore score={roommate.match?.score ?? null} />
      </div>

      <p className="flex items-center gap-1.5 text-sm text-body">
        <Wallet className="size-4 text-muted" aria-hidden />
        Budget {roommate.budget}
      </p>

      <div className="flex flex-wrap gap-1.5">
        {(reasons.length > 0 ? reasons : habits).map((r) => (
          <span
            key={r}
            className={`rounded-md px-2 py-0.5 text-xs ${
              reasons.length > 0 ? 'bg-brand-soft font-medium text-brand-ink' : 'bg-canvas text-body'
            }`}
          >
            {r}
          </span>
        ))}
      </div>
    </Link>
  );
}
