"use client";

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Images, X } from 'lucide-react';

export interface GalleryPhoto {
  url: string;
  /** Area shown in the photo, e.g. "Kitchen". Empty for older listings. */
  category?: string | null;
}

/**
 * Cover photo plus a few thumbnails on the page; "Show all photos" opens a
 * full-screen viewer with one chip per area (Bedroom, Kitchen, Bathroom…).
 * Works for any number of photos.
 */
export function RoomGallery({ photos, title }: { photos: GalleryPhoto[]; title: string }) {
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<string>('All');
  const [index, setIndex] = useState(0);

  const categories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of photos) {
      const c = p.category?.trim() || 'Other';
      counts.set(c, (counts.get(c) ?? 0) + 1);
    }
    return Array.from(counts.entries());
  }, [photos]);

  const shown = useMemo(
    () => (filter === 'All' ? photos : photos.filter((p) => (p.category?.trim() || 'Other') === filter)),
    [photos, filter]
  );

  const openAt = (photoIndex: number) => {
    setFilter('All');
    setIndex(photoIndex);
    setOpen(true);
  };
  const step = useCallback((d: number) => setIndex((i) => (i + d + shown.length) % shown.length), [shown.length]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
      if (e.key === 'ArrowRight') step(1);
      if (e.key === 'ArrowLeft') step(-1);
    };
    document.addEventListener('keydown', onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
    };
  }, [open, step]);

  if (photos.length === 0) return null;

  const side = photos.slice(1, 5);

  return (
    <>
      <div className="relative">
        <div className={`grid gap-2 overflow-hidden rounded-xl ${side.length ? 'sm:grid-cols-4 sm:grid-rows-2' : ''}`}>
          <button
            type="button"
            onClick={() => openAt(0)}
            className={`block cursor-zoom-in ${side.length ? 'sm:col-span-2 sm:row-span-2' : ''}`}
            aria-label={`Open photo 1 of ${photos.length}`}
          >
            <img src={photos[0].url} alt={title} className="aspect-[4/3] size-full object-cover sm:max-h-[420px]" />
          </button>
          {side.map((p, i) => (
            <button
              key={p.url}
              type="button"
              onClick={() => openAt(i + 1)}
              className="hidden cursor-zoom-in sm:block"
              aria-label={`Open photo ${i + 2} of ${photos.length}`}
            >
              <img src={p.url} alt="" loading="lazy" className="size-full object-cover" />
            </button>
          ))}
        </div>
        {photos.length > 1 && (
          <button
            type="button"
            onClick={() => openAt(0)}
            className="absolute bottom-3 right-3 flex items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 text-sm font-medium text-ink shadow-md hover:bg-canvas cursor-pointer"
          >
            <Images className="size-4" aria-hidden /> Show all {photos.length} photos
          </button>
        )}
      </div>

      {open && shown.length > 0 && (
        <div role="dialog" aria-modal="true" aria-label={`Photos of ${title}`} className="fixed inset-0 z-50 flex flex-col bg-ink/95 text-white">
          <div className="flex items-center justify-between gap-3 px-4 py-3">
            <div className="flex gap-2 overflow-x-auto">
              {[['All', photos.length] as const, ...categories].map(([name, count]) => (
                <button
                  key={name}
                  type="button"
                  onClick={() => {
                    setFilter(name);
                    setIndex(0);
                  }}
                  className={`shrink-0 rounded-full px-3 py-1 text-sm cursor-pointer ${
                    filter === name ? 'bg-white text-ink' : 'bg-white/10 hover:bg-white/20'
                  }`}
                >
                  {name} <span className="opacity-70">{count}</span>
                </button>
              ))}
            </div>
            <button type="button" onClick={() => setOpen(false)} aria-label="Close photos" className="rounded-full p-2 hover:bg-white/10 cursor-pointer">
              <X className="size-5" aria-hidden />
            </button>
          </div>

          <div className="relative flex min-h-0 flex-1 items-center justify-center px-4">
            <img
              src={shown[index]?.url}
              alt={`${shown[index]?.category || 'Photo'} ${index + 1} of ${shown.length}`}
              className="max-h-full max-w-full object-contain"
            />
            {shown.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={() => step(-1)}
                  aria-label="Previous photo"
                  className="absolute left-3 rounded-full bg-white/15 p-2 hover:bg-white/30 cursor-pointer"
                >
                  <ChevronLeft className="size-6" aria-hidden />
                </button>
                <button
                  type="button"
                  onClick={() => step(1)}
                  aria-label="Next photo"
                  className="absolute right-3 rounded-full bg-white/15 p-2 hover:bg-white/30 cursor-pointer"
                >
                  <ChevronRight className="size-6" aria-hidden />
                </button>
              </>
            )}
          </div>

          <div className="px-4 py-3">
            <p className="text-center text-sm text-white/80">
              {shown[index]?.category || 'Photo'} · {index + 1} / {shown.length}
            </p>
            <div className="mt-2 flex gap-2 overflow-x-auto pb-1">
              {shown.map((p, i) => (
                <button
                  key={p.url}
                  type="button"
                  onClick={() => setIndex(i)}
                  aria-label={`Show photo ${i + 1}`}
                  className={`h-14 w-20 shrink-0 overflow-hidden rounded cursor-pointer ${i === index ? 'ring-2 ring-white' : 'opacity-60 hover:opacity-100'}`}
                >
                  <img src={p.url} alt="" loading="lazy" className="size-full object-cover" />
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
