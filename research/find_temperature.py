"""List water temperature measures near the rivers, and how recent their readings are."""
import json
from concurrent.futures import ThreadPoolExecutor
from urllib.request import Request, urlopen

API = "https://environment.data.gov.uk/hydrology/"


def get(url):
    with urlopen(Request(url, headers={"Accept": "application/json", "User-Agent": "chalkstream-watch"}), timeout=60) as r:
        return json.load(r)


def attempt(url):
    try:
        return get(url)
    except Exception as error:
        return {"error": f"{error} {url}"}


for query in ("id/stations.json?lat=51.07&long=-1.7&dist=45&observedProperty=temperature&_limit=500",
              "id/stations.json?lat=51.07&long=-1.7&dist=45&observedProperty=dissolved-oxygen&_limit=500",
              "id/stations.json?lat=51.07&long=-1.7&dist=45&_limit=2000"):
    answer = attempt(API + query)
    items = answer.get("items", [])
    print("==", query, len(items), answer.get("error", ""))
    found = []
    for s in items:
        for m in s.get("measures", []):
            if "-temp" in m["@id"]:
                found.append((s, m["@id"]))
    print("temperature measures", len(found))
    print(json.dumps(items[:1])[:1500])
    import collections
    print("status", collections.Counter(str(s.get("status")) [:90] for s in items))

    def latest(pair):
        s, m = pair
        a = attempt(m.replace("http:", "https:") + "/readings.json?latest")
        got = (a.get("items") or [{}])[0]
        return (str(got.get("dateTime"))[:4] == "2026", s.get("riverName"), s.get("label"), s.get("lat"), s.get("long"), m.rsplit("/", 1)[1], got.get("dateTime"), got.get("value"), got.get("quality"), a.get("error", ""))

    if found:
        with ThreadPoolExecutor(8) as pool:
            for row in sorted(pool.map(latest, found), key=str):
                print(*row, sep=" | ")
        break
