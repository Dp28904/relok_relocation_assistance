"use client";

import React, { useRef, useState } from 'react';
import { AlertCircle, Loader2, Plus, Star, X } from 'lucide-react';
import { PHOTO_SECTIONS, type PhotoDraft } from '../lib/form';
import { inputClasses } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';

/**
 * Photos, grouped by the area they show. Add as many as you like to each
 * section, and add your own sections ("Terrace", "Society gate", anything).
 * The first photo overall is the cover.
 */
export function PhotoStep({
  photos,
  onAdd,
  onRemove,
  onCover,
  locked,
}: {
  photos: PhotoDraft[];
  onAdd: (files: File[], category: string) => number;
  onRemove: (id: string) => void;
  onCover: (id: string) => void;
  /** True while publishing: photos can't be changed. */
  locked: boolean;
}) {
  const [custom, setCustom] = useState<string[]>([]);
  const [newName, setNewName] = useState('');
  const [skipped, setSkipped] = useState(0);

  // Suggested sections, then any custom ones (typed here, or already used by a photo).
  const used = photos.map((p) => p.category).filter((c) => !PHOTO_SECTIONS.includes(c));
  const sections = [...PHOTO_SECTIONS, ...Array.from(new Set([...custom, ...used]))];

  const addSection = () => {
    const name = newName.trim().slice(0, 60);
    if (name && !sections.includes(name)) setCustom((c) => [...c, name]);
    setNewName('');
  };

  const handleFiles = (files: FileList | File[] | null, category: string) => {
    if (!files) return;
    setSkipped(onAdd(Array.from(files), category));
  };

  const coverId = photos[0]?.id;
  const sectionCount = new Set(photos.map((p) => p.category)).size;

  return (
    <div className="space-y-6">
      <p className="text-sm text-muted">
        {photos.length === 0
          ? 'Add photos to each area. There is no limit on how many.'
          : `${photos.length} photo${photos.length === 1 ? '' : 's'} in ${sectionCount} area${sectionCount === 1 ? '' : 's'}. Add as many as you like.`}
      </p>

      {skipped > 0 && (
        <p role="alert" className="rounded-lg border border-amber-200 bg-warn-soft px-3 py-2 text-sm text-warn">
          {skipped} file{skipped > 1 ? 's were' : ' was'} skipped because {skipped > 1 ? 'they are' : 'it is'} not a photo.
        </p>
      )}

      {sections.map((section) => (
        <Section
          key={section}
          name={section}
          photos={photos.filter((p) => p.category === section)}
          coverId={coverId}
          locked={locked}
          onFiles={(files) => handleFiles(files, section)}
          onRemove={onRemove}
          onCover={onCover}
        />
      ))}

      <div className="flex flex-col gap-2 rounded-xl border border-dashed border-line p-4 sm:flex-row sm:items-center">
        <input
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              addSection();
            }
          }}
          placeholder="Add another area, e.g. Terrace, Parking, Society gate"
          aria-label="New photo area name"
          className={inputClasses}
        />
        <Button variant="secondary" fullWidth={false} onClick={addSection} disabled={!newName.trim()} icon={<Plus className="size-4" aria-hidden />}>
          Add area
        </Button>
      </div>
    </div>
  );
}

function Section({
  name,
  photos,
  coverId,
  locked,
  onFiles,
  onRemove,
  onCover,
}: {
  name: string;
  photos: PhotoDraft[];
  coverId?: string;
  locked: boolean;
  onFiles: (files: FileList | File[] | null) => void;
  onRemove: (id: string) => void;
  onCover: (id: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);

  return (
    <section aria-label={name}>
      <div className="mb-2 flex items-baseline justify-between">
        <h3 className="text-sm font-semibold text-ink">{name}</h3>
        {photos.length > 0 && <span className="text-xs text-muted">{photos.length}</span>}
      </div>

      <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-5">
        {photos.map((p) => (
          <Thumb key={p.id} photo={p} isCover={p.id === coverId} locked={locked} onRemove={onRemove} onCover={onCover} />
        ))}

        <button
          type="button"
          disabled={locked}
          onClick={() => input.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setOver(false);
            onFiles(e.dataTransfer.files);
          }}
          className={`flex aspect-square flex-col items-center justify-center gap-1 rounded-lg border border-dashed text-xs cursor-pointer disabled:cursor-not-allowed ${
            over ? 'border-brand bg-brand-soft text-brand-ink' : 'border-line-strong text-muted hover:border-brand hover:text-brand-ink'
          }`}
        >
          <Plus className="size-5" aria-hidden />
          Add photos
        </button>
        <input
          ref={input}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(e) => {
            onFiles(e.target.files);
            e.target.value = ''; // lets the same file be picked again
          }}
        />
      </div>
    </section>
  );
}

function Thumb({
  photo,
  isCover,
  locked,
  onRemove,
  onCover,
}: {
  photo: PhotoDraft;
  isCover: boolean;
  locked: boolean;
  onRemove: (id: string) => void;
  onCover: (id: string) => void;
}) {
  return (
    <div className="group relative aspect-square overflow-hidden rounded-lg border border-line bg-canvas">
      {photo.preview ? (
        <img src={photo.preview} alt={`${photo.category} photo`} className="size-full object-cover" />
      ) : (
        <div className="flex size-full items-center justify-center">
          <Loader2 className="size-4 animate-spin text-faint" aria-hidden />
        </div>
      )}

      {isCover && (
        <span className="absolute left-1.5 top-1.5 flex items-center gap-1 rounded bg-ink/80 px-1.5 py-0.5 text-[11px] font-medium text-white">
          <Star className="size-3 fill-current" aria-hidden /> Cover
        </span>
      )}

      {photo.status === 'uploading' && (
        <div className="absolute inset-0 flex items-center justify-center bg-white/70">
          <Loader2 className="size-5 animate-spin text-brand" aria-hidden />
        </div>
      )}
      {photo.status === 'done' && (
        <span className="absolute bottom-1.5 right-1.5 rounded bg-brand px-1.5 py-0.5 text-[11px] font-medium text-white">Uploaded</span>
      )}
      {photo.status === 'failed' && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-white/90 p-1 text-center" title={photo.error}>
          <AlertCircle className="size-4 text-danger" aria-hidden />
          <span className="text-[11px] leading-tight text-danger">Not uploaded</span>
        </div>
      )}

      {!locked && photo.status !== 'done' && (
        <div className="absolute inset-x-0 bottom-0 flex justify-between gap-1 bg-gradient-to-t from-black/60 to-transparent p-1.5 opacity-100 sm:opacity-0 sm:transition-opacity sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
          {!isCover ? (
            <button
              type="button"
              onClick={() => onCover(photo.id)}
              className="rounded bg-white/95 px-1.5 py-0.5 text-[11px] font-medium text-ink cursor-pointer"
            >
              Make cover
            </button>
          ) : (
            <span />
          )}
          <button
            type="button"
            onClick={() => onRemove(photo.id)}
            aria-label="Remove photo"
            className="flex size-5 items-center justify-center rounded bg-white/95 text-ink cursor-pointer"
          >
            <X className="size-3.5" aria-hidden />
          </button>
        </div>
      )}
    </div>
  );
}
