import React from 'react';

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  helperText?: string;
  icon?: React.ReactNode;
  /** Element on the right inside the field (e.g. a Show/Hide button). */
  trailing?: React.ReactNode;
}

const fieldBase =
  'h-10 rounded-lg border border-line bg-white px-3 text-sm text-ink placeholder:text-faint ' +
  'transition-colors hover:border-line-strong focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/15 ' +
  'disabled:bg-canvas disabled:text-faint';

/** Text inputs: full width of their container. */
export const inputClasses = `w-full ${fieldBase}`;

/** Dropdown filters: sized to their content. */
export const selectClasses = `${fieldBase} pr-8 cursor-pointer`;

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ label, error, helperText, icon, trailing, className = '', id, ...props }, ref) => {
    const generatedId = React.useId();
    const inputId = id || generatedId;
    const describedBy = error ? `${inputId}-error` : helperText ? `${inputId}-help` : undefined;

    return (
      <div className="flex w-full flex-col gap-1.5">
        {label && (
          <label htmlFor={inputId} className="text-sm font-medium text-ink">
            {label}
          </label>
        )}
        <div className="relative">
          {icon && (
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-faint">{icon}</span>
          )}
          <input
            id={inputId}
            ref={ref}
            aria-invalid={!!error || undefined}
            aria-describedby={describedBy}
            className={`${inputClasses} ${icon ? 'pl-9' : ''} ${trailing ? 'pr-16' : ''} ${
              error ? 'border-danger focus:border-danger focus:ring-danger/15' : ''
            } ${className}`}
            {...props}
          />
          {trailing && <span className="absolute right-2 top-1/2 -translate-y-1/2">{trailing}</span>}
        </div>
        {error ? (
          <p id={`${inputId}-error`} className="text-xs text-danger">
            {error}
          </p>
        ) : helperText ? (
          <p id={`${inputId}-help`} className="text-xs text-muted">
            {helperText}
          </p>
        ) : null}
      </div>
    );
  }
);
Input.displayName = 'Input';

/** Inline error/notice box for forms. */
export function FormAlert({ children, tone = 'error' }: { children: React.ReactNode; tone?: 'error' | 'success' | 'info' }) {
  const styles = {
    error: 'border-red-200 bg-danger-soft text-danger',
    success: 'border-brand/20 bg-brand-soft text-brand-ink',
    info: 'border-line bg-canvas text-body',
  }[tone];
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} className={`rounded-lg border px-3 py-2.5 text-sm ${styles}`}>
      {children}
    </div>
  );
}
