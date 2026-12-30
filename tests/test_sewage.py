from datetime import datetime, timezone
import json
import unittest

from collector import RAIN_POINTS
from sewage import PLACES, collect_sewage, summarise

NOW = datetime(2026, 12, 30, 12, tzinfo=timezone.utc)
HOUR = 3600000
now_ms = int(NOW.timestamp() * 1000)
PLACE = {"a": {"river": "Test", "name": "A"}, "b": {"river": "Test", "name": "B"}, "c": {"river": "Test", "name": "C"}}


def row(site, status, start=None, end=None):
    return {"Id": site, "Status": status, "StatusStart": None, "LatestEventStart": start, "LatestEventEnd": end}


class SewageTests(unittest.TestCase):
    def test_running_discharges_come_first_and_old_ones_are_dropped(self):
        rows = [row("a", 0, now_ms - 9 * HOUR, now_ms - 5 * HOUR), row("b", 1, now_ms - 2 * HOUR, now_ms - 90 * HOUR), row("c", 0, now_ms - 400 * HOUR, now_ms - 399 * HOUR)]
        river = summarise(rows, PLACE, NOW)["Test"]
        self.assertEqual([(e["name"], e["end"]) for e in river["events"]], [("B", None), ("A", "2026-12-30T07:00:00+00:00")])
        self.assertEqual((river["watched"], river["offline"]), (3, 0))

    def test_offline_and_missing_monitors_are_not_called_clear(self):
        river = summarise([row("a", -1), row("b", 0)], PLACE, NOW)["Test"]
        self.assertEqual((river["watched"], river["offline"], river["events"]), (1, 2, []))

    def test_every_page_is_read_and_one_failed_feed_keeps_its_earlier_answer(self):
        calls = []

        def get(url):
            calls.append(url)
            if "Southern" in url:
                return {"error": {"code": 500}}
            if "/query" not in url:
                return {"editingInfo": {"dataLastEditDate": now_ms}}
            first = "resultOffset=0" in url
            return {"features": [{"attributes": row("WXW00103" if first else "WXW00104", 1, now_ms)}], "exceededTransferLimit": first}
        result = collect_sewage({"Test": {"checked": "before"}}, get, NOW)
        self.assertEqual(result["Test"], {"checked": "before"})
        self.assertEqual(len(result["Nadder"]["events"]), 2)
        self.assertEqual(result["Nadder"]["updated"], "2026-12-30T12:00:00+00:00")

    def test_every_river_has_overflows(self):
        self.assertEqual({place["river"] for place in json.loads(PLACES.read_text()).values()}, set(RAIN_POINTS))


if __name__ == "__main__":
    unittest.main()
