"use client";

import { useEffect } from 'react';

/** Registers the offline-fallback worker. Production only, so dev reloads never fight a cached worker. */
export function RegisterServiceWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV === 'production' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.register('/service-worker.js').catch(() => {});
    }
  }, []);
  return null;
}
