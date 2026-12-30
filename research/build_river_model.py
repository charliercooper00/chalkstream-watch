#!/usr/bin/env python3
"""Build data/river-model.json from past records and print how well it would have done.

    python3 research/fetch_history.py history.json
    python3 research/build_river_model.py history.json

The model is a ridge regression for the change in flow four days on. It learns from 1985 to 2023 and is tested on
later days, using the rain that was forecast at the time. It needs NumPy. Rivers that do poorly get no outlook.
"""
from datetime import date, timedelta
import json
import math
from pathlib import Path
import sys

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from outlook import DAYS_AHEAD, LIKELY, MODEL, QUIET, expected_change, features

# App gauge: river, and the daily record or records (added together) that match it.
GAUGES = {"432130": ("Hampshire Avon", ["432130"]), "432210": ("Nadder", ["432210"]), "432310": ("Wylye", ["432310"]), "432420": ("Bourne", ["432420"]),
          "432520": ("Ebble", ["432520"]), "3327SE": ("Test", ["151816003"]), "E12446": ("Itchen", ["152208202", "152208002"])}
TEST_FROM = date(2024, 1, 1)


def fit(rows, changes):
    x, y = np.array(rows), np.array(changes)
    mean, spread = x.mean(0), x.std(0)
    z = np.c_[np.ones(len(x)), (x - mean) / spread]
    w = np.linalg.solve(z.T @ z + 5 * np.eye(z.shape[1]), z.T @ y)
    return {"start": float(w[0]), "weights": [float(f"{v:.6g}") for v in w[1:] / spread], "means": [float(f"{v:.6g}") for v in mean]}


def seasons(flow):
    """The 28th and 72nd percentiles, the Environment Agency's band for normal flows, within 15 days of each third of a month."""
    bands = []
    for month in range(1, 13):
        for middle in (5, 15, 25):
            centre = date(2001, month, middle).timetuple().tm_yday
            near = [v for d, v in flow.items() if min(abs(d.timetuple().tm_yday - centre), 365 - abs(d.timetuple().tm_yday - centre)) <= 15]
            bands.append([float(f"{v:.3g}") for v in np.percentile(near, (28, 72))])
    return bands


def main():
    data, model = json.loads(Path(sys.argv[1]).read_text()), {}
    dated = lambda pairs: {date.fromisoformat(d): v for d, v in pairs if v is not None}
    for gauge, (river, codes) in GAUGES.items():
        parts = [dated(data["river"][code + " flow"].items()) for code in codes]
        flow = {d: total for d in parts[0] if all(d in p for p in parts) and (total := sum(p[d] for p in parts)) > 0}
        rain = dated(zip(data["rain"][river]["time"], data["rain"][river]["precipitation_sum"]))
        forecast = {date.fromisoformat(d): v for d, v in data["forecast"][river].items() if None not in v}
        learn, test = ([], []), ([], [])
        for day in sorted(flow):
            later = flow.get(day + timedelta(days=DAYS_AHEAD))
            if later is None:
                continue
            seen = rain
            if day >= TEST_FROM:
                # Past days as measured by the forecast model the day before, and each coming day as forecast from this one.
                seen = {day - timedelta(days=n): forecast.get(day - timedelta(days=n), [math.nan])[0] for n in range(30)}
                seen |= {day + timedelta(days=n): forecast.get(day + timedelta(days=n), [math.nan] * 5)[n - 1] for n in range(1, DAYS_AHEAD + 1)}
            values = features(flow, seen, day)
            if values:
                rows, changes = test if day >= TEST_FROM else learn
                rows.append(values); changes.append(math.log(later / flow[day]))
        rise = fit(*learn)
        guess, truth = np.array([expected_change(rise, row) for row in test[0]]), np.array(test[1])
        likely, quiet = guess > LIKELY, guess < QUIET
        better = 1 - np.abs(truth - guess).mean() / np.abs(truth).mean()
        right = (truth[likely] > 0).mean()
        keep = better > 0.1 and right > 0.7
        print(f"{river}: {len(truth)} days, error {100 * better:.0f}% below 'no change'; 'likely to rise' {likely.sum()} times, right {100 * right:.0f}%, "
              f"over 5% {100 * (truth[likely] > .05).mean():.0f}%; 'no real rise' {quiet.sum()} times, right {100 * (truth[quiet] <= .05).mean():.0f}%; {'kept' if keep else 'left out'}")
        model[gauge] = {"river": river, "since": min(flow).year, "season": seasons(flow), **({"rise": rise} if keep else {})}
    MODEL.write_text(json.dumps(model, separators=(",", ":")) + "\n", encoding="utf-8")


main()
