export type AdminTab = 'overview' | 'reports' | 'members' | 'listings' | 'payments' | 'orders' | 'companies' | 'services' | 'verifications' | 'leads' | 'inbox';

/** Where a tile or card should take the admin, and which filter to open it with. */
export type Preset = Record<string, string>;
export type Goto = (tab: AdminTab, preset?: Preset) => void;

/** Runs an admin action; on success the panel and the counters reload. */
export type Runner = (fn: () => Promise<{ success: boolean; error?: string }>, after?: () => void) => Promise<string | null>;
