import React from 'react';
import Link from 'next/link';
import { ShieldCheck } from 'lucide-react';
import { Logo } from '@/components/layout/Logo';
import { BRAND, Wordmark } from '@/components/brand/Wordmark';
import { Blobs, Scene } from '@/components/brand/Scene';

const STEPS = ['Tell us how you live', 'See your matches', 'Chat, visit, decide'];

/**
 * Shared frame for sign-in, sign-up and password screens.
 * Left (desktop): the brand, a small illustrated scene and how Relok works. Right: the form.
 * Phones get a short brand header above the form instead.
 */
export function AuthLayout({
  title,
  subtitle,
  children,
  footer,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  /** Small text under the form, e.g. "New here? Create an account". */
  footer?: React.ReactNode;
}) {
  return (
    <div className="grid min-h-screen grid-cols-1 bg-white lg:grid-cols-[1.05fr_1fr]">
      <aside
        className="relative hidden flex-col justify-between overflow-hidden px-12 py-10 lg:flex"
        style={{ background: BRAND.cream }}
      >
        <Blobs />
        <div className="relative">
          <Logo href="/" size="h-9" />
        </div>

        <div className="relative">
          <h2 className="max-w-md text-[2.1rem] font-bold leading-[1.15] tracking-tight text-[#0B1F44]">
            Find a room.
            <br />
            Find your <span className="text-[#FF5A5F]">roommate</span>.
          </h2>
          <p className="mt-3 max-w-sm text-[15px] text-[#4A5568]">
            Rooms and people in Gandhinagar, matched on how you actually live.
          </p>
          <div className="mt-10">
            <Scene />
          </div>
          <ol className="mt-10 flex flex-wrap gap-2">
            {STEPS.map((s, i) => (
              <li
                key={s}
                className="flex items-center gap-2 rounded-full bg-white/80 py-1.5 pl-1.5 pr-3.5 text-[13px] font-medium text-[#0B1F44] shadow-sm ring-1 ring-black/5"
              >
                <span
                  className="flex size-6 items-center justify-center rounded-full text-xs font-bold text-white"
                  style={{ background: [BRAND.teal, BRAND.orange, BRAND.coral][i] }}
                >
                  {i + 1}
                </span>
                {s}
              </li>
            ))}
          </ol>
        </div>

        <p className="relative flex items-start gap-2 text-xs text-[#4A5568]">
          <ShieldCheck className="mt-0.5 size-4 shrink-0 text-[#06A7B5]" aria-hidden />
          Never send a deposit before visiting a room in person.
        </p>
      </aside>

      <main className="flex flex-col">
        {/* Phone header */}
        <div className="relative overflow-hidden px-5 pb-8 pt-7 lg:hidden" style={{ background: BRAND.cream }}>
          <Blobs compact />
          <Link href="/" aria-label="Relok home" className="relative mx-auto block w-fit">
            <Wordmark className="h-11" />
          </Link>
          <p className="relative mt-3 text-center text-sm font-semibold text-[#0B1F44]">
            Find a room. Find your roommate.
          </p>
        </div>

        <div className="flex flex-1 flex-col px-5 pb-8 sm:px-10">
          <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-10">
            <h1 className="text-[1.7rem] font-bold tracking-tight text-ink">{title}</h1>
            {subtitle && <p className="mt-1.5 text-sm text-muted">{subtitle}</p>}
            <div className="mt-8">{children}</div>
            {footer && <div className="mt-8 text-center text-sm text-muted">{footer}</div>}
          </div>
          <p className="mx-auto max-w-sm text-center text-xs text-faint">
            By continuing you agree to the{' '}
            <Link href="/terms" className="underline hover:text-muted">
              Terms
            </Link>{' '}
            and{' '}
            <Link href="/privacy" className="underline hover:text-muted">
              Privacy Policy
            </Link>
            .
          </p>
        </div>
      </main>
    </div>
  );
}

/** "or continue with email" separator. */
export function AuthDivider({ label = 'or continue with email' }: { label?: string }) {
  return (
    <div className="my-6 flex items-center gap-3 text-xs text-faint">
      <span className="h-px flex-1 bg-line" />
      {label}
      <span className="h-px flex-1 bg-line" />
    </div>
  );
}
