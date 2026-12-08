import React from 'react';
import Link from 'next/link';

/**
 * "Visits & agreements" is one menu entry: first the visit, then the agreement. The two steps sit side by side at the
 * top of both pages. The agreement step only shows while the 'agreements' switch is on.
 */
export function DealTabs({ active, agreementsOn }: { active: 'visits' | 'agreements'; agreementsOn: boolean }) {
  const tabs = [
    { key: 'visits', href: '/visits', label: 'Visits', step: 1 },
    ...(agreementsOn ? [{ key: 'agreements', href: '/agreements', label: 'Agreements', step: 2 }] : []),
  ] as const;
  if (tabs.length < 2) return null;
  return (
    <nav aria-label="Visits and agreements" className="mb-5 flex gap-1 rounded-xl border border-line bg-white p-1">
      {tabs.map((t) => {
        const on = t.key === active;
        return (
          <Link
            key={t.key}
            href={t.href}
            aria-current={on ? 'page' : undefined}
            className={`flex flex-1 items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
              on ? 'bg-brand-soft text-brand-ink' : 'text-muted hover:bg-canvas hover:text-ink'
            }`}
          >
            <span className={`flex size-5 items-center justify-center rounded-full text-xs ${on ? 'bg-brand text-white' : 'border border-line'}`}>{t.step}</span>
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
