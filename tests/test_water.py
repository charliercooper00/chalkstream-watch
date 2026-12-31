from datetime import datetime, timezone
import unittest

from water import collect_water

NOW = datetime(2026, 7, 10, 12, tzinfo=timezone.utc)


def row(stamp, value, quality="Unchecked"):
    return {"dateTime": stamp, "value": value, "quality": quality}


class WaterTests(unittest.TestCase):
    def test_latest_and_warmest_in_the_last_day(self):
        rows = [row("2026-07-10T11:00:00", 18.2), row("2026-07-09T16:00:00", 20.4), row("2026-07-09T10:00:00", 25), row("2026-07-10T11:15:00", 99), row("2026-07-10T11:30:00", 30, "Suspect"), row(None, 3)]
        river = collect_water(None, lambda url: {"items": rows}, NOW)["Itchen"]
        self.assertEqual((river["value"], river["observed_at"]), (18.2, "2026-07-10T11:00:00+00:00"))
        self.assertEqual((river["warmest"], river["warmest_at"]), (20.4, "2026-07-09T16:00:00+00:00"))

    def test_a_failed_sensor_keeps_its_earlier_answer_and_leaves_the_other_alone(self):
        def get(url):
            if "E03560A" in url:
                raise OSError
            return {"items": [row("2026-07-10T11:00:00Z", 15)]}
        result = collect_water({"Hampshire Avon": {"value": 1}}, get, NOW)
        self.assertEqual(result["Hampshire Avon"], {"value": 1})
        self.assertEqual(result["Itchen"]["value"], 15)
        self.assertEqual(collect_water({}, lambda url: {"items": []}, NOW), {})


if __name__ == "__main__":
    unittest.main()
