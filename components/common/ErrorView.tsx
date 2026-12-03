"use client";

import * as Sentry from '@sentry/nextjs';
import { useEffect } from 'react';
import { TriangleAlert } from 'lucide-react';
import { Button, ButtonLink } from '@/components/ui/Button';

/** Shared "something went wrong" screen for route-level error boundaries. */
export function ErrorView({
  error,
  reset,
  homeHref,
}: {
  error: Error & { digest?: string };
  reset: () => void;
  homeHref: string;
}) {
  useEffect(() => {
    Sentry.captureException(error);
    console.error('[ui] unhandled error', error.digest ?? '', error.message);
  }, [error]);

  return (
    <div className="mx-auto flex min-h-[60vh] max-w-md flex-col items-center justify-center px-6 text-center">
      <span className="flex size-12 items-center justify-center rounded-full bg-danger-soft text-danger">
        <TriangleAlert className="size-6" aria-hidden />
      </span>
      <h1 className="mt-4 text-xl font-semibold text-ink">Something went wrong</h1>
      <p className="mt-1.5 text-sm text-muted">
        This page didn&apos;t load properly. Nothing you did caused it, and our team has been told. Please try again.
      </p>
      {error.digest && <p className="mt-2 text-xs text-faint">Reference: {error.digest}</p>}
      <div className="mt-6 flex gap-2">
        <Button fullWidth={false} onClick={reset}>
          Try again
        </Button>
        <ButtonLink href={homeHref} variant="secondary">
          Go back
        </ButtonLink>
      </div>
    </div>
  );
}
