#!/usr/bin/env python3
"""Check through the real API that two diary accounts cannot see or change each other's records.

Use two throwaway accounts in a test project. Run from the project folder:
    python3 supabase/tests/two_accounts.py
It reads the project address from config.js and asks for the two logins. Passwords are not shown or saved.
The records it creates are removed at the end.
"""
from getpass import getpass
import json
from pathlib import Path
import re
import sys
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen
import uuid

ROOT = Path(__file__).resolve().parents[2]
results = []


def read_config():
    text = (ROOT / "config.js").read_text(encoding="utf-8")
    text = re.sub(r"^\s*//.*$", "", text, flags=re.M)
    values = [re.search(name + r"""["']?\s*:\s*["']([^"']+)["']""", text) for name in ("supabaseUrl", "publishableKey")]
    if not all(values):
        raise SystemExit("config.js has no Supabase address and publishable key yet.")
    url, key = (v.group(1) for v in values)
    if key.startswith("sb_secret_"):
        raise SystemExit("config.js holds a secret key. Replace it with the publishable key before going on.")
    return url.rstrip("/"), key


def call(url, key, method, path, token=None, body=None, prefer="return=representation"):
    headers = {"apikey": key, "Content-Type": "application/json", "Prefer": prefer, "User-Agent": "ChalkstreamWatch/0.1"}
    if token:
        headers["Authorization"] = "Bearer " + token
    data = json.dumps(body).encode() if body is not None else None
    try:
        with urlopen(Request(url + path, data=data, method=method, headers=headers), timeout=30) as response:
            text = response.read().decode()
            return response.status, json.loads(text) if text else None
    except HTTPError as error:
        try:
            return error.code, json.loads(error.read().decode() or "null")
        except ValueError:
            return error.code, None


def photo(url, key, method, name, token=None):
    """Send, fetch or remove one photo file and return only the status code."""
    headers = {"apikey": key, "Content-Type": "image/jpeg", "User-Agent": "ChalkstreamWatch/0.1", **({"Authorization": "Bearer " + token} if token else {})}
    data = b"\xff\xd8\xff\xd9" if method == "POST" else None
    try:
        with urlopen(Request(f"{url}/storage/v1/object/trip-photos/{name}", data=data, method=method, headers=headers), timeout=30) as response:
            return response.status
    except HTTPError as error:
        return error.code


def sign_in(url, key, name):
    email = input(f"Account {name} email: ").strip()
    status, reply = call(url, key, "POST", "/auth/v1/token?grant_type=password", body={"email": email, "password": getpass(f"Account {name} password (hidden): ")})
    if status != 200:
        raise SystemExit(f"Account {name} could not sign in: {(reply or {}).get('msg') or (reply or {}).get('error_description') or status}")
    return reply["user"]["id"], reply["access_token"]


def check(label, passed, detail=""):
    results.append(passed)
    print(("PASS  " if passed else "FAIL  ") + label + (f"  [{detail}]" if detail and not passed else ""))


def main():
    url, key = read_config()
    a_id, a = sign_in(url, key, "A")
    b_id, b = sign_in(url, key, "B")
    if a_id == b_id:
        raise SystemExit("Those are the same account. Two different accounts are needed.")
    trip_id, station = str(uuid.uuid4()), "privacy-check-" + uuid.uuid4().hex[:12]
    trips, favourites, profiles = "/rest/v1/fishing_trips", "/rest/v1/favourites", "/rest/v1/profiles"
    trip = {"id": trip_id, "user_id": b_id, "fishing_date": "2000-01-01", "river": "Test", "start_time": "09:00", "notes": "privacy check"}
    stolen = {**trip, "id": str(uuid.uuid4())}
    refused = lambda status: status in (401, 403)
    picture, planted = (f"{b_id}/{trip_id}_{uuid.uuid4()}.jpg" for _ in range(2))
    try:
        status, reply = call(url, key, "POST", trips, b, trip)
        check("B can save a trip", status == 201, f"{status} {reply}")
        status, reply = call(url, key, "POST", favourites, b, {"user_id": b_id, "station_key": station})
        check("B can save a favourite", status == 201, f"{status} {reply}")
        status, rows = call(url, key, "GET", f"{trips}?id=eq.{trip_id}", b)
        check("B can read that trip", status == 200 and len(rows) == 1, status)
        check("B can save a photo", photo(url, key, "POST", picture, b) == 200)
        check("B can open that photo", photo(url, key, "GET", picture, b) == 200)
        if not all(results):
            print("\nThe setup did not work, so the privacy checks were not run.")
            return False

        for table, label in ((trips, "trips"), (favourites, "favourites")):
            status, rows = call(url, key, "GET", f"{table}?user_id=eq.{b_id}", a)
            check(f"A cannot read B's {label}", status == 200 and rows == [], status)
            status, rows = call(url, key, "GET", f"{table}?select=user_id", a)
            check(f"A's own list holds only A's {label}", status == 200 and all(r["user_id"] == a_id for r in rows), status)
        status, rows = call(url, key, "GET", f"{profiles}?id=eq.{b_id}", a)
        check("A cannot read B's profile", status == 200 and rows == [], status)
        status, _ = call(url, key, "POST", trips, a, stolen)
        check("A cannot add a trip to B's diary", refused(status), status)
        status, _ = call(url, key, "POST", favourites, a, {"user_id": b_id, "station_key": station + "-a"})
        check("A cannot add a favourite for B", refused(status), status)
        status, rows = call(url, key, "PATCH", f"{trips}?id=eq.{trip_id}", a, {"notes": "changed"})
        check("A cannot change B's trip", refused(status) or (status == 200 and rows == []), status)
        status, _ = call(url, key, "PATCH", f"{trips}?id=eq.{trip_id}", b, {"user_id": a_id})
        check("B cannot hand a trip to A", refused(status), status)
        call(url, key, "DELETE", f"{trips}?id=eq.{trip_id}", a)
        call(url, key, "DELETE", f"{favourites}?user_id=eq.{b_id}&station_key=eq.{station}", a)
        status, rows = call(url, key, "GET", f"{trips}?id=eq.{trip_id}", b)
        check("B's trip is intact after A tried to change and delete it", status == 200 and len(rows) == 1 and rows[0]["notes"] == "privacy check", status)
        status, rows = call(url, key, "GET", f"{favourites}?station_key=eq.{station}", b)
        check("B's favourite is intact after A tried to delete it", status == 200 and len(rows) == 1, status)
        for table, label in ((trips, "trips"), (favourites, "favourites"), (profiles, "profiles")):
            status, rows = call(url, key, "GET", table, None)
            check(f"Someone signed out cannot read {label}", refused(status), status)
        # Supabase Storage answers 400 or 404, not 403, for a file the caller is not allowed to know about.
        check("A cannot open B's photo", photo(url, key, "GET", picture, a) in (400, 401, 403, 404))
        status, rows = call(url, key, "POST", "/storage/v1/object/list/trip-photos", a, {"prefix": b_id, "limit": 100})
        check("A cannot list B's photos", refused(status) or (status == 200 and rows == []), status)
        check("A cannot add a photo to B's diary", photo(url, key, "POST", planted, a) in (400, 401, 403))
        photo(url, key, "DELETE", picture, a)
        check("B's photo is intact after A tried to delete it", photo(url, key, "GET", picture, b) == 200)
        check("Someone signed out cannot open photos", photo(url, key, "GET", picture) in (400, 401, 403, 404))
    finally:
        # Each account clears whatever it could have created, including anything that should have been refused.
        for name in (picture, planted):
            photo(url, key, "DELETE", name, b)
        for token in (b, a):
            for row in (trip_id, stolen["id"]):
                call(url, key, "DELETE", f"{trips}?id=eq.{row}", token)
            call(url, key, "DELETE", f"{favourites}?station_key=like.{station}*", token)
        left = [call(url, key, "GET", f"{trips}?id=in.({trip_id},{stolen['id']})", t)[1] for t in (a, b)]
        left += [call(url, key, "GET", f"{favourites}?station_key=like.{station}*", t)[1] for t in (a, b)]
        left.append((call(url, key, "POST", "/storage/v1/object/list/trip-photos", b, {"prefix": b_id, "search": trip_id})[1]) or [])
        check("Test records were removed", all(rows == [] for rows in left), left)
    return all(results)


if __name__ == "__main__":
    try:
        passed = main()
    except (URLError, TimeoutError) as error:
        raise SystemExit(f"Could not reach Supabase: {error}")
    print(f"\n{sum(results)} of {len(results)} checks passed.")
    sys.exit(0 if passed else 1)
