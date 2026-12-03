import React from 'react';
import Link from 'next/link';
import { ShieldCheck } from 'lucide-react';
import { Logo } from '@/components/layout/Logo';

const STEPS = [
  {
    title: 'Tell us how you live',
    text: 'Budget, food habits, smoking and tidiness. Takes about two minutes.',
  },
  {
    title: 'Browse rooms and matches',
    text: 'Every roommate shows a match score with the reasons behind it.',
  },
  {
    title: 'Message inside Relok',
    text: 'Chat, visit, and only then decide. Report or block anyone, anytime.',
  },
];

/**
 * Shared frame for sign-in, sign-up and password screens.
 * Left (desktop only): what Relok is and how it works, in three steps.
 * Right: the form.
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
    <div className="grid min-h-screen bg-white lg:grid-cols-[1fr_1.1fr]">
      <aside className="hidden flex-col justify-between border-r border-line bg-canvas px-12 py-10 lg:flex">
        <Logo href="/" />

        <div className="max-w-md">
          <h2 className="text-3xl font-semibold leading-tight tracking-tight text-ink">
            Find a room, and a roommate you&apos;ll actually get along with.
          </h2>
          <ol className="mt-8 space-y-6">
            {STEPS.map((step, i) => (
              <li key={step.title} className="flex gap-4">
                <span className="flex size-7 shrink-0 items-center justify-center rounded-full border border-line bg-white text-sm font-semibold text-ink">
                  {i + 1}
                </span>
                <div>
                  <p className="text-sm font-semibold text-ink">{step.title}</p>
                  <p className="mt-0.5 text-sm text-muted">{step.text}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>

        <p className="flex items-start gap-2 text-xs text-muted">
          <ShieldCheck className="mt-0.5 size-4 shrink-0 text-brand" aria-hidden />
          Relok never asks for payments. Never send a deposit before visiting a room in person.
        </p>
      </aside>

      <main className="flex flex-col px-5 py-8 sm:px-10">
        <div className="lg:hidden">
          <Logo href="/" />
        </div>
        <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-10">
          <h1 className="text-2xl font-semibold tracking-tight text-ink">{title}</h1>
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
