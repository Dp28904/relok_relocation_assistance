"use client";

import React, { useEffect, useRef, useState, type DependencyList } from 'react';
import { ArrowDown, ArrowUp, Download } from 'lucide-react';
import { exportCsv } from '@/actions/staff.actions';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { FormAlert } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { Skeleton } from '@/components/common/EmptyState';
import { useServerData } from '@/hooks/useServerData';
import type { ActionResult, Page } from '@/types';
import type { MemberKind } from '@/lib/types/admin';

/** Pill-style tabs, each with a live count. `alert` makes the count stand out when there is work to do. */
export function SegTabs<T extends string>({
  value,
  onChange,
  items,
  label,
}: {
  value: T;
  onChange: (id: T) => void;
  items: { id: T; label: string; count?: number | null; alert?: boolean }[];
  label: string;
}) {
  return (
    <div role="tablist" aria-label={label} className="flex w-full gap-1 overflow-x-auto rounded-lg border border-line bg-white p-1 sm:w-fit">
      {items.map((it) => (
        <button
          key={it.id}
          role="tab"
          aria-selected={value === it.id}
          onClick={() => onChange(it.id)}
          className={`flex shrink-0 items-center gap-2 rounded-md px-3 py-1.5 text-sm font-medium cursor-pointer ${
            value === it.id ? 'bg-ink text-white' : 'text-body hover:bg-canvas'
          }`}
        >
          {it.label}
          {it.count != null && (
            <span
              className={`min-w-5 rounded-full px-1.5 text-center text-xs tabular-nums ${
                value === it.id ? 'bg-white/20 text-white' : it.alert && it.count > 0 ? 'bg-danger-soft text-danger' : 'bg-canvas text-muted'
              }`}
            >
              {it.count.toLocaleString('en-IN')}
            </span>
          )}
        </button>
      ))}
    </div>
  );
}

/** One number with a label. Becomes a button when it leads somewhere. */
export function Tile({
  label,
  value,
  hint,
  delta,
  tone = 'default',
  onClick,
}: {
  label: string;
  value: React.ReactNode;
  hint?: string;
  /** Change versus the previous period; green when up, red when down. Pass `invert` semantics via sign. */
  delta?: { now: number; before: number; goodWhen?: 'up' | 'down' };
  tone?: 'default' | 'alert';
  onClick?: () => void;
}) {
  const body = (
    <>
      <span className="block text-sm text-muted">{label}</span>
      <span className={`mt-1 block text-2xl font-semibold tabular-nums ${tone === 'alert' ? 'text-danger' : 'text-ink'}`}>{value}</span>
      {delta && <Delta {...delta} />}
      {hint && <span className="mt-0.5 block text-xs text-faint">{hint}</span>}
    </>
  );
  const cls = 'bg-white p-4 text-left';
  return onClick ? (
    <button type="button" onClick={onClick} className={`${cls} hover:bg-canvas cursor-pointer`}>
      {body}
    </button>
  ) : (
    <div className={cls}>{body}</div>
  );
}

function Delta({ now, before, goodWhen = 'up' }: { now: number; before: number; goodWhen?: 'up' | 'down' }) {
  const diff = now - before;
  if (diff === 0) return <span className="mt-0.5 block text-xs text-faint">same as the week before</span>;
  const good = (diff > 0) === (goodWhen === 'up');
  const Icon = diff > 0 ? ArrowUp : ArrowDown;
  return (
    <span className={`mt-0.5 flex items-center gap-0.5 text-xs ${good ? 'text-brand' : 'text-danger'}`}>
      <Icon className="size-3" aria-hidden /> {Math.abs(diff)} vs the week before
    </span>
  );
}

/** A grid of tiles sharing one border. */
export function TileGrid({ children, cols = 4 }: { children: React.ReactNode; cols?: 3 | 4 | 5 | 6 | 7 }) {
  const map = { 3: 'lg:grid-cols-3', 4: 'lg:grid-cols-4', 5: 'lg:grid-cols-5', 6: 'lg:grid-cols-6', 7: 'lg:grid-cols-7' } as const;
  return (
    <dl className={`grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-line bg-line ${map[cols]}`}>{children}</dl>
  );
}

export function Section({ title, hint, children, action }: { title: string; hint?: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <div className="flex items-end justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-ink">{title}</h2>
          {hint && <p className="text-sm text-muted">{hint}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

export function Panel({ title, children, className = '' }: { title?: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={`rounded-xl border border-line bg-white p-5 ${className}`}>
      {title && <h3 className="mb-3 text-sm font-semibold text-ink">{title}</h3>}
      {children}
    </div>
  );
}

export function KindBadge({ kind, moderator = false }: { kind: MemberKind; moderator?: boolean }) {
  return (
    <span className="inline-flex flex-wrap gap-1">
      {kind === 'owner' ? <Badge tone="brand">Owner</Badge> : kind === 'admin' ? <Badge tone="neutral">Admin</Badge> : <Badge tone="info">Tenant</Badge>}
      {moderator && <Badge tone="warn">Moderator</Badge>}
    </span>
  );
}

/** Downloads members, listings or reports as a spreadsheet file. Admins only (the server checks too). */
export function ExportButton({ kind }: { kind: 'members' | 'listings' | 'reports' | 'payments' }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');

  const download = async () => {
    setBusy(true);
    setNote('');
    const res = await exportCsv({ kind }).catch(() => ({ success: false as const, error: 'Could not reach the server. Check your connection and try again.' }));
    setBusy(false);
    if (!res.success) return setNote(res.error);
    const url = URL.createObjectURL(new Blob([res.data.csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = res.data.filename;
    a.click();
    URL.revokeObjectURL(url);
    setNote(res.data.truncated ? `Downloaded the latest ${res.data.rows.toLocaleString('en-IN')} rows (the most an export holds).` : `Downloaded ${res.data.rows.toLocaleString('en-IN')} rows.`);
  };

  return (
    <span className="inline-flex items-center gap-2">
      <Button variant="secondary" size="sm" fullWidth={false} isLoading={busy} onClick={download} icon={<Download className="size-3.5" aria-hidden />}>
        Export CSV
      </Button>
      {note && <span role="status" className="text-xs text-muted">{note}</span>}
    </span>
  );
}

export const LoadingBlock = ({ rows = 3 }: { rows?: number }) => (
  <div className="space-y-3">
    {Array.from({ length: rows }).map((_, i) => (
      <Skeleton key={i} className="h-20" />
    ))}
  </div>
);

/**
 * Confirmation with an optional written reason. The reason goes to the admin log, so the team can
 * see later why something was done. `onConfirm` returns an error message to show, or null on success.
 */
export function ReasonDialog({
  open,
  title,
  description,
  bullets,
  confirmLabel,
  danger = false,
  noteLabel = 'Reason (kept in the admin log)',
  defaultNote = '',
  onClose,
  onConfirm,
}: {
  open: boolean;
  title: string;
  description?: string;
  bullets?: string[];
  confirmLabel: string;
  danger?: boolean;
  noteLabel?: string;
  defaultNote?: string;
  onClose: () => void;
  onConfirm: (note: string) => Promise<string | null>;
}) {
  const [note, setNote] = useState(defaultNote);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const close = () => {
    if (busy) return;
    setError('');
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={close}
      title={title}
      description={description}
      footer={
        <>
          <Button variant="secondary" fullWidth={false} onClick={close}>
            Cancel
          </Button>
          <Button
            variant={danger ? 'danger' : 'primary'}
            fullWidth={false}
            isLoading={busy}
            onClick={async () => {
              setBusy(true);
              setError('');
              const err = await onConfirm(note.trim());
              setBusy(false);
              if (err) setError(err);
              else onClose();
            }}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      {bullets && (
        <ul className="mb-4 list-disc space-y-1 pl-5 text-sm text-body">
          {bullets.map((b) => (
            <li key={b}>{b}</li>
          ))}
        </ul>
      )}
      <label className="block text-sm font-medium text-ink">
        {noteLabel}
        <textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={300}
          rows={3}
          className="mt-1.5 w-full rounded-lg border border-line bg-white px-3 py-2 text-sm text-ink focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/15"
        />
      </label>
      {error && (
        <div className="mt-3">
          <FormAlert>{error}</FormAlert>
        </div>
      )}
    </Modal>
  );
}

/** The value, but only after it has stopped changing for `ms`. Keeps search from firing on every keystroke. */
export function useDebounced<T>(value: T, ms = 300): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

/**
 * A list that loads its first page whenever `deps` change and appends more on request.
 * `load(offset)` must return a page; the server asks for one extra row to know if there is more.
 */
export function useAdminList<T>(load: (offset: number) => Promise<ActionResult<Page<T>>>, deps: DependencyList) {
  const first = useServerData(() => load(0), deps);
  const [more, setMore] = useState<{ items: T[]; hasMore: boolean | null }>({ items: [], hasMore: null });
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState<string | null>(null);
  const firstPage = useRef(first.data);

  // A fresh first page (new filter, or reload after an action) replaces everything.
  useEffect(() => {
    firstPage.current = first.data;
    setMore({ items: [], hasMore: null });
    setMoreError(null);
  }, [first.data]);

  const items = [...(first.data?.items ?? []), ...more.items];
  const hasMore = more.hasMore ?? first.data?.hasMore ?? false;

  const showMore = async () => {
    const under = first.data;
    setLoadingMore(true);
    setMoreError(null);
    const res = await load(items.length).catch(() => ({ success: false as const, error: 'Could not reach the server. Check your connection and try again.' }));
    setLoadingMore(false);
    // The filter changed or the list reloaded meanwhile: these rows belong to the old list.
    if (firstPage.current !== under) return;
    if (!res.success) setMoreError(res.error);
    else setMore((m) => ({ items: [...m.items, ...res.data.items], hasMore: res.data.hasMore }));
  };

  return { items, hasMore, showMore, loadingMore, isLoading: first.isLoading && !first.data, error: first.error ?? moreError, reload: first.reload };
}

export function ShowMore({ hasMore, loading, onClick }: { hasMore: boolean; loading: boolean; onClick: () => void }) {
  if (!hasMore) return null;
  return (
    <div className="flex justify-center pt-2">
      <Button variant="secondary" fullWidth={false} isLoading={loading} onClick={onClick}>
        Show more
      </Button>
    </div>
  );
}
