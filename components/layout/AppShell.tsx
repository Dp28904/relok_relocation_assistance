import React from 'react';
import { Sidebar } from './Sidebar';
import { MobileTopBar, MobileTabBar } from './MobileNav';

/** What the shell needs to know about the signed-in person (loaded on the server). */
export interface ShellViewer {
  name: string;
  email: string;
  avatarUrl: string | null;
  city: string;
  role: 'tenant' | 'owner' | 'broker' | 'admin';
  isAdmin: boolean;
  /** Admin or moderator: sees the Admin entry. */
  isStaff: boolean;
  isModerator: boolean;
  /** Feature switches that are on (migration 028): decides switch-dependent menu items. */
  features: string[];
}

export function AppShell({ viewer, children }: { viewer: ShellViewer; children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen bg-canvas">
      <Sidebar viewer={viewer} />
      <div className="flex min-w-0 flex-1 flex-col">
        <MobileTopBar viewer={viewer} />
        <main className="flex-1 pb-20 lg:pb-0">{children}</main>
      </div>
      <MobileTabBar role={viewer.role} />
    </div>
  );
}
