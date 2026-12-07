import { LEGAL } from '@/lib/legal';
import { Section } from '@/components/legal/Section';

export const metadata = { title: 'Privacy Policy · Relok', description: 'What Relok collects, why, and your choices.' };

export default function PrivacyPage() {
  return (
    <>
      <h1 className="text-3xl font-semibold tracking-tight text-ink">Privacy Policy</h1>
      <p className="mt-2 text-sm text-muted">Last updated {LEGAL.lastUpdated}</p>
      <p className="mt-4 text-sm leading-relaxed text-body">
        {LEGAL.company} (&ldquo;we&rdquo;) runs {LEGAL.product}. This explains what personal data we collect, why, who sees
        it, and the choices you have, in line with India&apos;s Digital Personal Data Protection Act, 2023.
      </p>

      <Section title="1. What we collect">
        <ul>
          <li><strong>Account:</strong> email, name, password (stored only as a secure hash), and the sign-in method (email, Google or Facebook).</li>
          <li><strong>Profile:</strong> city, area, date of birth, gender, occupation, bio and photo, and your living preferences (budget, food, smoking, tidiness). Phone number is optional and never shown to other members.</li>
          <li><strong>Listings:</strong> the details, address and photos you post.</li>
          <li><strong>Relocation requests:</strong> if you ask for help moving (relok.co/relocate): your name, email, mobile, company, workplace, dates and what you need. Only Relok staff see them, and they are deleted 18 months after the last update unless we work together.</li>
          <li><strong>Messages</strong> you send inside {LEGAL.product}, and reports or blocks you make.</li>
          <li><strong>Technical data:</strong> error reports and basic security logs (such as sign-in attempts). We do not use advertising trackers.</li>
        </ul>
      </Section>

      <Section title="2. Why we use it">
        <ul>
          <li>To run the service: sign you in, show listings and matches, deliver messages.</li>
          <li>To keep people safe: handle reports, prevent fraud and abuse, enforce our terms.</li>
          <li>To contact you about your account and messages (you can turn message emails off in Profile).</li>
          <li>To fix bugs and improve the product.</li>
        </ul>
        <p>We do not sell your personal data.</p>
      </Section>

      <Section title="3. Who can see what">
        <ul>
          <li><strong>Other signed-in members</strong> see your name, photo, age, occupation, area, bio and preferences, and your listings (the area and city, not the exact address, which only you and Relok staff can see). Your email, date of birth and phone number are not shown.</li>
          <li><strong>Search engines and visitors</strong> may see limited listing information on public area pages (title, rent, area and cover photo), never addresses or contact details.</li>
          <li><strong>Our team</strong> can see reports and the content they refer to, to moderate.</li>
        </ul>
      </Section>

      <Section title="4. Service providers">
        <p>We use providers to host and operate the service. They process data only on our behalf:</p>
        <ul>
          <li>Supabase: database, sign-in and file storage (hosted in India, Mumbai).</li>
          <li>Our web host, for serving the website.</li>
          <li>An email provider, to send account and message emails.</li>
          <li>Sentry, for error reports. These are configured not to include your cookies, personal details or message content.</li>
          <li>Cloudflare Turnstile, to block bots at sign-in.</li>
          <li>Google and Facebook, only if you choose to sign in with them.</li>
        </ul>
      </Section>

      <Section title="5. How long we keep it">
        <p>
          We keep your data while your account exists. When you delete your account we remove your profile, listings,
          photos, preferences and messages. We may keep limited records where the law requires or to handle an open safety
          report.
        </p>
      </Section>

      <Section title="6. Your rights">
        <ul>
          <li><strong>Access and portability:</strong> Profile → &ldquo;Download my data&rdquo;.</li>
          <li><strong>Correction:</strong> edit your details in Profile at any time.</li>
          <li><strong>Erasure:</strong> Profile → &ldquo;Delete my account&rdquo;.</li>
          <li><strong>Withdraw consent</strong> to emails: Profile → notifications.</li>
          <li><strong>Complaints:</strong> write to our grievance officer below. If you are not satisfied, you may approach the Data Protection Board of India.</li>
        </ul>
      </Section>

      <Section title="7. Security">
        <p>
          Data is encrypted in transit. Access to every record is restricted in the database itself, passwords are hashed,
          and sign-in is rate limited. No system is perfectly secure; tell us at{' '}
          <a href={`mailto:${LEGAL.safetyEmail}`}>{LEGAL.safetyEmail}</a> if you find a problem.
        </p>
      </Section>

      <Section title="8. Children">
        <p>{LEGAL.product} is for people 18 and older. If you believe a minor has an account, tell us and we will remove it.</p>
      </Section>

      <Section title="9. Changes">
        <p>We will update this page and the date above when we change how we handle data, and tell you about significant changes.</p>
      </Section>

      <Section title="10. Grievance officer">
        <p>
          {LEGAL.grievanceOfficer}, {LEGAL.company}, {LEGAL.address}.{' '}
          <a href={`mailto:${LEGAL.grievanceEmail}`}>{LEGAL.grievanceEmail}</a>. We acknowledge complaints within 24 hours
          and aim to resolve them within 15 days.
        </p>
      </Section>
    </>
  );
}
