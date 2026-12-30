"""Storm overflows that discharge into the rivers the app follows, from the water companies' live feeds.

data/overflows.json lists which overflow belongs to which river. It was matched by hand from the Environment Agency's
2025 annual returns, which name each site and its catchment, and leaves out tidal water and discharges to the ground.
"""
from datetime import datetime, timedelta, timezone
import json
from pathlib import Path
import sys
from urllib.parse import urlencode

PLACES = Path(__file__).parent / "data" / "overflows.json"
FEEDS = {
    "Wessex Water": "https://services.arcgis.com/3SZ6e0uCvPROr4mS/arcgis/rest/services/Wessex_Water_Storm_Overflow_Activity/FeatureServer/0",
    "Southern Water": "https://services-eu1.arcgis.com/6qJmARkS2dt2IjVA/arcgis/rest/services/SouthernWater_StormOverflowActivity_PROD_view/FeatureServer/0",
}
COMPANY = {"Test": "Southern Water", "Itchen": "Southern Water"}  # Every other river is Wessex Water's.
RUNNING, STOPPED = 1, 0  # -1 means the monitor is offline.
RECENT = timedelta(days=7)


def stamp(value):
    """The feeds give times in milliseconds since 1970, UTC."""
    return datetime.fromtimestamp(value / 1000, timezone.utc) if isinstance(value, (int, float)) and value > 0 else None


def text(moment):
    return moment.isoformat(timespec="seconds") if moment else None


def summarise(rows, places, now):
    """{river: how many overflows are watched, how many are offline, and each discharge now or in the last week}."""
    found = {str(row.get("Id")): row for row in rows}
    rivers = {}
    for site, place in places.items():
        river = rivers.setdefault(place["river"], {"watched": 0, "offline": 0, "events": []})
        row = found.get(site)
        if not row or row.get("Status") not in (RUNNING, STOPPED):
            river["offline"] += 1
            continue
        river["watched"] += 1
        start, end = stamp(row.get("LatestEventStart")), stamp(row.get("LatestEventEnd"))
        if row["Status"] == RUNNING:
            river["events"].append({"name": place["name"], "start": text(start or stamp(row.get("StatusStart"))), "end": None})
        elif end and now - end <= RECENT:
            river["events"].append({"name": place["name"], "start": text(start), "end": text(end)})
    for river in rivers.values():
        river["events"].sort(key=lambda event: (event["end"] is None, event["end"] or event["start"] or ""), reverse=True)
    return rivers


def read_feed(url, get_json):
    """Every overflow in the feed and when the company last updated it."""
    about, rows = get_json(url + "?f=json"), []
    while True:
        page = get_json(url + "/query?" + urlencode({"where": "1=1", "outFields": "Id,Status,StatusStart,LatestEventStart,LatestEventEnd", "returnGeometry": "false",
                                                     "orderByFields": "Id", "resultOffset": len(rows), "f": "json"}))
        # These services report faults inside an ordinary reply.
        if "error" in page or "features" not in page:
            raise ValueError("Feed returned an error")
        rows += [feature["attributes"] for feature in page["features"]]
        if not page.get("exceededTransferLimit") or not page["features"]:
            break
    if not rows:
        raise ValueError("Feed is empty")
    return rows, stamp((about.get("editingInfo") or {}).get("dataLastEditDate"))


def collect_sewage(earlier, get_json, now=None):
    """The latest for every river. A river whose feed fails keeps its earlier answer, with the time it was checked."""
    now, result = now or datetime.now(timezone.utc), dict(earlier or {})
    places = json.loads(PLACES.read_text(encoding="utf-8"))
    for company, url in FEEDS.items():
        try:
            rows, updated = read_feed(url, get_json)
            mine = {site: place for site, place in places.items() if COMPANY.get(place["river"], "Wessex Water") == company}
            for river, summary in summarise(rows, mine, now).items():
                result[river] = {"company": company, "checked": text(now), "updated": text(updated), **summary}
        except Exception as exc:
            print(f"{company} overflows unavailable: {type(exc).__name__}", file=sys.stderr)
    return result
