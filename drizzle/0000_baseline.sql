CREATE TABLE IF NOT EXISTS "users" (
  "id" serial PRIMARY KEY NOT NULL,
  "email" text NOT NULL UNIQUE,
  "name" text NOT NULL,
  "password_hash" text NOT NULL,
  "role" text DEFAULT 'user' NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
)
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "websites" (
  "id" text PRIMARY KEY NOT NULL,
  "user_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "domain" text NOT NULL,
  "platform" text DEFAULT 'Next.js' NOT NULL,
  "gsc_property" text DEFAULT '',
  "connected" boolean DEFAULT false NOT NULL,
  "indexnow_key" text NOT NULL,
  "last_scan_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
)
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "websites_user_domain_idx" ON "websites" ("user_id","domain")
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "urls" (
  "id" serial PRIMARY KEY NOT NULL,
  "website_id" text NOT NULL REFERENCES "websites"("id") ON DELETE CASCADE,
  "url" text NOT NULL,
  "path" text NOT NULL,
  "category" text DEFAULT 'General' NOT NULL,
  "status" text DEFAULT 'unknown' NOT NULL,
  "http_status" integer DEFAULT 0,
  "canonical_url" text,
  "user_declared_canonical" text,
  "google_canonical" text,
  "robots_meta" text,
  "x_robots_tag" text,
  "has_noindex" boolean DEFAULT false NOT NULL,
  "redirect_target" text,
  "in_sitemap" boolean DEFAULT false NOT NULL,
  "coverage_state" text,
  "indexing_verdict" text,
  "robots_txt_state" text,
  "page_fetch_state" text,
  "last_crawl_time" timestamp with time zone,
  "seo_issues" jsonb DEFAULT '[]'::jsonb,
  "audited_at" timestamp with time zone,
  "priority" text DEFAULT 'Medium' NOT NULL,
  "last_checked_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "urls_status_chk" CHECK ("status" in ('unknown', 'indexed', 'notIndexed', 'crawled', 'discovered', 'error')),
  CONSTRAINT "urls_priority_chk" CHECK ("priority" in ('High', 'Medium', 'Low'))
)
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "urls_website_url_idx" ON "urls" ("website_id","url")
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "urls_website_status_idx" ON "urls" ("website_id","status")
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "processing_queue" (
  "id" serial PRIMARY KEY NOT NULL,
  "website_id" text NOT NULL REFERENCES "websites"("id") ON DELETE CASCADE,
  "url_id" integer NOT NULL REFERENCES "urls"("id") ON DELETE CASCADE,
  "scan_id" text,
  "url" text NOT NULL,
  "action" text DEFAULT 'gsc_inspect' NOT NULL,
  "status" text DEFAULT 'pending' NOT NULL,
  "attempts" integer DEFAULT 0 NOT NULL,
  "max_attempts" integer DEFAULT 3 NOT NULL,
  "last_error" text,
  "scheduled_for" timestamp with time zone DEFAULT now() NOT NULL,
  "started_at" timestamp with time zone,
  "processed_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "queue_status_chk" CHECK ("status" in ('pending', 'processing', 'completed', 'failed')),
  CONSTRAINT "queue_action_chk" CHECK ("action" in ('gsc_inspect', 'indexnow_submit', 'seo_audit'))
)
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "queue_status_idx" ON "processing_queue" ("status","website_id")
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "queue_pick_idx" ON "processing_queue" ("status","scheduled_for")
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "queue_scan_idx" ON "processing_queue" ("scan_id")
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "queue_url_idx" ON "processing_queue" ("url_id","action")
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "submission_history" (
  "id" serial PRIMARY KEY NOT NULL,
  "website_id" text NOT NULL REFERENCES "websites"("id") ON DELETE CASCADE,
  "url_id" integer REFERENCES "urls"("id") ON DELETE SET NULL,
  "url" text NOT NULL,
  "provider" text NOT NULL,
  "status" text NOT NULL,
  "response_code" integer,
  "response_body" text,
  "details" jsonb DEFAULT '{}'::jsonb,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
)
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "history_website_idx" ON "submission_history" ("website_id","created_at")
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "history_url_idx" ON "submission_history" ("url_id","created_at")
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "gsc_connections" (
  "id" serial PRIMARY KEY NOT NULL,
  "user_id" integer NOT NULL UNIQUE REFERENCES "users"("id") ON DELETE CASCADE,
  "email" text,
  "access_token" text,
  "refresh_token_encrypted" text,
  "expires_at" timestamp with time zone,
  "properties" jsonb DEFAULT '[]'::jsonb,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
)
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "sitemaps" (
  "id" serial PRIMARY KEY NOT NULL,
  "website_id" text NOT NULL REFERENCES "websites"("id") ON DELETE CASCADE,
  "url" text NOT NULL,
  "type" text DEFAULT 'XML' NOT NULL,
  "url_count" integer DEFAULT 0 NOT NULL,
  "last_fetched_at" timestamp with time zone,
  "status" text DEFAULT 'Pending' NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
)
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "sitemaps_website_url_idx" ON "sitemaps" ("website_id","url")
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "scans" (
  "id" text PRIMARY KEY NOT NULL,
  "website_id" text NOT NULL REFERENCES "websites"("id") ON DELETE CASCADE,
  "type" text NOT NULL,
  "total" integer DEFAULT 0 NOT NULL,
  "processed" integer DEFAULT 0 NOT NULL,
  "issues" integer DEFAULT 0 NOT NULL,
  "status" text DEFAULT 'Running' NOT NULL,
  "started_at" timestamp with time zone DEFAULT now() NOT NULL,
  "completed_at" timestamp with time zone
)
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "scans_website_idx" ON "scans" ("website_id","started_at")
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "user_settings" (
  "id" serial PRIMARY KEY NOT NULL,
  "user_id" integer NOT NULL UNIQUE REFERENCES "users"("id") ON DELETE CASCADE,
  "workspace" text DEFAULT 'IndexPilot Workspace' NOT NULL,
  "timezone" text DEFAULT 'UTC' NOT NULL,
  "language" text DEFAULT 'en' NOT NULL,
  "page_size" integer DEFAULT 25 NOT NULL,
  "default_priority" text DEFAULT 'Medium' NOT NULL,
  "daily_limit" integer DEFAULT 200 NOT NULL,
  "frequency" text DEFAULT 'Daily' NOT NULL,
  "scan_time" text DEFAULT '02:00' NOT NULL,
  "email_errors" boolean DEFAULT false NOT NULL,
  "email_weekly" boolean DEFAULT false NOT NULL,
  "in_app" boolean DEFAULT true NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
)
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "daily_stats" (
  "id" serial PRIMARY KEY NOT NULL,
  "website_id" text NOT NULL REFERENCES "websites"("id") ON DELETE CASCADE,
  "date" text NOT NULL,
  "processed_count" integer DEFAULT 0 NOT NULL,
  "indexed_count" integer DEFAULT 0 NOT NULL,
  "not_indexed_count" integer DEFAULT 0 NOT NULL,
  "error_count" integer DEFAULT 0 NOT NULL,
  "unknown_count" integer DEFAULT 0 NOT NULL,
  "submitted_count" integer DEFAULT 0 NOT NULL,
  "failed_count" integer DEFAULT 0 NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
)
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "daily_stats_website_date_idx" ON "daily_stats" ("website_id","date")
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "rate_limits" (
  "key" text NOT NULL,
  "window_start" timestamp with time zone NOT NULL,
  "count" integer DEFAULT 0 NOT NULL,
  PRIMARY KEY ("key","window_start")
)
