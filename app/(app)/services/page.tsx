import React from 'react';
import {
  Bike, FileText, ConciergeBell, Shirt, Sofa, Sparkles, Truck, UtensilsCrossed, Wifi, Wrench, type LucideIcon,
} from 'lucide-react';
import { PageContainer, PageHeader } from '@/components/layout/PageContainer';
import { Badge } from '@/components/ui/Badge';

export const metadata = {
  title: 'Services · Relok',
  description: 'Moving services, tiffin, laundry, housekeeping and other everyday services near your home. Coming soon.',
};

const CATEGORIES: { icon: LucideIcon; title: string; examples: string }[] = [
  { icon: UtensilsCrossed, title: 'Tiffin and meals', examples: 'Home-style tiffin, mess, monthly meal plans, pure veg and Jain options' },
  { icon: Shirt, title: 'Laundry and ironing', examples: 'Wash and fold, dry cleaning, the local ironing shop' },
  { icon: Sparkles, title: 'Housekeeping and cooks', examples: 'Daily maid, deep cleaning, a cook for your flat' },
  { icon: Wrench, title: 'Repairs', examples: 'Plumber, electrician, carpenter, AC and RO service' },
  { icon: Sofa, title: 'Furniture and appliances on rent', examples: 'Bed, mattress, study table, fridge, washing machine' },
  { icon: Wifi, title: 'Internet and utilities', examples: 'Broadband, LPG connection, drinking water cans' },
  { icon: Bike, title: 'Getting around', examples: 'Bike and scooter rental, shared rides to college or office' },
  { icon: FileText, title: 'Paperwork help', examples: 'Rent agreement drafting, tenant police verification' },
];

// Moving in: listed first, because it is what a new tenant needs on day one. The booking flow for it is built
// (/move-in, the 'movein' switch) and parked for later; this card only announces it.
const MOVING: { icon: LucideIcon; title: string; text: string }[] = [
  { icon: Truck, title: 'Movers and packers', text: 'Local shifting, a tempo, packing help on moving day' },
  { icon: Sofa, title: 'Furniture on rent', text: 'Bed, mattress, study table, fridge, delivered before you arrive' },
  { icon: Sparkles, title: 'Deep cleaning', text: 'The room cleaned before you move in' },
];

const STEPS = [
  ['Open your area', 'See services around your home, or around a room you are considering.'],
  ['Compare', 'Prices, timings and reviews from people who live nearby.'],
  ['Contact directly', 'Call or WhatsApp the provider. Relok does not take a cut from you.'],
];

/**
 * Announced feature. Nothing here is functional yet, and the page says so:
 * no sample providers, no buttons that lead nowhere.
 */
export default function ServicesPage() {
  return (
    <PageContainer>
      <PageHeader
        title="Services near your home"
        description="Everything you need to move in and live well: movers, food, laundry, cleaning, repairs and more, from people around where you live."
        action={<Badge tone="info" icon={<ConciergeBell className="size-3.5" aria-hidden />}>Coming soon</Badge>}
      />

      <section aria-labelledby="moving" className="rounded-xl border border-brand/30 bg-brand-soft/40 p-5">
        <div className="flex flex-wrap items-center gap-2">
          <h2 id="moving" className="flex-1 text-base font-semibold text-ink">Moving services</h2>
          <Badge tone="info">Soon</Badge>
        </div>
        <p className="mt-1 text-sm text-muted">Found your room? We will help you move in: book trusted movers, rent furniture and get the place cleaned, all from Relok.</p>
        <ul className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
          {MOVING.map(({ icon: Icon, title, text }) => (
            <li key={title} className="rounded-xl border border-line bg-white p-4">
              <Icon className="size-5 text-brand" aria-hidden />
              <p className="mt-3 text-sm font-semibold text-ink">{title}</p>
              <p className="mt-1 text-sm text-muted">{text}</p>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="how" className="rounded-xl border border-line bg-white p-5">
        <h2 id="how" className="text-base font-semibold text-ink">How it will work</h2>
        <ol className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
          {STEPS.map(([title, text], i) => (
            <li key={title} className="flex gap-3">
              <span className="flex size-7 shrink-0 items-center justify-center rounded-full border border-line text-sm font-semibold text-ink">
                {i + 1}
              </span>
              <div>
                <p className="text-sm font-medium text-ink">{title}</p>
                <p className="mt-0.5 text-sm text-muted">{text}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="categories" className="space-y-3">
        <h2 id="categories" className="text-base font-semibold text-ink">What you will find</h2>
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {CATEGORIES.map(({ icon: Icon, title, examples }) => (
            <li key={title} className="rounded-xl border border-line bg-white p-4">
              <Icon className="size-5 text-brand" aria-hidden />
              <p className="mt-3 text-sm font-semibold text-ink">{title}</p>
              <p className="mt-1 text-sm text-muted">{examples}</p>
            </li>
          ))}
        </ul>
      </section>

      <p className="rounded-xl border border-dashed border-line bg-white p-4 text-sm text-muted">
        Starting in Gandhinagar. Until then, room owners can mention services like a cook, tiffin or
        laundry in their listing under &ldquo;Anything else included&rdquo;.
      </p>
    </PageContainer>
  );
}
