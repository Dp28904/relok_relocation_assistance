import React from 'react';

type Tone = 'neutral' | 'brand' | 'warn' | 'danger' | 'info';

const TONES: Record<Tone, string> = {
  neutral: 'bg-canvas text-body border-line',
  brand: 'bg-brand-soft text-brand-ink border-brand/15',
  warn: 'bg-warn-soft text-warn border-amber-200',
  danger: 'bg-danger-soft text-danger border-red-200',
  info: 'bg-sky-50 text-sky-700 border-sky-200',
};

export function Badge({
  children,
  tone = 'neutral',
  icon,
  className = '',
}: {
  children: React.ReactNode;
  tone?: Tone;
  icon?: React.ReactNode;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium whitespace-nowrap ${TONES[tone]} ${className}`}
    >
      {icon}
      {children}
    </span>
  );
}
