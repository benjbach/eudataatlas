"""Prepare the main measure maps and their edition index from GISCO's archived exports."""
import json
from pathlib import Path
import xml.etree.ElementTree as ET
from zipfile import ZipFile

if __package__:
    from .compare_nuts2_changes import shape
else:
    from aux.compare_nuts2_changes import shape

GEO = Path(__file__).resolve().parents[1] / "data/geo"
TARGET = GEO / "geo-temporal"
SVG = "http://www.w3.org/2000/svg"


def prepare(source, year):
    # The pre-2021 exports have a different vertical origin.
    top = 133.2 if year < 2021 else 171.9

    def load(kind, level, scale="03M"):
        name = f"NUTS_{kind}_{scale}_{year}_3035_LEVL_{level}.svg"
        folder = TARGET if scale == "10M" else source
        with ZipFile(folder / (name + ".zip")) as archive:
            root = ET.fromstring(archive.read(name))
        root.set("viewBox", f"413.65 {top} 386.5 386.5")
        return TARGET / name, root

    scale = "10M" if all(
        (TARGET / f"NUTS_{kind}_10M_{year}_3035_LEVL_0.svg.zip").exists()
        for kind in ("RG", "BN")
    ) else "03M"
    regional_file, regions = load("RG", 2)
    country_file, countries = load("RG", 0, scale)
    outline_file, outlines = load("BN", 0, scale)

    # Anchor symbols inside the largest land mass, away from overseas islands.
    for root in (regions, countries):
        for path in root.findall(".//{*}path"):
            geometry = shape(path.attrib["d"])
            land = max(geometry.geoms, key=lambda g: g.area) if geometry.geom_type == "MultiPolygon" else geometry
            center = land.centroid
            if not land.contains(center):
                center = land.representative_point()
            path.set("data-cx", f"{center.x:.5f}")
            path.set("data-cy", f"{center.y:.5f}")

    # BN has numeric segment IDs. Draw its lines as one stroke and keep
    # country-coded polygons invisible until a bar or chart item is hovered.
    group = outlines.find("{*}g")
    borders = " ".join(p.attrib["d"] for p in group.findall(".//{*}path"))
    group.clear()
    group.set("id", f"NUTS_BN_{scale}_{year}_3035")
    ET.SubElement(group, f"{{{SVG}}}path", {
        "d": borders, "fill": "none", "stroke": "#d3d3d3",
        "stroke-width": "0.1", "pointer-events": "none",
    })
    for path in countries.findall(".//{*}path"):
        group.append(ET.Element(f"{{{SVG}}}path", {
            "id": path.attrib["id"], "d": path.attrib["d"],
            "fill": "none", "stroke": "none",
        }))
    for name, root in [(regional_file, regions), (outline_file, outlines), (country_file, countries)]:
        ET.ElementTree(root).write(name, encoding="utf-8", xml_declaration=True)

    return {
        "year": year,
        "regions": regional_file.name,
        "countries": country_file.name,
        "outlines": outline_file.name,
        "names": f"{source.name}/NUTS_AT_{year}.csv",
        "regionCodes": sorted(p.attrib["id"] for p in regions.findall(".//{*}path")),
        "countryCodes": sorted(p.attrib["id"] for p in countries.findall(".//{*}path")),
    }


def main():
    ET.register_namespace("", SVG)
    editions = [prepare(folder, int(folder.name.split("-")[2]))
                for folder in sorted(TARGET.glob("ref-nuts-????-03m.svg")) if folder.is_dir()]
    (TARGET / "editions.json").write_text(json.dumps(editions, indent=2) + "\n")
    codes = {code for edition in editions for code in edition["regionCodes"]}
    codes.add("NO0B2")  # Separate Svalbard inset.
    (GEO / "region_codes.json").write_text(json.dumps(sorted(codes), indent=2) + "\n")


if __name__ == "__main__":
    main()
