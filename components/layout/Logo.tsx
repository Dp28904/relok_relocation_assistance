import Link from 'next/link';
import { House } from 'lucide-react';

export function Logo({ href = '/home', className = '' }: { href?: string; className?: string }) {
  return (
    <Link href={href} className={`inline-flex items-center gap-2 ${className}`} aria-label="Relok home">
      <span className="flex size-8 items-center justify-center rounded-lg bg-brand text-white">
        <House className="size-4" strokeWidth={2.25} aria-hidden />
      </span>
      <span className="text-[17px] font-semibold tracking-tight text-ink">Relok</span>
    </Link>
  );
}
