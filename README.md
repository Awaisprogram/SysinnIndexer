# IndexPilot

Google Search Console indexing monitor + IndexNow notifier, built with Next.js (App Router), TypeScript, Tailwind, Neon PostgreSQL and Drizzle ORM. No separate backend: everything runs in Next.js route handlers.

## Setup

```bash
npm install
cp .env.example .env.local      # then fill DATABASE_URL + Google credentials
npm run setup:env               # generates AUTH_SECRET, TOKEN_ENCRYPTION_KEY, CRON_SECRET
npm run db:migrate              # applies ./drizzle/0000_baseline + 0001_indexing_manager to Neon
npm run dev
```

`DATABASE_URL` must start with `postgresql://` (Neon pooled connection string).
The app refuses to start with missing/placeholder secrets (no insecure fallbacks).

## Google Search Console

1. Google Cloud Console: enable **Google Search Console API**, create an OAuth client (Web).
2. Redirect URI: `<APP_URL>/api/google/callback` (same value in `GOOGLE_REDIRECT_URI`).
3. In the app: Integrations → Connect Google Account → pick the property per website.

Scope is read-only (`webmasters.readonly`): the app inspects URLs and reads status. It cannot submit sitemaps or request indexing (Google offers no such API for normal pages).

## IndexNow

Integrations → IndexNow shows the key per website. Host a text file at `https://<domain>/<key>.txt` containing exactly the key, click **Verify**, then submit. IndexNow notifies Bing/Yandex & co, not Google.

## Scheduled scans (Vercel Cron)

`vercel.json` calls `/api/cron/process` daily (02:00 UTC). It queues due URLs per user's frequency + daily limit, processes the queue within its time budget and stores a daily snapshot for the trend charts.
Set `CRON_SECRET` in Vercel; the endpoint returns 503 if it is not configured.

## Deploying to Vercel

Set these environment variables: `DATABASE_URL`, `AUTH_SECRET`, `TOKEN_ENCRYPTION_KEY`, `CRON_SECRET`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`, `NEXT_PUBLIC_APP_URL`, and `ALLOW_REGISTRATION=true` only if you want public sign-up (default is closed in production).
Run `npm run db:migrate` against the production database before the first deploy.

## Scripts

`dev`, `build`, `start`, `typecheck`, `test:logic`, `setup:env`, `db:migrate`, `db:sql`, `db:generate`, `db:push`.

## Google Indexing Manager

Sidebar section with 7 pages (all backed by the database, no mock data):

| Page | What it does |
|---|---|
| Overview | totals, indexed / not indexed / excluded / errors, pending inspections, sitemap status, SEO errors, daily activity + progress charts, quota |
| Bulk URL Import | CSV (header optional, `url`/`category`/`priority`), pasted lists, XML sitemaps; validation dry-run, duplicate detection, optional "queue for inspection" |
| Sitemap Manager | fetch sitemaps, **submit to Search Console**, read Google's status (warnings/errors/last read), see URLs per sitemap |
| URL Inspection | inspect up to 10 URLs now, table of results with last crawl, Google canonical vs user-declared canonical |
| Processing Queue | pending / processing / completed / failed jobs, daily limit (default 200), retry, cancel, clear, queue groups of URLs |
| Indexing History | every inspection, SEO check, IndexNow and sitemap submission, plus scan runs |
| SEO Issues | robots.txt, HTTP status, redirects/chains, meta robots + X-Robots-Tag, canonical, thin/duplicate content, sitemap inclusion |

What Google officially supports and what the module does with it:

* **URL Inspection API**: status, coverage, last crawl, Google canonical, user-declared canonical. Used by the queue, the inspector and the daily cron.
* **Sitemaps API**: submit / read status. Needs the optional write scope (Integrations → "Allow sitemap submission"; the default connection stays read-only).
* **Not used**: the Indexing API. It only supports JobPosting / livestream pages, so it is deliberately not used for ordinary pages. Neither inspection nor sitemap submission guarantees indexing.

Scheduled work (Vercel Cron, daily 02:00 UTC): queue due URLs per the user's frequency and remaining daily quota, process the queue, refresh submitted sitemap statuses, snapshot daily stats.

## Tests

`npm run test:logic` runs pure-logic suites (SSRF guard, URL normalisation/duplicates, CSV parsing, robots.txt rules, SEO pre-checks against scripted responses, GSC status mapping). No database or network needed.

## Google Indexing API (advanced, optional, OFF by default)

Google supports the Indexing API **officially only for pages with JobPosting or livestream (BroadcastEvent) structured data**.
For other pages, e.g. location pages, a `200` response only means Google received the notification: it does **not** mean the page will be
crawled or indexed, Google may ignore it, and it may restrict the Cloud project. Use it only if you accept that risk.
Sitemaps, internal links and unique content are what actually get ordinary pages indexed.

Setup:

1. Google Cloud: create a project and enable **Indexing API**.
2. Create a **service account** and download its JSON key.
3. Search Console → Settings → Users and permissions: add the service account email as **Owner** of the property.
4. Set on the server (Vercel env or `.env.local`, never in git):
   `INDEXING_API_ENABLED=true`, `GOOGLE_INDEXING_SERVICE_ACCOUNT_JSON='{...key json on one line...}'`, optional `INDEXING_API_DAILY_LIMIT=200`.
5. Run `npm run db:sql -- drizzle/0002_indexing_api.sql` (or `npm run db:migrate` on a fresh database).
6. Processing Queue → "Google Indexing API" card → **Queue not-yet-submitted URLs**, or select URLs in URL Explorer → **Indexing API**.
   The queue sends them one by one (200/day per Google Cloud project by default, shared by every website/user using that project).
   A 403 (service account is not Owner) stops the run with a clear message; a 429 defers the rest to the next day.
7. Every request is logged in Indexing History as "Indexing API".

Starting small is wise: select 1 URL first and check Indexing History.
