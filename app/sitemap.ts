import type { MetadataRoute } from 'next';
import { siteUrl } from '@/lib/email';

/** Only pages that are public. Everything inside the app needs a sign-in, so none of it is listed. */
export default function sitemap(): MetadataRoute.Sitemap {
  const base = siteUrl();
  const now = new Date();
  return [
    { url: base, lastModified: now, priority: 1 },
    { url: `${base}/signup`, lastModified: now, priority: 0.6 },
    ...['safety', 'terms', 'privacy', 'contact'].map((p) => ({ url: `${base}/${p}`, lastModified: now, priority: 0.3 })),
  ];
}
