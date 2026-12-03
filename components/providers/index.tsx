// The app has no global client providers today. This stays as the one place to add them.
import React from 'react';

export function AppProviders({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
