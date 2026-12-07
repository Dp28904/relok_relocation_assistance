"use client";

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ChevronUp, ConciergeBell, LogOut, MessageCircleQuestion, ShieldCheck, LifeBuoy, UserRound, Receipt } from 'lucide-react';
import { signOut } from '@/actions/auth.actions';
import { Avatar } from '@/components/ui/Avatar';
import type { ShellViewer } from './AppShell';

/** Account menu. The Admin entry is only rendered for admins. */
export function UserMenu({ viewer, compact = false }: { viewer: ShellViewer; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const router = useRouter();

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', esc);
    };
  }, []);

  const handleSignOut = async () => {
    setSigningOut(true);
    await signOut();
    router.replace('/login');
    router.refresh();
  };

  const item = 'flex items-center gap-2.5 px-3 py-2 text-sm text-body hover:bg-canvas hover:text-ink rounded-md';

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="menu"
        className={
          compact
            ? 'rounded-full cursor-pointer'
            : 'flex w-full items-center gap-3 rounded-lg p-2 text-left hover:bg-canvas cursor-pointer'
        }
      >
        <Avatar name={viewer.name} src={viewer.avatarUrl} size={compact ? 'sm' : 'md'} />
        {!compact && (
          <>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium text-ink">{viewer.name}</span>
              <span className="block truncate text-xs text-muted">{viewer.email}</span>
            </span>
            <ChevronUp className={`size-4 text-faint transition-transform ${open ? '' : 'rotate-180'}`} aria-hidden />
          </>
        )}
      </button>

      {open && (
        <div
          role="menu"
          className={`absolute z-50 w-60 rounded-xl border border-line bg-white p-1.5 shadow-lg ${
            compact ? 'right-0 top-11' : 'bottom-14 left-0'
          }`}
        >
          <div className="px-3 py-2">
            <p className="truncate text-sm font-medium text-ink">{viewer.name}</p>
            <p className="truncate text-xs text-muted">
              {viewer.isAdmin ? 'Administrator' : viewer.isModerator ? 'Moderator' : viewer.role === 'owner' ? 'Room owner' : viewer.role === 'broker' ? 'Broker' : 'Member'} · {viewer.city}
            </p>
          </div>
          <div className="my-1 h-px bg-line" />
          <Link href="/profile" role="menuitem" className={item} onClick={() => setOpen(false)}>
            <UserRound className="size-4" aria-hidden /> Profile and settings
          </Link>
          <Link href="/billing" role="menuitem" className={item} onClick={() => setOpen(false)}>
            <Receipt className="size-4" aria-hidden /> Payments and invoices
          </Link>
          <Link href="/services" role="menuitem" className={item} onClick={() => setOpen(false)}>
            <ConciergeBell className="size-4" aria-hidden /> Services <span className="ml-auto text-[10px] uppercase text-faint">Soon</span>
          </Link>
          <Link href="/safety" role="menuitem" className={item} onClick={() => setOpen(false)}>
            <LifeBuoy className="size-4" aria-hidden /> Safety centre
          </Link>
          <Link href="/help#feedback" role="menuitem" className={item} onClick={() => setOpen(false)}>
            <MessageCircleQuestion className="size-4" aria-hidden /> Help and feedback
          </Link>
          {viewer.isStaff && (
            <Link href="/admin" role="menuitem" className={item} onClick={() => setOpen(false)}>
              <ShieldCheck className="size-4" aria-hidden /> {viewer.isAdmin ? 'Admin dashboard' : 'Moderation'}
            </Link>
          )}
          <div className="my-1 h-px bg-line" />
          <button
            type="button"
            role="menuitem"
            onClick={handleSignOut}
            disabled={signingOut}
            className={`${item} w-full text-danger hover:text-danger hover:bg-danger-soft cursor-pointer`}
          >
            <LogOut className="size-4" aria-hidden /> {signingOut ? 'Signing out…' : 'Sign out'}
          </button>
        </div>
      )}
    </div>
  );
}
