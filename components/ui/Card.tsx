import React from 'react';

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  children: React.ReactNode;
  /** Inner spacing. 'none' for media cards that handle their own. */
  padding?: 'none' | 'sm' | 'md';
}

const PADDING = { none: '', sm: 'p-4', md: 'p-5 sm:p-6' };

export function Card({ children, className = '', padding = 'md', ...props }: CardProps) {
  return (
    <div className={`bg-white rounded-xl border border-line ${PADDING[padding]} ${className}`} {...props}>
      {children}
    </div>
  );
}

/** Section heading inside a card or page. */
export function SectionTitle({ title, description, action }: { title: string; description?: string; action?: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4">
      <div className="min-w-0">
        <h2 className="text-base font-semibold text-ink">{title}</h2>
        {description && <p className="mt-0.5 text-sm text-muted">{description}</p>}
      </div>
      {action}
    </div>
  );
}
