import { z } from "zod";
import { PRIORITIES, QUEUE_ACTIONS, QUEUE_STATUSES, URL_STATUSES } from "@/db/schema";

export const websiteId = z.string().trim().min(1).max(64);
export const priorityEnum = z.enum(PRIORITIES);
export const FREQUENCIES = ["Manual only", "Daily", "Weekly", "Monthly"] as const;
export const SCAN_TYPES = ["Full scan", "URL inspection", "SEO audit"] as const;
const intIds = z.array(z.number().int().positive()).min(1).max(5000);

export const loginSchema = z.object({
  email: z.email().max(254),
  password: z.string().min(1).max(128),
});

export const registerSchema = z.object({
  email: z.email().max(254),
  name: z.string().trim().min(2).max(100),
  password: z.string().min(10, "Password must be at least 10 characters").max(128),
});

export const createWebsiteSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(100),
  domain: z.string().trim().min(3, "Domain is required").max(300),
  platform: z.string().trim().max(40).default("Other"),
});

export const updateWebsiteSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  platform: z.string().trim().max(40).optional(),
  gscProperty: z.string().trim().max(300).optional(),
});

export const urlsQuerySchema = z.object({
  websiteId,
  status: z.enum(["all", ...URL_STATUSES]).default("all"),
  category: z.string().max(60).default("all"),
  priority: z.enum(["all", ...PRIORITIES]).default("all"),
  /** only URLs discovered in this sitemap ("none" = not from any sitemap) */
  sitemapId: z.string().regex(/^(\d+|none)$/).optional(),
  /** yes = already inspected by Google, no = never inspected */
  inspected: z.enum(["all", "yes", "no"]).default("all"),
  /** a pre-indexing issue code (see seo-issues.ts) */
  issue: z.string().regex(/^[a-z_]{3,40}$/).optional(),
  /** any = has at least one issue, blocking = has an issue that can prevent indexing */
  seo: z.enum(["all", "any", "blocking"]).default("all"),
  sort: z.enum(["newest", "checked", "crawled"]).default("newest"),
  q: z.string().trim().max(200).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(25),
});

const importRow = z.object({
  url: z.string().max(2048),
  category: z.string().trim().max(60).optional(),
  priority: priorityEnum.optional(),
});

export const bulkImportSchema = z
  .object({
    websiteId,
    /** plain list of URLs/paths */
    urls: z.array(z.string().max(2048)).max(5000, "Max 5000 URLs per request").optional(),
    /** rows with optional per-row category/priority (from CSV) */
    rows: z.array(importRow).max(5000, "Max 5000 URLs per request").optional(),
    category: z.string().trim().min(1).max(60).default("General"),
    priority: priorityEnum.default("Medium"),
    /** tag the URLs as belonging to this sitemap */
    sitemapId: z.number().int().positive().optional(),
    /** validate and report only, nothing is written */
    dryRun: z.boolean().default(false),
    /** queue the newly added URLs for Google inspection */
    enqueue: z.boolean().default(false),
  })
  .refine((v) => (v.urls?.length ?? 0) + (v.rows?.length ?? 0) > 0, { message: "Provide at least one URL" });

export const bulkUpdateSchema = z
  .object({
    websiteId,
    urlIds: intIds,
    category: z.string().trim().min(1).max(60).optional(),
    priority: priorityEnum.optional(),
  })
  .refine((v) => v.category || v.priority, { message: "Nothing to update" });

export const bulkDeleteSchema = z.object({ websiteId, urlIds: intIds });

export const queueListSchema = z.object({
  websiteId,
  status: z.enum(["all", ...QUEUE_STATUSES]).default("all"),
  action: z.enum(["all", ...QUEUE_ACTIONS]).default("all"),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export const queueActionSchema = z.object({
  websiteId,
  op: z.enum(["retry_failed", "cancel_pending", "clear_finished", "enqueue_uninspected", "enqueue_stale", "enqueue_unaudited", "enqueue_indexing_api"]),
});

export const historyQuerySchema = z.object({
  websiteId,
  provider: z.enum(["all", "gsc_inspect", "seo_audit", "indexnow", "sitemap_submit", "indexing_api"]).default("all"),
  status: z.enum(["all", "success", "failed"]).default("all"),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export const enqueueSchema = z.object({
  websiteId,
  action: z.enum(QUEUE_ACTIONS).default("gsc_inspect"),
  urlIds: intIds.optional(),
});

export const processQueueSchema = z.object({
  websiteId,
  scanType: z.enum(SCAN_TYPES).optional(),
  scanId: z.string().max(64).optional(),
  batchSize: z.number().int().min(1).max(25).optional(),
});

export const sitemapCreateSchema = z.object({
  websiteId,
  url: z.string().trim().min(1).max(2048),
  type: z.enum(["XML", "Sitemap index", "Image sitemap", "Video sitemap", "News sitemap"]).default("XML"),
});

export const inspectSchema = z.object({
  websiteId,
  urls: z.array(z.string().max(2048)).min(1).max(10),
});

export const indexNowSubmitSchema = z.object({ websiteId, urlIds: intIds.optional() });
export const websiteOnlySchema = z.object({ websiteId });
export const auditRunSchema = z.object({ websiteId, urlId: z.number().int().positive() });

export const settingsSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  workspace: z.string().trim().min(1).max(100).optional(),
  timezone: z.string().trim().min(1).max(64).optional(),
  language: z.string().trim().min(1).max(32).optional(),
  pageSize: z.coerce.number().int().refine((n) => [10, 25, 50, 100].includes(n), "Invalid page size").optional(),
  defaultPriority: priorityEnum.optional(),
  dailyLimit: z.coerce.number().int().min(1).max(2000).optional(),
  frequency: z.enum(FREQUENCIES).optional(),
  emailErrors: z.boolean().optional(),
  emailWeekly: z.boolean().optional(),
  inApp: z.boolean().optional(),
});
