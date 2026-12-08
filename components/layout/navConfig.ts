import { Building2, Compass, Users, PlusSquare, MessageSquare, UserRound, ShieldCheck, ConciergeBell, MapPinPlus, CalendarDays, Briefcase, Route, Truck, Handshake, Gem, type LucideIcon } from 'lucide-react';
import type { Feature } from '@/lib/features';

export interface NavItem {
  label: string;
  href: string;
  icon: LucideIcon;
  /** One line shown in the sidebar under the label, so each section explains itself. */
  hint: string;
  /** Only rendered for admins (and the page/actions check again on the server). */
  adminOnly?: boolean;
  /** Only rendered for listers (owners and brokers). Tenants who post a place manage it from Profile. */
  ownerOnly?: boolean;
  /** Hidden from listers (owners and brokers): they list places, they do not search for one (Explore, Matches, Post a room). */
  hideForOwners?: boolean;
  /** Announced but not built yet: shown with a "Soon" label, kept out of the phone tab bar. */
  soon?: boolean;
  /** Shown only while this feature switch is on (migration 028). Kept out of the phone tab bar. */
  feature?: Feature;
}

// Launch menu: Explore, Matches, Post a room, Request a place, Visits & agreements, Messages, Profile, Services (soon).
// Parked for later, with their code kept and hidden by their switches staying off: Move-in services ('movein'),
// Moves ('cases'), Company ('business') and Plans ('subscriptions'). ID verification lives in Profile.
export const NAV_ITEMS: NavItem[] = [
  { label: 'Explore', href: '/home', icon: Compass, hint: 'Rooms and people near you', hideForOwners: true },
  { label: 'My places', href: '/places', icon: Building2, hint: 'Residents, services, enquiries', ownerOnly: true },
  { label: 'Matches', href: '/matches', icon: Users, hint: 'Roommates ranked by fit', hideForOwners: true },
  // Owners add places from My places ("Add a place"), so this entry is for tenants.
  { label: 'Post a room', href: '/post', icon: PlusSquare, hint: 'Rent, details, photos', hideForOwners: true },
  { label: 'Request a place', href: '/relocate', icon: MapPinPlus, hint: 'We find a home for you', hideForOwners: true, feature: 'relocate' },
  // One entry for the whole deal: first the visit, then the agreement (tabs on both pages).
  { label: 'Visits & agreements', href: '/visits', icon: CalendarDays, hint: 'Book a visit, then sign online', feature: 'visits' },
  { label: 'Messages', href: '/chats', icon: MessageSquare, hint: 'Your conversations' },
  { label: 'Broker partner', href: '/partner', icon: Handshake, hint: 'Owner approvals, brokerage', ownerOnly: true, feature: 'brokers' },
  { label: 'Move-in services', href: '/move-in', icon: Truck, hint: 'Movers, furniture, cleaning', feature: 'movein' },
  { label: 'Moves', href: '/cases', icon: Route, hint: 'Relocation trackers', feature: 'cases' },
  { label: 'Company', href: '/business', icon: Briefcase, hint: 'Relocating your staff', feature: 'business' },
  { label: 'Plans', href: '/plans', icon: Gem, hint: 'More listings, lower fees', ownerOnly: true, feature: 'subscriptions' },
  { label: 'Profile', href: '/profile', icon: UserRound, hint: 'Your details and ID checks' },
  { label: 'Services', href: '/services', icon: ConciergeBell, hint: 'Moving, tiffin, laundry nearby', soon: true },
  { label: 'Admin', href: '/admin', icon: ShieldCheck, hint: 'Reports, users, listings', adminOnly: true },
];

export type Role = 'tenant' | 'owner' | 'broker' | 'admin';

/** Owners and brokers both list places, so they share the lister navigation (My places, no Explore). */
export function isLister(role: Role) {
  return role === 'owner' || role === 'broker';
}

/** Listers get "My places"; everyone else does not. Admins see the same as everyone plus Admin. */
export function navFor(isAdmin: boolean, role: Role = 'tenant', features: readonly string[] = []) {
  return NAV_ITEMS.filter(
    (item) => (!item.feature || features.includes(item.feature)) && (!item.adminOnly || isAdmin) && (!item.ownerOnly || isLister(role)) && !(isLister(role) && item.hideForOwners)
  );
}

/** The tabs of the phone bar: five for tenants, three for listers (My places, Messages, Profile). */
export function tabsFor(role: Role) {
  return NAV_ITEMS.filter((i) => !i.adminOnly && !i.soon && !i.feature && (!i.ownerOnly || isLister(role)) && !(isLister(role) && i.hideForOwners));
}

export function isActivePath(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`) ||
    // Detail pages belong to Explore.
    (href === '/home' && (pathname.startsWith('/rooms/') || pathname.startsWith('/roommates/'))) ||
    // Agreements are the second step of "Visits & agreements".
    (href === '/visits' && (pathname === '/agreements' || pathname.startsWith('/agreements/')));
}
