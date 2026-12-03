import Link from 'next/link';
import { AuthLayout, AuthDivider } from '@/components/auth/AuthLayout';
import { SocialAuthButtons } from '@/features/auth/components/SocialAuthButtons';
import { EmailLoginForm } from '@/features/auth/components/EmailLoginForm';

export const metadata = { title: 'Sign in · Relok' };

export default function LoginPage() {
  return (
    <AuthLayout
      title="Sign in"
      subtitle="Welcome back. Pick up where you left off."
      footer={
        <>
          New to Relok?{' '}
          <Link href="/signup" className="font-medium text-brand hover:underline">
            Create an account
          </Link>
        </>
      }
    >
      <SocialAuthButtons />
      <AuthDivider />
      <EmailLoginForm />
    </AuthLayout>
  );
}
