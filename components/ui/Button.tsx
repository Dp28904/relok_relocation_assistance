import React from 'react';
import Link from 'next/link';
import { Loader2 } from 'lucide-react';

type Variant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger';
type Size = 'sm' | 'md' | 'lg';

const VARIANTS: Record<Variant, string> = {
  primary: 'bg-brand text-white hover:bg-brand-hover disabled:bg-brand/40',
  secondary: 'bg-white text-ink border border-line hover:bg-canvas hover:border-line-strong disabled:text-faint',
  // Kept for existing screens; same look as secondary.
  outline: 'bg-white text-ink border border-line hover:bg-canvas hover:border-line-strong disabled:text-faint',
  ghost: 'text-body hover:bg-canvas hover:text-ink disabled:text-faint',
  danger: 'bg-white text-danger border border-red-200 hover:bg-danger-soft disabled:text-faint',
};

const SIZES: Record<Size, string> = {
  sm: 'h-8 px-3 text-[13px] gap-1.5',
  md: 'h-10 px-4 text-sm gap-2',
  lg: 'h-11 px-5 text-sm gap-2',
};

export function buttonClasses({
  variant = 'primary',
  size = 'md',
  fullWidth = true,
  className = '',
}: { variant?: Variant; size?: Size; fullWidth?: boolean; className?: string } = {}) {
  return [
    'inline-flex items-center justify-center rounded-lg font-medium transition-colors select-none',
    'disabled:cursor-not-allowed cursor-pointer whitespace-nowrap',
    VARIANTS[variant],
    SIZES[size],
    fullWidth ? 'w-full' : '',
    className,
  ].join(' ');
}

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  /** Stretch to the container width (default true, for forms). */
  fullWidth?: boolean;
  isLoading?: boolean;
  /** Icon shown before the label. */
  icon?: React.ReactNode;
  /** Icon shown after the label. */
  iconRight?: React.ReactNode;
}

export function Button({
  children,
  variant = 'primary',
  size = 'md',
  fullWidth = true,
  isLoading = false,
  icon,
  iconRight,
  className = '',
  disabled,
  type = 'button',
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || isLoading}
      aria-busy={isLoading || undefined}
      className={buttonClasses({ variant, size, fullWidth, className })}
      {...props}
    >
      {isLoading ? <Loader2 className="size-4 animate-spin" aria-hidden /> : icon}
      {children}
      {!isLoading && iconRight}
    </button>
  );
}

/** A link styled as a button (for navigation, not actions). */
export function ButtonLink({
  href,
  children,
  variant = 'primary',
  size = 'md',
  fullWidth = false,
  icon,
  iconRight,
  className = '',
  prefetch,
}: {
  href: string;
  children: React.ReactNode;
  variant?: Variant;
  size?: Size;
  fullWidth?: boolean;
  icon?: React.ReactNode;
  iconRight?: React.ReactNode;
  className?: string;
  /**
   * false for links to listing or profile pages shown in lists: prefetching one renders that page on the
   * server (its title needs a database read), so a list of them would cost several queries per view.
   */
  prefetch?: boolean;
}) {
  return (
    <Link href={href} prefetch={prefetch} className={buttonClasses({ variant, size, fullWidth, className })}>
      {icon}
      {children}
      {iconRight}
    </Link>
  );
}
