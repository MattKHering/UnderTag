# UnderTag cloud

This deployment relies on the owner-only Sites access boundary for both interactive and scheduled requests. Never publish it publicly. Keep the database binding DB. The local preview in scripts/local.mjs uses ephemeral storage for QA only. Use Node 24, npm ci, npm run build and node --test scripts/test.mjs.

## Refresh contract

For unattended operation obtain the current URL and service access through Sites get_site. Verify the project is owner-only. Use OAI-Sites-Authorization with that project's bearer token exclusively on its own HTTPS origin. POST /refresh with application/json and an empty JSON object. Do not follow redirects. GET /data from that same origin and verify the checked timestamps for sources that were due. A busy result means another check holds the one-minute lease. Retry a transient service failure once. Never print credentials or raw private responses. Leave listings and user settings intact. The site generates alerts internally. Routine checks should be silent.

## Data

The tabs include direct daily deals from Meh, Slickdeals Hot Deals and Ben's Bargains headlines, and a page of PC games from CheapShark. Game detail opens a live comparison via CheapShark. Use its redirect links. History records changes on each feed ID. Absence from the feed usually means it rotated away. A saved listing returning is not evidence of inventory. Posted prices can be rounded or conditional. The earliest price is a baseline. A recorded low covers only the observations available. Price-error flags are heuristics. The score weights prior median, comparison, previous and list discounts by 30%, 25%, 20% and 10%, plus 8 points for freshness and 7 for a record. Risk keywords deduct 20 points.

Runtime secrets are optional. WOOT_API_KEY enables the first page of fixed-price Woot offers. BESTBUY_API_KEY enables request-only Best Buy search in Compare. No Best Buy result is stored. STORE_FEED_URL can point to an authorized HTTPS JSON array of up to 200 reports. Each record uses store, sku (string), title, url (HTTPS), observed (ISO datetime), usd and optional location, miles from Hancock, regular, condition, variant, code (UPC/GTIN string), clearance (boolean), stock (in or out) and image. Reports expire in 24 hours. The Local tab accepts individual reports. No automatic local inventory without an authorized feed.

For notification delivery use Alerts on the installed device. Push subscriptions and a generated VAPID key pair stay in D1. Optional server delivery uses DISCORD_WEBHOOK, TELEGRAM_TOKEN and TELEGRAM_CHAT, or RESEND_API_KEY with MAIL_FROM and MAIL_TO. Configure only authorized destinations. One summary per scan goes to enabled channels. Device permission and actual delivery require a live test. No paid provider is required.

The Frontpage stream is tracked separately from Hot Deals. The head start is computed only from identical Slickdeals thread IDs first seen by this scanner in Hot Deals and later on Frontpage. No inference is made about total public exposure. The history window rates require ten nonoverlapping periods of densely observed price changes and are descriptive, not guaranteed forecasts. Coupons are headline hints. Verify stacking manually.
