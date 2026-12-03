import Link from 'next/link';
import { AuthLayout, AuthDivider } from '@/components/auth/AuthLayout';
import { SocialAuthButtons } from '@/features/auth/components/SocialAuthButtons';
import { EmailSignupForm } from '@/features/auth/components/EmailSignupForm';

export const metadata = { title: 'Create account · Relok' };

export default function SignupPage() {
  return (
    <AuthLayout
      title="Create your account"
      subtitle="Free. Takes about two minutes, including your preferences."
      footer={
        <>
          Already have an account?{' '}
          <Link href="/login" className="font-medium text-brand hover:underline">
            Sign in
          </Link>
        </>
      }
    >
      <SocialAuthButtons />
      <AuthDivider />
      <EmailSignupForm />
    </AuthLayout>
  );
}
