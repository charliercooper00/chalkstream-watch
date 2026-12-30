#!/usr/bin/env python3
"""Write config.js for the published site from SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY.

Both values are public: every visitor's browser receives them, and database rules protect the records.
With neither set, the diary stays switched off.
"""
import base64
import json
import os
from pathlib import Path
import re
import sys


def key_problem(key):
    if key.startswith("sb_publishable_"):
        return None
    if key.startswith("sb_secret_"):
        return "SUPABASE_PUBLISHABLE_KEY holds a secret key. Never publish it; replace it in Supabase and use the publishable key."
    try:  # Older projects have a JWT "anon" key; the "service_role" one looks alike but must stay private.
        payload = key.split(".")[1]
        role = json.loads(base64.urlsafe_b64decode(payload + "=" * (-len(payload) % 4))).get("role")
    except (IndexError, ValueError, AttributeError):
        role = None
    return None if role == "anon" else "SUPABASE_PUBLISHABLE_KEY is not a publishable key."


def render(url, key):
    url, key = url.strip().rstrip("/"), key.strip()
    if not url and not key:
        return 'export const config = { supabaseUrl: "", publishableKey: "" };\n'
    if not url or not key:
        raise ValueError("Set both SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY, or neither.")
    if not re.fullmatch(r"https://[a-z0-9-]+\.supabase\.co", url):
        raise ValueError("SUPABASE_URL should look like https://your-project.supabase.co")
    problem = key_problem(key)
    if problem:
        raise ValueError(problem)
    return f"export const config = {{ supabaseUrl: {json.dumps(url)}, publishableKey: {json.dumps(key)} }};\n"


if __name__ == "__main__":
    try:
        text = render(os.environ.get("SUPABASE_URL", ""), os.environ.get("SUPABASE_PUBLISHABLE_KEY", ""))
    except ValueError as error:
        raise SystemExit(f"Diary configuration not written: {error}")
    Path(sys.argv[1]).write_text(text, encoding="utf-8")
    print("Diary is switched " + ("off." if '""' in text else "on."))
