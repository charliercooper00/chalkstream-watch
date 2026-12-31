"""Draw the river lines used on the app's small maps, from Environment Agency water body data (OGL v3).

Download the two files first, then: python3 research/build_river_shapes.py avon.geojson test-itchen.geojson
  https://environment.data.gov.uk/catchment-planning/ManagementCatchment/3006.geojson
  https://environment.data.gov.uk/catchment-planning/ManagementCatchment/3097.geojson
"""
import json
import math
from pathlib import Path
import re
import sys

RIVERS = [("Wylye", r"^Wylye \("), ("Nadder", r"^Nadder \("), ("Bourne", r"^Bourne \(Ham"), ("Ebble", r"^Ebble( \(|$)"),
          ("Hampshire Avon", r"^Hampshire Avon"), ("Test", r"^Test "), ("Itchen", r"^Itchen$")]
STREAMS = r"^(Till|Anton|Dever|Dun|Bourne Rivulet|Wallop Brook|Arle|Candover|Blackwater \(Test|Itchen \(Cher|Ashford|Nine Mile|Pillhill|Chitterne|Sem$|Fonthill)"
WEST, NORTH, STEP = -2.35, 51.42, 0.0002  # Whole steps from the north-west corner: about 14 m across and 22 m down.
TOLERANCE = 35  # metres


def metres(point):
    return point[0] * 111320 * math.cos(math.radians(51.1)), point[1] * 111320


def simplify(line):
    """Douglas-Peucker: drop points that move the line by less than the tolerance."""
    if len(line) < 3:
        return line
    (ax, ay), (bx, by) = metres(line[0]), metres(line[-1])
    length = math.hypot(bx - ax, by - ay)

    def away(point):
        x, y = metres(point)
        return abs((bx - ax) * (ay - y) - (ax - x) * (by - ay)) / length if length else math.hypot(x - ax, y - ay)
    far = max(range(1, len(line) - 1), key=lambda i: away(line[i]))
    return simplify(line[:far + 1])[:-1] + simplify(line[far:]) if away(line[far]) > TOLERANCE else [line[0], line[-1]]


def join(lines):
    """Join pieces that meet end to end, so they simplify as one line."""
    lines = [list(map(tuple, line)) for line in lines]
    key = lambda p: (round(p[0], 6), round(p[1], 6))
    merged = True
    while merged:
        merged, ends = False, {}
        for i, line in enumerate(lines):
            for end in (line[0], line[-1]):
                ends.setdefault(key(end), []).append(i)
        for point, owners in ends.items():
            if len(owners) == 2 and owners[0] != owners[1]:
                a, b = lines[owners[0]], lines[owners[1]]
                a = a if key(a[-1]) == point else a[::-1]
                b = b if key(b[0]) == point else b[::-1]
                lines = [line for i, line in enumerate(lines) if i not in owners] + [a + b[1:]]
                merged = True
                break
    return lines


shapes = {name: [] for name, _ in RIVERS} | {"streams": []}
for file in sys.argv[1:]:
    for feature in json.loads(Path(file).read_text())["features"]:
        info = feature["properties"]
        if not info["geometry-type"].endswith("RiverLine"):
            continue
        name = next((river for river, pattern in RIVERS if re.search(pattern, info["name"])), "streams" if re.search(STREAMS, info["name"]) else None)
        if name:
            shape = feature["geometry"]
            shapes[name] += shape["coordinates"] if shape["type"] == "MultiLineString" else [shape["coordinates"]]
out = {}
for name, lines in shapes.items():
    out[name] = []
    for line in join(lines):
        flat = [round(n) for lon, lat in simplify(line) for n in ((lon - WEST) / STEP, (NORTH - lat) / STEP)]
        if len(flat) > 4 or math.hypot(flat[2] - flat[0], flat[3] - flat[1]) > 8:
            out[name].append(flat)
rows = ",\n".join(f"  {json.dumps(name)}: {json.dumps(lines, separators=(',', ':'))}" for name, lines in out.items())
Path(__file__).resolve().parent.parent.joinpath("river-shapes.mjs").write_text(
    "// Made by research/build_river_shapes.py. Contains Environment Agency information, Open Government Licence v3.0.\n"
    "// Each line is x, y, x, y... in steps from the north-west corner.\n"
    f"export const WEST = {WEST}, NORTH = {NORTH}, STEP = {STEP};\nexport const SHAPES = {{\n{rows}\n}};\n")
print({name: (len(lines), sum(map(len, lines)) // 2) for name, lines in out.items()})
