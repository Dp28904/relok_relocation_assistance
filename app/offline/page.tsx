import React from 'react';
import { WifiOff } from 'lucide-react';

export const metadata = { title: 'You are offline' };

export default function OfflinePage() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center px-6 text-center">
      <span className="flex size-12 items-center justify-center rounded-full bg-canvas text-muted">
        <WifiOff className="size-5" aria-hidden />
      </span>
      <h1 className="mt-4 text-xl font-semibold text-ink">You are offline</h1>
      <p className="mt-1.5 max-w-sm text-sm text-muted">Check your connection and try again. Your messages and listings are safe.</p>
    </main>
  );
}
