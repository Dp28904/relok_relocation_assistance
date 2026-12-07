import { Logo } from '@/components/layout/Logo';
import { previewConsent } from '@/actions/partner.actions';
import { ConsentForm } from './ConsentForm';

export const metadata = { title: 'Approve a listing · Relok', robots: { index: false } };
export const dynamic = 'force-dynamic';

/** Public (migration 046): the owner approves or declines a broker's listing of their property. No account needed. */
export default async function ConsentPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const res = /^[0-9a-f]{64}$/.test(token) ? await previewConsent({ token }) : null;
  const c = res?.success ? res.data : null;
  return (
    <main className="mx-auto max-w-lg px-5 py-10 text-sm">
      <Logo href="/" size="h-7" />
      <h1 className="mt-6 text-2xl font-semibold text-ink">Approve a listing of your property</h1>
      {!c ? (
        <p className="mt-4 text-body">This link is not valid. If a broker said they sent you one, ask them to send it again, or write to Relok.</p>
      ) : (
        <ConsentForm token={token} c={c} />
      )}
    </main>
  );
}
