import * as Sentry from '@sentry/nextjs';
import { checkEnv } from '@/lib/env';

/**
 * Runs once when the server starts.
 *  1. Refuses to start in production with broken configuration.
 *  2. Starts error reporting when SENTRY_DSN is set (otherwise it is a no-op).
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs' && process.env.NEXT_RUNTIME !== 'edge') return;

  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const report = checkEnv();
    report.warnings.forEach((w) => console.warn(`[config] ${w}`));
    if (!report.ok) {
      console.error('[config] Invalid configuration:\n' + report.errors.map((e) => `  - ${e}`).join('\n'));
      // In development keep running so the message is visible next to the page.
      if (process.env.NODE_ENV === 'production') throw new Error('Invalid configuration, see log above.');
    }
  }

  const dsn = process.env.SENTRY_DSN;
  if (dsn) {
    Sentry.init({
      dsn,
      environment: process.env.SENTRY_ENVIRONMENT || process.env.NODE_ENV,
      tracesSampleRate: 0.1,
      // Never send personal data with errors: no cookies, headers, request bodies, query strings or user info.
      dataCollection: { userInfo: false, cookies: false, httpHeaders: false, httpBodies: [], urlQueryParams: false },
    });
  }
}

/** Reports every unhandled server error (pages, route handlers, server actions). */
export const onRequestError = Sentry.captureRequestError;
