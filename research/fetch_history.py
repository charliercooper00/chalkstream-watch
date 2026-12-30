#!/usr/bin/env python3
"""Save daily river records since 1985, past rain and past rain forecasts, for build_river_model.py.

    python3 research/fetch_history.py history.json
"""
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta
import json
from pathlib import Path
import sys
import time
from urllib.request import Request, urlopen

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from collector import RAIN_POINTS, get_json

API = "https://environment.data.gov.uk/hydrology/"
WANTED = {"432130", "432210", "432310", "432420", "432520", "151816003", "152208202", "152208002"}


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


END = (date.today() - timedelta(days=6)).isoformat()
out = {"river": {}, "rain": {}, "forecast": {}}
jobs = []
for station in get_json(API + "id/stations?lat=51.07&long=-1.65&dist=45&_limit=1000").get("items", []):
    for code in WANTED.intersection(map(str, as_list(station.get("wiskiID")))):
        for measure in as_list(station.get("measures")):
            name = measure.get("@id", "").rsplit("/", 1)[-1]
            if "-flow-m-86400" in name:
                jobs.append((code, name))
with ThreadPoolExecutor(max_workers=3) as pool:
    out["river"] = dict(pool.map(readings, jobs))
for river, (lat, lon) in RAIN_POINTS.items():
    where = f"?latitude={lat}&longitude={lon}&timezone=Europe%2FLondon"
    got = fetch("https://archive-api.open-meteo.com/v1/archive" + where + f"&start_date=1985-01-01&end_date={END}&daily=precipitation_sum,et0_fao_evapotranspiration")
    out["rain"][river] = got.get("daily", {})
    names = ",".join(f"precipitation_previous_day{n}" for n in range(1, 6))
    got = fetch("https://previous-runs-api.open-meteo.com/v1/forecast" + where + f"&start_date=2024-02-01&end_date={END}&hourly=" + names)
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
Path(sys.argv[1]).write_text(json.dumps(out, separators=(",", ":")), encoding="utf-8")
