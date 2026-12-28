"""Personal feed reader. Keep price evidence scoped to one source listing."""
import concurrent.futures
import csv
import datetime as dt
import email.utils
import hashlib
import json
import os
import re
import sqlite3
import statistics
import time
import urllib.request
import xml.etree.ElementTree as ET
from decimal import Decimal
from urllib.parse import urlsplit

DB = os.getenv("UNDERTAG_DB", "undertag.sqlite")
SOURCES = {
    "Slickdeals": ("https://slickdeals.net/forums/external.php?type=RSS2&forumids=9", 300),
    "Ben's Bargains": ("https://bensbargains.com/rss/", 900),
    "Meh": ("https://meh.com/feed.json", 1800),
    "Woot": ("https://developer.woot.com/feed/All?page=1", 900),
}
KEY = os.getenv("WOOT_API_KEY")
DAY = 86400


class ClosingConnection(sqlite3.Connection):
    def __exit__(self, *args):
        try:
            return super().__exit__(*args)
        finally:
            self.close()


def connect():
    db = sqlite3.connect(DB, timeout=15, factory=ClosingConnection)
    db.row_factory = sqlite3.Row
    return db


def setup():
    with connect() as db:
        db.executescript("""
        pragma journal_mode=WAL;
        create table if not exists offers(
          id text primary key, source text, title text, url text, image text,
          published integer, seen integer, saved integer default 0, active integer default 1);
        create table if not exists history(
          id text, stamp integer, price integer, primary key(id,stamp));
        create table if not exists scans(
          source text primary key, checked integer, success integer, count integer, error text);
        create table if not exists rules(
          id integer primary key, keyword text, ceiling integer, lows integer);
        create table if not exists alerts(
          id integer primary key, item text, stamp integer, price integer, reason text,
          unique(item,stamp));
        """)


def cents(value):
    n = Decimal(str(value).replace(",", "")) * 100
    if n != int(n) or not 0 < n <= 100000000:
        raise ValueError("Invalid USD amount")
    return int(n)


def headline(title):
    # Ignore ambiguous multi-price headlines and coupons.
    title = re.sub(r'\bor on \$35\+', '', title, flags=re.I)
    matches = re.findall(r'\$([\d,]+(?:\.\d+)?)', title)
    if len(matches) != 1 or re.search(
        r'\$[\d,.]+\s*(?:off\b|back\b|gift card|/mo|per month|credit|\+\d)|'
        r'\b(?:save|spend|over|orders? of|up to)\s*\$|\bexpired\b', title, re.I):
        return None
    try:
        return cents(matches[0])
    except (ValueError, ArithmeticError):
        return None


def unpack(source, raw):
    if source == "Woot":
        for o in json.loads(raw)["Items"]:
            p = o["SalePrice"]
            if o["IsSoldOut"] or p["Minimum"] != p["Maximum"]:
                continue
            yield (o["OfferId"], o["Title"]+" · "+(o.get("Condition") or "Unspecified"),
                   o["Url"], o.get("Photo"), dt.datetime.fromisoformat(o["StartDate"]),
                   cents(p["Minimum"]))
    elif source == "Meh":
        for o in json.loads(raw)["items"]:
            yield (o["id"], o["title"], o["url"], o.get("image"),
                   dt.datetime.fromisoformat(o["date_published"]), headline(o["title"]))
    else:
        if b'<!DOCTYPE' in raw.upper():
            raise ValueError("Unexpected XML declaration")
        for o in ET.fromstring(raw).findall("./channel/item"):
            title, url = o.findtext("title").strip(), o.findtext("link").strip()
            html = o.findtext("{http://purl.org/rss/1.0/modules/content/}encoded") or o.findtext("description","")
            m = re.search(r'<img[^>]* src="(?:https:)?(//[^"]+)"', html)
            uid = re.search(r'/f/(\d+)', url)
            yield (uid[1] if uid else o.findtext("guid") or url, title, url,
                   "https:"+m[1] if m else "", email.utils.parsedate_to_datetime(o.findtext("pubDate")),
                   headline(title))


def fetch(source):
    headers = {"User-Agent": "UnderTag/1.0 (personal feed reader)"}
    if source == "Woot":
        headers["x-api-key"] = KEY
    with urllib.request.urlopen(urllib.request.Request(SOURCES[source][0], headers=headers), timeout=18) as response:
        raw = response.read(4000000)
    rows = {}
    for uid, title, url, image, published, price in unpack(source, raw):
        if urlsplit(url).scheme != "https":
            continue
        key = hashlib.sha256((source+"|"+uid).encode()).hexdigest()[:24]
        rows[key] = (key, source, title, url, image or "", int(published.timestamp()), price)
    if not rows:
        raise ValueError("No usable listings")
    return rows.values()


def label(prices):
    if len(prices) < 2:
        return ""
    low, current = min(prices[:-1]), prices[-1]
    if current < low:
        return "New low"
    if current == low and prices[-2] > low:
        return "Matched low"
    if low < current <= low * 1.05:
        return "Near low"
    return ""


def observe(db, row, now):
    key, source, title, url, image, published, price = row
    db.execute("""insert into offers(id,source,title,url,image,published,seen) values(?,?,?,?,?,?,?)
        on conflict(id) do update set title=excluded.title,url=excluded.url,image=excluded.image,
        seen=excluded.seen,active=1""", (*row[:-1], now))
    prices = [p[0] for p in db.execute("select price from history where id=? order by stamp", (key,))]
    if price is None:
        db.execute("update offers set active=2 where id=?", (key,))
        return
    if prices and prices[-1] == price:
        return
    db.execute("insert into history values(?,?,?)", (key, now, price))
    status = label(prices+[price])
    reasons = [status] if status in ("New low", "Matched low") else []
    for rule in db.execute("select * from rules"):
        if (rule["keyword"].casefold() in title.casefold() and
            (not rule["ceiling"] or price <= rule["ceiling"]) and
            (not rule["lows"] or status in ("New low", "Matched low")) and
            (not prices or price < prices[-1])):
            reasons.append(rule["keyword"] or "Price target")
    if reasons:
        db.execute("insert or ignore into alerts(item,stamp,price,reason) values(?,?,?,?)",
                   (key, now, price, " · ".join(reasons)))


def scan(source):
    now = int(time.time())
    try:
        rows = fetch(source)
        with connect() as db:
            db.execute("update offers set active=0 where source=?", (source,))
            for row in rows:
                observe(db, row, now)
            db.execute("replace into scans values(?,?,?,?,null)", (source, now, now, len(rows)))
    except Exception as exc:
        with connect() as db:
            db.execute("""insert into scans(source,checked,error) values(?,?,?)
                on conflict(source) do update set checked=excluded.checked,error=excluded.error""",
                       (source, now, str(exc)[:160]))


def scheduler():
    with concurrent.futures.ThreadPoolExecutor(4) as pool:
        while True:
            with connect() as db:
                last = dict(db.execute("select source,checked from scans"))
            due = [s for s, (_, interval) in SOURCES.items() if (s != "Woot" or KEY)
                   and time.time()-last.get(s,0) >= interval]
            list(pool.map(scan, due))
            time.sleep(10)


def history(db, key):
    return [list(r) for r in db.execute("select stamp,price from history where id=? order by stamp", (key,))]


def stats(points, now, seen=None):
    prices = [p for t,p in points]
    if not prices:
        return {}
    lows = {}
    for days in (1,7,30,90,180,365):
        start = now-days*DAY
        values = [p for t,p in points if t >= start]
        if seen and seen >= start:
            values.append(prices[-1])
        lows[days] = min(values) if values else None
    return dict(low=min(prices), high=max(prices), previous=prices[-2] if len(prices)>1 else None,
                previousLow=min(prices[:-1],default=None), median=statistics.median(prices),
                average=statistics.mean(prices), first=points[0][0], lows=lows, status=label(prices))


def snapshot(db):
    now = int(time.time())
    health = {r["source"]:dict(r) for r in db.execute("select * from scans")}
    for source, (_, interval) in SOURCES.items():
        h = health.setdefault(source, {"source":source})
        h["interval"] = interval
        h["state"] = ("Key needed" if source=="Woot" and not KEY else "Retrying" if h.get("error")
                      else "Starting" if not h.get("success") else "Stale" if now-h["success"]>interval*2 else "Online")
    items = []
    for r in db.execute("select * from offers where active>0 or saved=1 order by published desc"):
        points = history(db,r["id"])
        item = dict(r)
        item["live"] = bool(r["active"] and health[r["source"]]["state"]=="Online")
        item["price"] = points[-1][1] if points and r["active"]==1 else None
        item["status"] = label([p for _,p in points]) if item["price"] and item["live"] else ""
        items.append(item)
    return dict(items=items, sources=list(health.values()),
                rules=[dict(r) for r in db.execute("select * from rules")],
                alerts=[dict(r) for r in db.execute("""select a.*,o.title,o.url from alerts a join offers o
                on o.id=a.item order by a.id desc limit 100""")])


def backfill(path):
    with open(path, encoding="utf-8-sig") as f, connect() as db:
        for row in csv.DictReader(f):
            key = row["id"]
            first = db.execute("select min(stamp) from history where id=?", (key,)).fetchone()[0]
            stamp = dt.datetime.fromisoformat(row["date"])
            if not stamp.tzinfo or not first or stamp.timestamp() >= first:
                raise ValueError("Use an existing priced ID and earlier timestamp with timezone, newest first")
            db.execute("insert into history values(?,?,?)", (key, int(stamp.timestamp()), cents(row["usd"])))

