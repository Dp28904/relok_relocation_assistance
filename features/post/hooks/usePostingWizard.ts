"use client";

import { useCallback, useEffect, useRef, useState } from 'react';
import { addPropertyImages, createProperty } from '@/actions/property.actions';
import { looksLikeImage, makePreview, uploadImage } from '@/lib/storage/upload';
import { EMPTY_FORM, buildPayload, problems, type PhotoDraft, type PostingForm } from '../lib/form';
import { draftKey, isMeaningful, parseDraft, serializeDraft, type Draft } from '../lib/draft';

export type Step = 1 | 2 | 3 | 4 | 5 | 6 | 'review' | 'published';

const UPLOAD_PARALLEL = 4; // photos uploading at the same time
const RECORD_BATCH = 40; // photos recorded per server call (no limit overall)

/**
 * `draftFor` is the member's id: while they fill the form it is saved in their browser (text only, no
 * photos), and the next visit offers to continue. The draft is removed once the listing is published.
 */
export function usePostingWizard(initial: Partial<PostingForm> = {}, draftFor?: string) {
  const [step, setStep] = useState<Step>(1);
  const [form, setForm] = useState<PostingForm>({ ...EMPTY_FORM, ...initial });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [listingId, setListingId] = useState<string | null>(null);
  /** The listing was saved but is not live yet: it waits for its payment (paid listings). */
  const [needsPayment, setNeedsPayment] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  // Synchronous guards (state is stale inside a second tap's closure): a publish is running, and the listing it created.
  const publishing = useRef(false);
  const createdId = useRef<string | null>(null);

  // Latest photos for the async publish loop (state is stale inside closures).
  const photosRef = useRef<PhotoDraft[]>([]);
  photosRef.current = form.photos;
  const previews = useRef(new Set<string>());

  useEffect(() => {
    const urls = previews.current;
    return () => urls.forEach((u) => URL.revokeObjectURL(u));
  }, []);

  // ---- draft: found on arrival, offered to the person, saved while they type
  const [pendingDraft, setPendingDraft] = useState<Draft | null>(null);
  const key = draftFor ? draftKey(draftFor) : null;

  useEffect(() => {
    if (!key) return;
    try {
      const found = parseDraft(window.localStorage.getItem(key));
      if (found) setPendingDraft(found);
    } catch {
      /* storage blocked (private mode): the form still works, it just is not saved */
    }
  }, [key]);

  const clearDraft = useCallback(() => {
    if (!key) return;
    try {
      window.localStorage.removeItem(key);
    } catch {
      /* ignore */
    }
  }, [key]);

  useEffect(() => {
    // Not while the person is deciding about an old draft, and not once the listing exists.
    if (!key || pendingDraft || listingId || step === 'published' || !isMeaningful(form)) return;
    const t = setTimeout(() => {
      try {
        window.localStorage.setItem(key, serializeDraft(form, step));
      } catch {
        /* storage full or blocked: ignore */
      }
    }, 800);
    return () => clearTimeout(t);
  }, [form, step, key, pendingDraft, listingId]);

  const restoreDraft = useCallback(() => {
    setPendingDraft((d) => {
      if (d) {
        setForm((f) => ({ ...f, ...d.form, photos: f.photos }));
        setStep(d.step);
      }
      return null;
    });
  }, []);

  const discardDraft = useCallback(() => {
    clearDraft();
    setPendingDraft(null);
  }, [clearDraft]);

  const update = useCallback((fields: Partial<PostingForm>) => setForm((f) => ({ ...f, ...fields })), []);

  const patchPhoto = useCallback((id: string, patch: Partial<PhotoDraft>) => {
    setForm((f) => ({ ...f, photos: f.photos.map((p) => (p.id === id ? { ...p, ...patch } : p)) }));
  }, []);

  /** Adds any number of photos to a section. Returns how many files were skipped (not images). */
  const addPhotos = useCallback(
    (files: File[], category: string) => {
      const images = files.filter(looksLikeImage);
      const drafts: PhotoDraft[] = images.map((file) => ({
        id: crypto.randomUUID(),
        file,
        preview: '',
        category,
        status: 'pending',
      }));
      setForm((f) => ({ ...f, photos: [...f.photos, ...drafts] }));

      // Build small previews one by one so picking 50 photos doesn't freeze the page.
      (async () => {
        for (const d of drafts) {
          const preview = await makePreview(d.file);
          previews.current.add(preview);
          patchPhoto(d.id, { preview });
        }
      })();

      return files.length - images.length;
    },
    [patchPhoto]
  );

  const removePhoto = useCallback((id: string) => {
    setForm((f) => {
      const gone = f.photos.find((p) => p.id === id);
      if (gone?.preview) {
        URL.revokeObjectURL(gone.preview);
        previews.current.delete(gone.preview);
      }
      return { ...f, photos: f.photos.filter((p) => p.id !== id) };
    });
  }, []);

  /** The first photo is the cover shown on cards and at the top of the listing. */
  const makeCover = useCallback((id: string) => {
    setForm((f) => {
      const pick = f.photos.find((p) => p.id === id);
      return pick ? { ...f, photos: [pick, ...f.photos.filter((p) => p.id !== id)] } : f;
    });
  }, []);

  /**
   * Publish in three stages, safe to repeat after a failure:
   *   1. create the listing (once)
   *   2. upload photos straight to storage, a few at a time
   *   3. record them on the listing, in the person's order, in batches
   */
  const publish = useCallback(async () => {
    // `busy` only disables the button after React re-renders, so a quick double tap would start two
    // publishes and create two listings. This flag is set in the same tick as the first tap.
    if (publishing.current) return;
    publishing.current = true;
    setBusy(true);
    setError('');
    try {
      let id = listingId ?? createdId.current;
      if (!id) {
        const issues = problems(form);
        if (issues.length) {
          setError(issues[0].message);
          setStep(issues[0].step);
          return;
        }
        const res = await createProperty(buildPayload(form));
        if (!res.success) {
          setError(res.error);
          return;
        }
        id = res.data.id;
        createdId.current = id;
        setListingId(id);
        setNeedsPayment(res.data.needsPayment);
        clearDraft(); // the listing exists now; a retry of the photos must not bring the old draft back
      }

      const all = photosRef.current;
      const urls = new Map<string, string>(all.filter((p) => p.url).map((p) => [p.id, p.url!]));
      const todo = all.filter((p) => !p.url);

      if (todo.length) {
        let finished = all.length - todo.length;
        let next = 0;
        setProgress({ done: finished, total: all.length });

        const worker = async () => {
          while (next < todo.length) {
            const photo = todo[next++];
            patchPhoto(photo.id, { status: 'uploading', error: undefined });
            try {
              const url = await uploadImage('property-images', id!, photo.file);
              urls.set(photo.id, url);
              patchPhoto(photo.id, { status: 'done', url });
            } catch (e) {
              patchPhoto(photo.id, { status: 'failed', error: e instanceof Error ? e.message : 'Upload failed' });
            }
            finished += 1;
            setProgress({ done: finished, total: all.length });
          }
        };
        await Promise.all(Array.from({ length: Math.min(UPLOAD_PARALLEL, todo.length) }, worker));
      }

      const toRecord = all.filter((p) => urls.has(p.id) && !p.registered);
      for (let i = 0; i < toRecord.length; i += RECORD_BATCH) {
        const batch = toRecord.slice(i, i + RECORD_BATCH);
        const res = await addPropertyImages({
          propertyId: id,
          photos: batch.map((p) => ({ url: urls.get(p.id)!, category: p.category })),
        });
        if (!res.success) {
          setError(`Your listing is saved, but some photos could not be added: ${res.error}`);
          return;
        }
        batch.forEach((p) => patchPhoto(p.id, { registered: true }));
      }

      const failed = all.filter((p) => !urls.has(p.id)).length;
      if (failed > 0) {
        setError(
          `Your listing is live. ${failed} photo${failed > 1 ? 's' : ''} could not be uploaded. You can retry them, or finish without them.`
        );
        return;
      }
      clearDraft();
      setStep('published');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong. Please try again.');
    } finally {
      publishing.current = false;
      setBusy(false);
      setProgress(null);
    }
  }, [form, listingId, patchPhoto, clearDraft]);

  const finishWithoutFailed = useCallback(() => {
    setError('');
    setStep('published');
  }, []);

  const reset = useCallback(() => {
    clearDraft();
    previews.current.forEach((u) => URL.revokeObjectURL(u));
    previews.current.clear();
    setForm({ ...EMPTY_FORM, ...initial });
    setStep(1);
    setError('');
    setListingId(null);
    createdId.current = null;
    setNeedsPayment(false);
    setProgress(null);
  }, [clearDraft]);

  return {
    step,
    setStep,
    form,
    update,
    addPhotos,
    removePhoto,
    makeCover,
    publish,
    finishWithoutFailed,
    reset,
    busy,
    error,
    progress,
    listingId,
    needsPayment,
    pendingDraft,
    restoreDraft,
    discardDraft,
  };
}
