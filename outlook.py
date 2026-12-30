"""What a river's flow means for the time of year, and whether it is likely to rise in the next few days.

The numbers come from data/river-model.json, made by research/build_river_model.py from past records.
"""
from datetime import date, datetime, timedelta, timezone
import json
import math
from pathlib import Path

MODEL = Path(__file__).parent / "data" / "river-model.json"
DAYS_AHEAD = 4
# Changes in the logarithm of flow, so 0.1 is about 10%. The limits were chosen and tested on past years.
LIKELY, QUIET = 0.1, 0.03
FEATURES = ("flow", "flow_1", "flow_3", "flow_7", "sin", "cos", "rain_0", "rain_1", "rain_7", "rain_30", "next_1", "next_2", "next_3", "next_4",
            "next_flow", "next_rain", "next_sin", "next_cos", "next_squared")


def features(flow, rain, day):
    """The model's inputs for one day, or None if any are missing. Both arguments map dates to daily values."""
    try:
        logs = [math.log(flow[day - timedelta(days=n)]) for n in (0, 1, 3, 7)]
        past = [rain[day - timedelta(days=n)] for n in range(30)]
        ahead = [rain[day + timedelta(days=n)] for n in range(1, DAYS_AHEAD + 1)]
        if any(not math.isfinite(value) for value in past + ahead):
            return None
    except (KeyError, ValueError, TypeError):
        return None
    angle, coming = day.timetuple().tm_yday * 2 * math.pi / 365.25, sum(ahead)
    now, month, sin, cos = logs[0], sum(past), math.sin(angle), math.cos(angle)
    return [now, now - logs[1], now - logs[2], now - logs[3], sin, cos, past[0], past[1], sum(past[:7]), month, *ahead,
            coming * now, coming * month, coming * sin, coming * cos, coming ** 2]


def expected_change(model, values):
    return model["start"] + sum(w * (v - m) for w, v, m in zip(model["weights"], values, model["means"]))


def water_days(history):
    """Mean flow for each complete water day, which runs from 09:00 to 09:00 GMT and takes the date it starts on."""
    days = {}
    for row in history:
        stamp = datetime.fromisoformat(row["observed_at"].replace("Z", "+00:00"))
        if stamp.tzinfo is None:
            stamp = stamp.replace(tzinfo=timezone.utc)
        days.setdefault((stamp.astimezone(timezone.utc) - timedelta(hours=9)).date(), []).append(row["value"])
    return {day: sum(values) / len(values) for day, values in days.items() if len(values) >= 80}


def season(entry, flow, day):
    """Low, normal or high against the same fortnight or so in past years."""
    part = min(2, (day.day - 1) // 10)
    low, high = entry["season"][(day.month - 1) * 3 + part]
    return {"label": "Low" if flow < low else "High" if flow > high else "Normal", "when": ("early ", "mid ", "late ")[part] + day.strftime("%B"),
            "low": low, "high": high, "since": entry["since"]}


def add_outlooks(records, rain, now, model=None):
    """Adds the time of year to flow gauges and returns {river: outlook}. rain is {river: {date: mm}}."""
    model = model or json.loads(MODEL.read_text(encoding="utf-8"))
    outlooks, today = {}, now.date()
    for record in records:
        record.pop("season", None)  # A reading kept from an earlier run brings its old one.
        entry = model.get(record["station_id"])
        if not entry or record["parameter"] != "flow" or record.get("statistic") == "daily mean":
            continue
        flow = water_days(record.get("history") or [])
        latest = max(flow, default=None)
        # A day that ended more than about two days ago says little about the river now.
        if latest is None or (today - latest).days > 3:
            continue
        record["season"] = season(entry, flow[latest], latest)
        values = features(flow, rain.get(record["river"]) or {}, latest) if entry.get("rise") else None
        if values:
            change = expected_change(entry["rise"], values)
            outlooks[record["river"]] = {"label": "likely" if change > LIKELY else "quiet" if change < QUIET else "slight", "by": (latest + timedelta(days=DAYS_AHEAD)).isoformat(), "change": round(change, 3)}
    return outlooks
