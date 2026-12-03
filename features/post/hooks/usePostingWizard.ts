"use client";

import { useCallback, useEffect, useRef, useState } from 'react';
import { addPropertyImages, createProperty } from '@/actions/property.actions';
import { looksLikeImage, makePreview, uploadImage } from '@/lib/storage/upload';
import { EMPTY_FORM, buildPayload, problems, type PhotoDraft, type PostingForm } from '../lib/form';

export type Step = 1 | 2 | 3 | 4 | 5 | 6 | 'review' | 'published';

const UPLOAD_PARALLEL = 4; // photos uploading at the same time
const RECORD_BATCH = 40; // photos recorded per server call (no limit overall)

export function usePostingWizard(initial: Partial<PostingForm> = {}) {
  const [step, setStep] = useState<Step>(1);
  const [form, setForm] = useState<PostingForm>({ ...EMPTY_FORM, ...initial });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [listingId, setListingId] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);

  // Latest photos for the async publish loop (state is stale inside closures).
  const photosRef = useRef<PhotoDraft[]>([]);
  photosRef.current = form.photos;
  const previews = useRef(new Set<string>());

  useEffect(() => {
    const urls = previews.current;
    return () => urls.forEach((u) => URL.revokeObjectURL(u));
  }, []);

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
    setBusy(true);
    setError('');
    try {
      let id = listingId;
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
        setListingId(id);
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
      setStep('published');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
      setProgress(null);
    }
  }, [form, listingId, patchPhoto]);

  const finishWithoutFailed = useCallback(() => {
    setError('');
    setStep('published');
  }, []);

  const reset = useCallback(() => {
    previews.current.forEach((u) => URL.revokeObjectURL(u));
    previews.current.clear();
    setForm({ ...EMPTY_FORM, ...initial });
    setStep(1);
    setError('');
    setListingId(null);
    setProgress(null);
  }, []);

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
  };
}
