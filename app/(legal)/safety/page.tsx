import React from 'react';
import Link from 'next/link';
import { LEGAL } from '@/lib/legal';
import { Section } from '@/components/legal/Section';

export const metadata = {
  title: 'Safety centre',
  description: 'How to find a room and a flatmate safely: avoiding scams, meeting people and paying.',
};

const HELPLINES = [
  ['112', 'Emergency', 'Police, fire and ambulance'],
  ['1930', 'Cyber crime', 'Online fraud and scams'],
  ['1091', 'Women helpline', 'Safety and assistance, 24/7'],
] as const;

export default function SafetyPage() {
  return (
    <article>
      <h1 className="text-3xl font-semibold tracking-tight text-ink">Safety centre</h1>
      <p className="mt-3 text-muted">
        Relok connects people who are looking for a room or a flatmate. We do not inspect properties or verify who people
        are, so a few habits keep you safe.
      </p>

      <Section title="Before you pay anyone">
        <ul>
          <li>Relok never asks you for money. Anyone who says they work for Relok and asks for a payment is a scammer.</li>
          <li>See the place in person, in daylight, before you transfer a token or deposit.</li>
          <li>Be careful with prices far below the area&apos;s usual rent, and with anyone who is &quot;out of town&quot; and wants money first.</li>
          <li>Sign a written rent or leave-and-licence agreement before paying a security deposit, and keep the receipt.</li>
          <li>Pay by bank transfer or UPI to the person named on the agreement, not cash. Never share your UPI PIN or scan a QR code to receive money; a PIN is only ever needed to pay.</li>
        </ul>
      </Section>

      <Section title="Meeting people">
        <ul>
          <li>Keep early conversations inside Relok messages.</li>
          <li>Meet a potential flatmate in a public place first. Take a friend to a viewing, or tell someone where you are going.</li>
          <li>Ask the owner to confirm they own or manage the property, and check the building&apos;s management if unsure.</li>
          <li>If anything feels wrong, leave. You do not owe anyone an explanation.</li>
        </ul>
      </Section>

      <Section title="Report and block">
        <p>
          Every listing page has a <strong>Report this listing</strong> button, and every conversation has{' '}
          <strong>Report</strong> and <strong>Block</strong> in its header. Our team reviews every report. Blocked people
          cannot message you.
        </p>
        <p>Report fake listings or stolen photos, harassment, discrimination, and anyone asking for money in advance.</p>
      </Section>

      <Section title="Community rules">
        <ul>
          <li><strong>Be honest.</strong> Accurate photos, rent and description.</li>
          <li><strong>Be respectful.</strong> No harassment or abuse.</li>
          <li><strong>No discrimination</strong> by religion, caste, gender identity or similar grounds. You can state a food or smoking preference for the home; you cannot exclude people for who they are.</li>
        </ul>
      </Section>

      <Section title="Helplines in India">
        <ul className="!list-none !pl-0 grid grid-cols-1 gap-3 sm:grid-cols-3">
          {HELPLINES.map(([number, name, note]) => (
            <li key={number} className="rounded-lg border border-line p-4">
              <p className="text-2xl font-semibold text-ink">{number}</p>
              <p className="text-sm font-medium text-ink">{name}</p>
              <p className="text-xs text-muted">{note}</p>
            </li>
          ))}
        </ul>
        <p>
          For a safety concern that is not urgent, write to <a href={`mailto:${LEGAL.safetyEmail}`}>{LEGAL.safetyEmail}</a>. See also{' '}
          <Link href="/contact">Contact</Link>.
        </p>
      </Section>
    </article>
  );
}
