"use client";

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { tabsFor, isActivePath, type Role } from './navConfig';
import { Logo } from './Logo';
import { homeFor } from '@/lib/home';
import { UserMenu } from './UserMenu';
import type { ShellViewer } from './AppShell';

/** Top bar for phones and tablets (<1024px): logo + account menu. */
export function MobileTopBar({ viewer }: { viewer: ShellViewer }) {
  return (
    <header className="sticky top-0 z-40 flex h-14 items-center justify-between border-b border-line bg-white/95 px-4 backdrop-blur lg:hidden">
      <Logo href={homeFor(viewer.role)} />
      <UserMenu viewer={viewer} compact />
    </header>
  );
}

/** Bottom tab bar for phones and tablets. Admin is reached from the account menu. */
export function MobileTabBar({ role }: { role: Role }) {
  const pathname = usePathname();
  const items = tabsFor(role);

  return (
    <nav
      aria-label="Main"
      style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}
      className="fixed inset-x-0 bottom-0 z-40 grid border-t border-line bg-white pb-[env(safe-area-inset-bottom)] lg:hidden"
    >
      {items.map((item) => {
        const active = isActivePath(pathname, item.href);
        const Icon = item.icon;
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? 'page' : undefined}
            className={`flex flex-col items-center gap-0.5 py-2 text-[11px] font-medium ${
              active ? 'text-brand' : 'text-muted'
            }`}
          >
            <Icon className="size-5" aria-hidden />
            {item.label === 'Post a room' ? 'Post' : item.label}
          </Link>
        );
      })}
    </nav>
  );
}
