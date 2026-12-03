import { LEGAL } from '@/lib/legal';
import { Section } from '@/components/legal/Section';

export const metadata = { title: 'Contact · Relok', description: 'Support, safety and grievance contacts.' };

export default function ContactPage() {
  const rows: [string, string, string][] = [
    ['Support', LEGAL.supportEmail, 'Help with your account or the app.'],
    ['Safety', LEGAL.safetyEmail, 'Report a scam, fraud or danger. For emergencies call 112.'],
    ['Grievance officer', LEGAL.grievanceEmail, 'Complaints about content, privacy or how we handled a report.'],
  ];
  return (
    <>
      <h1 className="text-3xl font-semibold tracking-tight text-ink">Contact</h1>
      <p className="mt-2 text-sm text-muted">{LEGAL.company}, {LEGAL.address}</p>
      <Section title="How to reach us">
        <dl className="divide-y divide-line rounded-xl border border-line">
          {rows.map(([label, email, note]) => (
            <div key={label} className="px-4 py-3">
              <dt className="font-medium text-ink">{label}</dt>
              <dd className="mt-0.5">
                <a href={`mailto:${email}`}>{email}</a>
                <span className="block text-muted">{note}</span>
              </dd>
            </div>
          ))}
        </dl>
      </Section>
    </>
  );
}
