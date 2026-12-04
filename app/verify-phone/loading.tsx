import { Loader2 } from 'lucide-react';

export default function Loading() {
  return (
    <div className="flex min-h-[40vh] items-center justify-center" role="status" aria-label="Loading">
      <Loader2 className="size-6 animate-spin text-brand" aria-hidden />
    </div>
  );
}
