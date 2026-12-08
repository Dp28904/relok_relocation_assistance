// lib/validators/common.ts
// Small reusable Zod pieces shared by every action's input schema.
import { z } from 'zod'
import { CITIES } from '@/lib/cities'
import { todayInIndia } from '@/lib/utils/dates'
import { hasContactDetails } from '@/lib/contact-filter'

export const Id = z.string().uuid('Invalid id')

export const City = z.enum(CITIES as [string, ...string[]], { message: 'Relok is live in Gandhinagar and Ahmedabad only' })

/** Limit/offset paging. Clamped so one request can't ask for the whole table. */
export const Paging = z.object({
  limit: z.number().int().min(1).max(50).default(20),
  offset: z.number().int().min(0).max(10_000).default(0),
})

export { todayInIndia }

/** A YYYY-MM-DD date that is today or later. */
export const FutureDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use the format YYYY-MM-DD')
  .refine((d) => d >= todayInIndia(), 'Date cannot be in the past')

/**
 * Free text written by a person: ANY characters are allowed (commas, digits,
 * symbols, emoji, any script, any style of writing). Only NUL bytes are
 * removed, because Postgres cannot store them, and surrounding spaces are
 * trimmed. `max` is a generous safety cap, not a style rule.
 */
export const FreeText = (max: number) =>
  z
    .string()
    .transform((s) => s.replace(/\u0000/g, '').trim())
    .pipe(z.string().min(1, 'This can\'t be empty').max(max, `Please keep this under ${max} characters`))

/** Optional text: trims, and treats '' as "not provided". */
export const OptionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v ? v : undefined))

/** Public URL of a file in one of our own Storage buckets (blocks arbitrary external URLs). */
export const StorageUrl = (bucket: 'avatars' | 'property-images') =>
  z
    .string()
    .url()
    .refine(
      (url) => url.startsWith(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/${bucket}/`),
      'Upload the image through Relok'
    )

/** For actions that take no input. */
export const NoInput = z.void()

/** A same-site path such as "/reset-password" (blocks "//evil.com" and full URLs). */
export const SafePath = z
  .string()
  .regex(/^\/(?![\/\\])[A-Za-z0-9\-._~/?=&%]*$/, 'Invalid redirect path')

/**
 * Text everyone can read (listings, profiles) must not carry phone numbers, emails or WhatsApp/Telegram links:
 * people reach each other through Relok chat. The database hides them anyway (migration 048); this refusal tells
 * the writer why before saving, instead of their text changing silently.
 */
export const NO_CONTACTS_MESSAGE = 'Please remove phone numbers, emails and WhatsApp links. People contact you through Relok chat.'
export const noContactDetails = (s: string | undefined) => !s || !hasContactDetails(s)
