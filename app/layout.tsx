import type { Metadata, Viewport } from 'next';
import { Inter } from 'next/font/google';
import './globals.css';
import { AppProviders } from '@/components/providers';
import { RegisterServiceWorker } from '@/components/pwa/RegisterServiceWorker';
import { Analytics } from '@vercel/analytics/next';

const inter = Inter({
  subsets: ['latin'],
  variable: '--font-inter',
  display: 'swap',
});

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000'),
  title: { default: 'Relok: rooms and roommates in Ahmedabad and Gandhinagar', template: '%s · Relok' },
  description: 'Find a room for rent and a flatmate you will get along with in Ahmedabad and Gandhinagar. Rent, deposit and house rules upfront.',
  applicationName: 'Relok',
  manifest: '/manifest.json',
  openGraph: { type: 'website', siteName: 'Relok', locale: 'en_IN' },
  twitter: { card: 'summary_large_image' },
  icons: { icon: '/icon.svg', apple: '/apple-touch-icon.png' },
};

export const viewport: Viewport = {
  themeColor: '#128A4E',
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className={inter.variable}>
      <body className="antialiased bg-canvas min-h-screen text-ink selection:bg-brand/30">
        <AppProviders>{children}</AppProviders>
        <RegisterServiceWorker />
        <Analytics />
      </body>
    </html>
  );
}
