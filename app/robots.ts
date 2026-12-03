import type { MetadataRoute } from 'next';
import { siteUrl } from '@/lib/email';

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: '*', allow: '/', disallow: ['/api/', '/auth/', '/home', '/matches', '/chats', '/profile', '/admin', '/post', '/rooms/', '/roommates/', '/onboarding', '/services'] }],
    sitemap: `${siteUrl()}/sitemap.xml`,
  };
}
