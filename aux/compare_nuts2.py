"""Compare consecutive NUTS SVGs for levels 0 through 3. Requires Shapely 2."""
import re
import xml.etree.ElementTree as ET
from pathlib import Path

from shapely import LineString, build_area, unary_union

MAPS = Path(__file__).resolve().parents[1] / "static/pages/maps"


def shape(d):
    # These exports use absolute, closed polygon rings, including islands and holes.
    rings = []
    for ring in re.findall(r"M([^Z]+)Z", d):
        coords = list(map(float, ring.split()))
        if len(coords) >= 6:
            points = list(zip(coords[::2], coords[1::2]))
            rings.append(LineString(points + [points[0]]))
    return build_area(unary_union(rings)).buffer(0)


def compare_level(level):
    previous = None
    ET.register_namespace("", "http://www.w3.org/2000/svg")
    for path in sorted(MAPS.glob(f"NUTS_RG_03M_????_3035_LEVL_{level}.svg")):
        tree = ET.parse(path)
        paths = tree.findall(".//{*}path")
        current = {el.attrib["id"]: round(shape(el.attrib["d"]).area, 10) for el in paths}
        if len(current) != len(paths):
            raise ValueError(f"Duplicate region ID in {path}")
        for el in paths:
            code = el.attrib["id"]
            area = current[code]
            if area <= 0:
                raise ValueError(f"Empty region {code} in {path}")
            el.set("data-area", str(area))
            el.attrib.pop("data-change", None)
            el.attrib.pop("data-new", None)
            fill = "#484848"
            if previous is not None:
                if code not in previous:
                    el.set("data-new", "true")
                    fill = "#a4ed9a"
                else:
                    change = 100 * abs(area - previous[code]) / previous[code]
                    el.set("data-change", str(change))
                    if change > 1:
                        fill = "#ffca39"
            el.set("stroke", "#000000")
            el.set("fill", fill)
        tree.write(path, encoding="utf-8", xml_declaration=True)
        previous = current


if __name__ == "__main__":
    for level in range(4):
        compare_level(level)
