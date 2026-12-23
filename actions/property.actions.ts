'use server'

import { z } from 'zod'
import { defineAction } from '@/lib/server/action'
import { PropertiesRepository } from '@/lib/repositories/properties.repository'
import { FavoritesRepository } from '@/lib/repositories/favorites.repository'
import { Id, StorageUrl } from '@/lib/validators/common'
import { PropertySchema, PropertyUpdateSchema } from '@/lib/validators/schemas'
import { STORAGE_BUCKETS } from '@/lib/constants'
import { STAY_INCLUDE_KEYS } from '@/lib/stays'
import { ForbiddenError } from '@/lib/errors'

// Any valid date is fine: "available from 1 Jan" stays correct after that day passes.
const ListingInput = PropertySchema

// ---------------------------------------------------------------------------
// Create / edit / status
// ---------------------------------------------------------------------------

/**
 * Creates a listing and links its amenities in ONE round trip and one
 * transaction (SQL function create_property). Was: insert, then nothing for
 * amenities at all.
 */
export const createProperty = defineAction(
  {
    name: 'createProperty',
    input: ListingInput.extend({
      amenities: z.array(z.string().trim().min(1).max(50)).max(30).default([]),
    }),
  },
  async ({ amenities, ...listing }, { db }) => {
    const id = await new PropertiesRepository(db).create(listing, amenities)
    // With paid listings on, a second owner listing is saved but waits for its payment (set by the
    // database, not by us). The screen needs to know, to show the payment step instead of "live".
    const { data } = await db.from('properties').select('needs_payment').eq('id', id).maybeSingle()
    return { id, needsPayment: data?.needs_payment ?? false }
  }
)

/**
 * Partial edit, including pausing or resuming (`status`). One UPDATE scoped to the owner;
 * deleted listings can't be edited. Replaces the separate setPropertyStatus endpoint,
 * which ran the same UPDATE and made the edit screen send two requests to save.
 */
export const updateProperty = defineAction(
  {
    name: 'updateProperty',
    input: z.object({
      id: Id,
      changes: PropertyUpdateSchema
        .extend({ status: z.enum(['active', 'paused']).optional() })
        .refine((c) => Object.keys(c).length > 0, 'Nothing to update'),
    }),
  },
  async ({ id, changes }, { db, user }) =>
    new PropertiesRepository(db).update(id, user.id, changes)
)

/**
 * The owner's two answers to "is it still available?":
 *   renew  -> live again for another 30 days (also brings back a listing paused automatically or marked rented)
 *   rented -> mark it as rented: paused, kept on record, shown to the owner as "Rented"
 * A listing not confirmed for 30 days is paused by the daily job, after a reminder email.
 * One database call; the SQL function checks that the listing is the caller's and not deleted.
 */
export const setListingLifecycle = defineAction(
  { name: 'setListingLifecycle', input: z.object({ id: Id, action: z.enum(['renew', 'rented']) }) },
  async ({ id, action }, { db }) => {
    const { error } = await db.rpc('set_listing_lifecycle', { p_id: id, p_action: action })
    if (error) throw error
    return { id, action }
  }
)

/** Soft delete. Returns NOT_FOUND (not success) if it isn't yours or is already deleted. */
export const deleteProperty = defineAction(
  { name: 'deleteProperty', input: z.object({ id: Id }) },
  async ({ id }, { db, user }) => {
    await new PropertiesRepository(db).softDelete(id, user.id)
    return null
  }
)

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Photos
// Files are uploaded from the browser straight to Storage (lib/storage/upload.ts).
// These actions only record, reorder and remove them.
// ---------------------------------------------------------------------------

/**
 * Records uploaded photos, each labelled with the area it shows ("Bedroom",
 * "Kitchen", anything the owner types). There is no limit on how many photos
 * a listing can have; callers send them in batches (up to 100 per call) and the
 * database keeps appending in order. 1 round trip per batch.
 */
export const addPropertyImages = defineAction(
  {
    name: 'addPropertyImages',
    input: z
      .object({
        propertyId: Id,
        photos: z
          .array(
            z.object({
              url: StorageUrl('property-images'),
              category: z.string().transform((s) => s.replace(/\u0000/g, '').trim().slice(0, 60)).optional(),
            })
          )
          .min(1)
          .max(100),
      })
      .refine((d) => d.photos.every((p) => p.url.includes(`/property-images/${d.propertyId}/`)), {
        message: 'Photos must be uploaded to this listing',
        path: ['photos'],
      }),
  },
  async ({ propertyId, photos }, { db }) => {
    await new PropertiesRepository(db).addImages(propertyId, photos)
    return null
  }
)

/** New photo order: every photo id of the listing, first = cover photo. 1 round trip. */
export const reorderPropertyImages = defineAction(
  {
    name: 'reorderPropertyImages',
    input: z.object({
      propertyId: Id,
      imageIds: z.array(Id).min(1).max(1000),
    }),
  },
  async ({ propertyId, imageIds }, { db }) => {
    await new PropertiesRepository(db).reorderImages(propertyId, imageIds)
    return null
  }
)

/** Deletes the photo row (RLS: owner only), then the stored file. */
export const deletePropertyImage = defineAction(
  { name: 'deletePropertyImage', input: z.object({ imageId: Id }) },
  async ({ imageId }, { db }) => {
    const { url } = await new PropertiesRepository(db).deleteImage(imageId)

    const marker = `/public/${STORAGE_BUCKETS.PROPERTY_IMAGES}/`
    const path = url.includes(marker) ? url.split(marker)[1] : null
    if (path) {
      // Best effort: the photo is already gone from the listing; an orphaned
      // file is harmless and shouldn't turn this into an error for the user.
      const { error } = await db.storage.from(STORAGE_BUCKETS.PROPERTY_IMAGES).remove([path])
      if (error) console.warn('[action:deletePropertyImage] storage cleanup failed', error.message)
    }
    return null
  }
)

// ---------------------------------------------------------------------------
// Saved rooms: one idempotent endpoint (was add + remove, mirrored). 1 query.
// ---------------------------------------------------------------------------

export const setListingSaved = defineAction(
  { name: 'setListingSaved', input: z.object({ id: Id, saved: z.boolean() }) },
  async ({ id, saved }, { db, user }) => {
    const repo = new FavoritesRepository(db)
    if (saved) await repo.add(user.id, id)
    else await repo.remove(user.id, id)
    return null
  }
)

// ---------------------------------------------------------------------------
// Furnished monthly stays (migration 036). Row Level Security lets only the listing's owner write, and only while
// the 'stays' switch is on.
// ---------------------------------------------------------------------------

const StayTermsInput = z
  .object({
    propertyId: Id,
    furnishedLevel: z.enum(['full', 'semi']),
    monthlyPrice: z.number({ message: 'Enter the monthly price' }).int().min(1000, 'At least ₹1,000 a month').max(1_000_000),
    includes: z.array(z.enum(STAY_INCLUDE_KEYS)).max(STAY_INCLUDE_KEYS.length).default([]),
    wifiMbps: z.number().int().min(1).max(10_000).nullish(),
    powerBackup: z.boolean(),
    housekeeping: z.enum(['none', 'weekly', 'twice_weekly', 'daily']),
    kitchen: z.boolean(),
    minMonths: z.number().int().min(1, 'Stays are at least one month').max(11),
    maxMonths: z.number().int().min(1).max(36).nullish(),
    gstInvoice: z.boolean(),
    foreignGuestsOk: z.boolean(),
  })
  .refine((v) => !v.maxMonths || v.maxMonths >= v.minMonths, { message: 'The longest stay cannot be shorter than the shortest', path: ['maxMonths'] })

export const saveStayTerms = defineAction(
  { name: 'saveStayTerms', input: StayTermsInput },
  async (t, { db }) => {
    const { error } = await db.from('stay_terms').upsert(
      {
        property_id: t.propertyId,
        furnished_level: t.furnishedLevel,
        monthly_price: t.monthlyPrice,
        includes: t.includes,
        wifi_mbps: t.wifiMbps ?? null,
        power_backup: t.powerBackup,
        housekeeping: t.housekeeping,
        kitchen: t.kitchen,
        min_months: t.minMonths,
        max_months: t.maxMonths ?? null,
        gst_invoice: t.gstInvoice,
        foreign_guests_ok: t.foreignGuestsOk,
      },
      { onConflict: 'property_id' }
    )
    if (error) {
      if (error.code === '42501') throw new ForbiddenError('Furnished stays are not open yet, or this is not your listing.')
      throw error
    }
    return { saved: true }
  }
)

export const removeStayTerms = defineAction(
  { name: 'removeStayTerms', input: z.object({ propertyId: Id }) },
  async ({ propertyId }, { db }) => {
    const { error } = await db.from('stay_terms').delete().eq('property_id', propertyId)
    if (error) throw error
    return { removed: true }
  }
)
