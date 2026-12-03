"use client";

import React, { useEffect, useRef, useState } from 'react';
import { Heart, MapPin, X } from 'lucide-react';
import { CITIES, isComingSoon } from '@/lib/cities';

/**
 * City dropdown. Every city is listed, but a city that is not open yet (lib/cities.ts,
 * COMING_SOON_CITIES) cannot be picked: choosing it leaves the selection alone and opens a
 * "coming soon" popup. It is still a native <select>, so phones show their own picker.
 */
export function CitySelect({
  value,
  onChange,
  className,
  'aria-label': ariaLabel,
}: {
  value: string;
  onChange: (city: string) => void;
  className?: string;
  'aria-label'?: string;
}) {
  const [soon, setSoon] = useState<string | null>(null);

  return (
    <>
      <select
        aria-label={ariaLabel}
        className={className}
        value={value}
        onChange={(e) => {
          const next = e.target.value;
          if (isComingSoon(next)) setSoon(next);
          else onChange(next);
        }}
      >
        {CITIES.map((c) => (
          <option key={c} value={c}>
            {isComingSoon(c) ? `${c} (coming soon)` : c}
          </option>
        ))}
      </select>
      {soon && <ComingSoonDialog city={soon} onClose={() => setSoon(null)} />}
    </>
  );
}

function ComingSoonDialog({ city, onClose }: { city: string; onClose: () => void }) {
  const panel = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onCloseRef.current();
    document.addEventListener('keydown', onKey);
    panel.current?.focus();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
    };
  }, []);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-ink/50 p-4 backdrop-blur-sm sm:items-center"
      style={{ animation: 'relok-fade 180ms ease-out' }}
      onMouseDown={onClose}
    >
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby="coming-soon-title"
        aria-describedby="coming-soon-text"
        tabIndex={-1}
        onMouseDown={(e) => e.stopPropagation()}
        className="relative w-full max-w-sm overflow-hidden rounded-3xl bg-white text-center shadow-2xl outline-none"
        style={{ animation: 'relok-pop 260ms cubic-bezier(0.2, 0.9, 0.3, 1.2)' }}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="absolute right-3 top-3 z-10 cursor-pointer rounded-full bg-white/20 p-1.5 text-white transition-colors hover:bg-white/30"
        >
          <X className="size-4" aria-hidden />
        </button>

        <div className="relative overflow-hidden bg-linear-to-br from-brand via-brand to-teal-500 px-6 pb-10 pt-9">
          <div className="pointer-events-none absolute -left-10 -top-10 size-40 rounded-full bg-white/10" aria-hidden />
          <div className="pointer-events-none absolute -bottom-12 -right-8 size-44 rounded-full bg-white/10" aria-hidden />
          <div className="relative mx-auto flex size-20 items-center justify-center">
            <span
              className="absolute inset-0 rounded-full bg-white/40"
              style={{ animation: 'relok-ping 2s ease-out infinite' }}
              aria-hidden
            />
            <span
              className="relative flex size-20 items-center justify-center rounded-full bg-white shadow-lg"
              style={{ animation: 'relok-float 3s ease-in-out infinite' }}
            >
              <MapPin className="size-10 fill-brand text-brand" strokeWidth={1.5} aria-hidden />
              <Heart className="absolute top-[22px] size-3.5 fill-white text-white" aria-hidden />
            </span>
          </div>
        </div>

        <div className="-mt-4 rounded-t-3xl bg-white px-6 pb-6 pt-6">
          <span className="inline-block rounded-full bg-brand-soft px-3 py-1 text-xs font-semibold uppercase tracking-wider text-brand-ink">
            Coming soon
          </span>
          <h2 id="coming-soon-title" className="mt-3 text-2xl font-semibold tracking-tight text-ink">
            {city} is on its way
          </h2>
          <p id="coming-soon-text" className="mt-2 text-sm leading-relaxed text-muted">
            We&apos;re starting with Gandhinagar, across all 30 sectors and the areas around them, so every room and
            roommate gets our full attention. {city} is next.
          </p>
          <button
            type="button"
            onClick={onClose}
            className="mt-6 h-11 w-full cursor-pointer rounded-xl bg-brand text-sm font-semibold text-white shadow-sm transition-colors hover:bg-brand-hover"
          >
            Continue with Gandhinagar
          </button>
        </div>
      </div>
    </div>
  );
}
