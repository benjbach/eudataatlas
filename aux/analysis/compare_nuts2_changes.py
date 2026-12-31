"""Compare NUTS 0–3 areas from local GISCO archives without modifying geometry.

Run python3 aux/compare_nuts2_changes.py with Shapely 2 installed. The first
edition is the baseline. Each later edition lists newly appearing IDs and the
absolute area change (%) for continuing IDs, including zero. The viewer applies
its own threshold. Disappearing IDs have no polygon in the later edition.
"""
import json
import re
import xml.etree.ElementTree as ET
from pathlib import Path
from zipfile import ZipFile

from shapely import LineString, build_area, unary_union

DATA = Path(__file__).resolve().parents[1] / "data"
MAPS = DATA / "geo/geo-temporal"
OUTPUT = DATA / "analysis/region_changes.json"


def shape(d):
    # These exports use absolute, closed polygon rings, including islands and holes.
    rings = []
    for ring in re.findall(r"M([^Z]+)Z", d):
        coords = list(map(float, ring.split()))
        if len(coords) >= 6:
            points = list(zip(coords[::2], coords[1::2]))
            rings.append(LineString(points + [points[0]]))
    return build_area(unary_union(rings)).buffer(0)


def read_areas(path):
    with ZipFile(path) as archive:
        root = ET.fromstring(archive.read(path.stem))
    areas = {}
    for element in root.findall(".//{*}path"):
        code = element.attrib["id"]
        if code in areas:
            raise ValueError(f"Duplicate region {code} in {path}")
        area = round(shape(element.attrib["d"]).area, 10)
        if area <= 0:
            raise ValueError(f"Empty region {code} in {path}")
        areas[code] = area
    if not areas:
        raise ValueError(f"No regions in {path}")
    return areas


def compare_level(level, years):
    previous = None
    changes = {}
    for year in years:
        folder = MAPS / f"ref-nuts-{year}-03m.svg"
        current = read_areas(folder / f"NUTS_RG_03M_{year}_3035_LEVL_{level}.svg.zip")
        added, percentages = [], {}
        if previous is not None:
            for code, area in sorted(current.items()):
                if code not in previous:
                    added.append(code)
                else:
                    percentages[code] = 100 * abs(area - previous[code]) / previous[code]
        changes[year] = {"new": added, "changePct": percentages}
        previous = current
    return changes


if __name__ == "__main__":
    years = sorted(int(p.name.split("-")[2]) for p in MAPS.glob("ref-nuts-????-03m.svg") if p.is_dir())
    if not years:
        raise ValueError(f"No NUTS editions in {MAPS}")
    results = {level: compare_level(level, years) for level in range(4)}
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_text(json.dumps(results, indent=2, allow_nan=False) + "\n", encoding="utf-8")
    print(f"Wrote {len(results)} levels across {len(years)} editions to {OUTPUT}")
