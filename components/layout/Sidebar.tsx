"use client";

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { LifeBuoy } from 'lucide-react';
import { navFor, isActivePath } from './navConfig';
import { Logo } from './Logo';
import { homeFor } from '@/lib/home';
import { UserMenu } from './UserMenu';
import type { ShellViewer } from './AppShell';

/** Desktop navigation (≥1024px). Each item has a one-line description. */
export function Sidebar({ viewer }: { viewer: ShellViewer }) {
  const pathname = usePathname();

  return (
    <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col border-r border-line bg-white lg:flex">
      <div className="px-5 pb-4 pt-5">
        <Logo href={homeFor(viewer.role)} />
      </div>

      <nav aria-label="Main" className="flex-1 space-y-0.5 overflow-y-auto px-3">
        {navFor(viewer.isStaff, viewer.role, viewer.features).map((item, i, all) => {
          const active = isActivePath(pathname, item.href);
          const Icon = item.icon;
          return (
            <div key={item.href}>
              {item.adminOnly && i > 0 && !all[i - 1].adminOnly && <div className="mx-2 my-3 h-px bg-line" />}
              <Link
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={`group flex items-start gap-3 rounded-lg px-3 py-2.5 transition-colors ${
                  active ? 'bg-brand-soft' : 'hover:bg-canvas'
                }`}
              >
                <Icon
                  className={`mt-0.5 size-[18px] shrink-0 ${active ? 'text-brand' : 'text-muted group-hover:text-ink'}`}
                  aria-hidden
                />
                <span className="min-w-0">
                  <span className={`flex items-center gap-2 text-sm font-medium ${active ? 'text-brand-ink' : 'text-ink'}`}>
                    {item.label}
                    {item.soon && (
                      <span className="rounded border border-line px-1.5 text-[10px] font-medium uppercase tracking-wide text-muted">
                        Soon
                      </span>
                    )}
                  </span>
                  <span className="block truncate text-xs text-muted">{item.hint}</span>
                </span>
              </Link>
            </div>
          );
        })}
      </nav>

      <div className="space-y-2 border-t border-line p-3">
        <Link
          href="/safety"
          className="flex items-center gap-2 rounded-lg px-3 py-2 text-xs text-muted hover:bg-canvas hover:text-ink"
        >
          <LifeBuoy className="size-4" aria-hidden /> Safety tips and helplines
        </Link>
        <UserMenu viewer={viewer} />
      </div>
    </aside>
  );
}
