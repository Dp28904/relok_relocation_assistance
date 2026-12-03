import { Building2, Compass, Users, PlusSquare, MessageSquare, UserRound, ShieldCheck, ConciergeBell, type LucideIcon } from 'lucide-react';

export interface NavItem {
  label: string;
  href: string;
  icon: LucideIcon;
  /** One line shown in the sidebar under the label, so each section explains itself. */
  hint: string;
  /** Only rendered for admins (and the page/actions check again on the server). */
  adminOnly?: boolean;
  /** Only rendered for owners. Tenants who post a place manage it from Profile. */
  ownerOnly?: boolean;
  /** Hidden from owners (to keep the phone tab bar at five items). */
  hideForOwners?: boolean;
  /** Announced but not built yet: shown with a "Soon" label, kept out of the phone tab bar. */
  soon?: boolean;
}

export const NAV_ITEMS: NavItem[] = [
  { label: 'Explore', href: '/home', icon: Compass, hint: 'Rooms and people near you' },
  { label: 'My places', href: '/places', icon: Building2, hint: 'Residents, services, enquiries', ownerOnly: true },
  { label: 'Matches', href: '/matches', icon: Users, hint: 'Roommates ranked by fit', hideForOwners: true },
  { label: 'Post a room', href: '/post', icon: PlusSquare, hint: 'Rent, details, photos' },
  { label: 'Messages', href: '/chats', icon: MessageSquare, hint: 'Your conversations' },
  { label: 'Profile', href: '/profile', icon: UserRound, hint: 'Your details and habits' },
  { label: 'Services', href: '/services', icon: ConciergeBell, hint: 'Tiffin, laundry, help nearby', soon: true },
  { label: 'Admin', href: '/admin', icon: ShieldCheck, hint: 'Reports, users, listings', adminOnly: true },
];

export type Role = 'tenant' | 'owner' | 'admin';

/** Owners get "My places"; everyone else does not. Admins see the same as everyone plus Admin. */
export function navFor(isAdmin: boolean, role: Role = 'tenant') {
  return NAV_ITEMS.filter((item) => (!item.adminOnly || isAdmin) && (!item.ownerOnly || role === 'owner'));
}

/** The five tabs of the phone bar. Owners trade Matches for My places. */
export function tabsFor(role: Role) {
  return NAV_ITEMS.filter((i) => !i.adminOnly && !i.soon && (!i.ownerOnly || role === 'owner') && !(role === 'owner' && i.hideForOwners));
}

export function isActivePath(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`) ||
    // Detail pages belong to Explore.
    (href === '/home' && (pathname.startsWith('/rooms/') || pathname.startsWith('/roommates/')));
}
