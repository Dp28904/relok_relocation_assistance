import React from 'react';

export interface PageContainerProps {
  children: React.ReactNode;
  className?: string;
  /** Narrower column for forms and detail pages. */
  width?: 'default' | 'narrow';
}

export function PageContainer({ children, className = '', width = 'default' }: PageContainerProps) {
  return (
    <div
      className={`mx-auto flex w-full flex-col gap-6 px-4 py-6 sm:px-6 lg:px-8 lg:py-8 ${
        width === 'narrow' ? 'max-w-3xl' : 'max-w-6xl'
      } ${className}`}
    >
      {children}
    </div>
  );
}

/** Page title + one-sentence explanation + optional action, used at the top of every screen. */
export function PageHeader({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-ink">{title}</h1>
        {description && <p className="mt-1 max-w-2xl text-sm text-muted">{description}</p>}
      </div>
      {action}
    </div>
  );
}
