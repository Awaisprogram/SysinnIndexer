"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { api, ApiError, type DashboardData } from "@/lib/api";
import { loadUiPrefs, saveUiPrefs } from "@/lib/ui-state";
import type { AppState, SessionUser, Site, StatusKey, UrlRecord } from "@/lib/types";

export interface Filters {
  q: string;
  status: "all" | StatusKey;
  category: string;
  priority: string;
  /** all | none | <sitemap id> */
  sitemapId: string;
  page: number;
}

const EMPTY_FILTERS: Filters = { q: "", status: "all", category: "all", priority: "all", sitemapId: "all", page: 1 };

const EMPTY_SITE: Site = {
  id: "",
  name: "No website",
  domain: "No website yet",
  platform: "",
  counts: { indexed: 0, notIndexed: 0, crawled: 0, discovered: 0, excluded: 0, error: 0, unknown: 0 },
  lastScan: null,
  connected: false,
  property: "",
  indexnowKey: "",
};

/** The Monitor/Audit/Export views work on up to this many URLs loaded client-side. */
export const MAX_LOADED_URLS = 1000;

interface AppContextValue {
  state: AppState;
  /** Current website (an empty placeholder when the account has none). */
  site: Site;
  /** URLs of the current site (first MAX_LOADED_URLS), used by Monitor / Audit / Export. */
  urls: UrlRecord[];
  urlsTotal: number;
  /** Bumped whenever URL data changed so paged views can refetch. */
  urlsVersion: number;
  /** Change UI-only state (theme, current site, last-seen marker, local scan progress). */
  update: (mutator: (draft: AppState) => void) => void;
  refresh: () => Promise<void>;
  refreshUrls: () => Promise<void>;
  filters: Filters;
  setFilters: (patch: Partial<Filters>) => void;
  resetExplorer: (patch?: Partial<Filters>) => void;
  selected: Set<number>;
  setSelected: (ids: number[], on: boolean) => void;
  clearSelected: () => void;
}

const AppContext = createContext<AppContextValue | null>(null);

function buildState(data: DashboardData, prev: AppState | null, user: SessionUser): AppState {
  const prefs = prev ?? { ...loadUiPrefs() };
  const ids = data.sites.map((s) => s.id);
  return {
    user,
    features: data.features ?? { indexingApi: false },
    sites: data.sites,
    sitemaps: data.sitemaps,
    scans: data.scans,
    activity: data.activity,
    trend: data.trend,
    settings: data.settings,
    current: ids.includes(prefs.current) ? prefs.current : (ids[0] ?? ""),
    theme: prefs.theme,
    lastSeen: prefs.lastSeen,
  };
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AppState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filters, setFiltersState] = useState<Filters>(EMPTY_FILTERS);
  const [selected, setSelectedState] = useState<Set<number>>(new Set());
  const [urls, setUrls] = useState<UrlRecord[]>([]);
  const [urlsTotal, setUrlsTotal] = useState(0);
  const [urlsVersion, setUrlsVersion] = useState(0);
  const urlsToken = useRef(0);

  const refresh = useCallback(async () => {
    try {
      const data = await api.dashboard();
      setState((prev) => buildState(data, prev, data.user));
      setError(null);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        window.location.replace("/login");
        return;
      }
      setError(err instanceof Error ? err.message : "Could not load your data");
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Theme + UI preferences
  useEffect(() => {
    if (!state) return;
    document.documentElement.dataset.theme = state.theme;
    saveUiPrefs({ theme: state.theme, current: state.current, lastSeen: state.lastSeen });
  }, [state?.theme, state?.current, state?.lastSeen]); // eslint-disable-line react-hooks/exhaustive-deps

  const update = useCallback((mutator: (draft: AppState) => void) => {
    setState((prev) => {
      if (!prev) return prev;
      const next = structuredClone(prev);
      mutator(next);
      return next;
    });
  }, []);

  const currentId = state?.current ?? "";
  const refreshUrls = useCallback(async () => {
    const token = ++urlsToken.current;
    if (!currentId) {
      setUrls([]);
      setUrlsTotal(0);
      setUrlsVersion((v) => v + 1);
      return;
    }
    try {
      const first = await api.listUrls(currentId, { pageSize: "200", page: "1" });
      let items = first.items;
      const lastPage = Math.min(first.totalPages, Math.ceil(MAX_LOADED_URLS / 200));
      if (lastPage > 1) {
        const rest = await Promise.all(
          Array.from({ length: lastPage - 1 }, (_, i) => api.listUrls(currentId, { pageSize: "200", page: String(i + 2) })),
        );
        items = items.concat(...rest.map((r) => r.items));
      }
      if (token !== urlsToken.current) return; // a newer request superseded this one
      setUrls(items);
      setUrlsTotal(first.total);
      setUrlsVersion((v) => v + 1);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) window.location.replace("/login");
    }
  }, [currentId]);

  useEffect(() => {
    void refreshUrls();
  }, [refreshUrls]);

  const site = useMemo(() => state?.sites.find((s) => s.id === state.current) ?? state?.sites[0] ?? EMPTY_SITE, [state]);

  const clearSelected = useCallback(() => setSelectedState(new Set()), []);
  const setSelected = useCallback((ids: number[], on: boolean) => {
    setSelectedState((prev) => {
      const next = new Set(prev);
      ids.forEach((id) => (on ? next.add(id) : next.delete(id)));
      return next;
    });
  }, []);
  const setFilters = useCallback((patch: Partial<Filters>) => setFiltersState((f) => ({ ...f, ...patch })), []);
  const resetExplorer = useCallback((patch: Partial<Filters> = {}) => {
    setFiltersState({ ...EMPTY_FILTERS, ...patch });
    setSelectedState(new Set());
  }, []);

  const value = useMemo<AppContextValue | null>(
    () =>
      state
        ? {
            state, site, urls, urlsTotal, urlsVersion, update, refresh, refreshUrls,
            filters, setFilters, resetExplorer, selected, setSelected, clearSelected,
          }
        : null,
    [state, site, urls, urlsTotal, urlsVersion, update, refresh, refreshUrls, filters, setFilters, resetExplorer, selected, setSelected, clearSelected],
  );

  if (error && !state) {
    return (
      <div className="empty" role="alert">
        <p>{error}</p>
        <button type="button" className="btn primary" onClick={() => void refresh()}>
          Try again
        </button>
      </div>
    );
  }
  if (!value) return <div className="empty">Loading your workspace…</div>;
  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp must be used within AppProvider");
  return ctx;
}
