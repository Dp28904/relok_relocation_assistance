import type { NextConfig } from 'next';
import { withSentryConfig } from '@sentry/nextjs/config';

const isDev = process.env.NODE_ENV !== 'production';

// Supabase origin for API, Storage images and Realtime websockets.
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
const supabaseOrigin = supabaseUrl ? new URL(supabaseUrl).origin : '';
const supabaseWs = supabaseOrigin.replace(/^http/, 'ws');

/**
 * Content-Security-Policy.
 * Session cookies must be readable by the browser Supabase client
 * (httpOnly: false), so the CSP is what limits damage from any injected
 * script: it may only load code from this site and Cloudflare Turnstile, and
 * may only send data to this site and our Supabase project.
 * 'unsafe-inline' scripts are needed by Next.js's inline bootstrap without a
 * per-request nonce (which would make every page dynamic).
 */
const csp = [
  `default-src 'self'`,
  `script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com https://checkout.razorpay.com${isDev ? " 'unsafe-eval'" : ''}`,
  `style-src 'self' 'unsafe-inline'`,
  `img-src 'self' data: blob: ${supabaseOrigin} https://images.unsplash.com https://lh3.googleusercontent.com https://platform-lookaside.fbsbx.com`,
  `font-src 'self' data:`,
  `connect-src 'self' ${supabaseOrigin} ${supabaseWs} https://*.ingest.sentry.io https://*.ingest.de.sentry.io https://*.ingest.us.sentry.io https://api.razorpay.com https://lumberjack.razorpay.com${isDev ? ' ws://localhost:* http://localhost:*' : ''}`,
  // Razorpay Checkout runs in its own frames (api.razorpay.com) and may load bank pages inside them.
  `frame-src https://challenges.cloudflare.com https://api.razorpay.com https://checkout.razorpay.com`,
  `frame-ancestors 'none'`,
  `object-src 'none'`,
  `base-uri 'self'`,
  `form-action 'self'`,
  `worker-src 'self' blob:`,
  `manifest-src 'self'`,
  ...(isDev ? [] : ['upgrade-insecure-requests']),
].join('; ');

const securityHeaders = [
  { key: 'Content-Security-Policy', value: csp },
  // HTTPS only for 2 years, including subdomains (ignored over plain HTTP in dev).
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), payment=(self "https://checkout.razorpay.com" "https://api.razorpay.com"), usb=(), geolocation=(self)' },
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
  { key: 'X-DNS-Prefetch-Control', value: 'off' },
];

const nextConfig: NextConfig = {
  // Emits .next/standalone: a minimal server.js plus only the node_modules it
  // actually uses (~150 MB image, ~100 MB RAM idle). Vercel ignores this.
  output: 'standalone',

  // Don't advertise the framework in response headers.
  poweredByHeader: false,

  // The dev server logs server-action arguments by default, which printed
  // passwords from the sign-in form into the terminal.
  logging: { serverFunctions: false },

  experimental: {
    serverActions: {
      // Actions only receive small JSON (files go straight to Storage), so a
      // small cap limits memory abuse. Default is 1 MB.
      bodySizeLimit: '200kb',
      // Next.js rejects actions whose Origin differs from the host (CSRF).
      // List extra origins here only if the app is served under more than one domain.
    },
  },

  async headers() {
    return [
      { source: '/:path*', headers: securityHeaders },
      // Browsers should re-check the worker on every visit so a fix reaches everyone quickly.
      { source: '/service-worker.js', headers: [{ key: 'Cache-Control', value: 'no-cache, max-age=0' }] },
    ];
  },
};

// Source-map upload to Sentry only happens when SENTRY_AUTH_TOKEN is set (CI). Locally and
// without a token this wrapper changes nothing.
export default withSentryConfig(nextConfig, {
  silent: true,
  telemetry: false,
  sourcemaps: { disable: !process.env.SENTRY_AUTH_TOKEN },
});
