"use client";

import React, { useState } from 'react';
import Link from 'next/link';
import { Briefcase, Heart, MapPin, Sofa, Sparkles } from 'lucide-react';
import type { RoomListing } from '@/types';
import { setListingSaved } from '@/actions/property.actions';
import { Avatar } from '@/components/ui/Avatar';
import { rupees, relativeDay } from '@/lib/format';

/**
 * A room listing at a glance: photo, monthly rent, title, area, room type,
 * top amenities and who posted it. The whole card opens the details page;
 * the heart saves it without leaving the page.
 */
export function ListingCard({ room }: { room: RoomListing }) {
  const [saved, setSaved] = useState(!!room.isSaved);
  const [saving, setSaving] = useState(false);

  const toggleSave = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (saving) return;
    const next = !saved;
    setSaved(next); // optimistic
    setSaving(true);
    const res = await setListingSaved({ id: room.id, saved: next });
    if (!res.success) setSaved(!next);
    setSaving(false);
  };

  return (
    <article className="group relative overflow-hidden rounded-xl border border-line bg-white transition-shadow hover:shadow-md">
      <Link href={`/rooms/${room.id}`} prefetch={false} className="block" aria-label={`${room.title}, ${rupees(room.rent)} per month`}>
        <div className="relative aspect-[4/3] overflow-hidden bg-canvas">
          {room.featured && (
            <span className="absolute left-3 top-3 z-10 inline-flex items-center gap-1 rounded-full bg-white/95 px-2.5 py-1 text-xs font-semibold text-ink shadow-sm">
              <Sparkles className="size-3.5 text-[#F9A12E]" aria-hidden /> Featured
            </span>
          )}
          <img
            src={room.images[0]}
            alt=""
            loading="lazy"
            className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
          />
        </div>

        <div className="space-y-2 p-4">
          <div className="flex items-baseline justify-between gap-2">
            <p className="text-lg font-semibold text-ink">
              {rupees(room.rent)}
              <span className="text-sm font-normal text-muted"> /month</span>
            </p>
            <span className="text-xs text-faint">{relativeDay(room.createdAt)}</span>
          </div>
          <h3 className="truncate text-sm font-medium text-ink">{room.title}</h3>
          <p className="flex items-center gap-1 truncate text-sm text-muted">
            <MapPin className="size-3.5 shrink-0" aria-hidden />
            {room.location}, {room.city}
          </p>
          {room.commute && (
            <p className="flex items-center gap-1 truncate text-sm text-body">
              <Briefcase className="size-3.5 shrink-0 text-muted" aria-hidden />
              About {room.commute.minutes} min to {room.commute.to}
            </p>
          )}
          {room.stay && (
            <p className="flex items-center gap-1 truncate text-sm text-body">
              <Sofa className="size-3.5 shrink-0 text-muted" aria-hidden />
              Furnished stay · {rupees(room.stay.monthlyPrice)}/mo all-in
            </p>
          )}

          <div className="flex flex-wrap gap-1.5 pt-1">
            <span className="rounded-md bg-brand-soft px-2 py-0.5 text-xs font-medium text-brand-ink">
              {room.kindName || room.sharingType}
            </span>
            {/* Highlights from the listing's details; amenities for older listings without them. */}
            {(room.tags?.length ? room.tags : room.amenities.slice(0, 2)).map((t) => (
              <span key={t} className="rounded-md bg-canvas px-2 py-0.5 text-xs text-body">
                {t}
              </span>
            ))}
          </div>

          <div className="flex items-center gap-2 border-t border-line pt-3">
            <Avatar name={room.postedBy.name} src={room.postedBy.photoUrl} size="sm" />
            <span className="truncate text-xs text-muted">Listed by {room.postedBy.name}</span>
          </div>
        </div>
      </Link>

      <button
        type="button"
        onClick={toggleSave}
        aria-pressed={saved}
        aria-label={saved ? 'Remove from saved' : 'Save listing'}
        className="absolute right-3 top-3 flex size-9 items-center justify-center rounded-full bg-white/95 text-ink shadow-sm hover:bg-white cursor-pointer"
      >
        <Heart className={`size-4 ${saved ? 'fill-red-500 text-red-500' : ''}`} aria-hidden />
      </button>
    </article>
  );
}
