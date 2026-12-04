import Link from 'next/link';
import { Wordmark } from '@/components/brand/Wordmark';

export function Logo({
  href = '/home',
  className = '',
  size = 'h-7',
}: {
  href?: string;
  className?: string;
  /** Tailwind height class for the wordmark. */
  size?: string;
}) {
  return (
    <Link href={href} className={`inline-flex items-center ${className}`} aria-label="Relok home">
      <Wordmark className={size} />
    </Link>
  );
}
