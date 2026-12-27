# UnderTag

[GitHub Pages entry](https://mattkhering.github.io/UnderTag/) opens the owner-only hosted app in the same tab. Sign in on the hosted site if prompted. The public entry page never receives dashboard data or service credentials. If the deployment URL changes, update the link in index.html. The local Python server uses local.html.

[Open the private dashboard](https://undertag-mh.spybud.chatgpt.site) · [Cloud implementation and configuration](cloud/README.md)

The owner-only web app in `cloud/` has its own D1 database and hourly background checks. It also checks for due sources while visible. On iPhone use Safari’s Add to Home Screen, launch from the Home Screen and select Alerts → Enable & test push. Check Sources for availability. No local installation is required for the hosted version.

## Original local edition

A private, local deal reader with price-change history and a watchlist. No subscription, package install or hosted database required.

## Start

Install Python 3.11 or newer. Download the repository ZIP, extract it into a writable folder and double-click **Start.cmd** on Windows with the Python launcher installed. Alternatively, in the extracted folder run `python3 app.py` on macOS/Linux or `py -3 app.py` on Windows.

Open **http://127.0.0.1:8787** on that computer. Sign in as **matt** with the session password printed in the terminal. Give the first scan a minute. The terminal must stay open and the computer awake. Close the browser whenever you like. Press Ctrl+C in the terminal to stop. Restart in the same folder to keep your history.

Optional environment variables are UNDERTAG_PASSWORD for a persistent password, PORT, UNDERTAG_DB and WOOT_API_KEY. Keep secrets outside Git. The HTTP server only accepts loopback connections. Do not expose it to the internet. Browsers request listing thumbnails directly from external hosts. Back up undertag.sqlite while the app is stopped.

## Coverage

| Source | Checks | Scope |
| --- | --- | --- |
| [Slickdeals](https://slickdeals.net/forums/external.php?type=RSS2&forumids=9) | 5 min | Hot Deals forum RSS |
| [Ben's Bargains](https://bensbargains.com/rss/) | 15 min | Latest RSS headlines |
| [Meh](https://meh.com/feed.json) | 30 min | Daily deal |
| [Woot](https://developer.woot.com/) | 15 min | Optional API key, first page of All, single-price offers only. Tested with a fixture. |

Check Sources for errors. Feed coverage is limited to the returned window. Community posts may already be public or expired. There is no direct Walmart, Target, Amazon or local inventory integration. Headline prices are estimates and may require coupons or memberships. Confirm conditions, shipping and availability before buying.

## Use

Select a title for history and the listing ID. Star a listing to keep its history accessible after it leaves a feed. Stars do not extend upstream coverage. A dash means no current price could be extracted. Use Alerts for case-insensitive title matches with an optional USD ceiling. Rules apply to future first prices and drops. New or matched records create in-app alerts automatically. The inbox shows the latest 100. No mobile push or outbound alerts yet.

The first price starts a series. A new low beats every previous recorded price on the same listing. A matched low returns to that minimum after an increase. A near low is within 5% above it. A badge describes the latest price change. Reposts with different IDs start separate series. No cross-store merging. Edited posts can change variants, so verify the original listing. Period lows use recorded events and the current observation. Medians use events, without time weighting. Missing intervals and lifetime retail lows are unknown.

To import older observations you have permission to use, stop the server and run `python3 app.py import history.csv` in the same folder. Use the CSV header `id,date,usd`. Use the exact listing ID, ISO timestamp with offset (e.g. 2026-01-01T12:00:00Z), and decimal USD amount. Rows for each ID must precede existing history and run newest first. Import does not send alerts.

Run offline tests with `python3 -m unittest`. This build uses the Python standard library, SQLite and plain browser JavaScript.
