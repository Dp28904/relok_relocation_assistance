import { SearchX } from 'lucide-react';
import { ButtonLink } from '@/components/ui/Button';

export const metadata = { title: 'Page not found · Relok' };

export default function NotFound() {
  return (
    <div className="mx-auto flex min-h-[70vh] max-w-md flex-col items-center justify-center px-6 text-center">
      <span className="flex size-12 items-center justify-center rounded-full bg-canvas text-muted">
        <SearchX className="size-6" aria-hidden />
      </span>
      <h1 className="mt-4 text-xl font-semibold text-ink">We couldn&apos;t find that page</h1>
      <p className="mt-1.5 text-sm text-muted">
        The link may be old, or the listing may have been removed or rented out.
      </p>
      <div className="mt-6">
        <ButtonLink href="/home">Browse rooms</ButtonLink>
      </div>
    </div>
  );
}
