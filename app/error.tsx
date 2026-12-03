"use client";

import { ErrorView } from '@/components/common/ErrorView';

export default function RootError(props: { error: Error & { digest?: string }; reset: () => void }) {
  return <ErrorView {...props} homeHref="/" />;
}
