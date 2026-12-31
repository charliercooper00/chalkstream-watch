"""Water temperature from the Environment Agency's river sensors.

Only two of the rivers have a sensor that is still reporting, and both are near the sea, so the page always says where.
Sensors are moved often: E05360A at Houghton on the Test stopped in May 2026.
"""
from datetime import datetime, timedelta, timezone
import sys
from urllib.parse import urlencode

SENSORS = {
    "Hampshire Avon": ("E03560A", "Knapp Mill, Christchurch"),
    "Itchen": ("E20007A", "Gaters Mill, near Southampton"),
}


def readings(items):
    """Usable (time, value) pairs in time order. The times are GMT."""
    found = {}
    for row in items or []:
        value, stamp = row.get("value"), row.get("dateTime")
        if row.get("quality") in ("Suspect", "Missing") or isinstance(value, bool) or not isinstance(value, (int, float)) or not -1 <= value <= 35:
            continue
        try:
            when = datetime.fromisoformat(stamp.replace("Z", "+00:00"))
        except (AttributeError, ValueError):
            continue
        found[when if when.tzinfo else when.replace(tzinfo=timezone.utc)] = value
    return sorted(found.items())


def collect_water(earlier, get_json, now=None):
    """The latest and warmest reading for each river. A sensor that cannot be read keeps its earlier answer."""
    now = now or datetime.now(timezone.utc)
    result = {}
    for river, (sensor, place) in SENSORS.items():
        query = urlencode({"mineq-date": (now - timedelta(days=2)).date().isoformat(), "_sort": "dateTime", "_limit": 2000})
        try:
            rows = readings(get_json(f"https://environment.data.gov.uk/hydrology/id/measures/{sensor}-temp-i-subdaily-C/readings?{query}").get("items"))
            if not rows:
                raise ValueError("No readings")
            latest, value = rows[-1]
            warmest, high = max((row for row in rows if latest - row[0] <= timedelta(hours=24)), key=lambda row: row[1])
            result[river] = {"place": place, "observed_at": latest.isoformat(), "value": value, "warmest": high, "warmest_at": warmest.isoformat()}
        except Exception as exc:  # An extra, so a fault here must not stop the readings.
            print(f"Water temperature unavailable for {river}: {type(exc).__name__}", file=sys.stderr)
            if river in (earlier or {}):
                result[river] = earlier[river]
    return result
