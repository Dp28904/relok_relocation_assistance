import { AuthLayout } from '@/components/auth/AuthLayout';
import { ResetPasswordForm } from '@/features/auth/components/ResetPasswordForm';

export const metadata = { title: 'Set new password · Relok' };

export default function ResetPasswordPage() {
  return (
    <AuthLayout title="Set a new password" subtitle="Choose a password you haven’t used on other sites.">
      <ResetPasswordForm />
    </AuthLayout>
  );
}
