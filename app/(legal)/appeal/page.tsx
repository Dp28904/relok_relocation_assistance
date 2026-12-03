import Link from 'next/link';
import { AppealForm } from '@/features/support/AppealForm';

export const metadata = { title: 'Ask us to review a suspension · Relok', description: 'Ask the Relok team to review a suspended account.' };

export default function AppealPage() {
  return (
    <>
      <h1 className="text-3xl font-semibold tracking-tight text-ink">Ask us to review a suspension</h1>
      <p className="mt-3 text-body">
        Accounts are suspended when something breaks our{' '}
        <Link href="/terms" className="text-brand hover:underline">rules</Link>
        , often after reports from other members. People make mistakes and so do we. If you think this was one, tell us what happened and a person will look at it.
      </p>
      <div className="mt-8">
        <AppealForm />
      </div>
      <p className="mt-8 text-sm text-muted">
        Not suspended, just locked out? <Link href="/forgot-password" className="text-brand hover:underline">Reset your password</Link>.
      </p>
    </>
  );
}
