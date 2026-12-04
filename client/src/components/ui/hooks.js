import { useCallback, useEffect, useRef, useState } from 'react';
import { useBlocker } from 'react-router-dom';

/** Calls handler on mousedown outside `ref` while `active`. */
export function useOutsideClick(ref, handler, active = true) {
  useEffect(() => {
    if (!active) return undefined;
    const onDown = (e) => ref.current && !ref.current.contains(e.target) && handler(e);
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [ref, handler, active]);
}

/** Calls handler when Escape is pressed while `active`. */
export function useEscape(handler, active = true) {
  useEffect(() => {
    if (!active) return undefined;
    const onKey = (e) => e.key === 'Escape' && handler(e);
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [handler, active]);
}

/** Open/close state + ref that closes on outside click and Escape. Returns [open, setOpen, ref]. */
export function useDisclosure(initial = false) {
  const [open, setOpen] = useState(initial);
  const ref = useRef(null);
  const close = useCallback(() => setOpen(false), []);
  useOutsideClick(ref, close, open);
  useEscape(close, open);
  return [open, setOpen, ref];
}

/** Animates a number from 0 to `value` (ease-out) — for dashboard counters. */
export function useCountUp(value, duration = 900) {
  const target = Number(value) || 0;
  const [shown, setShown] = useState(0);
  useEffect(() => {
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduce || target === 0) {
      const id = requestAnimationFrame(() => setShown(target));
      return () => cancelAnimationFrame(id);
    }
    let raf;
    const start = performance.now();
    const tick = (now) => {
      const t = Math.min(1, (now - start) / duration);
      setShown(target * (1 - (1 - t) ** 3));
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, duration]);
  return shown;
}

/**
 * Warns before leaving a form with unsaved changes: browser tab close/reload (beforeunload)
 * and in-app navigation (react-router blocker). Returns the blocker so a ConfirmDialog can ask.
 */
export function useUnsavedChanges(dirty) {
  useEffect(() => {
    if (!dirty) return undefined;
    const onBeforeUnload = (e) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [dirty]);

  return useBlocker(({ currentLocation, nextLocation }) => dirty && currentLocation.pathname !== nextLocation.pathname);
}

/**
 * State + loading for a server-side <DataTable> (backend: server/src/utils/tableQuery.js).
 *   const table = useServerTable((params) => api.get('/account/notifications', { params }).then((r) => r.data),
 *                                { sort: 'createdAt', dir: 'desc' });
 *   <DataTable {...table.tableProps} columns={…} />
 * `fetcher` should be stable (useCallback or module-level). table.data is the last full response (extra fields).
 */
export function useServerTable(fetcher, initial = {}) {
  const [query, setQuery] = useState({ page: 1, perPage: 25, q: '', sort: undefined, dir: undefined, ...initial });
  const [version, setVersion] = useState(0);
  const [result, setResult] = useState({ key: null, data: null, error: null });
  const key = JSON.stringify([query, version]);

  useEffect(() => {
    let alive = true;
    const params = { ...query };
    Object.keys(params).forEach((k) => (params[k] === undefined || params[k] === '') && delete params[k]);
    fetcher(params).then(
      (data) => alive && setResult({ key, data, error: null }),
      (error) => alive && setResult((r) => ({ key, data: r.data, error }))
    );
    return () => {
      alive = false;
    };
  }, [fetcher, key]); // eslint-disable-line react-hooks/exhaustive-deps -- key encodes query + version

  const data = result.data;
  // if the current page emptied (e.g. after deleting its last rows), step back a page
  useEffect(() => {
    if (data && query.page > 1 && data.rows?.length === 0 && data.total > 0) {
      const t = setTimeout(() => setQuery((q) => ({ ...q, page: Math.max(1, data.pages || 1) })), 0);
      return () => clearTimeout(t);
    }
    return undefined;
  }, [data, query.page]);

  const update = useCallback((patch) => setQuery((q) => ({ ...q, page: 1, ...patch })), []);
  const reload = useCallback(() => setVersion((v) => v + 1), []);

  return {
    data,
    error: result.error,
    loading: result.key !== key,
    reload,
    query,
    tableProps: {
      rows: data?.rows || [],
      total: data?.total || 0,
      loading: result.key !== key,
      firstLoad: !data,
      query,
      onQueryChange: update,
    },
  };
}
