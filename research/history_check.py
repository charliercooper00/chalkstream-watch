#!/usr/bin/env python3
"""List how many years of daily flow and level the EA Hydrology API holds for the rivers the app follows."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from collector import get_json

API = "https://environment.data.gov.uk/hydrology/"
RIVERS = ("Avon", "Nadder", "Wylye", "Bourne", "Ebble", "Test", "Itchen")


def as_list(value):
    return value if isinstance(value, list) else [value] if value else []


def span(measure):
    url = measure["@id"].replace("http://", "https://", 1) + "/readings?_limit=1&_sort="
    first, last = (get_json(url + order).get("items") or [{}] for order in ("date", "-date"))
    return first[0].get("date"), last[0].get("date")


def describe(job):
    station, measure = job
    try:
        dates = span(measure)
    except Exception as exc:
        dates = (type(exc).__name__, "")
    return (str(station.get("riverName")), str(station.get("label")), str(station.get("wiskiID")), measure["@id"].rsplit("/", 1)[1], *map(str, dates))


stations = get_json(API + "id/stations?lat=51.07&long=-1.65&dist=45&_limit=1000").get("items", [])
print(len(stations), "stations nearby")
jobs = []
for station in stations:
    if not any(name in str(station.get("riverName")) for name in RIVERS):
        continue
    for measure in as_list(station.get("measures")):
        name = measure.get("@id", "")
        if ("-flow-m-86400" in name or "-level-max-86400" in name or "-level-m-86400" in name):
            jobs.append((station, measure))
print(len(jobs), "daily measures")
with ThreadPoolExecutor(max_workers=3) as pool:
    for row in sorted(pool.map(describe, jobs)):
        print(" | ".join(row))
