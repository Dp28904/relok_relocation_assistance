"use client";

import { ErrorView } from '@/components/common/ErrorView';

export default function AppError(props: { error: Error & { digest?: string }; reset: () => void }) {
  return <ErrorView {...props} homeHref="/home" />;
}
