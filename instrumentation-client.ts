import * as Sentry from '@sentry/nextjs';

// Browser error reporting. Off unless NEXT_PUBLIC_SENTRY_DSN is set at build time.
const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;

if (dsn) {
  Sentry.init({
    dsn,
    tracesSampleRate: 0.05,
    // Never send personal data with errors: no cookies, headers, request bodies, query strings or user info.
    dataCollection: { userInfo: false, cookies: false, httpHeaders: false, httpBodies: [], urlQueryParams: false },
    // Only report errors from our own code, not browser extensions.
    allowUrls: [/relok/i, /localhost/],
  });
}

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
