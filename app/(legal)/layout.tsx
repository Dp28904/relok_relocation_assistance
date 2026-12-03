import React from 'react';
import Link from 'next/link';
import { Logo } from '@/components/layout/Logo';

/** Shared frame for Terms, Privacy and Contact: readable column, links between them. */
export default function LegalLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-white">
      <header className="mx-auto flex max-w-3xl items-center justify-between px-5 py-5">
        <Logo href="/" />
        <nav className="flex gap-4 text-sm text-muted">
          <Link href="/terms" className="hover:text-ink">Terms</Link>
          <Link href="/privacy" className="hover:text-ink">Privacy</Link>
          <Link href="/help" className="hover:text-ink">Help</Link>
          <Link href="/contact" className="hover:text-ink">Contact</Link>
        </nav>
      </header>
      <main className="mx-auto max-w-3xl px-5 pb-20 pt-4">{children}</main>
    </div>
  );
}
