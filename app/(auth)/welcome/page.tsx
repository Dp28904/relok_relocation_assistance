import Link from 'next/link';
import { AuthLayout, AuthDivider } from '@/components/auth/AuthLayout';
import { SocialAuthButtons } from '@/features/auth/components/SocialAuthButtons';
import { ButtonLink } from '@/components/ui/Button';

export const metadata = { title: 'Welcome · Relok' };

export default function WelcomePage() {
  return (
    <AuthLayout
      title="Welcome to Relok"
      subtitle="Rooms and roommates in Ahmedabad and Gandhinagar."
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
      <AuthDivider label="or" />
      <ButtonLink href="/signup" size="lg" fullWidth>
        Sign up with email
      </ButtonLink>
    </AuthLayout>
  );
}
