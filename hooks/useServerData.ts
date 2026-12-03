"use client";

import { useCallback, useEffect, useRef, useState, type DependencyList } from 'react';
import type { ActionResult } from '@/types';

const NETWORK_ERROR = 'Could not reach the server. Check your connection and try again.';

/**
 * Loads data from a server action and tracks loading/error state.
 *
 * - Re-runs when `deps` change (e.g. selected city).
 * - Ignores a slow response that arrives after a newer request started, so a
 *   fast city switch can't show the previous city's results.
 * - Keeps the previous data visible while reloading (no flash of empty state).
 *
 *   const { data, error, isLoading, reload } =
 *     useServerData(() => getMarketplaceData(city), [city]);
 *
 * `initial` is the same action's result fetched by the server page. When it succeeded, the first render
 * already has the data and the first fetch is skipped: no second round trip after the page loads. Later
 * changes of `deps` and reload() fetch as usual.
 */
export function useServerData<T>(load: () => Promise<ActionResult<T>>, deps: DependencyList, initial?: ActionResult<T> | null) {
  const seeded = initial?.success ? initial.data : null;
  const [data, setData] = useState<T | null>(seeded);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(seeded === null);
  const [version, setVersion] = useState(0);
  const latest = useRef(0);
  const skipFirst = useRef(seeded !== null);

  useEffect(() => {
    if (skipFirst.current) {
      skipFirst.current = false;
      return;
    }
    const request = ++latest.current;
    setIsLoading(true);
    setError(null);

    load()
      .then((res) => {
        if (request !== latest.current) return;
        if (res.success) setData(res.data);
        else setError(res.error);
      })
      .catch(() => {
        if (request === latest.current) setError(NETWORK_ERROR);
      })
      .finally(() => {
        if (request === latest.current) setIsLoading(false);
      });
    // `load` is recreated every render; `deps` decides when to refetch.
  }, [...deps, version]);

  const reload = useCallback(() => setVersion((v) => v + 1), []);

  return { data, setData, error, isLoading, reload };
}

/**
 * Wraps a mutating server action with pending/error state and blocks
 * double submits while one call is in flight.
 *
 *   const report = useAction(reportContent);
 *   const res = await report.run({ targetType: 'user', targetId, reason });
 */
export function useAction<I extends unknown[], T>(action: (...input: I) => Promise<ActionResult<T>>) {
  const [isPending, setIsPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);

  const run = useCallback(
    async (...input: I): Promise<ActionResult<T>> => {
      if (inFlight.current) return { success: false, error: 'Please wait…' };
      inFlight.current = true;
      setIsPending(true);
      setError(null);
      try {
        const res = await action(...input);
        if (!res.success) setError(res.error);
        return res;
      } catch {
        setError(NETWORK_ERROR);
        return { success: false, error: NETWORK_ERROR };
      } finally {
        inFlight.current = false;
        setIsPending(false);
      }
    },
    [action]
  );

  return { run, isPending, error, clearError: () => setError(null) };
}
