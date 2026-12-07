# Optional Google Indexing API (service account)
- `src/lib/indexing-api.ts` (RS256 JWT signed with Node crypto, no new dependency), queue action `indexing_api`, project-wide daily cap (default 200), 150 ms pacing, 403 stops the run, 429 defers to tomorrow, history logging.
- Off unless `INDEXING_API_ENABLED=true` and `GOOGLE_INDEXING_SERVICE_ACCOUNT_JSON` are set. UI: Queue page card + "Indexing API" bulk button, both with a risk confirmation.
- Migration `drizzle/0002_indexing_api.sql` (queue action CHECK). Tests: `tests/indexing-api.test.ts`.

---

# Google Indexing Manager module

## Database (Drizzle)
- New tables: `sitemap_submissions`, `url_inspections`. Extended: `urls` (normalized_key, sitemap_id, title, word_count, content_hash, redirect_hops, robots_allowed, seo_issue_count, seo_blocking), `sitemaps` (Google status columns), `daily_stats` (excluded, SEO issue counts), `gsc_connections` (granted scope), new `excluded` URL status.
- `processing_queue`: partial unique index `(url_id, action) WHERE status IN ('pending','processing')`, so duplicate active jobs are impossible.
- Hand-written, idempotent migrations in `drizzle/` (`0000_baseline`, `0001_indexing_manager`) + `drizzle/meta/_journal.json`.

## Backend
- Bulk import: validation, dry run, duplicates by normalised form (host case, trailing slash, #hash, default port, utm_*/gclid...), per-row category/priority, sitemap tagging, optional enqueue.
- Sitemaps API: submit (`PUT /sitemaps`), status (`GET /sitemaps`), stored in `sitemaps` + `sitemap_submissions`; OAuth write scope is opt-in.
- SEO pre-checks: robots.txt (Googlebot group, longest match, wildcards), status, redirect chain/loop, meta robots + googlebot meta + X-Robots-Tag, canonical, title/description, thin content, duplicate content/title, sitemap inclusion. Run automatically before each inspection.
- Inspection results stored per run (`url_inspections`) with Google canonical, user canonical, last crawl, fetch/robots state, referring sitemaps.
- Queue: list/filter API, retry failed, cancel pending, clear finished, enqueue uninspected/stale/unaudited; daily limit enforcement; cron also refreshes sitemap statuses and back-fills normalised keys of older URLs.
- Endpoints added: `/api/indexing/{overview,history,issues}`, `/api/queue/actions`, `/api/sitemaps/[id]/{submit,status}`, `DELETE /api/sitemaps/[id]`, `/api/urls/[id]`, extended `/api/urls`, `/api/queue`, `/api/urls/bulk`.

## UI
- Sidebar section "Google Indexing Manager" with Overview, Bulk URL Import, Sitemap Manager, URL Inspection, Processing Queue, Indexing History, SEO Issues. Old Monitor / Sitemaps / Audit / History routes redirect there. Existing components (DataTable, Button, Badge, charts, drawer) are reused.

## Known limitations
- Migrations are hand-written (drizzle-kit could not run in the build sandbox) and have not been executed against a live Postgres. Run `npm run db:migrate` on a Neon branch first.
- Not run here: `next build`, ESLint, browser/e2e tests, real Google API calls.
- Google quota is tracked per website per day; the per-minute (600 QPM) limit is not throttled, only 429 responses are handled.
- URL Inspection counts toward 2,000/day per property; Hobby cron runs once per day, so large backlogs drain over several days (or use "Process now").

---

# Audit fixes: what changed

## Security
- No more hard-coded fallback secrets: `src/lib/env.ts` throws on missing/placeholder AUTH_SECRET, TOKEN_ENCRYPTION_KEY; cron fails closed (503) without CRON_SECRET.
- `.gitignore` now ignores every `.env*` except `.env.example`; `.env.example` contains placeholders only. `npm run setup:env` generates strong secrets.
- SSRF: `net-guard.ts` + `safe-fetch.ts` (public IPs only, DNS-resolved, redirects re-validated, size/time caps, standard ports). Used by sitemap fetch, IndexNow verify and SEO audit. Domains are validated on creation; every URL/sitemap must belong to the user's domain.
- IDOR: `/api/queue/process` (and every route) checks website ownership via `getOwnedSite`.
- OAuth `state` is a random nonce in an httpOnly cookie (previously the user's session JWT).
- Google access token now encrypted; `invalid_grant` clears dead tokens; disconnect revokes at Google; GSC property must belong to the user's Google account.
- Login/register rate limiting (Postgres-backed), constant-time-ish login for unknown emails, password min 10, new users are `user` (not `admin`), registration closed by default in production.
- Zod validation on all routes; internal error messages are no longer returned to clients.
- Security headers (HSTS, nosniff, frame deny, referrer, permissions).
- Auth gate: `proxy.ts` + server check in `(app)/layout.tsx`; logout button added.

## Backend
- Atomic queue claim (`FOR UPDATE SKIP LOCKED`), stale "processing" reaper, per-user daily quota, retries with backoff, IndexNow batched per site.
- Real scheduler: cron enqueues due URLs (frequency + remaining quota) and processes within a time budget. Daily snapshots feed the trend charts.
- Scans are tracked from the queue (`scan_id`), scan types actually work, progress is real.
- Fixed dashboard `dailyStats` ordering bug (returned the oldest rows).
- Sitemaps: `.gz` support, size caps, counts of new vs. existing URLs, foreign-domain URLs ignored.
- Schema: timestamptz, enums via CHECK constraints, unique (user, domain), `rate_limits` table, structured `seo_issues`.

## Frontend
- All mock/localStorage business data removed; the server is the single source of truth.
- URL Explorer uses server-side pagination/filter/search; URL shape mismatch fixed.
- Settings, website delete, sitemap import/fetch, SEO audit, URL drawer now use real data/APIs.
- New IndexNow UI (key, file download, verify, submit), URL import modal, bulk actions (inspect, audit, IndexNow, delete).
- Branding unified to IndexPilot; fake trend badges, demo site and simulated actions removed.

## Known limitations / next steps
- Run `npm run db:generate && npm run db:migrate` (migrations could not be generated offline here).
- Not run here: `next build`, ESLint, browser tests (no network / node_modules in the sandbox). Run `npm run typecheck && npm run build` first.
- Monitor/Audit/Export work on the first 1,000 URLs per site (the URL Explorer pages through all).
- Email notifications are shown as "coming soon" (no mailer implemented).
- DNS-rebinding race between the DNS check and fetch is only mitigated by the domain-ownership checks.
- JWT sessions are stateless (no server-side revocation yet); no CSP header (needs nonces).
- No automated tests yet.
