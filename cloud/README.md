# UnderTag hosting

GitHub Pages serves the dashboard directly. GitHub Actions runs on pushes, manual dispatch and every five minutes (minutes 02, 07, 12, and so on UTC), subject to GitHub queue delays. It restores deals.json into SQLite, runs eligible feed checks, records changes, commits the public archive and publishes the static files. A failed feed keeps its last observations and retries when eligible. Sources shows timestamps and errors. Refresh reads the published data. It cannot start a server scan.

## Development and recovery

Use Node 24. From cloud run npm ci, node scripts/bundle.mjs --pages, node --test scripts/test.mjs and node scripts/scan.mjs --verify. Run node scripts/scan.mjs for a real scan. Serve the repository root over localhost for Pages testing. The dashboard bundle is generated from worker/app.js. Keep the Pages index in sync with worker/index.html. The Pages copy uses relative paths and data-pages.

Each archive commit is a restore point. Verify the desired revision of deals.json with --verify before committing a restoration. Export a portable SQLite backup with node scripts/scan.mjs --backup and keep the resulting archive.sqlite outside Git. Browser-only observations and preferences are separate. Use Export prices in a listing to save its timeline.

## Optional independent Worker

Use a new D1 database, copy wrangler.example.toml to wrangler.toml and set its database ID. Create a fresh backup as above. Run node scripts/export.mjs to generate public.sql, then import with npx wrangler d1 execute undertag --remote --file public.sql before deploying with npx wrangler deploy. The Worker uses its own 15-minute cron. Set PUBLIC_ORIGIN to its HTTPS origin for operator notifications. Use wrangler secret put ADMIN_TOKEN with a long random value to enable operator access. Leave it unset to disable administration. Only use the token server-side, as a Bearer credential under /admin/. Public GET routes include /data, /archive, /history/{id} and /compare. Keep SQL exports and all credentials out of the repository. The older Sites packaging files are for legacy builds only.

## Data

The tabs include direct daily deals from Meh, Slickdeals Hot Deals and Ben's Bargains headlines, and a page of PC games from CheapShark. Game detail opens a live comparison via CheapShark. Use its redirect links. History records changes on each feed ID. Absence from the feed usually means it rotated away. A saved listing returning is not evidence of inventory. Posted prices can be rounded or conditional. The earliest price is a baseline. A recorded low covers only the observations available. Price-error flags are heuristics. The score weights prior median, comparison, previous and list discounts by 30%, 25%, 20% and 10%, plus 8 points for freshness and 7 for a record. Risk keywords deduct 20 points.

Runtime secrets are optional. WOOT_API_KEY enables the first page of fixed-price Woot offers. BESTBUY_API_KEY enables request-only operator search at /admin/bestbuy. No Best Buy result is stored. STORE_FEED_URL can point to an authorized HTTPS JSON array of up to 200 reports. Each record uses store, sku (string), title, url (HTTPS), observed (ISO datetime), usd and optional location, miles from Hancock, regular, condition, variant, code (UPC/GTIN string), clearance (boolean), stock (in or out) and image. Reports expire in 24 hours. The Local tab accepts individual reports. No automatic local inventory without an authorized feed.

Browser notifications are evaluated locally while open. Optional Worker operator delivery uses DISCORD_WEBHOOK, TELEGRAM_TOKEN and TELEGRAM_CHAT, or RESEND_API_KEY with MAIL_FROM and MAIL_TO. Configure only authorized destinations. One summary per scan goes to enabled channels. Device permission and actual delivery require a live test. No paid provider is required.

The Frontpage stream is tracked separately from Hot Deals. The head start is computed only from identical Slickdeals thread IDs first seen by this scanner in Hot Deals and later on Frontpage. No inference is made about total public exposure. The history window rates require ten nonoverlapping periods of densely observed price changes and are descriptive, not guaranteed forecasts. Coupons are headline hints. Verify stacking manually.

## Price tracking and archive

History searches the most recently observed version of each listing, including expired offers. It shows up to 40 results per page. Listing details include a CSV export. Matched posts are separate from a single post's own chart. When an unambiguous supported Amazon, Walmart, Target, Best Buy, Home Depot or Newegg identifier appears in the supplied feed links, UnderTag can compare observations across reposts with the same reported condition. This does not provide direct access to those retailer catalogs. Check variant, quantity, shipping and membership requirements. No older data is inferred from prices that were never observed.

Open a product and choose Set a price alert. Enter a dollar ceiling or select 5% or 10% above the previous recorded low. Tracking stars the item. Remove the target in Alerts to stop that rule. The automatic record, return and price anomaly switches are independent. Hiding suppresses alerts for that listing. Find it in Saved to undo. The For you sort uses shared title terms from saved, hidden and purchased listings and boosts watches. Other sorts ignore personalization.

Rolling records require observations spanning the window and an earlier higher price within it. An unusual discount is in the lowest 20% of at least five recorded change events. Dollar savings uses the prior median when available, then matched offers, the regular price, or the previous observation. Local leads searches posts for pickup, in-store and YMMV language and does not imply confirmed nearby availability.

## Expanded source directory

Sources lists all 46 requested sites by category, with direct links and truthful scan status. Clark Deals (`https://clarkdeals.com/feed/`) and TechBargains (`https://www.techbargains.com/rss.xml`) use published RSS/Atom feeds, with attributed headline, original link and unambiguous headline price only. Initial availability is checked by Actions; invalid or inaccessible feeds stay in retry status. Hidden Clearances, Costco97, Hip2Save and DealNews remain direct links because their terms restrict automated collection, public republication or feed presentation. Other link-only sources require a documented authorized feed or API before automatic scanning; no private endpoints, account scraping or paywall bypass. Neither local inventory nor price validity is guaranteed by an upstream post.

On Pages, an operator may optionally configure the `WOOT_API_KEY` repository or environment secret for an authorized Woot API integration. Actions passes it to the scanner at runtime; only its enabled flag is published, not the key. Without it Woot remains Key needed.


## Authorized partner APIs (GitHub Pages)

Every source in the 46-site directory supports an individually configured partner feed. This is a generic connector, not a claim that each site exposes a public API. Obtain the provider's actual HTTPS endpoint and permission to publish and retain its prices in a **public, permanent historical archive** before enabling it. If standard terms limit caching (for example, Amazon Creators API or the Best Buy developer API), use the official site or a separately licensed archive-capable feed instead. Do not place provider access tokens, cookies or endpoint URLs in public code or in chat.

Set a repository/environment Actions secret named UNDERTAG_PARTNER_FEEDS (Settings → Secrets and variables → Actions). Its JSON object is keyed by the exact source directory name. Example using fictional endpoint and credential placeholders:

~~~json
{
  "Hidden Clearances": {
    "publicArchiveAllowed": true,
    "endpoint": "https://feeds.example.com/authorized-deals",
    "format": "json",
    "auth": {"type":"bearer","token":"REPLACE_WITH_PROVIDER_ISSUED_TOKEN"},
    "intervalMinutes": 60,
    "itemsPath": "offers",
    "fields": {
      "uid": "productId",
      "title": "name",
      "url": "productUrl",
      "price": "prices.current",
      "regular": "prices.regular",
      "currency": "currency"
    },
    "priceUnit": "usd"
  }
}
~~~

The example is **not a real Hidden Clearances API**. Only configure it after the site grants express permission. Use the same schema for any listed provider. A JSON endpoint can return an array directly (omit itemsPath) or an array at the configured dot-separated path. A licensed RSS/Atom endpoint uses format "rss", without field mapping. Optional fields: condition, published, expires. USD is the only supported currency; set priceUnit to "cents" for integer cents. Auth is optional and supports bearer and x-api-key; other auth protocols, pagination, CSV or proprietary formats need additional adapters. Interval minimum is 30 minutes and actual execution depends on Actions scheduling. The connector caps each response at 200 items, preserves the original listing URL, does not follow redirects, and emits only whitelisted public fields. Failed checks keep previous observations. Invalid configuration fails closed rather than silently enabling an unapproved feed.

The dashboard shows each configured provider as "<provider> API", with actual scan status and independent price history. It publishes only the provider name and interval, not the request endpoint, headers or token. Unconfigured entries remain direct links and do not count as successfully scanned. Access information is added for providers with verified developer/partner programs; program approval alone does not imply archive rights. The optional Woot native API continues using WOOT_API_KEY. This connector is for the GitHub Actions Pages scanner; independent Worker migration requires its own server-side credential and scheduling configuration.

## Web index fallback (all 46 directory sources)

The Pages Web leads view reads indexed-leads.json, a separate public snapshot of search-index links. It never adds search snippets, unverified prices, images, or stock estimates to deals.json or its price history. All 46 sites are checked; a blocked, no-results or unavailable state must not be represented as a successful direct scan. Each entry shows when its index was checked, plus the native/partner scanner status and any direct or clearly labeled community observations already collected from working feeds. The link index may be stale, may include category pages, and is not an inventory API. Direct API/feed prices remain the only automatic archival price observations.

The refresh task may use public search-index results only. It must not crawl protected provider pages, bypass robots, request private APIs, access member-only data, or copy deal databases. Publish only the verified HTTPS result URL on the provider's own domain and a short independently authored navigation label. Up to three useful links per source, no price or inventory fields, authentication URLs, snippets, promotional copy, or tracking secrets. For sources limiting redistribution, favor public browse/category links instead of individual deals. Keep initial 46 source names and states; use checked Unix seconds and updated Unix seconds. The file is validated by tests and the browser. Its schema is {version:1,updated:unixSeconds,sources:[{name,checked:unixSeconds,state:"found"|"no-results"|"blocked"|"unavailable",links:[{url,label}]}]}. Commit only this file when refreshing index links; Actions deploys it with the dashboard. If the search operation fails globally, leave the last snapshot intact. Never replace real price history with search leads.

## Direct current offers (no account or keys)

The Pages [Direct feeds](https://mattkhering.github.io/UnderTag/live.html) view checks four documented public feeds during eligible runs of the five-minute Actions workflow: GamerPower (active free games), DiscountsPlease (publisher coupons), Actually Useful Deals (current posted deals), and Scoopdeals (a small electronics page with explicit price check timestamps). One request per eligible provider, limited response size and isolated failure states. The scanner reuses the last published current snapshot when available: GamerPower and Actually Useful Deals are due after 5 minutes, DiscountsPlease and Scoopdeals after 30 minutes. Reuse preserves the original provider check time; if the published snapshot is unavailable or invalid, a new bounded scan is attempted. Native feeds retain their own minimum intervals. View source, date, conditions and original links. Attribution is always shown. Coupon data retains the published code, savings, restrictions, expiration, evidence source and share URL. Coupon expiry and provider-snapshot age are checked in the browser. Failed feeds show no invented or previously retired offers. Prices are provider-reported, not independently checked by UnderTag.

The current snapshot is generated only in the Pages deployment artifact, never committed to Git or merged into deals.json; the UI hides it after two hours without a successful refresh. For live-price records from Fazy, a user-initiated search loads its official live embed (no UnderTag caching or persistence). DealNews is a link to its original, unmodified RSS feed rather than a transformed archival feed. Neither is counted as a successfully scheduled API scan. No provider charges or user accounts are required. Original provider docs: https://www.gamerpower.com/api-read, https://www.discountsplease.com/for-publishers, https://www.actuallyusefuldeals.com/api/, https://scoopdeals.com/developers, https://fazy.com/developers. The four API connectors may show an error or no usable offers if a provider is unavailable or its schema changes. Additional named source directories are not represented as direct feeds until actually connected.

Run `node --test cloud/scripts/live-feeds.test.mjs` from repo root for offline feed tests. Run `node cloud/scripts/live-feeds.mjs live-feeds.json` for a real test snapshot (do not commit it).

Discover now combines active tracked listings with the separately scanned current-only offer snapshot. The total distinguishes product offers, free games and coupon codes; these are source observations, not a count of unique products. Search, source, current-offers/coupon/game tabs, and an explicit price ceiling apply across feeds. Paginate 60 at a time. Current-only data never enters the history, record lows, score, watchlist or alert engine. Historical-only modes exclude it. A stale current snapshot expires rather than inflating counts; the historical archive remains unchanged. Full feed details and the Fazy search are linked from Sources.

The publish step attaches the expiring current-only snapshot to the deployed copy of deals.json and generated script assets as a redundant delivery path if a hosting layer does not serve a new standalone filename. The scanner commits the original archival deals.json and a freshly built code-only dashboard.js before adding the current snapshot to deployment copies; current-offer data never enters Git history. The browser extracts the separate payload before invoking the historical dashboard logic.

If a deployment is missing or stale, the browser attempts direct requests to the four documented public current-offer endpoints (once per 30 minutes per open tab, no credentials). Browser CORS or provider restrictions may prevent some or all direct requests; failures do not imply zero deals on the provider. Tracked listings from delayed scans remain visible with an explicit last-known/unverified label, not counted as fresh observations. Scheduled Actions runs can be delayed by GitHub.

### 24/7 fast scan policy

The five-minute GitHub schedule runs every hour, every day. Slickdeals Hot Deals/Frontpage, Ben's Bargains, Meh, GamerPower and Actually Useful Deals are eligible every five minutes; Clark Deals every 15 minutes; coupon feed and Scoopdeals every 30 minutes; CheapShark every hour. Optional and restricted sources retain their own intervals. Native scans honor Retry-After and wait at least 30 minutes on HTTP 429, one hour on HTTP 401/403, and 15 minutes on other errors. The current-only scanner uses the same backoff when its prior published snapshot is available. No data is invented or access blocks bypassed. The open Discover page checks for a changed published snapshot every minute via a lightweight HEAD request, falling back to a full data refresh every five minutes; no browser needs to remain open for server scans. GitHub queues are best effort and no exact 24/7 latency or uptime is guaranteed.

When the last native scan is ten minutes old, Discover explicitly shows DELAYED and the age of the last observation. Manual Refresh checks for a new server snapshot; if the server is delayed, it may also check only the two priority public current APIs directly (bounded by a per-tab 15-minute cooldown). CORS failures preserve still-valid published data and never update the server timestamp. An optional independent free Cloudflare cron relay is prepared in cloud/scheduler/; it is not enabled until the owner authorizes Cloudflare and configures a repository-scoped GitHub Actions token.
