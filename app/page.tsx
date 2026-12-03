import React from 'react';
import Link from 'next/link';
import { BedDouble, Flag, MessageSquare, PlusSquare, ShieldCheck, Users } from 'lucide-react';
import { Logo } from '@/components/layout/Logo';
import { ButtonLink } from '@/components/ui/Button';

const FEATURES = [
  { icon: BedDouble, title: 'Rooms with the facts upfront', text: 'Rent, deposit, move-in date, house rules and amenities on every listing.' },
  { icon: Users, title: 'Matches that explain themselves', text: 'A score for each person, with the reasons: budget, food, smoking, tidiness.' },
  { icon: PlusSquare, title: 'List a room in a few steps', text: 'Only rent and area are required. Add as many photos as you like.' },
  { icon: MessageSquare, title: 'Message inside Relok', text: 'No phone numbers needed until you’re ready to share them.' },
  { icon: Flag, title: 'Report or block anyone', text: 'Our team reviews every report. Blocked people can’t contact you.' },
  { icon: ShieldCheck, title: 'Safety first', text: 'Relok never asks for payment. Visit before you pay anything.' },
];

const STEPS = [
  ['Create your account', 'Email, Google or Facebook.'],
  ['Share how you live', 'Budget, food, smoking and tidiness. Two minutes.'],
  ['Browse and message', 'Open any room or person for details, then say hello.'],
];

export default function LandingPage() {
  return (
    <div className="min-h-screen bg-white">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-5 py-5 sm:px-8">
        <Logo href="/" />
        <nav className="flex items-center gap-2">
          <ButtonLink href="/login" variant="ghost" size="md">
            Sign in
          </ButtonLink>
          <ButtonLink href="/signup" size="md">
            Create account
          </ButtonLink>
        </nav>
      </header>

      <main>
        <section className="mx-auto max-w-6xl px-5 pb-16 pt-12 sm:px-8 sm:pt-20">
          <div className="max-w-2xl">
            <h1 className="text-4xl font-semibold leading-[1.1] tracking-tight text-ink sm:text-5xl">
              Find a room, and a roommate you&apos;ll get along with.
            </h1>
            <p className="mt-5 text-lg text-muted">
              Relok shows rooms for rent and people looking for a flatmate, matched on the habits that matter when you
              share a home.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <ButtonLink href="/signup" size="lg">
                Get started, it&apos;s free
              </ButtonLink>
              <ButtonLink href="/login" variant="secondary" size="lg">
                I have an account
              </ButtonLink>
            </div>
            <p className="mt-6 text-sm text-faint">Made for Gandhinagar, every sector and nearby area. Ahmedabad is coming soon. Sign in or create an account to see rooms and people.</p>
          </div>
        </section>

        <section aria-labelledby="how" className="border-y border-line bg-canvas">
          <div className="mx-auto max-w-6xl px-5 py-14 sm:px-8">
            <h2 id="how" className="text-xl font-semibold text-ink">How it works</h2>
            <ol className="mt-6 grid grid-cols-1 gap-6 sm:grid-cols-3">
              {STEPS.map(([title, text], i) => (
                <li key={title} className="flex gap-4">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-full border border-line bg-white text-sm font-semibold text-ink">
                    {i + 1}
                  </span>
                  <div>
                    <p className="font-medium text-ink">{title}</p>
                    <p className="mt-1 text-sm text-muted">{text}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section aria-labelledby="features" className="mx-auto max-w-6xl px-5 py-16 sm:px-8">
          <h2 id="features" className="text-xl font-semibold text-ink">What you can do</h2>
          <ul className="mt-6 grid gap-x-8 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map(({ icon: Icon, title, text }) => (
              <li key={title}>
                <Icon className="size-5 text-brand" aria-hidden />
                <p className="mt-3 font-medium text-ink">{title}</p>
                <p className="mt-1 text-sm text-muted">{text}</p>
              </li>
            ))}
          </ul>
        </section>
      </main>

      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-5 py-6 text-sm text-muted sm:flex-row sm:justify-between sm:px-8">
          <span>© {new Date().getFullYear()} Relok</span>
          <nav className="flex gap-4">
            <Link href="/safety" className="hover:text-ink">Safety centre</Link>
            <Link href="/terms" className="hover:text-ink">Terms</Link>
            <Link href="/privacy" className="hover:text-ink">Privacy</Link>
            <Link href="/contact" className="hover:text-ink">Contact</Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
