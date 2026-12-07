ALTER TABLE "urls"
  ADD COLUMN IF NOT EXISTS "normalized_key" text,
  ADD COLUMN IF NOT EXISTS "sitemap_id" integer REFERENCES "sitemaps"("id") ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS "seo_issue_count" integer DEFAULT 0 NOT NULL,
  ADD COLUMN IF NOT EXISTS "seo_blocking" boolean DEFAULT false NOT NULL,
  ADD COLUMN IF NOT EXISTS "title" text,
  ADD COLUMN IF NOT EXISTS "word_count" integer,
  ADD COLUMN IF NOT EXISTS "content_hash" text,
  ADD COLUMN IF NOT EXISTS "redirect_hops" integer DEFAULT 0 NOT NULL,
  ADD COLUMN IF NOT EXISTS "robots_allowed" boolean
--> statement-breakpoint
UPDATE "urls" SET "seo_issues" = '[]'::jsonb WHERE "seo_issues" IS NULL OR jsonb_typeof("seo_issues") <> 'array'
--> statement-breakpoint
ALTER TABLE "urls" ALTER COLUMN "seo_issues" SET DEFAULT '[]'::jsonb, ALTER COLUMN "seo_issues" SET NOT NULL
--> statement-breakpoint
UPDATE "urls" SET "seo_issue_count" = jsonb_array_length("seo_issues") WHERE "seo_issue_count" = 0 AND jsonb_array_length("seo_issues") > 0
--> statement-breakpoint
ALTER TABLE "urls" DROP CONSTRAINT IF EXISTS "urls_status_chk"
--> statement-breakpoint
ALTER TABLE "urls" ADD CONSTRAINT "urls_status_chk" CHECK ("status" in ('unknown', 'indexed', 'notIndexed', 'crawled', 'discovered', 'excluded', 'error'))
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "urls_website_normalized_idx" ON "urls" ("website_id","normalized_key")
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "urls_website_sitemap_idx" ON "urls" ("website_id","sitemap_id")
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "urls_website_blocking_idx" ON "urls" ("website_id","seo_blocking")
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "urls_website_content_hash_idx" ON "urls" ("website_id","content_hash")
--> statement-breakpoint
ALTER TABLE "sitemaps"
  ADD COLUMN IF NOT EXISTS "gsc_status" text DEFAULT 'not_submitted' NOT NULL,
  ADD COLUMN IF NOT EXISTS "gsc_submitted_at" timestamp with time zone,
  ADD COLUMN IF NOT EXISTS "gsc_last_downloaded" timestamp with time zone,
  ADD COLUMN IF NOT EXISTS "gsc_is_pending" boolean,
  ADD COLUMN IF NOT EXISTS "gsc_warnings" integer DEFAULT 0 NOT NULL,
  ADD COLUMN IF NOT EXISTS "gsc_errors" integer DEFAULT 0 NOT NULL,
  ADD COLUMN IF NOT EXISTS "gsc_checked_at" timestamp with time zone,
  ADD COLUMN IF NOT EXISTS "gsc_message" text
--> statement-breakpoint
ALTER TABLE "sitemaps" DROP CONSTRAINT IF EXISTS "sitemaps_gsc_status_chk"
--> statement-breakpoint
ALTER TABLE "sitemaps" ADD CONSTRAINT "sitemaps_gsc_status_chk" CHECK ("gsc_status" in ('not_submitted', 'submitted', 'pending', 'processed', 'warnings', 'errors', 'failed'))
--> statement-breakpoint
ALTER TABLE "gsc_connections" ADD COLUMN IF NOT EXISTS "scope" text
--> statement-breakpoint
ALTER TABLE "daily_stats"
  ADD COLUMN IF NOT EXISTS "excluded_count" integer DEFAULT 0 NOT NULL,
  ADD COLUMN IF NOT EXISTS "seo_issue_count" integer DEFAULT 0 NOT NULL
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "sitemap_submissions" (
  "id" serial PRIMARY KEY NOT NULL,
  "sitemap_id" integer NOT NULL REFERENCES "sitemaps"("id") ON DELETE CASCADE,
  "website_id" text NOT NULL REFERENCES "websites"("id") ON DELETE CASCADE,
  "action" text NOT NULL,
  "status" text NOT NULL,
  "property" text NOT NULL,
  "http_status" integer,
  "message" text,
  "details" jsonb DEFAULT '{}'::jsonb,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
)
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "sitemap_sub_site_idx" ON "sitemap_submissions" ("website_id","created_at")
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "sitemap_sub_sitemap_idx" ON "sitemap_submissions" ("sitemap_id","created_at")
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "url_inspections" (
  "id" serial PRIMARY KEY NOT NULL,
  "url_id" integer NOT NULL REFERENCES "urls"("id") ON DELETE CASCADE,
  "website_id" text NOT NULL REFERENCES "websites"("id") ON DELETE CASCADE,
  "url" text NOT NULL,
  "status" text NOT NULL,
  "verdict" text,
  "coverage_state" text,
  "indexing_state" text,
  "robots_txt_state" text,
  "page_fetch_state" text,
  "crawled_as" text,
  "last_crawl_time" timestamp with time zone,
  "google_canonical" text,
  "user_declared_canonical" text,
  "referring_sitemaps" jsonb DEFAULT '[]'::jsonb,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
)
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "url_insp_url_idx" ON "url_inspections" ("url_id","created_at")
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "url_insp_site_idx" ON "url_inspections" ("website_id","created_at")
--> statement-breakpoint
DELETE FROM "processing_queue" a USING "processing_queue" b
WHERE a."status" IN ('pending', 'processing') AND b."status" IN ('pending', 'processing')
  AND a."url_id" = b."url_id" AND a."action" = b."action" AND a."id" > b."id"
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "queue_active_unique" ON "processing_queue" ("url_id","action") WHERE "status" in ('pending', 'processing')
