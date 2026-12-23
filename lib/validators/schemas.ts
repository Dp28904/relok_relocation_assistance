// lib/validators/schemas.ts
import { z } from 'zod'
import { CITIES } from '@/lib/cities'
import { FreeText, NO_CONTACTS_MESSAGE, noContactDetails } from '@/lib/validators/common'
import { ListingDetailsSchema } from '@/lib/validators/listing-details'

/** Only cities Relok operates in (lib/cities.ts; also a database CHECK, migration 016). */
export const CitySchema = z.enum(CITIES as [string, ...string[]], { message: 'Relok is live in Gandhinagar and Ahmedabad only' })

// Common enums matching DATABASE_SCHEMA_DESIGN_V2.md
export const UserRoleSchema = z.enum(['tenant', 'owner', 'broker', 'admin'])
export const PropertyStatusSchema = z.enum(['active', 'paused', 'deleted'])
export const PropertyTypeSchema = z.enum(['PG', 'Hostel', 'Apartment', 'Independent Room', 'Co-Living'])
export const FurnishedStatusSchema = z.enum(['Full', 'Semi', 'Unfurnished'])
export const GenderPreferenceSchema = z.enum(['Any', 'Male', 'Female'])
export const FoodPreferenceSchema = z.enum(['Veg', 'Non-Veg', 'Both'])
export const SmokingPreferenceSchema = z.enum(['Allowed', 'Not Allowed', 'Occasional'])
export const ReportReasonSchema = z.enum(['Spam', 'Fake Listing', 'Inappropriate Content', 'Scam', 'Harassment', 'Other'])
export const ReportStatusSchema = z.enum(['open', 'in_review', 'resolved', 'rejected'])
export const InquiryStatusSchema = z.enum(['new', 'contacted', 'closed'])

// Profile
export const ProfileSchema = z.object({
  full_name: z.string().trim().min(1).max(100).refine((n) => !/[\u0000-\u001F\u007F<>]/.test(n), 'Name contains characters that are not allowed')
    .refine(noContactDetails, NO_CONTACTS_MESSAGE),
  bio: z.string().trim().max(500).refine(noContactDetails, NO_CONTACTS_MESSAGE).optional(),
  avatar_url: z.string().url().optional(),
  phone: z.string().trim().regex(/^\+?[0-9 ()-]{6,20}$/, 'Enter a valid phone number').optional(),
  date_of_birth: z.string().date().optional(),
  gender: GenderPreferenceSchema.optional(),
  occupation: z.string().max(100).refine(noContactDetails, NO_CONTACTS_MESSAGE).optional(),
  city: CitySchema,
  locality: z.string().max(100).optional(),
})

export const ProfileUpdateSchema = ProfileSchema.partial()

// User Preferences
export const UserPreferencesSchema = z.object({
  budget_min: z.number().int().min(0).optional(),
  budget_max: z.number().int().min(0).optional(),
  move_in_date: z.string().date().optional(),
  food_preference: FoodPreferenceSchema.optional(),
  smoking_preference: SmokingPreferenceSchema.optional(),
  pets_allowed: z.boolean().optional(),
  cleanliness_level: z.number().int().min(1).max(5).optional(),
  noise_tolerance: z.number().int().min(1).max(5).optional(),
  guest_policy: z.enum(['rarely', 'sometimes', 'often']).optional(),
  daily_routine: z.enum(['early', 'night', 'shifts', 'flexible']).optional(),
  workplace: z.string().trim().min(1).max(100).refine((v) => !/[\u0000-\u001F<>]/.test(v), 'Contains characters that are not allowed').optional(),
  age_range_min: z.number().int().min(18).optional(),
  age_range_max: z.number().int().max(100).optional(),
  gender_preference: GenderPreferenceSchema.optional(),
})

// House Rules
export const HouseRulesSchema = z.object({
  quiet_hours_start: z.string().optional(),
  quiet_hours_end: z.string().optional(),
  visitors_allowed: z.boolean().optional(),
  overnight_guests: z.boolean().optional(),
  chores: z.string().max(300).optional(),
  additional_rules: z.record(z.string(), z.any()).optional(),
})

// Property
// Text fields are free-form (see FreeText); numbers only have the limits the
// database column can hold.
export const PropertySchema = z.object({
  title: FreeText(200).refine(noContactDetails, NO_CONTACTS_MESSAGE),
  description: FreeText(5000).refine(noContactDetails, NO_CONTACTS_MESSAGE),
  monthly_rent: z.number().int().min(1).max(10_000_000),
  security_deposit: z.number().int().min(0).max(100_000_000),
  maintenance_fee: z.number().int().min(0).max(10_000_000).optional(),
  property_type: PropertyTypeSchema,
  address: FreeText(500),
  locality: z.string().trim().max(100).optional(),
  city: CitySchema,
  latitude: z.number().optional(),
  longitude: z.number().optional(),
  bedrooms: z.number().int().min(0).max(50),
  bathrooms: z.number().int().min(0).max(50),
  balcony: z.boolean().default(false),
  parking: z.boolean().default(false),
  furnished: FurnishedStatusSchema,
  size_sqft: z.number().int().positive().optional(),
  available_from: z.string().date(),
  gender_preference: GenderPreferenceSchema,
  smoking_allowed: z.boolean().default(false),
  pets_allowed: z.boolean().default(false),
  food_preference: FoodPreferenceSchema,
  /** Structured description of the place (lib/listing-options.ts). */
  details: ListingDetailsSchema.optional(),
})

/**
 * A partial edit. The yes/no fields are declared again without their defaults: Zod fills a default in even
 * under .partial(), so sending only { status: 'paused' } used to switch parking, balcony, pets and smoking off.
 */
export const PropertyUpdateSchema = PropertySchema.extend({
  balcony: z.boolean(),
  parking: z.boolean(),
  smoking_allowed: z.boolean(),
  pets_allowed: z.boolean(),
}).partial()

// Inquiry
export const InquirySchema = z.object({
  property_id: z.string().uuid(),
  message: z.string().min(10).max(1000),
  contact_phone: z.string().max(20).optional(),
})

// Message
export const MessageSchema = z.object({
  conversation_id: z.string().uuid(),
  content: z.string().min(1).max(2000),
})

// Report
export const ReportSchema = z.object({
  target_type: z.enum(['listing', 'user']),
  target_id: z.string().uuid(),
  reason: ReportReasonSchema,
  description: z.string().max(1000).optional(),
})

// Saved Search
export const SavedSearchSchema = z.object({
  name: z.string().max(100).optional(),
  filters_json: z.record(z.string(), z.any()),
  notify_on_new: z.boolean().default(false),
})

// Favorites
export const FavoriteSchema = z.object({
  property_id: z.string().uuid(),
})

// House Rules for Property
export const PropertyHouseRulesSchema = HouseRulesSchema.extend({
  property_id: z.string().uuid(),
})

export type ProfileFormData = z.infer<typeof ProfileSchema>
export type PropertyFormData = z.infer<typeof PropertySchema>
export type InquiryFormData = z.infer<typeof InquirySchema>
export type MessageFormData = z.infer<typeof MessageSchema>
export type ReportFormData = z.infer<typeof ReportSchema>
export type SavedSearchFormData = z.infer<typeof SavedSearchSchema>
export type UserPreferencesFormData = z.infer<typeof UserPreferencesSchema>
export type HouseRulesFormData = z.infer<typeof HouseRulesSchema>

// ============================================
// AUTH
// ============================================
// Server-side copies of the rules. Configure the same minimums in
// Supabase → Authentication → Policies, because the Auth API can also be
// called directly with the public anon key.

/** Trimmed, lower-cased, RFC length limit; "A@B.com " and "a@b.com" are one account. */
export const EmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254, 'Email is too long')
  .email('Enter a valid email address')

/**
 * New passwords: 8–72 characters (bcrypt ignores bytes after 72, so longer
 * passwords would silently be truncated), with at least one letter and one number.
 */
export const NewPasswordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(72, 'Password must be at most 72 characters')
  .refine((p) => /[A-Za-z]/.test(p) && /\d/.test(p), 'Password must contain a letter and a number')

/** Sign-in accepts any stored password; it only caps size. */
const ExistingPasswordSchema = z.string().min(1, 'Enter your password').max(72, 'Incorrect email or password')

/** Display names: no control characters or angle brackets. */
export const PersonNameSchema = z
  .string()
  .trim()
  .min(1, 'Full name is required')
  .max(100, 'Name is too long')
  .refine((n) => !/[\u0000-\u001F\u007F<>]/.test(n), 'Name contains characters that are not allowed')

/** Cloudflare Turnstile token, when CAPTCHA is enabled (Supabase verifies it). */
const CaptchaToken = z.string().max(4096).optional()

export const SignUpSchema = z
  .object({
    email: EmailSchema,
    password: NewPasswordSchema,
    full_name: PersonNameSchema,
    city: CitySchema.optional(),
    locality: z.string().trim().max(100).optional(),
    captchaToken: CaptchaToken,
  })
  .refine((d) => !d.password.toLowerCase().includes(d.email.split('@')[0]) || d.email.split('@')[0].length < 4, {
    message: 'Password must not contain your email name',
    path: ['password'],
  })

export const SignInSchema = z.object({
  email: EmailSchema,
  password: ExistingPasswordSchema,
  captchaToken: CaptchaToken,
})

export const ResetPasswordSchema = z.object({
  email: EmailSchema,
  captchaToken: CaptchaToken,
})

export const UpdatePasswordSchema = z
  .object({
    password: NewPasswordSchema,
    confirmPassword: z.string(),
    /** Required unless the session came from a password-reset link. */
    currentPassword: ExistingPasswordSchema.optional(),
    /** Checking the current password is a sign-in, so it needs one when CAPTCHA is on. */
    captchaToken: CaptchaToken,
  })
  .refine((d) => d.password === d.confirmPassword, {
    message: "Passwords don't match",
    path: ['confirmPassword'],
  })
  .refine((d) => d.password !== d.currentPassword, {
    message: 'New password must be different from the current one',
    path: ['password'],
  })
