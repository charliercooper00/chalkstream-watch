from datetime import date, datetime, timedelta, timezone
import json
import unittest

from outlook import FEATURES, MODEL, add_outlooks, features, season, water_days

NOW = datetime(2026, 12, 30, 23, tzinfo=timezone.utc)


def history(value=lambda day: 5.0, start=datetime(2026, 12, 1, 9, tzinfo=timezone.utc), end=datetime(2026, 12, 30, 20, tzinfo=timezone.utc)):
    rows, at = [], start
    while at < end:
        rows.append({"observed_at": at.isoformat().replace("+00:00", "Z"), "value": value((at - timedelta(hours=9)).date())})
        at += timedelta(minutes=15)
    return rows


class OutlookTests(unittest.TestCase):
    def setUp(self):
        self.model = json.loads(MODEL.read_text())
        self.rain = {"Test": {date(2026, 11, 20) + timedelta(days=n): 0.0 for n in range(60)}}
        self.gauge = lambda rows, **more: {"station_id": "3327SE", "river": "Test", "parameter": "flow", "history": rows, **more}

    def test_a_water_day_runs_from_nine_and_must_be_nearly_complete(self):
        days = water_days(history())
        self.assertEqual((min(days), max(days)), (date(2026, 12, 1), date(2026, 12, 29)))

    def test_times_without_a_zone_are_gmt(self):
        rows = [{"observed_at": r["observed_at"].rstrip("Z"), "value": r["value"]} for r in history()]
        self.assertEqual(water_days(rows), water_days(history()))

    def test_the_season_uses_the_right_part_of_the_year(self):
        entry = {"season": [[n, n + 1] for n in range(36)], "since": 1985}
        self.assertEqual((season(entry, 34, date(2026, 12, 31))["label"], season(entry, 34, date(2026, 12, 31))["when"]), ("Low", "late December"))
        self.assertEqual(season(entry, 0.5, date(2026, 1, 1))["label"], "Normal")

    def test_heavy_rain_makes_a_rise_more_likely_than_dry_days(self):
        falling = lambda day: 12 - 0.1 * day.day
        dry = add_outlooks([self.gauge(history(falling))], self.rain, NOW)["Test"]
        wet_rain = {"Test": {**self.rain["Test"], **{date(2026, 12, 30) + timedelta(days=n): 25.0 for n in range(4)}}}
        wet = add_outlooks([self.gauge(history(falling))], wet_rain, NOW)["Test"]
        self.assertEqual((dry["label"], wet["label"], dry["by"]), ("quiet", "likely", "2027-01-02"))

    def test_missing_rain_or_old_flow_gives_no_outlook(self):
        record = self.gauge(history())
        self.assertEqual(add_outlooks([record], {}, NOW), {})
        self.assertIn("season", record)
        old = self.gauge(history(end=datetime(2026, 12, 25, tzinfo=timezone.utc)))
        self.assertEqual(add_outlooks([old], self.rain, NOW), {})
        self.assertNotIn("season", old)

    def test_the_wylye_has_a_season_but_no_outlook(self):
        self.assertNotIn("rise", self.model["432310"])
        self.assertEqual(len(self.model["432310"]["season"]), 36)

    def test_the_saved_model_matches_the_inputs(self):
        for entry in self.model.values():
            if "rise" in entry:
                self.assertEqual(len(entry["rise"]["weights"]), len(FEATURES))
        flow = {date(2026, 12, 1) + timedelta(days=n): 5.0 for n in range(29)}
        self.assertEqual(len(features(flow, self.rain["Test"], date(2026, 12, 29))), len(FEATURES))


if __name__ == "__main__":
    unittest.main()
