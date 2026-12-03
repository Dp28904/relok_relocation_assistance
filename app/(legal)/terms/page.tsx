import { LEGAL } from '@/lib/legal';
import { Section } from '@/components/legal/Section';

export const metadata = { title: 'Terms of Use · Relok', description: 'The rules for using Relok.' };

export default function TermsPage() {
  return (
    <>
      <h1 className="text-3xl font-semibold tracking-tight text-ink">Terms of Use</h1>
      <p className="mt-2 text-sm text-muted">Last updated {LEGAL.lastUpdated}</p>

      <Section title="1. What Relok is">
        <p>
          {LEGAL.product} is an online platform where people list rooms and flats and look for rooms and roommates in
          Gandhinagar and Ahmedabad. {LEGAL.company} (&ldquo;we&rdquo;) provides the platform only. We are not a party to any
          rental, we do not own or manage any property, and we are not a broker.
        </p>
      </Section>

      <Section title="2. Who can use it">
        <ul>
          <li>You must be 18 or older and able to enter into a contract.</li>
          <li>Give accurate information. One person, one account.</li>
          <li>You are responsible for your password and for everything done through your account.</li>
        </ul>
      </Section>

      <Section title="3. We do not verify listings or people">
        <p>
          We do not check that a listing is real, that a person is who they say they are, or that a place is as described.
          Visit in person, meet in public places first, check ownership and documents yourself, and never pay a token,
          advance or deposit before you have seen the place and signed an agreement. Read our{' '}
          <a href="/safety">safety guidance</a>.
        </p>
      </Section>

      <Section title="4. What you post">
        <ul>
          <li>You own what you post and give us permission to show it on {LEGAL.product} so the service works.</li>
          <li>Listings must be real, available, and truthful about rent, deposit, photos, rules and location.</li>
          <li>Only post photos you have the right to use.</li>
        </ul>
      </Section>

      <Section title="5. What is not allowed">
        <ul>
          <li>Fake or misleading listings, or listings you cannot legally rent out.</li>
          <li>Asking for money before a viewing, or any other fraud.</li>
          <li>Harassment, threats, hate speech or sexual content.</li>
          <li>Treating people unfairly because of religion, caste, gender, region, disability or similar grounds. You may state household rules (for example vegetarian only), but not use them to exclude people for who they are.</li>
          <li>Scraping, copying or reselling listings or member data, or using automated tools to contact members.</li>
          <li>Trying to break, overload or bypass the security of the service.</li>
        </ul>
      </Section>

      <Section title="6. Reports, removal and suspension">
        <p>
          Anyone can report a listing or a person. We may remove content, hide listings, or suspend or close accounts that
          break these terms or that we believe put others at risk, with or without notice. If you think we made a mistake,
          write to <a href={`mailto:${LEGAL.safetyEmail}`}>{LEGAL.safetyEmail}</a>.
        </p>
      </Section>

      <Section title="7. Payments and fees">
        <p>
          {LEGAL.product} does not take rent, deposits or brokerage and does not hold your money. Any payment between you
          and another person is between the two of you. We are not responsible for it.
        </p>
        <p>
          Looking for a room or a roommate, messaging, and listing the place you live in to find a flatmate are free.
          Owners pay a listing fee: your first listing is free for 30 days, and after that each listing costs ₹49 for each
          30 days it is live. The fee is for keeping a listing visible on {LEGAL.product}, not for any rental, and it does
          not guarantee that anyone will respond. You pay by UPI to the account shown on the payment screen and send us
          the UTR; the listing goes live once we match the payment in our bank account. Prices may change, and any change
          applies from the next 30-day period. A listing fee is not refunded once the listing has gone live, except where
          we made a mistake or the law requires it. If we cannot match a payment we will tell you and you can send the
          reference again. If you think you paid and were not credited, write to us from the Contact page with the UTR.
        </p>
      </Section>

      <Section title="8. Our responsibility">
        <p>
          The service is provided &ldquo;as is&rdquo;. To the fullest extent the law allows, we are not liable for losses
          arising from dealings between members, from inaccurate listings, or from interruptions to the service. Nothing in
          these terms limits liability that cannot be limited by law.
        </p>
      </Section>

      <Section title="9. Closing your account">
        <p>
          You can delete your account at any time from Profile. Deleting removes your profile, listings, photos and
          messages. See the <a href="/privacy">Privacy Policy</a>.
        </p>
      </Section>

      <Section title="10. Changes and law">
        <p>
          We may update these terms; we will show the new date at the top and, for significant changes, tell you in the app
          or by email. These terms are governed by the laws of India, and the courts at Ahmedabad, Gujarat have
          jurisdiction.
        </p>
      </Section>

      <Section title="11. Contact">
        <p>
          {LEGAL.company}, {LEGAL.address}. <a href={`mailto:${LEGAL.supportEmail}`}>{LEGAL.supportEmail}</a>
        </p>
      </Section>
    </>
  );
}
