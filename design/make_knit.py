#!/usr/bin/env python3
"""Draw the app's knitted lettering and logo.

Every shape starts as a few hand-placed strokes, is stitched onto a coarse grid, and gets a one-stitch
outline. Run from the project folder after changing a shape (needs fonttools and brotli):
    python3 design/make_knit.py
"""
from collections import defaultdict
import math
from pathlib import Path

from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen

ROOT = Path(__file__).resolve().parents[1]
INK, MINT, PURPLE = "#17110f", "#7df0a3", "#8f6bf2"

# Each stroke runs between two points, x y thickness to x y thickness, on a letter 14 units tall.
LETTERS = {
    "A": "1 13 1.6 4.6 1 1.1|8.2 13 1.6 4.6 1 1.1|2.5 9.2 .8 6.7 9.2 .8",
    "B": "1.5 1 1.5 1.5 13 1.4|1.5 1 1.1 7 3.7 1.4|7 3.7 1.3 2 6.8 .8|2 6.8 .8 7.6 10 1.5|7.6 10 1.4 1.5 13 1.1",
    "C": "8 1.6 1.5 2 4.5 1.5|2 4.5 1.5 1.6 9 1.7|1.6 9 1.5 7.8 12.5 1.2",
    "D": "1.5 1 1.4 1.5 13 1.5|1.5 1 1.1 7.8 6.5 1.7|7.8 6.5 1.6 1.5 13 1",
    "E": "1.5 1 1.6 1.5 13 1.5|1.5 1.2 1.1 7.5 1.4 1.3|1.5 6.9 .9 6 6.5 1.1|1.5 12.6 1.1 8 12.4 1.5",
    "F": "1.5 1 1.5 1.5 13 1.7|1.5 1.2 1.1 7.8 1.4 1.5|1.5 7 .9 6.2 6.6 1.2",
    "G": "8 1.6 1.4 2 4.5 1.5|2 4.5 1.5 1.6 9 1.7|1.6 9 1.5 7.3 12.7 1.2|7.5 12.5 1.1 8 8.5 1.3|8 8.3 1 5.4 8.2 .9",
    "H": "1.5 1 1.3 1.5 13 1.7|8.2 1 1.7 8.2 13 1.3|1.5 7 1 8.2 6.6 1",
    "I": "1.8 1 1.7 1.8 13 1.3",
    "J": "6.5 1 1.6 6.3 10 1.4|6.3 10 1.4 3.6 12.7 1.3|3.6 12.7 1.2 1 10.3 1.1",
    "K": "1.5 1 1.5 1.5 13 1.6|7.8 1 1.5 2.4 7 .9|2.8 6.6 .9 8.2 13 1.7",
    "L": "1.5 1 1.3 1.5 13 1.6|1.5 12.5 1.2 7.5 12.3 1.5",
    "M": "1.2 13 1.6 2 1 1.2|2 1 1.2 5.8 8.5 1.1|5.8 8.5 1.1 9.6 1 1.2|9.6 1 1.2 10.4 13 1.6",
    "N": "1.5 13 1.4 1.5 1 1.5|1.5 1 1.2 8 13 1.2|8 13 1.2 8 1 1.6",
    "O": "4.9 1.3 1.3 1.5 6.5 1.6|1.5 6.5 1.6 4.9 12.7 1.3|4.9 12.7 1.3 8.3 6.8 1.6|8.3 6.8 1.6 4.9 1.3 1.3",
    "P": "1.5 1 1.4 1.5 13 1.7|1.5 1 1.1 7.8 4.2 1.6|7.8 4.2 1.5 1.5 8.2 .9",
    "Q": "4.9 1.3 1.3 1.5 6.5 1.6|1.5 6.5 1.6 4.9 12.5 1.3|4.9 12.5 1.3 8.3 6.8 1.6|8.3 6.8 1.6 4.9 1.3 1.3|6 10 .9 9 13.5 1.3",
    "R": "1.5 1 1.4 1.5 13 1.7|1.5 1 1.1 7.5 4 1.5|7.5 4 1.4 1.5 7.5 .9|3.6 7.3 .9 8.2 13 1.6",
    "S": "7.7 1.6 1.4 2.2 3.7 1.5|2.2 3.7 1.3 7 8.8 1.5|7.2 9.3 1.4 1.2 12.5 1.3",
    "T": ".8 1.6 1.3 8.8 1.3 1.5|4.7 1.5 1.3 4.7 13 1.6",
    "U": "1.5 1 1.4 1.8 10 1.5|1.8 10 1.5 4.9 12.7 1.3|4.9 12.7 1.3 8 10 1.5|8 10 1.4 8.2 1 1.5",
    "V": "1.2 1 1.6 4.7 13 1.1|8.3 1 1.6 4.7 13 1.1",
    "W": "1.2 1 1.5 3 13 1.2|3 13 1.2 5.9 5 1|5.9 5 1 8.8 13 1.2|8.8 13 1.2 10.6 1 1.5",
    "X": "1.3 1 1.6 7.7 13 1.4|7.7 1 1.4 1.3 13 1.6",
    "Y": "1.2 1 1.5 4.6 7 1.1|8 1 1.5 4.6 7 1.1|4.6 7 1.1 4.6 13 1.6",
    "Z": "1.2 1.5 1.3 7.7 1.5 1.3|7.7 1.5 1.2 1.5 12.5 1.2|1.5 12.5 1.2 8 12.3 1.5",
    "0": "4.5 1.3 1.2 1.5 6.5 1.5|1.5 6.5 1.5 4.5 12.7 1.2|4.5 12.7 1.2 7.5 6.8 1.5|7.5 6.8 1.5 4.5 1.3 1.2",
    "1": "1 3.5 1 3.5 1.2 1.2|3.7 1.2 1.3 3.7 13 1.6",
    "2": "1.3 3 1.3 5 1.3 1.2|5 1.3 1.2 7 4 1.4|7 4 1.3 1.5 12 1.2|1.5 12.5 1.2 7.7 12.3 1.4",
    "3": "1.3 1.5 1.2 7 3.5 1.4|7 3.5 1.2 3.5 6.7 .9|3.5 6.7 .9 7.3 10 1.5|7.3 10 1.4 1.2 12.7 1.2",
    "4": "5.5 1 1.2 1.3 8.8 1.1|1.3 9 1.1 8.3 9 1.1|6 5 1.1 6 13 1.5",
    "5": "7.3 1.4 1.3 1.7 1.4 1.2|1.7 1.4 1.3 1.7 6 1.2|1.7 6 1.1 7.2 9.3 1.5|7.2 9.3 1.4 1.2 12.7 1.2",
    "6": "6.5 1.3 1.2 1.7 7.5 1.5|1.7 8 1.5 4.7 12.7 1.2|4.7 12.7 1.2 7.5 9.5 1.4|7.5 9.5 1.2 2.5 7.3 .8",
    "7": "1 1.5 1.3 7.7 1.5 1.3|7.7 1.5 1.3 3.5 13 1.5",
    "8": "4.5 1.3 1.1 1.8 4 1.2|1.8 4 1.1 7.3 9.8 1.3|7.3 9.8 1.3 4.5 12.7 1.1|4.5 12.7 1.1 1.5 9.8 1.3|1.5 9.8 1.2 7 4 1.1|7 4 1.2 4.5 1.3 1.1",
    "9": "7.3 6 .9 3 6.7 .9|3 6.7 1 1.5 4 1.4|1.5 4 1.3 4.5 1.3 1.2|4.5 1.3 1.2 7.3 5 1.5|7.3 5 1.4 3.5 13 1.3",
}
SCALE = 1.35  # Stitches per drawing unit.


def strokes(text):
    return [tuple(float(n) for n in part.split()) for part in text.split("|")]


def wobble(x, y, salt):
    """A repeatable small irregularity, so edges look stitched by hand rather than computed."""
    value = math.sin(x * 12.9898 + y * 78.233 + salt * 37.719) * 43758.5453
    return (value - math.floor(value) - .5) * .75


def stitch(shape, scale=SCALE, salt=0, warp=lambda x, y: (x, y)):
    """Fill every grid cell whose centre lies inside one of the tapered strokes."""
    cells = set()
    for x1, y1, r1, x2, y2, r2 in shape:
        (ax, ay), (bx, by) = warp(x1 * scale, y1 * scale), warp(x2 * scale, y2 * scale)
        ra, rb = r1 * scale, r2 * scale
        dx, dy = bx - ax, by - ay
        length = dx * dx + dy * dy or 1
        for cx in range(int(min(ax - ra, bx - rb)) - 2, int(max(ax + ra, bx + rb)) + 3):
            for cy in range(int(min(ay - ra, by - rb)) - 2, int(max(ay + ra, by + rb)) + 3):
                t = max(0, min(1, ((cx - ax) * dx + (cy - ay) * dy) / length))
                if math.hypot(cx - ax - t * dx, cy - ay - t * dy) <= ra + (rb - ra) * t + wobble(cx, cy, salt) - .15:
                    cells.add((cx, cy))
    return cells


def outline(cells, width=1):
    return {(x + dx, y + dy) for x, y in cells for dx in range(-width, width + 1) for dy in range(-width, width + 1) if abs(dx) + abs(dy) <= width + (width == 1)}


def contours(cells):
    """Trace the edges of a set of cells, so neighbouring stitches join without hairline gaps."""
    following = defaultdict(list)
    for x, y in cells:
        for (nx, ny), a, b in (((x, y - 1), (x, y), (x + 1, y)), ((x + 1, y), (x + 1, y), (x + 1, y + 1)),
                               ((x, y + 1), (x + 1, y + 1), (x, y + 1)), ((x - 1, y), (x, y + 1), (x, y))):
            if (nx, ny) not in cells:
                following[a].append(b)
    loops = []
    while following:
        start = point = min(following)
        loop, heading = [], None
        while True:
            options = following[point]
            if heading and len(options) > 1:  # Where two cells meet at a corner, turn right to keep them apart.
                options.sort(key=lambda p: heading[0] * (p[1] - point[1]) - heading[1] * (p[0] - point[0]), reverse=True)
            target = options.pop(0)
            if not options:
                del following[point]
            step = (target[0] - point[0], target[1] - point[1])
            if step != heading:
                loop.append(point)
            point, heading = target, step
            if point == start:
                break
        loops.append(loop)
    return loops


def svg_path(cells):
    return "".join("M" + "L".join(f"{x} {y}" for x, y in loop) + "z" for loop in contours(cells))


def make_font():
    wide, high = 52, 46  # A knitted stitch is a little wider than it is tall.
    glyphs, metrics, layers, cmap = {}, {}, {}, {}

    def add(name, cells, advance):
        pen = TTGlyphPen(None)
        for loop in contours(cells):
            points = [(round(x * wide), round((19 - y) * high)) for x, y in loop]
            pen.moveTo(points[0])
            for point in points[1:]:
                pen.lineTo(point)
            pen.closePath()
        glyphs[name], metrics[name] = pen.glyph(), (round(advance * wide), 0)

    add(".notdef", set(), 8)
    add("space", set(), 6)
    cmap[32] = "space"
    for index, (letter, text) in enumerate(LETTERS.items()):
        for small in ((False, True) if letter.isalpha() else (False,)):
            # Lower-case letters are the same shapes knitted slightly off the line, which makes words wonky.
            lift = (-1, 1, 0, 1, -1)[index % 5] if small else 0
            cells = {(x, y + lift) for x, y in stitch(strokes(text), salt=index + 40 * small)}
            edge = outline(cells)
            left = min(x for x, _ in edge)
            cells, edge = ({(x - left, y) for x, y in group} for group in (cells, edge))
            name = f"{letter}.small" if small else f"g{letter}"
            advance = max(x for x, _ in edge)
            add(name, edge, advance)
            add(name + ".edge", edge, advance)
            add(name + ".fill", cells, advance)
            layers[name] = [(name + ".edge", 0), (name + ".fill", 1)]
            cmap[ord(letter.lower() if small else letter)] = name

    font = FontBuilder(1000, isTTF=True)
    font.setupGlyphOrder(list(glyphs))
    font.setupCharacterMap(cmap)
    font.setupGlyf(glyphs)
    font.setupHorizontalMetrics({name: (width, font.font["glyf"][name].xMin if hasattr(font.font["glyf"][name], "xMin") else 0) for name, (width, _) in metrics.items()})
    font.setupHorizontalHeader(ascent=950, descent=-150)
    font.setupNameTable({"familyName": "Chalkstream Knit", "styleName": "Regular"})
    font.setupOS2(sTypoAscender=950, sTypoDescender=-150, usWinAscent=1000, usWinDescent=200)
    font.setupPost()
    rgb = lambda value: tuple(int(value[i:i + 2], 16) / 255 for i in (1, 3, 5)) + (1,)
    font.setupCOLR(layers)
    font.setupCPAL([[rgb(MINT), rgb(INK)], [rgb(INK), rgb(MINT)], [rgb(INK), rgb(PURPLE)]])
    font.font.flavor = "woff2"
    font.save(ROOT / "icons" / "knit.woff2")


# The angler, drawn square by square. Each letter is a colour; the black edge is added around the shapes.
COLOURS = {"h": "#7a4a30", "c": MINT, "s": "#efb384", "j": "#f3ead2", "w": "#8a5636", "k": INK, "p": PURPLE, "l": "#c9b6ff"}
PERSON = [
    (8, 5, "...hhhhh"),
    (8, 6, "..hhhhhhh"),
    (8, 7, ".hhhhhhhhh"),
    (8, 8, ".hhhhhhhhh"),
    (8, 9, "ccccccccccc"),
    (8, 10, "ccccccccccc"),
    (9, 11, "wwsssssss"),
    (9, 12, "wwssskss"),
    (9, 13, "wsssskssss"),
    (9, 14, "sssssssss"),
    (10, 15, "ssskkkks"),
    (10, 16, "sssssss"),
    (8, 18, "jjjjjjjj"),
    (6, 19, "jjjjjjjjjjjjjj"),
    (6, 20, "jjjjjjjjjjjjjjss"),
    (6, 21, "jjjjjjjjkkjjjjss"),
    (6, 22, "jjjkjjjj"),
    (7, 23, "sskwwwww"),
    (7, 24, "sskwwwwww"),
    (10, 25, "wwwwwww"),
    (9, 26, "wwwwwwwww"),
    (9, 27, "wwwwkkwwww"),
    (9, 28, "wwwwkkwwww"),
    (8, 29, "wwwwwkkwwww"),
]
CATCH = [
    (28, 14, "pp"),
    (27, 15, "pppp"),
    (27, 16, "pkpp"),
    (26, 17, "pppppp"),
    (26, 18, "lppppp"),
    (26, 19, "lppkppp"),
    (26, 20, "lpppppp"),
    (26, 21, "lpkppp"),
    (27, 22, "ppppp"),
    (28, 23, "ppp"),
    (28, 24, "pp"),
    (27, 25, "pppp"),
    (26, 26, "pp..pp"),
]
ROD = [(18, 23), (19, 22), (22, 18), (22, 17), (23, 16), (23, 15), (24, 14), (24, 13), (24, 12), (25, 11), (25, 10), (25, 9), (26, 8), (26, 7), (27, 6), (28, 5), (29, 5), (30, 5), (31, 6), (32, 7)]
RIPPLES = [(4, 31, 6), (13, 32, 4), (20, 31, 5), (27, 32, 5), (8, 33, 3), (17, 34, 6), (28, 34, 3)]


def drawing(rows):
    return {(x + i, y): letter for x, y, row in rows for i, letter in enumerate(row) if letter != "."}


def make_logo():
    """An angler with a fish on, over the hat's colours. The figure is stitched; the ground is flat."""
    size, person, catch = 36, drawing(PERSON), drawing(CATCH)
    shapes = {**person, **catch}
    edge = {(x + dx, y + dy) for x, y in shapes for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))} | set(ROD) | {(x + 1, y) for x, y in ROD[:-1]}
    ink = (edge - set(shapes)) | {cell for cell, letter in shapes.items() if letter == "k"}
    ink = {(x, y) for x, y in ink if y < 30}
    svg = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {size} {size}">',
           f'<path fill="{INK}" d="M0 0h{size}v{size}H0z"/>',
           f'<path fill="{PURPLE}" d="M1 1h34v34H1z"/>', f'<path fill="{MINT}" d="M10 1H35V25z"/>', f'<path fill="#a2623f" d="M22 13.500 35 25V31H12z"/>'.replace("13.500", "12.52"),
           f'<path fill="{INK}" d="M0 30H36V36H0z"/>']
    for letter, colour in COLOURS.items():
        cells = {cell for cell, found in shapes.items() if found == letter and cell[1] < 30}
        if cells and letter != "k":
            svg.append(layer(cells, colour))
    svg.append(layer(ink, INK))
    svg.append(f'<path stroke="{INK}" stroke-width=".45" d="M32.6 7.5 29 14.3"/>')
    svg.append(layer({(x + i, y) for x, y, length in RIPPLES for i in range(length)}, MINT))
    svg.append("</svg>\n")
    (ROOT / "icons" / "logo.svg").write_text("\n".join(svg))


def layer(cells, colour):
    return f'<path fill="{colour}" d="{svg_path(cells)}"/>'


if __name__ == "__main__":
    make_font()
    make_logo()
