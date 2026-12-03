"use client";

import * as Sentry from '@sentry/nextjs';
import { useEffect } from 'react';

/** Last-resort error page: replaces the whole document when the root layout itself fails. */
export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);

  return (
    <html lang="en">
      <body style={{ fontFamily: 'system-ui, sans-serif', display: 'grid', placeItems: 'center', minHeight: '100vh', margin: 0, color: '#0f172a' }}>
        <div style={{ maxWidth: 420, padding: 24, textAlign: 'center' }}>
          <h1 style={{ fontSize: 22, margin: 0 }}>Something went wrong</h1>
          <p style={{ color: '#64748b', marginTop: 8 }}>The page could not load. Please refresh. If it keeps happening, try again in a few minutes.</p>
          <a href="/" style={{ display: 'inline-block', marginTop: 16, padding: '10px 16px', background: '#128a4e', color: '#fff', borderRadius: 8, textDecoration: 'none' }}>
            Back to Relok
          </a>
        </div>
      </body>
    </html>
  );
}
