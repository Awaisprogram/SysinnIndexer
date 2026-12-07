import type {
  Activity, Scan, SessionUser, Settings, Site, Sitemap, TrendPoint, UrlHistoryItem, UrlRecord,
} from "./types";

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api${path}`, {
    ...init,
    credentials: "same-origin",
    headers: { "Content-Type": "application/json", ...(init?.headers as Record<string, string> | undefined) },
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new ApiError(res.status, body.error || `Request failed (${res.status})`);
  }
  return res.json();
}

const json = (method: string, body?: unknown): RequestInit => ({ method, body: body === undefined ? undefined : JSON.stringify(body) });

export interface DashboardData {
  user: SessionUser;
  features: { indexingApi: boolean };
  sites: Site[];
  sitemaps: Sitemap[];
  scans: Scan[];
  activity: Activity[];
  trend: TrendPoint[];
  settings: Settings;
}

export interface UrlPage {
  items: UrlRecord[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface InspectResult {
  url: string;
  ok: boolean;
  error?: string;
  status?: string;
  coverageState?: string;
}

export interface BatchResponse {
  claimed: number;
  processed: number;
  succeeded: number;
  failed: number;
  deferred: number;
  quotaReached: boolean;
  remaining: number;
  due: number;
  scanId: string | null;
  scan: Scan | null;
}

export interface GoogleStatus {
  connected: boolean;
  needsReconnect: boolean;
  canSubmitSitemaps: boolean;
  email: string | null;
  properties: { siteUrl: string; permissionLevel: string }[];
}

export const api = {
  login: (email: string, password: string) => request<{ user: SessionUser }>("/auth/login", json("POST", { email, password })),
  register: (name: string, email: string, password: string) =>
    request<{ user: SessionUser }>("/auth/register", json("POST", { name, email, password })),
  logout: () => request<{ ok: boolean }>("/auth/logout", json("POST")),

  dashboard: () => request<DashboardData>("/dashboard"),
  updateSettings: (data: Record<string, unknown>) => request<{ ok: boolean }>("/dashboard/settings", json("PUT", data)),

  createWebsite: (data: { name: string; domain: string; platform: string }) =>
    request<{ website: { id: string } }>("/websites", json("POST", data)),
  updateWebsite: (id: string, data: { name?: string; platform?: string; gscProperty?: string }) =>
    request<{ website: Site }>(`/websites/${id}`, json("PATCH", data)),
  deleteWebsite: (id: string) => request<{ ok: boolean }>(`/websites/${id}`, json("DELETE")),

  addSitemap: (websiteId: string, url: string, type = "XML") =>
    request<{ sitemap: { id: number } }>("/sitemaps", json("POST", { websiteId, url, type })),
  fetchSitemap: (id: number) =>
    request<{ ok: boolean; totalFound: number; newUrls: number; ignoredForeign: number; duplicatesInSitemap: number; childErrors: number }>(
      `/sitemaps/${id}/fetch`,
      json("POST"),
    ),

  listUrls: (websiteId: string, params: Record<string, string> = {}) =>
    request<UrlPage>(`/urls?${new URLSearchParams({ websiteId, ...params }).toString()}`),
  getUrl: (id: number) => request<{ url: UrlRecord; history: UrlHistoryItem[] }>(`/urls/${id}`),
  bulkImportUrls: (body: BulkImportRequest) => request<BulkImportReport>("/urls/bulk", json("POST", body)),
  bulkDeleteUrls: (websiteId: string, urlIds: number[]) =>
    request<{ deleted: number }>("/urls/bulk", json("DELETE", { websiteId, urlIds })),

  enqueueUrls: (websiteId: string, urlIds: number[], action: "gsc_inspect" | "indexnow_submit" | "seo_audit" | "indexing_api") =>
    request<{ enqueued: number; skippedDuplicates: number }>("/queue", json("POST", { websiteId, urlIds, action })),
  processQueue: (body: { websiteId: string; scanType?: string; scanId?: string; batchSize?: number }) =>
    request<BatchResponse>("/queue/process", json("POST", body)),

  googleAuthUrl: () => request<{ url: string }>("/google/auth-url"),
  googleStatus: () => request<GoogleStatus>("/google/status"),
  googleRefreshProperties: () =>
    request<{ properties: { siteUrl: string; permissionLevel: string }[] }>("/google/properties", json("POST")),
  googleDisconnect: () => request<{ ok: boolean }>("/google/disconnect", json("DELETE")),
  inspectUrls: (websiteId: string, urls: string[]) =>
    request<{ results: InspectResult[] }>("/indexing/inspect", json("POST", { websiteId, urls })),

  verifyIndexNow: (websiteId: string) =>
    request<{ verified: boolean; keyLocation: string; error?: string }>("/indexnow/verify", json("POST", { websiteId })),
  submitIndexNow: (websiteId: string, urlIds?: number[]) =>
    request<{ ok: boolean; submitted: number; failed: number; message: string }>(
      "/indexnow/submit",
      json("POST", { websiteId, urlIds }),
    ),

  runSeoAuditForUrl: (websiteId: string, urlId: number) =>
    request<{ ok: boolean }>("/seo-audit", json("POST", { websiteId, urlId })),

  // --- Google Indexing Manager ---
  indexingOverview: (websiteId: string) => request<IndexingOverview>(`/indexing/overview?websiteId=${websiteId}`),
  indexingHistory: (websiteId: string, params: Record<string, string> = {}) =>
    request<HistoryPage>(`/indexing/history?${new URLSearchParams({ websiteId, ...params }).toString()}`),
  indexingIssues: (websiteId: string) => request<{ issues: { code: string; count: number }[] }>(`/indexing/issues?websiteId=${websiteId}`),

  listQueue: (websiteId: string, params: Record<string, string> = {}) =>
    request<QueuePage>(`/queue?${new URLSearchParams({ websiteId, ...params }).toString()}`),
  queueAction: (websiteId: string, op: QueueOp) =>
    request<{ ok: boolean; affected: number; message: string }>("/queue/actions", json("POST", { websiteId, op })),

  submitSitemap: (id: number) => request<{ ok: boolean; message: string }>(`/sitemaps/${id}/submit`, json("POST")),
  sitemapStatus: (id: number) => request<{ ok: boolean; state: string; message: string }>(`/sitemaps/${id}/status`, json("POST")),
  deleteSitemap: (id: number) => request<{ ok: boolean }>(`/sitemaps/${id}`, json("DELETE")),
  googleAuthUrlWrite: () => request<{ url: string }>("/google/auth-url?write=1"),
};

export interface BulkImportRequest {
  websiteId: string;
  rows?: { url: string; category?: string; priority?: string }[];
  urls?: string[];
  category?: string;
  priority?: string;
  sitemapId?: number;
  dryRun?: boolean;
  enqueue?: boolean;
}

export interface BulkImportReport {
  ok: boolean;
  dryRun: boolean;
  totalReceived: number;
  validUnique: number;
  invalidCount: number;
  invalid: { input: string; error: string }[];
  duplicatesInInput: number;
  duplicatesExisting: number;
  duplicates: { input: string; duplicateOf: string; where: "file" | "database" }[];
  willInsert: number;
  inserted: number;
  enqueued?: number;
  enqueueNote?: string | null;
}

export type QueueOp =
  | "retry_failed" | "cancel_pending" | "clear_finished" | "enqueue_uninspected" | "enqueue_stale" | "enqueue_unaudited" | "enqueue_indexing_api";

export interface QueueItem {
  id: number;
  urlId: number;
  url: string;
  action: "gsc_inspect" | "indexnow_submit" | "seo_audit" | "indexing_api";
  status: "pending" | "processing" | "completed" | "failed";
  attempts: number;
  maxAttempts: number;
  lastError: string | null;
  scheduledFor: string;
  processedAt: string | null;
  createdAt: string;
}

export interface QueuePage {
  items: QueueItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  counts: { pending: number; processing: number; completed: number; failed: number; dueNow: number };
  quota: { limit: number; used: number; remaining: number; date: string };
  schedule: { frequency: string };
  indexingApi: { enabled: boolean; limit: number; used: number; remaining: number };
}

export interface HistoryItem {
  id: number;
  urlId: number | null;
  url: string;
  provider: "gsc_inspect" | "seo_audit" | "indexnow" | "sitemap_submit" | "indexing_api";
  status: "success" | "failed";
  responseCode: number | null;
  responseBody: string | null;
  details: Record<string, unknown> | null;
  createdAt: string;
}
export interface HistoryPage {
  items: HistoryItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface IndexingOverview {
  totals: { total: number; indexed: number; notIndexed: number; excluded: number; error: number; unknown: number; inspected: number };
  seo: { blockingUrls: number; urlsWithIssues: number; audited: number };
  queue: { pending: number; processing: number; failed: number; completed: number; pendingInspections: number };
  sitemaps: { total: number; submitted: number; notSubmitted: number; pending: number; processed: number; warnings: number; errors: number };
  quota: { limit: number; used: number; remaining: number };
  schedule: { frequency: string; nextRun: string; connected: boolean };
  lastInspectedAt: string | null;
  daily: {
    date: string; inspected: number; submitted: number; failed: number;
    indexed: number; notIndexed: number; excluded: number; error: number; unknown: number; seoIssues: number;
  }[];
}
