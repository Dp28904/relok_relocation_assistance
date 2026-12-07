// lib/storage/upload.ts
// Browser-side image upload straight to Supabase Storage.
//
// Why not through a server action: a server action receives the whole file in
// the Next.js process (memory + double bandwidth) and Next limits action
// bodies, so photos failed. Storage RLS (migration 007) already restricts who
// can write where:
//   avatars/{user_id}/…             only that user
//   property-images/{listing_id}/…  only the listing owner
//
// Flow: uploadImage() here → pass the returned publicUrl to a server action
// (saveProfileBundle for avatars, addPropertyImages for listings), which
// validates that the URL points to our bucket.
'use client'

import { createClient } from '@/lib/supabase/client'

export type Bucket = 'avatars' | 'property-images' | 'handover' | 'documents'

// Must match file_size_limit in migration 007.
const MAX_BYTES: Record<Bucket, number> = {
  avatars: 5 * 1024 * 1024,
  'property-images': 10 * 1024 * 1024,
  handover: 8 * 1024 * 1024, // migration 039, private
  documents: 10 * 1024 * 1024, // migration 045, private
}

// Longest side after resizing. Phone photos are 4000+ px; 1920 is sharp on any
// screen and keeps each upload around half a megabyte.
const MAX_EDGE: Record<Bucket, number> = { avatars: 800, 'property-images': 1920, handover: 1920, documents: 2400 }

const RAW_EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }

/** Re-encodes any image the browser can read (JPEG, PNG, WebP, HEIC on Safari…) as a resized JPEG. */
async function toJpeg(file: File, maxEdge: number): Promise<Blob | null> {
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
    const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height))
    const width = Math.max(1, Math.round(bitmap.width * scale))
    const height = Math.max(1, Math.round(bitmap.height * scale))

    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    ctx.fillStyle = '#fff' // transparent PNGs become white instead of black
    ctx.fillRect(0, 0, width, height)
    ctx.drawImage(bitmap, 0, 0, width, height)
    bitmap.close()

    return await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85))
  } catch {
    return null
  }
}

/**
 * Small preview image for a photo the person just picked. Showing the
 * original (often 5+ MB) for dozens of photos would use a lot of memory.
 * Returns an object URL; revoke it with URL.revokeObjectURL when done.
 */
export async function makePreview(file: File): Promise<string> {
  const small = await toJpeg(file, 480)
  return URL.createObjectURL(small ?? file)
}

/** Quick pre-check for the UI: is this plausibly an image? */
export function looksLikeImage(file: File) {
  return file.type.startsWith('image/') || /\.(jpe?g|png|webp|heic|heif)$/i.test(file.name)
}

/**
 * Uploads one image and returns its public URL.
 * `folder` is the user id (avatars) or listing id (property-images).
 * The image is shrunk first, so file size is rarely a problem. The file name
 * is random and the extension comes from the content, never the user's file
 * name, so a crafted name can't change the storage path.
 */
export async function uploadImage(bucket: Bucket, folder: string, file: File): Promise<string> {
  const { supabase, path } = await uploadToPath(bucket, folder, file)
  return supabase.storage.from(bucket).getPublicUrl(path).data.publicUrl
}

/**
 * Uploads a photo to the PRIVATE handover bucket (migration 039) and returns its storage path,
 * "{agreementId}/{uuid}.jpg". It is only ever shown through short-lived signed URLs.
 */
export async function uploadHandoverPhoto(agreementId: string, file: File): Promise<string> {
  return (await uploadToPath('handover', agreementId, file)).path
}

async function uploadToPath(bucket: Bucket, folder: string, file: File) {
  if (!looksLikeImage(file)) throw new Error('That file is not a photo.')

  let body: Blob | null = await toJpeg(file, MAX_EDGE[bucket])
  let contentType = 'image/jpeg'
  let ext = 'jpg'

  if (!body) {
    // Could not decode in this browser. Upload the original if it is a format
    // the bucket accepts; otherwise explain what to do.
    if (!RAW_EXT[file.type]) {
      throw new Error("This photo format isn't supported by your browser. Please use a JPEG or PNG.")
    }
    body = file
    contentType = file.type
    ext = RAW_EXT[file.type]
  }

  if (body.size > MAX_BYTES[bucket]) {
    throw new Error(`This photo is too large (over ${MAX_BYTES[bucket] / 1024 / 1024} MB even after shrinking).`)
  }

  const path = `${folder}/${crypto.randomUUID()}.${ext}`
  const supabase = createClient()
  const { error } = await supabase.storage
    .from(bucket)
    .upload(path, body, { contentType, cacheControl: '31536000', upsert: false })
  if (error) throw new Error(error.message)
  return { supabase, path }
}

/**
 * Uploads a verification document (migration 045) to the PRIVATE 'documents' bucket and returns its path,
 * "{userId}/{verificationId}/{uuid}.pdf|jpg". PDFs go up as they are; photos are resized like any image.
 * Only staff can ever read these files.
 */
export async function uploadVerificationFile(userId: string, verificationId: string, file: File): Promise<string> {
  const folder = `${userId}/${verificationId}`
  if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
    if (file.size > MAX_BYTES.documents) throw new Error('This PDF is over 10 MB.')
    const path = `${folder}/${crypto.randomUUID()}.pdf`
    const { error } = await createClient().storage.from('documents').upload(path, file, { contentType: 'application/pdf', upsert: false })
    if (error) throw new Error(error.message)
    return path
  }
  return (await uploadToPath('documents', folder, file)).path
}
