import { sql } from "drizzle-orm";
import {
  pgTable,
  serial,
  text,
  integer,
  boolean,
  timestamp,
  jsonb,
  uniqueIndex,
  index,
  check,
  primaryKey,
} from "drizzle-orm/pg-core";

const ts = (name: string) => timestamp(name, { withTimezone: true });

export interface SeoIssue {
  code: string;
  message: string;
  /** critical = likely prevents indexing; warning = may hurt; info = informational */
  severity?: "critical" | "warning" | "info";
  /** true when the issue can stop Google from indexing the page */
  blocking?: boolean;
}

export const URL_STATUSES = ["unknown", "indexed", "notIndexed", "crawled", "discovered", "excluded", "error"] as const;
export const PRIORITIES = ["High", "Medium", "Low"] as const;
export const QUEUE_ACTIONS = ["gsc_inspect", "indexnow_submit", "seo_audit", "indexing_api"] as const;
export const QUEUE_STATUSES = ["pending", "processing", "completed", "failed"] as const;

const inList = (values: readonly string[]) =>
  sql.raw(values.map((v) => `'${v}'`).join(", "));

export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  passwordHash: text("password_hash").notNull(),
  role: text("role").notNull().default("user"),
  createdAt: ts("created_at").defaultNow().notNull(),
});

export const websites = pgTable(
  "websites",
  {
    id: text("id").primaryKey(),
    userId: integer("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    name: text("name").notNull(),
    domain: text("domain").notNull(),
    platform: text("platform").notNull().default("Next.js"),
    gscProperty: text("gsc_property").default(""),
    connected: boolean("connected").notNull().default(false),
    indexnowKey: text("indexnow_key").notNull(),
    lastScanAt: ts("last_scan_at"),
    createdAt: ts("created_at").defaultNow().notNull(),
  },
  (table) => [uniqueIndex("websites_user_domain_idx").on(table.userId, table.domain)],
);

export const SITEMAP_GSC_STATUSES = ["not_submitted", "submitted", "pending", "processed", "warnings", "errors", "failed"] as const;

export const sitemaps = pgTable(
  "sitemaps",
  {
    id: serial("id").primaryKey(),
    websiteId: text("website_id")
      .references(() => websites.id, { onDelete: "cascade" })
      .notNull(),
    url: text("url").notNull(),
    type: text("type").notNull().default("XML"),
    urlCount: integer("url_count").notNull().default(0),
    lastFetchedAt: ts("last_fetched_at"),
    /** local fetch status: Pending | Synced | Warnings | Error... */
    status: text("status").notNull().default("Pending"),
    /** --- what Google Search Console reports about this sitemap --- */
    gscStatus: text("gsc_status").notNull().default("not_submitted"),
    gscSubmittedAt: ts("gsc_submitted_at"),
    gscLastDownloaded: ts("gsc_last_downloaded"),
    gscIsPending: boolean("gsc_is_pending"),
    gscWarnings: integer("gsc_warnings").notNull().default(0),
    gscErrors: integer("gsc_errors").notNull().default(0),
    gscCheckedAt: ts("gsc_checked_at"),
    gscMessage: text("gsc_message"),
    createdAt: ts("created_at").defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("sitemaps_website_url_idx").on(table.websiteId, table.url),
    check("sitemaps_gsc_status_chk", sql`${table.gscStatus} in (${inList(SITEMAP_GSC_STATUSES)})`),
  ],
);

export const urls = pgTable(
  "urls",
  {
    id: serial("id").primaryKey(),
    websiteId: text("website_id")
      .references(() => websites.id, { onDelete: "cascade" })
      .notNull(),
    url: text("url").notNull(),
    path: text("path").notNull(),
    /** lower-cased host, no hash/default port/trailing slash/tracking params: used to detect duplicates */
    normalizedKey: text("normalized_key"),
    category: text("category").notNull().default("General"),
    /** which sitemap this URL was discovered in (null = imported manually / CSV) */
    sitemapId: integer("sitemap_id").references(() => sitemaps.id, { onDelete: "set null" }),
    status: text("status").notNull().default("unknown"),
    httpStatus: integer("http_status").default(0),
    canonicalUrl: text("canonical_url"),
    userDeclaredCanonical: text("user_declared_canonical"),
    googleCanonical: text("google_canonical"),
    robotsMeta: text("robots_meta"),
    xRobotsTag: text("x_robots_tag"),
    hasNoindex: boolean("has_noindex").notNull().default(false),
    redirectTarget: text("redirect_target"),
    inSitemap: boolean("in_sitemap").notNull().default(false),
    coverageState: text("coverage_state"),
    indexingVerdict: text("indexing_verdict"),
    robotsTxtState: text("robots_txt_state"),
    pageFetchState: text("page_fetch_state"),
    lastCrawlTime: ts("last_crawl_time"),
    seoIssues: jsonb("seo_issues").$type<SeoIssue[]>().notNull().default([]),
    seoIssueCount: integer("seo_issue_count").notNull().default(0),
    seoBlocking: boolean("seo_blocking").notNull().default(false),
    auditedAt: ts("audited_at"),
    title: text("title"),
    wordCount: integer("word_count"),
    contentHash: text("content_hash"),
    redirectHops: integer("redirect_hops").notNull().default(0),
    /** robots.txt verdict for Googlebot at audit time (null = not checked) */
    robotsAllowed: boolean("robots_allowed"),
    priority: text("priority").notNull().default("Medium"),
    lastCheckedAt: ts("last_checked_at"),
    createdAt: ts("created_at").defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("urls_website_url_idx").on(table.websiteId, table.url),
    index("urls_website_status_idx").on(table.websiteId, table.status),
    uniqueIndex("urls_website_normalized_idx").on(table.websiteId, table.normalizedKey),
    index("urls_website_sitemap_idx").on(table.websiteId, table.sitemapId),
    index("urls_website_blocking_idx").on(table.websiteId, table.seoBlocking),
    index("urls_website_content_hash_idx").on(table.websiteId, table.contentHash),
    check("urls_status_chk", sql`${table.status} in (${inList(URL_STATUSES)})`),
    check("urls_priority_chk", sql`${table.priority} in (${inList(PRIORITIES)})`),
  ],
);

export const processingQueue = pgTable(
  "processing_queue",
  {
    id: serial("id").primaryKey(),
    websiteId: text("website_id")
      .references(() => websites.id, { onDelete: "cascade" })
      .notNull(),
    urlId: integer("url_id")
      .references(() => urls.id, { onDelete: "cascade" })
      .notNull(),
    scanId: text("scan_id"),
    url: text("url").notNull(),
    action: text("action").notNull().default("gsc_inspect"),
    status: text("status").notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    maxAttempts: integer("max_attempts").notNull().default(3),
    lastError: text("last_error"),
    scheduledFor: ts("scheduled_for").defaultNow().notNull(),
    startedAt: ts("started_at"),
    processedAt: ts("processed_at"),
    createdAt: ts("created_at").defaultNow().notNull(),
  },
  (table) => [
    index("queue_status_idx").on(table.status, table.websiteId),
    index("queue_pick_idx").on(table.status, table.scheduledFor),
    index("queue_scan_idx").on(table.scanId),
    index("queue_url_idx").on(table.urlId, table.action),
    // At most one active (pending/processing) job per URL + action: duplicate jobs are impossible, even under races.
    uniqueIndex("queue_active_unique")
      .on(table.urlId, table.action)
      .where(sql`${table.status} in ('pending', 'processing')`),
    check("queue_status_chk", sql`${table.status} in (${inList(QUEUE_STATUSES)})`),
    check("queue_action_chk", sql`${table.action} in (${inList(QUEUE_ACTIONS)})`),
  ],
);

export const submissionHistory = pgTable(
  "submission_history",
  {
    id: serial("id").primaryKey(),
    websiteId: text("website_id")
      .references(() => websites.id, { onDelete: "cascade" })
      .notNull(),
    urlId: integer("url_id").references(() => urls.id, { onDelete: "set null" }),
    url: text("url").notNull(),
    provider: text("provider").notNull(), // gsc_inspect | indexnow | seo_audit
    status: text("status").notNull(), // success | failed
    responseCode: integer("response_code"),
    responseBody: text("response_body"),
    details: jsonb("details").$type<Record<string, unknown>>().default({}),
    createdAt: ts("created_at").defaultNow().notNull(),
  },
  (table) => [
    index("history_website_idx").on(table.websiteId, table.createdAt),
    index("history_url_idx").on(table.urlId, table.createdAt),
  ],
);

export const gscConnections = pgTable("gsc_connections", {
  id: serial("id").primaryKey(),
  userId: integer("user_id")
    .references(() => users.id, { onDelete: "cascade" })
    .notNull()
    .unique(),
  email: text("email"),
  /** AES-256-GCM encrypted (see lib/crypto.ts) */
  accessToken: text("access_token"),
  /** AES-256-GCM encrypted */
  refreshTokenEncrypted: text("refresh_token_encrypted"),
  expiresAt: ts("expires_at"),
  /** space-separated OAuth scopes granted by the user (decides whether sitemap submission is allowed) */
  scope: text("scope"),
  properties: jsonb("properties")
    .$type<{ siteUrl: string; permissionLevel: string }[]>()
    .default([]),
  createdAt: ts("created_at").defaultNow().notNull(),
  updatedAt: ts("updated_at").defaultNow().notNull(),
});

export const scans = pgTable(
  "scans",
  {
    id: text("id").primaryKey(),
    websiteId: text("website_id")
      .references(() => websites.id, { onDelete: "cascade" })
      .notNull(),
    type: text("type").notNull(),
    total: integer("total").notNull().default(0),
    processed: integer("processed").notNull().default(0),
    issues: integer("issues").notNull().default(0),
    status: text("status").notNull().default("Running"),
    startedAt: ts("started_at").defaultNow().notNull(),
    completedAt: ts("completed_at"),
  },
  (table) => [index("scans_website_idx").on(table.websiteId, table.startedAt)],
);

export const userSettings = pgTable("user_settings", {
  id: serial("id").primaryKey(),
  userId: integer("user_id")
    .references(() => users.id, { onDelete: "cascade" })
    .notNull()
    .unique(),
  workspace: text("workspace").notNull().default("IndexPilot Workspace"),
  timezone: text("timezone").notNull().default("UTC"),
  language: text("language").notNull().default("en"),
  pageSize: integer("page_size").notNull().default(25),
  defaultPriority: text("default_priority").notNull().default("Medium"),
  dailyLimit: integer("daily_limit").notNull().default(200),
  /** Manual only | Daily | Weekly | Monthly: honoured by the cron scheduler */
  frequency: text("frequency").notNull().default("Daily"),
  scanTime: text("scan_time").notNull().default("02:00"),
  emailErrors: boolean("email_errors").notNull().default(false),
  emailWeekly: boolean("email_weekly").notNull().default(false),
  inApp: boolean("in_app").notNull().default(true),
  updatedAt: ts("updated_at").defaultNow().notNull(),
});

export const dailyStats = pgTable(
  "daily_stats",
  {
    id: serial("id").primaryKey(),
    websiteId: text("website_id")
      .references(() => websites.id, { onDelete: "cascade" })
      .notNull(),
    date: text("date").notNull(), // YYYY-MM-DD (UTC)
    processedCount: integer("processed_count").notNull().default(0),
    indexedCount: integer("indexed_count").notNull().default(0),
    notIndexedCount: integer("not_indexed_count").notNull().default(0),
    errorCount: integer("error_count").notNull().default(0),
    unknownCount: integer("unknown_count").notNull().default(0),
    excludedCount: integer("excluded_count").notNull().default(0),
    seoIssueCount: integer("seo_issue_count").notNull().default(0),
    submittedCount: integer("submitted_count").notNull().default(0),
    failedCount: integer("failed_count").notNull().default(0),
    createdAt: ts("created_at").defaultNow().notNull(),
  },
  (table) => [uniqueIndex("daily_stats_website_date_idx").on(table.websiteId, table.date)],
);


/** One row per sitemap submission / status refresh made against the Search Console API. */
export const sitemapSubmissions = pgTable(
  "sitemap_submissions",
  {
    id: serial("id").primaryKey(),
    sitemapId: integer("sitemap_id")
      .references(() => sitemaps.id, { onDelete: "cascade" })
      .notNull(),
    websiteId: text("website_id")
      .references(() => websites.id, { onDelete: "cascade" })
      .notNull(),
    /** submit | status */
    action: text("action").notNull(),
    /** success | failed */
    status: text("status").notNull(),
    property: text("property").notNull(),
    httpStatus: integer("http_status"),
    message: text("message"),
    details: jsonb("details").$type<Record<string, unknown>>().default({}),
    createdAt: ts("created_at").defaultNow().notNull(),
  },
  (table) => [
    index("sitemap_sub_site_idx").on(table.websiteId, table.createdAt),
    index("sitemap_sub_sitemap_idx").on(table.sitemapId, table.createdAt),
  ],
);

/** Full result of every URL Inspection API call (history of what Google reported over time). */
export const urlInspections = pgTable(
  "url_inspections",
  {
    id: serial("id").primaryKey(),
    urlId: integer("url_id")
      .references(() => urls.id, { onDelete: "cascade" })
      .notNull(),
    websiteId: text("website_id")
      .references(() => websites.id, { onDelete: "cascade" })
      .notNull(),
    url: text("url").notNull(),
    /** our status bucket: indexed | notIndexed | crawled | discovered | excluded | error */
    status: text("status").notNull(),
    verdict: text("verdict"),
    coverageState: text("coverage_state"),
    indexingState: text("indexing_state"),
    robotsTxtState: text("robots_txt_state"),
    pageFetchState: text("page_fetch_state"),
    crawledAs: text("crawled_as"),
    lastCrawlTime: ts("last_crawl_time"),
    googleCanonical: text("google_canonical"),
    userDeclaredCanonical: text("user_declared_canonical"),
    referringSitemaps: jsonb("referring_sitemaps").$type<string[]>().default([]),
    createdAt: ts("created_at").defaultNow().notNull(),
  },
  (table) => [
    index("url_insp_url_idx").on(table.urlId, table.createdAt),
    index("url_insp_site_idx").on(table.websiteId, table.createdAt),
  ],
);

/** Fixed-window rate limiter state (works on serverless: state lives in Postgres). */
export const rateLimits = pgTable(
  "rate_limits",
  {
    key: text("key").notNull(),
    windowStart: ts("window_start").notNull(),
    count: integer("count").notNull().default(0),
  },
  (table) => [primaryKey({ columns: [table.key, table.windowStart] })],
);
