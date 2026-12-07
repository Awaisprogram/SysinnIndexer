"use client";

import { useCallback, useEffect, useRef, useState, type DependencyList } from "react";

/** Small data-loading hook: re-runs when `deps` change, ignores stale responses, exposes reload(). */
export function useFetch<T>(load: () => Promise<T>, deps: DependencyList, enabled = true) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(enabled);
  const [error, setError] = useState("");
  const token = useRef(0);
  const loadRef = useRef(load);
  loadRef.current = load;

  const run = useCallback(async () => {
    const mine = ++token.current;
    setLoading(true);
    try {
      const res = await loadRef.current();
      if (mine !== token.current) return;
      setData(res);
      setError("");
    } catch (e) {
      if (mine === token.current) setError(e instanceof Error ? e.message : "Failed to load");
    } finally {
      if (mine === token.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!enabled) {
      setData(null);
      setLoading(false);
      return;
    }
    void run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, ...deps]);

  return { data, loading, error, reload: run };
}
