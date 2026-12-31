#!/usr/bin/env python3
"""Fetch a centrally cached, public EA snapshot; never invent missing observations."""
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import date, datetime, timedelta, timezone
import json
import math
from pathlib import Path
import sys
import time
from urllib.error import HTTPError, URLError
from urllib.parse import urlparse, urlencode
from urllib.request import Request, urlopen

from outlook import add_outlooks
from sewage import collect_sewage
from water import collect_water

BASE = "https://environment.data.gov.uk/flood-monitoring/"
STATIONS = {
    "43165": ("Hampshire Avon", "level"), "43113": ("Hampshire Avon", "level"),
    "43108": ("Nadder", "level"), "43109": ("Nadder", "level"),
    "43111": ("Wylye", "level"), "43116": ("Wylye", "level"),
    "43157": ("Bourne", "level"), "43158": ("Bourne", "level"),
    "43120": ("Ebble", "level"), "43177": ("Ebble", "level"),
    "432310": ("Wylye", "flow"), "432520": ("Ebble", "flow"),
    "E13810": ("Test", "level"), "E13533": ("Test", "level"), "E13363": ("Test", "level"), "3327SE": ("Test", "flow"),
    "3101SE": ("Itchen", "level"), "E12450": ("Itchen", "level"), "E12430": ("Itchen", "level"), "E12446": ("Itchen", "flow"),
}
CATALOGUE = BASE + "id/stations?lat=51.07&long=-1.60&dist=50&_limit=1000"
HYDROLOGY = {
    "432130": ("Hampshire Avon", "Amesbury", "ea442d7a-f666-450a-a04f-449b7aec9edb"),
    "432210": ("Nadder", "Wilton", "439b85d9-21c4-4ae9-839f-5b31d1625aba"),
    "432420": ("Bourne", "Salisbury Bourne", "6ca98855-a69f-458b-b798-6283f7644857"),
}


# One point per river, the same as RIVER_POINTS in conditions.mjs. The weather model's squares are several km across.
RAIN_POINTS = {
    "Hampshire Avon": (51.12, -1.79), "Nadder": (51.07, -1.97), "Wylye": (51.13, -1.98), "Bourne": (51.14, -1.72),
    "Ebble": (51.03, -1.86), "Test": (51.11, -1.49), "Itchen": (51.05, -1.31),
}


def get_json(url):
    if urlparse(url).hostname not in ("environment.data.gov.uk", "api.open-meteo.com", "services.arcgis.com", "services-eu1.arcgis.com"):
        raise ValueError("Unexpected API host")
    url = url.replace("http://", "https://", 1)
    req = Request(url, headers={"User-Agent": "ChalkstreamWatch/0.1 environmental portfolio", "Accept": "application/json"})
    for attempt in range(3):
        try:
            with urlopen(req, timeout=60) as response:
                return json.load(response)
        except (HTTPError, URLError, TimeoutError, ConnectionError) as exc:
            transient = (isinstance(exc, HTTPError) and exc.code in (408, 429, 500, 502, 503, 504)) or (not isinstance(exc, HTTPError))
            if not transient or attempt == 2:
                raise
            delay = 2 ** attempt
            if isinstance(exc, HTTPError) and exc.headers:
                retry_after = exc.headers.get("Retry-After", "")
                if retry_after.isdigit():
                    delay = min(30, max(delay, int(retry_after)))
            time.sleep(delay)


def choose_measure(station, parameter):
    measures = station.get("measures", [])
    if isinstance(measures, dict):
        measures = [measures]
    candidates = [m for m in measures if m.get("parameter") == parameter and m.get("period") == 900
                  and (parameter != "level" or m.get("qualifier") == "Stage")
                  and m.get("unitName") in (("m", "mASD") if parameter == "level" else ("m3/s",))]
    return min(candidates, key=lambda m: (m.get("unitName") != "mASD", m.get("@id", ""))) if candidates else None


def parse_reading(items):
    if isinstance(items, dict):
        items = [items]
    valid = []
    for row in items or []:
        value, at = row.get("value"), row.get("dateTime")
        if isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value) and isinstance(at, str):
            try:
                stamp = datetime.fromisoformat(at.replace("Z", "+00:00"))
                if stamp.tzinfo is not None:
                    valid.append((stamp, row))
            except ValueError:
                pass
    return max(valid, key=lambda x: x[0])[1] if valid else None


def parse_history(items):
    """Normalise valid UTC-dated values, deduplicating timestamps chronologically."""
    if isinstance(items, dict):
        items = [items]
    readings = {}
    for row in items or []:
        valid = parse_reading([row])
        if valid:
            stamp = datetime.fromisoformat(valid["dateTime"].replace("Z", "+00:00"))
            readings[stamp] = {"observed_at": stamp.astimezone(timezone.utc).isoformat(), "value": valid["value"]}
    return [readings[stamp] for stamp in sorted(readings)]


def parse_hydrology(items):
    """Preserve EA's original timestamps and quality; their documented zone is GMT."""
    rows = {}
    for row in items or []:
        value, stamp = row.get("value"), row.get("dateTime")
        if isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value) and isinstance(stamp, str):
            try:
                datetime.fromisoformat(stamp.replace("Z", "+00:00"))
            except ValueError:
                continue
            rows[stamp] = {"observed_at": stamp, "value": value, "quality": row.get("quality"), "completeness": row.get("completeness"), "qcode": row.get("qcode")}
    return [rows[key] for key in sorted(rows)]


def collect_hydrology(wiski, river, label, guid, period, since):
    daily = period == 86400
    code = "m-86400" if daily else "i-900"
    measure = f"https://environment.data.gov.uk/hydrology/id/measures/{guid}-flow-{code}-m3s-qualified"
    result = {"river": river, "station_id": wiski, "station": label, "parameter": "flow", "unit": "m3/s", "period_seconds": period,
              "measure_id": measure, "source": "EA Hydrology API", "timestamp_zone": "GMT", "statistic": "daily mean" if daily else "instantaneous",
              "measurement": None, "problem": None, "history": [], "history_problem": None}
    try:
        latest = get_json(measure + "/readings?latest")
        rows = parse_hydrology(latest.get("items", []))
        result["measurement"] = rows[-1] if rows else None
        if not rows:
            result["problem"] = "No latest reading returned."
    except Exception as exc:
        result["problem"] = "Reading unavailable: " + type(exc).__name__
    try:
        query = urlencode({"mineq-date": since.date().isoformat(), "_sort": "dateTime", "_limit": 10000})
        response = get_json(measure + "/readings?" + query)
        items = response.get("items", [])
        if response.get("meta", {}).get("next") or len(items) >= 10000:
            raise RuntimeError("History may be truncated")
        result["history"] = parse_hydrology(items)
        if not result["history"]:
            result["history_problem"] = "No history returned for the requested period."
    except Exception as exc:
        result["history_problem"] = "Historical readings unavailable: " + type(exc).__name__
    return result


def retain_previous_on_error(records, previous):
    """Keep explicitly labelled earlier data when a particular request fails."""
    def key(record):
        return (record.get("station_id"), record.get("parameter"), record.get("source"), record.get("statistic"), record.get("measure_id"))
    saved = {key(item): item for item in previous.get("stations", [])}
    for record in records:
        old = saved.get(key(record), {})
        if record.get("problem") and record.get("measurement") is None and old.get("measurement"):
            record["measurement"] = old["measurement"]
            record["measurement_cached"] = True
            record["problem"] += "; showing earlier cached observation"
        if record.get("history_problem") and not record.get("history") and old.get("history"):
            record["history"] = old["history"]
            record["history_problem"] += "; showing earlier cached history"
    return records


def missing_station(station_id, river, parameter):
    """One withdrawn gauge should show as unavailable, not stop every other river updating."""
    return {"river": river, "station_id": station_id, "station": "Station " + station_id, "parameter": parameter,
            "measurement": None, "problem": "Station not found in the Environment Agency catalogue.",
            "history": [], "history_problem": "No history available."}


def parse_range(scale):
    """EA's typical low and high for a level gauge, on the same scale as its readings, or None."""
    if not isinstance(scale, dict):
        return None
    low, high, datum = (scale.get(name) for name in ("typicalRangeLow", "typicalRangeHigh", "datum"))
    if not all(isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v) for v in (low, high)):
        return None
    # A few ranges (Stockbridge Side, for one) are given above sea level although the readings are not.
    if isinstance(datum, (int, float)) and 0 < datum <= low:
        low, high = low - datum, high - datum
    return {"low": round(low, 3), "high": round(high, 3)} if high > low else None


def typical_range(station_id, earlier, today):
    """Ranges change rarely, so ask for each one weekly and keep the earlier answer if a request fails."""
    if earlier and (today - datetime.fromisoformat(earlier["checked"]).date()).days < 7:
        return earlier
    try:
        item = get_json(BASE + "id/stations/" + station_id)["items"]
        found = parse_range((item[0] if isinstance(item, list) else item).get("stageScale"))
    except Exception:
        return earlier
    return {**found, "checked": today.isoformat()} if found else None


def collect_station(station, river, parameter, since=None, earlier_range=None):
    measure = choose_measure(station, parameter)
    result = {"river": river, "station_id": str(station.get("stationReference")), "station": station.get("label"),
              "parameter": parameter, "latitude": station.get("lat"), "longitude": station.get("long"),
              "measurement": None, "problem": None, "history": [], "history_problem": None}
    if not measure:
        result["problem"] = "No suitable 15-minute measure in the station catalogue."
        return result
    result.update({"measure_id": measure.get("@id"), "unit": measure.get("unitName"), "qualifier": measure.get("qualifier"), "period_seconds": measure.get("period")})
    try:
        response = get_json(measure["@id"].replace("http://", "https://", 1) + "/readings?latest")
        row = parse_reading(response.get("items"))
        result["measurement"] = {"value": row["value"], "observed_at": row["dateTime"]} if row else None
        if row is None:
            result["problem"] = "No latest reading was returned."
    except Exception as exc:
        result["problem"] = "Reading unavailable: " + type(exc).__name__
    if parameter == "level":
        result["typical_range"] = typical_range(result["station_id"], earlier_range, datetime.now(timezone.utc).date())
    if since is not None:
        try:
            query = urlencode({"since": since.isoformat(), "_sorted": "", "_limit": 10000})
            history = get_json(measure["@id"].replace("http://", "https://", 1) + "/readings?" + query)
            if history.get("meta", {}).get("next"):
                raise RuntimeError("History is paginated; not displaying incomplete data")
            result["history"] = parse_history(history.get("items"))
            if not result["history"]:
                result["history_problem"] = "No history returned for the requested period."
        except Exception as exc:
            result["history_problem"] = "Historical readings unavailable: " + type(exc).__name__
    return result


def parse_rain(reply, rivers, today):
    """Daily rain totals per river, in the order asked for."""
    places = reply if isinstance(reply, list) else [reply]
    if len(places) != len(rivers):
        raise ValueError("Unexpected number of forecasts")
    result = {}
    for river, place in zip(rivers, places):
        daily = place["daily"]
        chances = daily.get("precipitation_probability_max") or [None] * len(daily["time"])
        days = [{"date": day, "mm": round(mm, 1), "chance": chance} for day, mm, chance in zip(daily["time"], daily["precipitation_sum"], chances)
                if isinstance(mm, (int, float)) and math.isfinite(mm) and mm >= 0]
        if sum(day["date"] >= today for day in days) < 3:
            raise ValueError("Forecast too short")
        result[river] = days
    return result


def collect_rain(earlier):
    """The rain forecast to show, and every daily total. Keeps the earlier forecast, with its own time, if the request fails."""
    now = datetime.now(timezone.utc)
    query = urlencode({"latitude": ",".join(str(p[0]) for p in RAIN_POINTS.values()), "longitude": ",".join(str(p[1]) for p in RAIN_POINTS.values()),
                       "daily": "precipitation_sum,precipitation_probability_max", "past_days": 32, "forecast_days": 6, "timezone": "Europe/London"}, safe=",/")
    try:
        rivers = parse_rain(get_json("https://api.open-meteo.com/v1/forecast?" + query), list(RAIN_POINTS), now.date().isoformat())
    except Exception as exc:
        print("Rain forecast unavailable: " + type(exc).__name__, file=sys.stderr)
        return earlier, {}
    # The page shows two days gone and the days ahead. The river outlook also needs the past month.
    since = (now.date() - timedelta(days=2)).isoformat()
    shown = {river: [day for day in days if day["date"] >= since] for river, days in rivers.items()}
    return ({"made_at": now.isoformat(), "source": "Open-Meteo.com, CC BY 4.0", "rivers": shown},
            {river: {date.fromisoformat(day["date"]): day["mm"] for day in days} for river, days in rivers.items()})


def main():
    data = get_json(CATALOGUE)
    if data.get("meta", {}).get("next"):
        raise RuntimeError("Catalogue is paginated; extend the collector before publishing.")
    stations = {str(s.get("stationReference")): s for s in data.get("items", [])}
    missing = set(STATIONS) - stations.keys()
    if missing:
        print("Catalogue missing expected stations: " + ", ".join(sorted(missing)), file=sys.stderr)
    if missing == set(STATIONS):
        raise RuntimeError("Catalogue contains none of the expected stations.")
    since = datetime.now(timezone.utc) - timedelta(days=28)
    target = Path(__file__).parent / "data" / "snapshot.json"
    try:
        previous = json.loads(target.read_text(encoding="utf-8"))
        ranges = {item["station_id"]: item.get("typical_range") for item in previous["stations"] if item["parameter"] == "level"}
    except (OSError, ValueError, TypeError, KeyError):
        previous, ranges = {}, {}
    with ThreadPoolExecutor(max_workers=2) as executor:
        futures = [executor.submit(collect_station, stations[sid], river, parameter, since, ranges.get(sid)) for sid, (river, parameter) in STATIONS.items() if sid in stations]
        futures += [executor.submit(collect_hydrology, wid, river, label, guid, period, since)
                    for wid, (river, label, guid) in HYDROLOGY.items() for period in (900, 86400)]
        records = [f.result() for f in as_completed(futures)]
    records += [missing_station(sid, *STATIONS[sid]) for sid in missing]
    rain, daily_rain = collect_rain(previous.get("rain"))
    if not any(r["measurement"] for r in records):
        raise RuntimeError("No observations retrieved; existing snapshot preserved.")
    records = retain_previous_on_error(records, previous)
    try:
        outlook = add_outlooks(records, daily_rain, datetime.now(timezone.utc))
    except Exception as exc:  # An extra, so a fault here must not stop the readings.
        print("River outlook unavailable: " + type(exc).__name__, file=sys.stderr)
        outlook = {}
    sewage = collect_sewage(previous.get("sewage"), get_json)
    water = collect_water(previous.get("water"), get_json)
    snapshot = {"generated_at": datetime.now(timezone.utc).isoformat(), "source": "Environment Agency flood and river level data from the real-time data API (Beta)",
                "licence": "https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/", "stations": sorted(records, key=lambda x: (x["river"], x["station"])), "rain": rain, "outlook": outlook, "sewage": sewage, "water": water}
    target.parent.mkdir(exist_ok=True)
    temp = target.with_suffix(".tmp")
    temp.write_text(json.dumps(snapshot, separators=(",", ":")) + "\n", encoding="utf-8")
    temp.replace(target)
    print(f"Saved {len(records)} measures; {sum(r['measurement'] is not None for r in records)} with readings to {target}")
    print("Rain (mm): " + ("; ".join(f"{river} " + ", ".join(f"{d['date'][5:]} {d['mm']}" for d in days) for river, days in rain["rivers"].items()) if rain else "none"))
    print("Outlook: " + ("; ".join(f"{river} {o['label']} by {o['by']} ({o['change']:+})" for river, o in outlook.items()) or "none"))
    print("Sewage: " + "; ".join(f"{river} {len(s['events'])} in a week, {s['watched']} watched, {s['offline']} offline" for river, s in sewage.items()))
    print("Water: " + ("; ".join(f"{river} {w['value']} C at {w['observed_at']}, warmest {w['warmest']}" for river, w in water.items()) or "none"))
    print("Time of year: " + "; ".join(f"{r['station']} {r['season']['label']}" for r in records if r.get("season")))


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(f"Snapshot not updated: {exc}", file=sys.stderr)
        raise SystemExit(1)
