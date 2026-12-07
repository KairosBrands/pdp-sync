// Talking to the Studio's API (/api, server/index.ts). Errors come back as { error } with a sentence a person can act on.
import { useCallback, useEffect, useState } from 'react';
import type { RunInfo } from '../shared/types.ts';

export class ApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function api<T>(path: string, init: { body?: object; signal?: AbortSignal } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method: init.body ? 'POST' : 'GET',
      headers: init.body ? { 'Content-Type': 'application/json' } : {},
      body: init.body ? JSON.stringify(init.body) : null,
      signal: init.signal ?? null,
      credentials: 'same-origin',
    });
  } catch (e) {
    if (init.signal?.aborted) throw e;
    throw new ApiError(0, 'Lost the connection, or your sign-in expired. Reload the page.');
  }
  const data: unknown = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, data && typeof data === 'object' && 'error' in data && typeof data.error === 'string' ? data.error : `The Studio answered ${res.status}. Reload the page.`);
  return data as T;
}

/** GET `path` (null = nothing to load). While pollMs > 0 it asks again pollMs after each answer; it also asks again whenever the tab is shown again. */
export function useLoad<T>(path: string | null, pollMs = 0): { data: T | null; error: string | null; reload: () => void } {
  const [state, setState] = useState<{ path: string | null; data: T | null; error: string | null }>({ path: null, data: null, error: null });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!path) return;
    const ac = new AbortController();
    api<T>(path, { signal: ac.signal }).then(
      (data) => setState({ path, data, error: null }),
      (e: unknown) => {
        if (!ac.signal.aborted) setState((s) => ({ path, data: s.path === path ? s.data : null, error: e instanceof Error ? e.message : String(e) }));
      },
    );
    return () => ac.abort();
  }, [path, tick]);
  // Back on the tab (after approving in GitHub, say): ask again, so the page does not show a stale state.
  useEffect(() => {
    if (!path) return;
    const back = (): void => {
      if (document.visibilityState === 'visible') setTick((n) => n + 1);
    };
    document.addEventListener('visibilitychange', back);
    return () => document.removeEventListener('visibilitychange', back);
  }, [path]);
  useEffect(() => {
    if (!pollMs || !path || state.path !== path) return;
    const t = setTimeout(() => setTick((n) => n + 1), pollMs);
    return () => clearTimeout(t);
  }, [state, pollMs, path]);
  const reload = useCallback(() => setTick((n) => n + 1), []);
  return state.path === path ? { data: state.data, error: state.error, reload } : { data: null, error: null, reload };
}

/** A run that has not ended (waiting = a reviewer has not approved it yet). */
export const running = (r: RunInfo | null): boolean => !!r && (r.state === 'queued' || r.state === 'running' || r.state === 'waiting');

const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
/** "3 hours ago", "yesterday"; empty for no date. */
export function ago(iso: string | null): string {
  if (!iso) return '';
  const s = (Date.parse(iso) - Date.now()) / 1000;
  if (Number.isNaN(s)) return '';
  for (const [unit, n] of [['day', 86400], ['hour', 3600], ['minute', 60]] as const) if (Math.abs(s) >= n) return rtf.format(Math.round(s / n), unit);
  return 'just now';
}
