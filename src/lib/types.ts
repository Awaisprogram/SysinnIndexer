import type { IconName } from "@/components/ui/Icon";

export type StatusKey = "indexed" | "notIndexed" | "crawled" | "discovered" | "excluded" | "error" | "unknown";
export type Tone = "" | "green" | "orange" | "red" | "blue";
export type Priority = "High" | "Medium" | "Low";
export type Counts = Record<StatusKey, number>;

export interface Site {
  id: string;
  name: string;
  domain: string;
  platform: string;
  counts: Counts;
  lastScan: string | null;
  connected: boolean;
  property: string;
  indexnowKey: string;
}

export interface Sitemap {
  id: number;
  site: string;
  url: string;
  type: string;
  count: number;
  /** last time IndexPilot downloaded the sitemap */
  submitted: string | null;
  status: string;
  /** what Google Search Console reports */
  gscStatus: "not_submitted" | "submitted" | "pending" | "processed" | "warnings" | "errors" | "failed";
  gscSubmittedAt: string | null;
  gscLastDownloaded: string | null;
  gscWarnings: number;
  gscErrors: number;
  gscMessage: string | null;
}

export interface Scan {
  id: string;
  site: string;
  type: string;
  total: number;
  processed: number;
  issues: number;
  started: string;
  status: "Completed" | "Running";
}

export interface Activity {
  site: string;
  icon: IconName;
  color: Tone;
  text: string;
  at: string;
}

export interface TrendPoint {
  site: string;
  date: string;
  indexed: number;
  notIndexed: number;
  excluded: number;
  error: number;
  unknown: number;
  inspected: number;
  submitted: number;
}

export interface Settings {
  workspace: string;
  timezone: string;
  language: string;
  pageSize: string;
  defaultPriority: string;
  dailyLimit: number;
  frequency: string;
  emailErrors: boolean;
  emailWeekly: boolean;
  inApp: boolean;
  name: string;
  email: string;
}

export interface SessionUser {
  id: number;
  email: string;
  name: string;
  role: string;
}

/** Everything in here except `theme`, `current` and `lastSeen` comes from the server. */
export interface AppState {
  user: SessionUser;
  features: { indexingApi: boolean };
  sites: Site[];
  sitemaps: Sitemap[];
  scans: Scan[];
  activity: Activity[];
  trend: TrendPoint[];
  settings: Settings;
  /** UI preferences (persisted in localStorage) */
  current: string;
  theme: "light" | "dark";
  lastSeen: string;
}

export interface SeoIssue {
  code: string;
  message: string;
  severity?: "critical" | "warning" | "info";
  blocking?: boolean;
}

/** Row returned by /api/urls (dates are ISO strings). */
export interface UrlRecord {
  id: number;
  websiteId: string;
  url: string;
  path: string;
  category: string;
  status: StatusKey;
  httpStatus: number | null;
  canonicalUrl: string | null;
  userDeclaredCanonical: string | null;
  googleCanonical: string | null;
  robotsMeta: string | null;
  xRobotsTag: string | null;
  hasNoindex: boolean;
  redirectTarget: string | null;
  inSitemap: boolean;
  coverageState: string | null;
  indexingVerdict: string | null;
  robotsTxtState: string | null;
  pageFetchState: string | null;
  lastCrawlTime: string | null;
  seoIssues: SeoIssue[] | null;
  seoIssueCount: number;
  seoBlocking: boolean;
  sitemapId: number | null;
  title: string | null;
  wordCount: number | null;
  redirectHops: number;
  robotsAllowed: boolean | null;
  auditedAt: string | null;
  priority: Priority;
  lastCheckedAt: string | null;
}

export interface UrlHistoryItem {
  id: number;
  provider: string;
  status: string;
  responseCode: number | null;
  details: Record<string, unknown> | null;
  createdAt: string;
}

export type FormValues = Record<string, string>;
