import Link from 'next/link';
import { getViewerId } from '@/lib/viewer';
import { LEGAL } from '@/lib/legal';
import { FeedbackForm } from '@/features/support/FeedbackForm';
import { FAQ } from '@/features/support/faq';

export const metadata = { title: 'Help · Relok', description: 'Answers for tenants and owners, and how to reach us.' };

export default async function HelpPage() {
  const signedIn = !!(await getViewerId());

  return (
    <>
      <h1 className="text-3xl font-semibold tracking-tight text-ink">Help</h1>
      <p className="mt-2 text-body">Quick answers for tenants and owners. Can&rsquo;t find yours? Tell us below.</p>

      {FAQ.map((group) => (
        <section key={group.title} className="mt-8">
          <h2 className="text-lg font-semibold text-ink">{group.title}</h2>
          <div className="mt-3 divide-y divide-line rounded-xl border border-line">
            {group.items.map((item) => (
              <details key={item.q} className="group px-4 py-3">
                <summary className="cursor-pointer list-none font-medium text-ink marker:hidden">{item.q}</summary>
                <p className="mt-2 text-sm leading-relaxed text-body">{item.a}</p>
              </details>
            ))}
          </div>
        </section>
      ))}

      <section id="feedback" className="mt-10 scroll-mt-6">
        <h2 className="text-lg font-semibold text-ink">Tell us what to fix or add</h2>
        {signedIn ? (
          <div className="mt-3"><FeedbackForm /></div>
        ) : (
          <p className="mt-2 text-sm text-body">
            <Link href="/login?next=/help" className="text-brand hover:underline">Sign in</Link> to send feedback, or write to{' '}
            <a href={`mailto:${LEGAL.supportEmail}`} className="text-brand hover:underline">{LEGAL.supportEmail}</a>.
          </p>
        )}
      </section>

      <p className="mt-10 text-sm text-muted">
        Suspended and think it was a mistake? <Link href="/appeal" className="text-brand hover:underline">Ask us to review it</Link>. In an emergency call 112.
      </p>
    </>
  );
}
