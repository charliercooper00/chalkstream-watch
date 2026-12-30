#!/usr/bin/env python3
"""Print daily river records and rainfall as compressed text, for testing a forecast against past years."""
import base64
from concurrent.futures import ThreadPoolExecutor
import gzip
import json
from pathlib import Path
import sys
import time
from urllib.request import Request, urlopen

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from collector import get_json

API = "https://environment.data.gov.uk/hydrology/"
RAIN_POINTS = {
    "Hampshire Avon": (51.12, -1.79), "Nadder": (51.07, -1.97), "Wylye": (51.13, -1.98), "Bourne": (51.14, -1.72),
    "Ebble": (51.03, -1.86), "Test": (51.11, -1.49), "Itchen": (51.05, -1.31),
}
WANTED = {
    "432130", "432170", "432210", "432310", "432330", "F432405_FW", "432403", "432420", "432505", "432520",
    "151816002", "151816003", "151807003", "151805003", "152204002", "152208202", "152208002",
}


def as_list(value):
    return value if isinstance(value, list) else [value] if value else []


def fetch(url):
    for attempt in range(4):
        try:
            with urlopen(Request(url, headers={"User-Agent": "ChalkstreamWatch/0.1 environmental portfolio"}), timeout=90) as response:
                return json.load(response)
        except Exception as exc:
            print("retry", type(exc).__name__, exc)
            time.sleep(5 * (attempt + 1))
    return {}


def readings(job):
    code, name = job
    url = API + "id/measures/" + name + "/readings?_limit=100000&mineq-date=1985-01-01"
    try:
        items = get_json(url).get("items", [])
    except Exception as exc:
        return f"{code} {name}", {"error": str(exc)}
    kind = "flow" if "-flow-" in name else "level"
    return f"{code} {kind}", {row["date"]: row["value"] for row in items if row.get("value") is not None}


out = {"river": {}, "rain": {}, "forecast": {}}
jobs = []
for station in get_json(API + "id/stations?lat=51.07&long=-1.65&dist=45&_limit=1000").get("items", []):
    for code in WANTED.intersection(map(str, as_list(station.get("wiskiID")))):
        for measure in as_list(station.get("measures")):
            name = measure.get("@id", "").rsplit("/", 1)[-1]
            if "-flow-m-86400" in name or "-level-max-86400" in name:
                jobs.append((code, name))
with ThreadPoolExecutor(max_workers=3) as pool:
    out["river"] = dict(pool.map(readings, jobs))
for river, (lat, lon) in RAIN_POINTS.items():
    where = f"?latitude={lat}&longitude={lon}&timezone=Europe%2FLondon"
    got = fetch("https://archive-api.open-meteo.com/v1/archive" + where + "&start_date=1985-01-01&end_date=2026-12-24&daily=precipitation_sum,et0_fao_evapotranspiration")
    out["rain"][river] = got.get("daily", {})
    names = ",".join(f"precipitation_previous_day{n}" for n in range(1, 6))
    got = fetch("https://previous-runs-api.open-meteo.com/v1/forecast" + where + "&start_date=2024-02-01&end_date=2026-12-24&hourly=" + names)
    hourly, days = got.get("hourly", {}), {}
    for i, at in enumerate(hourly.get("time", [])):
        row = days.setdefault(at[:10], [0] * 5)
        for n in range(5):
            value = hourly[f"precipitation_previous_day{n + 1}"][i]
            row[n] = None if value is None or row[n] is None else round(row[n] + value, 2)
    out["forecast"][river] = days
    time.sleep(2)
for group, records in out.items():
    print(group, {key: len(value.get("time", value)) for key, value in records.items()})
text = base64.b64encode(gzip.compress(json.dumps(out, separators=(",", ":")).encode())).decode()
for i in range(0, len(text), 4000):
    print("DATA", text[i:i + 4000])
