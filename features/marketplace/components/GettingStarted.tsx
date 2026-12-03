"use client";

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { Compass, Users, PlusSquare, MessageSquare, X, type LucideIcon } from 'lucide-react';

const STORAGE_KEY = 'relok:guide-dismissed';

const STEPS: { icon: LucideIcon; title: string; text: string; href: string; cta: string }[] = [
  { icon: Compass, title: 'Explore', text: 'Browse rooms and people below. Open any card for full details.', href: '#results', cta: 'Start browsing' },
  { icon: Users, title: 'Matches', text: 'Roommates ranked by how well your habits fit, with the reasons.', href: '/matches', cta: 'See matches' },
  { icon: PlusSquare, title: 'Post a room', text: 'Have a spare room? List it in a few short steps.', href: '/post', cta: 'Post a room' },
  { icon: MessageSquare, title: 'Message', text: 'Chat inside Relok. Report or block anyone from their profile.', href: '/chats', cta: 'Open messages' },
];

/** Short tour of the app, shown until the user dismisses it. */
export function GettingStarted() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    try {
      setVisible(localStorage.getItem(STORAGE_KEY) !== '1');
    } catch {
      setVisible(true);
    }
  }, []);

  if (!visible) return null;

  const dismiss = () => {
    setVisible(false);
    try {
      localStorage.setItem(STORAGE_KEY, '1');
    } catch {}
  };

  return (
    <section aria-label="How Relok works" className="rounded-xl border border-line bg-white p-5">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-ink">How Relok works</h2>
          <p className="mt-0.5 text-sm text-muted">Four things you can do. You can close this anytime.</p>
        </div>
        <button
          type="button"
          onClick={dismiss}
          aria-label="Hide this guide"
          className="rounded-md p-1.5 text-muted hover:bg-canvas hover:text-ink cursor-pointer"
        >
          <X className="size-4" aria-hidden />
        </button>
      </div>

      <ol className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {STEPS.map(({ icon: Icon, title, text, href, cta }) => (
          <li key={title} className="flex flex-col rounded-lg border border-line p-3 sm:p-4">
            <Icon className="size-5 text-brand" aria-hidden />
            <p className="mt-3 text-sm font-semibold text-ink">{title}</p>
            <p className="mt-1 hidden flex-1 text-sm text-muted sm:block">{text}</p>
            <Link href={href} className="mt-3 text-sm font-medium text-brand hover:underline">
              {cta}
            </Link>
          </li>
        ))}
      </ol>
    </section>
  );
}
