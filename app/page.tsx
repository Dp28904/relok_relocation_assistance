import React from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  BedDouble,
  Briefcase,
  Building2,
  FileSignature,
  Flag,
  MapPin,
  MessageSquare,
  PlusSquare,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Users,
} from 'lucide-react';
import { Logo } from '@/components/layout/Logo';
import { BRAND, BrandMark } from '@/components/brand/Wordmark';
import { Blobs, Scene } from '@/components/brand/Scene';
import { localitiesOf } from '@/lib/cities';
import { publicFeatureOn } from '@/lib/features';

// Static page, refreshed every minute so the relocation section follows its switch.
export const revalidate = 60;

const FEATURES = [
  { icon: BedDouble, color: BRAND.teal, tint: '#E3F5F6', title: 'Rooms with the facts upfront', text: 'Rent, deposit, move-in date, house rules and amenities on every listing.' },
  { icon: Users, color: BRAND.coral, tint: '#FFE9E8', title: 'Matches that explain themselves', text: 'A score for each person, with the reasons: budget, food, routine, tidiness.' },
  { icon: PlusSquare, color: BRAND.orange, tint: '#FFF1DD', title: 'List a room in a few steps', text: 'Only rent and area are required. Add as many photos as you like.' },
  { icon: MessageSquare, color: BRAND.navy, tint: '#E6E9F0', title: 'Message inside Relok', text: 'Your number stays private. Share it only when you’re ready.' },
  { icon: Flag, color: BRAND.coral, tint: '#FFE9E8', title: 'Report or block anyone', text: 'Our team reviews every report. Blocked people can’t contact you.' },
  { icon: ShieldCheck, color: BRAND.teal, tint: '#E3F5F6', title: 'Safety first', text: 'Every member verifies a mobile number. Never pay a deposit before you visit.' },
];

const STEPS = [
  { title: 'Create your account', text: 'Email, Google or Facebook, then verify your mobile.', color: BRAND.teal },
  { title: 'Share how you live', text: 'Budget, food, routine and tidiness. About two minutes.', color: BRAND.orange },
  { title: 'Browse and message', text: 'Open any room or person for details, then say hello.', color: BRAND.coral },
];

const RELOCATE_POINTS = [
  { icon: MapPin, text: 'Homes near GIFT City, Infocity, the sectors, Sanand and Dholera' },
  { icon: FileSignature, text: 'Rent agreement and police registration handled' },
  { icon: Building2, text: 'For one person or a whole team, with one point of contact' },
];

const btn = 'inline-flex items-center justify-center gap-2 rounded-xl font-semibold transition focus-visible:outline-2';
const primary = `${btn} bg-[#0B1F44] text-white shadow-lg shadow-[#0B1F44]/20 hover:-translate-y-0.5 hover:bg-[#13295A]`;
const secondary = `${btn} bg-white text-[#0B1F44] ring-1 ring-[#0B1F44]/15 hover:-translate-y-0.5 hover:ring-[#0B1F44]/30`;

export default async function LandingPage() {
  const areas = localitiesOf('Gandhinagar');
  const [relocateOpen, companiesOpen] = await Promise.all([publicFeatureOn('relocate'), publicFeatureOn('business')]);

  return (
    <div className="min-h-screen overflow-x-hidden bg-white text-[#0B1F44]">
      {/* ---------- Hero ---------- */}
      <div className="relative" style={{ background: BRAND.cream }}>
        <Blobs />
        <header className="relative mx-auto flex max-w-6xl items-center justify-between px-5 py-5 sm:px-8">
          <Logo href="/" size="h-8 sm:h-9" />
          <nav className="flex items-center gap-1 sm:gap-2">
            <Link href="/login" className="rounded-lg px-3 py-2 text-sm font-medium hover:bg-white/70">
              Sign in
            </Link>
            <Link href="/signup" className={`${primary} px-4 py-2 text-sm`}>
              Create account
            </Link>
          </nav>
        </header>

        <section className="relative mx-auto grid max-w-6xl grid-cols-1 items-center gap-12 px-5 pb-20 pt-8 sm:px-8 sm:pt-14 lg:grid-cols-[1.1fr_1fr] lg:pb-28">
          <div>
            <p className="inline-flex items-center gap-2 rounded-full bg-white/80 py-1.5 pl-2 pr-3.5 text-[13px] font-medium shadow-sm ring-1 ring-black/5">
              <span className="relative flex size-2.5">
                <span className="absolute inline-flex size-full rounded-full bg-[#FF5A5F] opacity-60 animate-[relok-ping_1.8s_ease-out_infinite]" />
                <span className="relative inline-flex size-2.5 rounded-full bg-[#FF5A5F]" />
              </span>
              Now open in Gandhinagar · Ahmedabad coming soon
            </p>
            <h1 className="mt-6 text-[2.6rem] font-extrabold leading-[1.05] tracking-tight sm:text-6xl">
              Find a room.
              <br />
              Find your{' '}
              <span className="relative whitespace-nowrap text-[#FF5A5F]">
                roommate
                <svg aria-hidden viewBox="0 0 200 12" preserveAspectRatio="none" className="absolute -bottom-2 left-0 h-3 w-full">
                  <path d="M3 8c40-6 90-8 194-3" fill="none" stroke={BRAND.orange} strokeWidth="5" strokeLinecap="round" />
                </svg>
              </span>
              .
            </h1>
            <p className="mt-7 max-w-xl text-lg leading-relaxed text-[#4A5568]">
              Relok shows rooms for rent and people looking for a flatmate, matched on the habits that matter when you
              share a home.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/signup" className={`${primary} px-6 py-3.5 text-base`}>
                Get started, it&apos;s free <ArrowRight className="size-4" aria-hidden />
              </Link>
              <Link href="/login" className={`${secondary} px-6 py-3.5 text-base`}>
                I have an account
              </Link>
            </div>
            <ul className="mt-8 flex flex-wrap gap-x-6 gap-y-2 text-sm text-[#4A5568]">
              <li className="flex items-center gap-1.5">
                <Smartphone className="size-4 text-[#06A7B5]" aria-hidden /> Verified mobile numbers
              </li>
              <li className="flex items-center gap-1.5">
                <Sparkles className="size-4 text-[#F9A12E]" aria-hidden /> Match scores with reasons
              </li>
              <li className="flex items-center gap-1.5">
                <MessageSquare className="size-4 text-[#FF5A5F]" aria-hidden /> Private chat
              </li>
            </ul>
          </div>
          <div className="relative">
            <Scene />
          </div>
        </section>
      </div>

      {/* ---------- Areas marquee ---------- */}
      <section aria-label="Areas covered" className="relative overflow-hidden bg-[#0B1F44] py-4 text-white">
        <div className="flex w-max animate-[relok-marquee_60s_linear_infinite] gap-3 hover:[animation-play-state:paused]">
          {[...areas, ...areas].map((a, i) => (
            <span
              key={`${a}-${i}`}
              aria-hidden={i >= areas.length}
              className="flex shrink-0 items-center gap-1.5 rounded-full bg-white/10 px-3.5 py-1.5 text-sm"
            >
              <MapPin className="size-3.5 text-[#FF5A5F]" aria-hidden />
              {a}
            </span>
          ))}
        </div>
        <p className="sr-only">Made for Gandhinagar, every sector and nearby area. Ahmedabad is coming soon.</p>
      </section>

      <main>
        {/* ---------- How it works ---------- */}
        <section aria-labelledby="how" className="mx-auto max-w-6xl px-5 py-20 sm:px-8">
          <p className="text-sm font-semibold uppercase tracking-widest text-[#06A7B5]">How it works</p>
          <h2 id="how" className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl">
            From “new in town” to “home” in three steps
          </h2>
          <ol className="relative mt-12 grid grid-cols-1 gap-6 md:grid-cols-3">
            <span aria-hidden className="absolute left-[16%] right-[16%] top-8 hidden border-t-2 border-dashed border-[#0B1F44]/15 md:block" />
            {STEPS.map((s, i) => (
              <li
                key={s.title}
                className="relative rounded-3xl bg-white p-6 shadow-sm ring-1 ring-black/5 transition hover:-translate-y-1 hover:shadow-lg"
              >
                <span
                  className="flex size-16 items-center justify-center rounded-2xl text-2xl font-extrabold text-white shadow-md"
                  style={{ background: s.color }}
                >
                  {i + 1}
                </span>
                <p className="mt-5 text-lg font-bold">{s.title}</p>
                <p className="mt-1.5 text-[15px] text-[#4A5568]">{s.text}</p>
              </li>
            ))}
          </ol>
        </section>

        {/* ---------- Features ---------- */}
        <section aria-labelledby="features" className="bg-[#F7F9FC]">
          <div className="mx-auto max-w-6xl px-5 py-20 sm:px-8">
            <p className="text-sm font-semibold uppercase tracking-widest text-[#FF5A5F]">What you can do</p>
            <h2 id="features" className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl">
              Everything you need to share a home
            </h2>
            <ul className="mt-12 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {FEATURES.map(({ icon: Icon, color, tint, title, text }) => (
                <li
                  key={title}
                  className="group rounded-3xl bg-white p-6 ring-1 ring-black/5 transition hover:-translate-y-1 hover:shadow-lg"
                >
                  <span
                    className="flex size-12 items-center justify-center rounded-2xl transition group-hover:scale-110 group-hover:-rotate-6"
                    style={{ background: tint, color }}
                  >
                    <Icon className="size-6" aria-hidden />
                  </span>
                  <p className="mt-5 text-lg font-bold">{title}</p>
                  <p className="mt-1.5 text-[15px] text-[#4A5568]">{text}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* ---------- Relocating for work (MASTER_PLAN.md step 1.5, behind the 'relocate' switch) ---------- */}
        {relocateOpen && (
          <section aria-labelledby="relocate" className="mx-auto max-w-6xl px-5 pt-20 sm:px-8">
            <div className="grid grid-cols-1 items-center gap-8 rounded-[2rem] p-6 ring-1 ring-black/5 sm:p-10 lg:grid-cols-[1.2fr_1fr]" style={{ background: BRAND.cream }}>
              <div>
                <p className="inline-flex items-center gap-2 text-sm font-semibold uppercase tracking-widest text-[#06A7B5]">
                  <Briefcase className="size-4" aria-hidden /> Moving for work
                </p>
                <h2 id="relocate" className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl">Relocating to Gandhinagar?</h2>
                <p className="mt-3 max-w-xl text-[15px] leading-relaxed text-[#4A5568]">
                  New job at GIFT City or a plant near Sanand? Tell us when you arrive and what you need. A local Relok
                  coordinator finds your home, sorts the paperwork and arranges your move-in.
                </p>
                <div className="mt-6 flex flex-wrap gap-3">
                  <Link href="/relocate?src=landing" className={`${primary} px-6 py-3.5 text-base`}>
                    Get relocation help <ArrowRight className="size-4" aria-hidden />
                  </Link>
                  {/* Company relocation is parked for launch: shown only while the 'business' switch is on. */}
                  {companiesOpen && (
                    <Link href="/relocate?src=landing-hr" className={`${secondary} px-6 py-3.5 text-base`}>
                      Moving a team? Talk to us
                    </Link>
                  )}
                </div>
              </div>
              <ul className="space-y-3">
                {RELOCATE_POINTS.map(({ icon: Icon, text }) => (
                  <li key={text} className="flex items-start gap-3 rounded-2xl bg-white p-4 text-[15px] ring-1 ring-black/5">
                    <Icon className="mt-0.5 size-5 shrink-0 text-[#FF5A5F]" aria-hidden />
                    {text}
                  </li>
                ))}
              </ul>
            </div>
          </section>
        )}

        {/* ---------- Closing call to action ---------- */}
        <section className="mx-auto max-w-6xl px-5 py-20 sm:px-8">
          <div className="relative overflow-hidden rounded-[2rem] bg-[#0B1F44] px-6 py-14 text-center text-white sm:px-12">
            <span aria-hidden className="absolute -left-20 -top-20 size-64 rounded-full bg-[#06A7B5]/25" />
            <span aria-hidden className="absolute -bottom-24 -right-16 size-72 rounded-full bg-[#FF5A5F]/25" />
            <span aria-hidden className="absolute right-24 top-8 size-14 rounded-full bg-[#F9A12E] opacity-90" />
            <BrandMark className="relative mx-auto h-16 w-14 animate-[relok-float_5s_ease-in-out_infinite] drop-shadow-lg" />
            <h2 className="relative mt-6 text-3xl font-bold tracking-tight sm:text-4xl">
              Your next home is one message away.
            </h2>
            <p className="relative mx-auto mt-3 max-w-lg text-white/75">
              Join free, tell us how you live, and see the rooms and people that fit you.
            </p>
            <div className="relative mt-8 flex flex-wrap justify-center gap-3">
              <Link
                href="/signup"
                className={`${btn} bg-[#FF5A5F] px-6 py-3.5 text-base text-white shadow-lg shadow-black/20 hover:-translate-y-0.5 hover:bg-[#FF6B70]`}
              >
                Create your free account <ArrowRight className="size-4" aria-hidden />
              </Link>
              <Link href="/login" className={`${btn} bg-white/10 px-6 py-3.5 text-base text-white ring-1 ring-white/25 hover:bg-white/15`}>
                Sign in
              </Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-6xl flex-col items-start gap-4 px-5 py-8 text-sm text-muted sm:flex-row sm:items-center sm:justify-between sm:px-8">
          <div className="flex items-center gap-3">
            <Logo href="/" size="h-6" />
            <span>© {new Date().getFullYear()} · Made for Gandhinagar</span>
          </div>
          <nav className="flex flex-wrap gap-4">
            {relocateOpen && <Link href="/relocate?src=footer" className="hover:text-ink">Relocation help</Link>}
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
