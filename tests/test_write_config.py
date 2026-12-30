import base64
import json
from pathlib import Path
import sys
import unittest
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from write_config import render

URL = "https://demo-project.supabase.co"


def old_key(role):
    return "x." + base64.urlsafe_b64encode(json.dumps({"role": role}).encode()).decode().rstrip("=") + ".y"


class WriteConfigTests(unittest.TestCase):
    def test_diary_stays_off_without_settings(self):
        self.assertIn('supabaseUrl: ""', render("", ""))

    def test_publishable_settings_switch_it_on(self):
        self.assertIn(URL, render(URL + "/\n", " sb_publishable_abc "))
        self.assertIn("publishableKey", render(URL, old_key("anon")))

    def test_private_keys_are_refused(self):
        for key in ("sb_secret_abc", old_key("service_role"), "nonsense"):
            with self.assertRaises(ValueError):
                render(URL, key)

    def test_partial_or_wrong_settings_are_refused(self):
        for url, key in ((URL, ""), ("", "sb_publishable_abc"), ("https://example.com", "sb_publishable_abc")):
            with self.assertRaises(ValueError):
                render(url, key)


if __name__ == "__main__":
    unittest.main()
