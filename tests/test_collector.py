import sys
import unittest
from unittest.mock import patch
from datetime import date, datetime, timezone
from pathlib import Path
from urllib.error import HTTPError, URLError
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from collector import missing_station, choose_measure, parse_reading, parse_history, parse_hydrology, collect_station, collect_hydrology, retain_previous_on_error, get_json, parse_range, typical_range, parse_rain, collect_rain, RAIN_POINTS


class CollectorTests(unittest.TestCase):
    def test_level_prefers_stage_datum_and_excludes_groundwater(self):
        station = {"measures": [{"parameter": "level", "qualifier": "Groundwater", "period": 900, "unitName": "mASD"}, {"parameter": "level", "qualifier": "Stage", "period": 900, "unitName": "m"}, {"parameter": "level", "qualifier": "Stage", "period": 900, "unitName": "mASD"}]}
        self.assertEqual(choose_measure(station, "level")["unitName"], "mASD")

    def test_no_measure_returns_none(self):
        self.assertIsNone(choose_measure({"measures": []}, "flow"))

    def test_selects_latest_valid_timestamp_and_preserves_zero(self):
        rows = [{"dateTime": "2026-01-01T12:00:00Z", "value": 1}, {"dateTime": "2026-01-01T13:00:00Z", "value": 0}, {"dateTime": "bad", "value": 2}]
        self.assertEqual(parse_reading(rows)["value"], 0)

    def test_missing_and_invalid_readings(self):
        self.assertIsNone(parse_reading([{"dateTime": "2026-01-01T12:00:00Z", "value": None}]))
        self.assertIsNone(parse_reading([]))

    def test_history_is_sorted_deduplicated_and_preserves_missing_gaps(self):
        rows = [{"dateTime":"2026-01-01T02:00:00Z","value":2}, {"dateTime":"2026-01-01T00:00:00Z","value":0}, {"dateTime":"2026-01-01T01:00:00Z","value":None}, {"dateTime":"2026-01-01T02:00:00Z","value":2}]
        result = parse_history(rows)
        self.assertEqual([x["value"] for x in result], [0, 2])
        self.assertTrue(result[0]["observed_at"] < result[1]["observed_at"])

    def test_paginated_history_is_not_presented_as_complete(self):
        station = {"stationReference":"1", "label":"Test", "measures":[{"@id":"https://environment.data.gov.uk/flood-monitoring/id/measures/1", "parameter":"flow", "unitName":"m3/s", "period":900}]}
        with patch("collector.get_json", side_effect=[{"items":[{"dateTime":"2026-01-01T00:00:00Z","value":0.1}]}, {"items":[], "meta":{"next":"next-page"}}]):
            result=collect_station(station,"Wylye","flow",datetime(2025,12,1,tzinfo=timezone.utc))
        self.assertEqual(result["measurement"]["value"],0.1)
        self.assertEqual(result["history"],[])
        self.assertIn("unavailable",result["history_problem"])

    def test_hydrology_preserves_naive_timestamp_quality_and_completeness(self):
        rows = [{"dateTime":"2026-12-26T09:00:00", "value":2.85, "quality":"Unchecked", "completeness":"Complete"}, {"dateTime":"bad", "value":1}]
        self.assertEqual(parse_hydrology(rows), [{"observed_at":"2026-12-26T09:00:00", "value":2.85, "quality":"Unchecked", "completeness":"Complete", "qcode":None}])

    def test_hydrology_history_failure_does_not_erase_latest(self):
        latest = {"items":[{"dateTime":"2026-12-26T09:00:00", "value":2.85, "quality":"Unchecked"}]}
        with patch("collector.get_json", side_effect=[latest, TimeoutError()]):
            result = collect_hydrology("432210","Nadder","Wilton","guid",86400,datetime(2026,12,1,tzinfo=timezone.utc))
        self.assertEqual(result["measurement"]["value"],2.85)
        self.assertEqual(result["statistic"],"daily mean")
        self.assertEqual(result["timestamp_zone"],"GMT")
        self.assertIn("unavailable",result["history_problem"])

    def test_typical_range_uses_the_same_scale_as_the_readings(self):
        self.assertEqual(parse_range({"datum": 46.891, "typicalRangeLow": 0.103, "typicalRangeHigh": 0.48}), {"low": 0.103, "high": 0.48})
        self.assertEqual(parse_range({"datum": 34.207, "typicalRangeLow": 34.69, "typicalRangeHigh": 35.376}), {"low": 0.483, "high": 1.169})
        self.assertEqual(parse_range({"datum": 0, "typicalRangeLow": 0, "typicalRangeHigh": 0.6}), {"low": 0, "high": 0.6})
        for missing in (None, "http://link", {"typicalRangeLow": 0.1}, {"typicalRangeLow": 0.5, "typicalRangeHigh": 0.5}):
            self.assertIsNone(parse_range(missing))

    def test_typical_range_is_refreshed_weekly_and_survives_a_failure(self):
        earlier = {"low": 0.1, "high": 0.4, "checked": "2026-12-20"}
        with patch("collector.get_json", side_effect=TimeoutError()) as request:
            self.assertEqual(typical_range("1", earlier, date(2026, 12, 24)), earlier)
            request.assert_not_called()
            self.assertEqual(typical_range("1", earlier, date(2026, 12, 30)), earlier)
            self.assertIsNone(typical_range("1", None, date(2026, 12, 30)))
        with patch("collector.get_json", return_value={"items": {"stageScale": {"typicalRangeLow": 0.2, "typicalRangeHigh": 0.5}}}):
            self.assertEqual(typical_range("1", earlier, date(2026, 12, 30)), {"low": 0.2, "high": 0.5, "checked": "2026-12-30"})

    def test_rain_is_matched_to_rivers_in_order(self):
        place = lambda mm: {"daily": {"time": ["2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01"], "precipitation_sum": [0, mm, None, 2.04], "precipitation_probability_max": [None, 80, 10, 20]}}
        with self.assertRaises(ValueError):
            parse_rain([place(1)], ["Test"], "2026-12-30")  # One missing day leaves too few.
        rain = parse_rain([place(1), place(5)], ["Test", "Itchen"], "2026-12-29")
        self.assertEqual(rain["Itchen"][1], {"date": "2026-12-30", "mm": 5, "chance": 80})
        self.assertEqual([day["mm"] for day in rain["Test"]], [0, 1, 2.0])
        with self.assertRaises(ValueError):
            parse_rain([place(1)], ["Test", "Itchen"], "2026-12-29")

    def test_failed_rain_forecast_keeps_the_earlier_one(self):
        with patch("collector.get_json", side_effect=TimeoutError()):
            self.assertEqual(collect_rain({"made_at": "before"}), ({"made_at": "before"}, {}))
            self.assertEqual(collect_rain(None), (None, {}))

    def test_rain_points_match_the_diary(self):
        import re
        text = (Path(__file__).resolve().parents[1] / "conditions.mjs").read_text(encoding="utf-8")
        block = text.split("RIVER_POINTS = {")[1].split("};")[0]
        points = {name.strip("'"): (float(lat), float(lon)) for name, lat, lon in re.findall(r"('[^']+'|\w+): \[([\d.]+), (-[\d.]+)\]", block)}
        self.assertEqual(points, RAIN_POINTS)

    def test_failed_refresh_preserves_and_labels_existing_data(self):
        old={"stations":[{"station_id":"1","parameter":"flow","measurement":{"value":1},"history":[{"value":1}]}]}
        new=[{"station_id":"1","parameter":"flow","measurement":None,"history":[],"problem":"timeout","history_problem":"timeout"}]
        result=retain_previous_on_error(new,old)[0]
        self.assertEqual(result["measurement"]["value"],1)
        self.assertEqual(result["history"],[{"value":1}])
        self.assertIn("earlier cached",result["problem"])
        self.assertTrue(result["measurement_cached"])
        self.assertIn("earlier cached",result["history_problem"])

    def test_transient_timeout_is_retried_with_backoff(self):
        import io
        with patch("collector.urlopen", side_effect=[URLError(TimeoutError()), io.BytesIO(b'{"items": []}')]) as request, patch("collector.time.sleep") as sleep:
            self.assertEqual(get_json("https://environment.data.gov.uk/test"), {"items": []})
        self.assertEqual(request.call_count, 2)
        sleep.assert_called_once_with(1)

    def test_permanent_http_error_is_not_retried(self):
        error = HTTPError("https://environment.data.gov.uk/test", 404, "Not found", {}, None)
        with patch("collector.urlopen", side_effect=error) as request, patch("collector.time.sleep") as sleep:
            with self.assertRaises(HTTPError):
                get_json("https://environment.data.gov.uk/test")
        self.assertEqual(request.call_count, 1)
        sleep.assert_not_called()

    def test_timeout_retries_are_bounded(self):
        with patch("collector.urlopen", side_effect=TimeoutError()) as request, patch("collector.time.sleep") as sleep:
            with self.assertRaises(TimeoutError):
                get_json("https://environment.data.gov.uk/test")
        self.assertEqual(request.call_count, 3)
        self.assertEqual([call.args[0] for call in sleep.call_args_list], [1, 2])

    def test_rate_limit_wait_is_capped(self):
        import io
        error = HTTPError("https://environment.data.gov.uk/test", 429, "Rate limited", {"Retry-After":"120"}, None)
        with patch("collector.urlopen", side_effect=[error, io.BytesIO(b'{}')]), patch("collector.time.sleep") as sleep:
            self.assertEqual(get_json("https://environment.data.gov.uk/test"), {})
        sleep.assert_called_once_with(30)

    def test_missing_station_is_shown_as_unavailable(self):
        record = missing_station("E13810", "Test", "level")
        self.assertEqual((record["river"], record["measurement"], record["history"]), ("Test", None, []))
        self.assertIn("not found", record["problem"])

    def test_failed_history_does_not_restore_different_measure(self):
        old = {"stations": [{"station_id":"1", "parameter":"level", "measure_id":"old", "history":[{"value":1}]}]}
        new = [{"station_id":"1", "parameter":"level", "measure_id":"new", "history":[], "history_problem":"timeout"}]
        self.assertEqual(retain_previous_on_error(new, old)[0]["history"], [])


if __name__ == "__main__": unittest.main()
