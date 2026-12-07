export interface UserProfile {
  fullName: string;
  age: string;
  gender: 'Male' | 'Female' | 'Other' | '';
  occupation: string;
  education: string;
  bio: string;
  photoUrl: string;
}

export interface LifestylePreferences {
  sleepSchedule: 'Early Bird' | 'Night Owl' | '';
  cleanliness: 'Spick & Span' | 'Moderate' | 'Chill' | '';
  socializing: 'Extrovert' | 'Introvert' | 'Balanced' | '';
  dietary: 'Veg' | 'Non-Veg' | 'Any' | '';
  smoking: 'Never' | 'Occasionally' | 'Yes' | '';
  drinking: 'Never' | 'Occasionally' | 'Yes' | '';
}

export interface RoomPreferences {
  cities: string[];
  budgetMin: number;
  budgetMax: number;
  sharingType: 'Private Room' | 'Shared Room' | 'Entire Flat' | '';
  moveInDate?: string;
  preferredGender?: 'Male' | 'Female' | 'Other' | 'Any' | '';
  preferredLocality?: string;
  preferredAgeMin?: number;
  preferredAgeMax?: number;
  preferredLanguage?: string;
}

export interface LifestyleHabits {
  personality: 'Extrovert' | 'Introvert' | 'Balanced' | '';
  pets: 'No Pets' | 'Dog Lover' | 'Cat Lover' | "Don't mind" | '';
}

export interface HouseRules {
  guests: 'No Guests' | 'Daytime Only' | 'Guests Allowed' | '';
  loudMusic: 'Quiet Hours' | 'Flexible' | '';
  lateEntry: 'Before 11 PM' | 'Anytime' | '';
}

export interface RoommateCard {
  id: string;
  name: string;
  age: number;
  gender: 'Male' | 'Female' | 'Other';
  /** Empty when not shared. */
  occupation: string;
  bio: string;
  photoUrl: string;
  city: string;
  budget: string;
  /** What the person answered; null = not shared (never shown as a habit). */
  food: 'Veg' | 'Non-Veg' | 'Both' | null;
  smoking: 'Not Allowed' | 'Occasional' | 'Allowed' | null;
  /** 1–5 */
  tidiness: number | null;
  routine: string | null;
  workplace: string | null;
  /** YYYY-MM-DD */
  moveIn: string | null;
  memberSince?: string;
  /** auth user id, used for reports, blocks and messaging. */
  userId?: string;
  /** Compatibility with the viewer (lib/matching/score.ts); null = not enough preferences shared. */
  match?: { score: number | null; reasons: string[] };
  /** Only when the member chose an area: where this person is relative to it. */
  areaTier?: 'here' | 'near' | 'elsewhere';
  areaKm?: number;
  /** Preferences shown on cards and the detail page. */
  budgetMin?: number | null;
  budgetMax?: number | null;
  locality?: string | null;
}

export interface RoomListing {
  id: string;
  title: string;
  rent: number;
  location: string;
  city: string;
  sharingType: 'Private Room' | 'Shared Room' | 'Entire Flat';
  images: string[];
  amenities: string[];
  postedBy: {
    name: string;
    photoUrl: string;
  };
  description: string;
  createdAt?: string;
  memberSince?: string;
  /** Whether the viewer has bookmarked this listing. */
  isSaved?: boolean;
  /** Boosted by the owner and currently featured (migration 035): shown first, with a badge. */
  featured?: boolean;
  /** Offered as a furnished monthly stay (migration 036). */
  stay?: { monthlyPrice: number; minMonths: number; maxMonths: number | null; housekeeping: string; includes: string[] };
  /** With "Near my workplace": about how many minutes from the listing's area. */
  commute?: { minutes: number; to: string };
  /** "2 BHK flat", "Girls PG", "Triple sharing"… from listing details. */
  kindName?: string;
  /** Up to three highlights, e.g. "Attached bathroom", "Meals included". */
  tags?: string[];
  /** Only when the member chose an area: where this place sits relative to it. */
  areaTier?: 'here' | 'near' | 'elsewhere';
  /** Straight-line km from the chosen area, when known. */
  areaKm?: number;
}

export type ErrorCode =
  | 'VALIDATION'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'RATE_LIMITED'
  | 'INTERNAL'

/** What every server action returns (see lib/server/action.ts). */
export type ActionResult<T = unknown> =
  | { success: true; data: T }
  | { success: false; error: string; code?: ErrorCode }

/** Page of results using limit + 1 (no COUNT query). */
export interface Page<T> {
  items: T[]
  hasMore: boolean
}
