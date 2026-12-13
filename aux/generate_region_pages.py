#!/usr/bin/env python3
"""Generate one circular measure visualization page for every region."""

import csv
import html
import json
import math
import re
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
TEMPLATE = ROOT / "static/pagetemplates/region.html"
REGION_CODES = ROOT / "data/geo/region_codes.json"
REGION_NAMES = ROOT / "data/geo/NUTS_AT_2024.csv"
MAP_SVG = ROOT / "data/geo/NUTS_RG_10M_2024_3035_LEVL_2.svg"
MEASURE_METADATA = ROOT / "data/meta/measures.csv"
DATA_DIR = ROOT / "data/csv"
OUTPUT_DIR = ROOT / "static/regions"
REGION_DATA_CODE = {"NO0B2": "NO0B"}
SVG_NS = "http://www.w3.org/2000/svg"
ET.register_namespace("", SVG_NS)


def finite_number(raw_value):
    try:
        value = float((raw_value or "").strip())
    except (TypeError, ValueError):
        return None
    return value if math.isfinite(value) else None


def first_numeric_column(headers, records):
    metadata = {
        "NUTS_ID", "YEAR", "NUTS_LEVEL", "NUTS_LABEL", "NUTS", "NUTS_NAME",
        "COUNTRY", "COUNTRY_CODE", "CNTR_CODE", "TIME_PERIOD", "NAME_LATN",
    }
    for column in headers:
        if column.upper() in metadata:
            continue
        if any(finite_number(row.get(column)) is not None for row in records):
            return column
    return None


def latest_values(path):
    with path.open(newline="", encoding="utf-8-sig") as source:
        reader = csv.DictReader(source)
        headers = reader.fieldnames or []
        records = list(reader)
    value_column = first_numeric_column(headers, records)
    if not value_column:
        return {}, {}

    regions = {}
    countries = {}
    for row in records:
        code = (row.get("NUTS_ID") or "").strip().upper()
        year = finite_number(row.get("Year"))
        value = finite_number(row.get(value_column))
        if year is None or value is None:
            continue
        target = regions if re.fullmatch(r"[A-Z]{2}[A-Z0-9]{1,3}", code) else countries if re.fullmatch(r"[A-Z]{2}", code) else None
        if target is None:
            continue
        if code not in target or year >= target[code][0]:
            target[code] = (year, value)
    return (
        {code: value for code, (year, value) in regions.items()},
        {code: value for code, (year, value) in countries.items()},
    )


def spoke_markup(index, total, measure, hue, value, minimum, maximum):
    angle = index * 360 / total
    if value is None or minimum is None or maximum is None:
        length = 1
        value_text = "No data"
        spoke_class = "atlas-spoke atlas-spoke-missing"
    else:
        ratio = 1 if maximum == minimum else (value - minimum) / (maximum - minimum)
        ratio = max(0, min(1, ratio))
        length = max(1, ratio * 175)
        value_text = f"{value:.6g}"
        spoke_class = "atlas-spoke"
    endpoint = 330 - length
    safe_measure = html.escape(measure)
    return (
        f'<g transform="rotate({angle:.3f} 450 450)" '
        f'style="--spoke-color: hsl({hue:.3f}, 72%, 62%)" aria-label="{safe_measure}: {value_text}">'
        f'<line class="{spoke_class}" x1="450" y1="330" x2="450" y2="{endpoint:.3f}" />'
        f'<line class="atlas-spoke-difference" x1="454" y1="330" x2="454" y2="330" />'
        f'<text class="atlas-spoke-label" x="450" y="145" transform="rotate(-90 450 145)">{safe_measure}</text>'
        f'<title>{safe_measure}: {value_text}</title></g>'
    )


def main():
    template = TEMPLATE.read_text(encoding="utf-8")
    codes = json.loads(REGION_CODES.read_text(encoding="utf-8"))
    with REGION_NAMES.open(newline="", encoding="utf-8-sig") as source:
        names = {
            row["NUTS_ID"].strip(): row["NAME_LATN"].strip()
            for row in csv.DictReader(source)
            if row.get("NUTS_ID", "").strip() and row.get("NAME_LATN", "").strip()
        }
    codes = sorted(codes, key=lambda code: (names.get(code, code).casefold(), code.casefold()))
    with MEASURE_METADATA.open(newline="", encoding="utf-8-sig") as source:
        measures = list(csv.DictReader(source))
    map_root = ET.parse(MAP_SVG).getroot()
    map_root.set("width", "1000")
    map_root.set("height", "1000")
    for path in map_root.findall(f".//{{{SVG_NS}}}path"):
        path.set("fill", "#273139")
        path.set("stroke", "#65737c")
        path.set("stroke-width", "0.12")
    parents = {child: parent for parent in map_root.iter() for child in list(parent)}
    for path in map_root.findall(f".//{{{SVG_NS}}}path"):
        code = path.get("id")
        if not code:
            continue
        parent = parents[path]
        child_index = list(parent).index(path)
        link = ET.Element(f"{{{SVG_NS}}}a", {"href": f"{code}.html", "target": "_top"})
        parent.remove(path)
        parent.insert(child_index, link)
        link.append(path)
    map_styles = ET.Element(f"{{{SVG_NS}}}style")
    map_styles.text = "a{cursor:pointer}a:hover path{fill:#4b5963}"
    map_root.insert(0, map_styles)
    data_files = {
        path.stem: path
        for path in DATA_DIR.rglob("*.csv")
        if path.stem and not path.name.startswith(".")
    }
    measures_by_name = {row["measure"]: row for row in measures}
    measure_data = []
    for name in sorted(data_files, key=lambda value: value.casefold()):
        metadata = measures_by_name.get(name)
        if metadata is None:
            continue
        regional_values, country_values = latest_values(data_files[name])
        measure_data.append({
            "name": name,
            "hue": float(metadata.get("color_hue") or 0),
            "minimum": finite_number(metadata.get("value_min")),
            "maximum": finite_number(metadata.get("value_max")),
            "regional_values": regional_values,
            "country_values": country_values,
        })

    (OUTPUT_DIR / "measure-values.json").write_text(
        json.dumps([
            {"minimum": measure["minimum"], "maximum": measure["maximum"],
             "regions": measure["regional_values"], "countries": measure["country_values"]}
            for measure in measure_data
        ], separators=(",", ":")),
        encoding="utf-8",
    )

    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    ET.ElementTree(map_root).write(OUTPUT_DIR / "map.svg", encoding="utf-8", xml_declaration=True)
    for region_index, code in enumerate(codes):
        if not re.fullmatch(r"[A-Za-z]{2}[A-Za-z0-9]{1,3}", code):
            raise ValueError(f"Invalid regional code in {REGION_CODES}: {code!r}")
        name = html.escape(names.get(code, code))
        data_code = REGION_DATA_CODE.get(code, code)
        selected_path = map_root.find(f".//{{{SVG_NS}}}path[@id='{code}']")
        remote_inset = ""
        if selected_path is not None:
            highlighted_region = f'<path d="{html.escape(selected_path.get("d", ""), quote=True)}" />'
        else:
            remote_map = ROOT / f"data/geo/NUTS_RG_10M_2024_3035_LEVL_2_{code}.svg"
            if not remote_map.exists():
                raise ValueError(f"{code} is missing from the mainland and regional map SVGs")
            remote_root = ET.parse(remote_map).getroot()
            selected_path = remote_root.find(f".//{{{SVG_NS}}}path[@id='{code}']")
            if selected_path is None:
                raise ValueError(f"{code} is missing from {remote_map}")
            remote_name = html.escape(names.get(code, code))
            remote_inset = (
                '<div class="region-map-inset">'
                '<svg viewBox="0 0 1000 1000" aria-hidden="true">'
                f'<a href="{code}.html"><path d="{html.escape(selected_path.get("d", ""), quote=True)}" /></a>'
                f'</svg><span>{remote_name}</span></div>'
            )
            highlighted_region = ""
        country_code = code[:2]
        spokes = []
        for spoke_index, measure in enumerate(measure_data):
            value = measure["regional_values"].get(data_code)
            if value is None:
                value = measure["country_values"].get(country_code)
            spokes.append(spoke_markup(
                spoke_index,
                len(measure_data),
                measure["name"],
                measure["hue"],
                value,
                measure["minimum"],
                measure["maximum"],
            ))
        menu_items = []
        for other_code in codes:
            if other_code == code:
                continue
            other_name = html.escape(names.get(other_code, other_code), quote=True)
            href = f"{other_code}.html"
            menu_items.append(
                '<li class="measure-page-item">'
                '<span class="measure-page-summary">'
                f'<a class="measure-page-name" href="{href}">{other_name}</a>'
                '</span>'
                '<span class="measure-page-actions">'
                f'<a href="{href}" aria-label="Open {other_name} in the same tab">Same tab</a>'
                f'<a href="{href}" target="_blank" rel="noopener noreferrer" aria-label="Open {other_name} in a new tab">New tab</a>'
                '</span></li>'
            )
        previous = codes[region_index - 1] if region_index > 0 else None
        following = codes[region_index + 1] if region_index + 1 < len(codes) else None
        substitutions = {
            "{{REGION_NAME}}": name,
            "{{REGION_CODE}}": code,
            "{{REGION_MAP_PATH}}": highlighted_region,
            "{{REGION_REMOTE_INSET}}": remote_inset,
            "{{REGION_SPOKES}}": "\n".join(spokes),
            "{{REGION_MENU_ITEMS}}": "\n".join(menu_items),
            "{{PREVIOUS_URL}}": f"{previous}.html" if previous else "#",
            "{{NEXT_URL}}": f"{following}.html" if following else "#",
            "{{PREVIOUS_DISABLED_CLASS}}": "is-disabled" if previous is None else "",
            "{{NEXT_DISABLED_CLASS}}": "is-disabled" if following is None else "",
            "{{PREVIOUS_DISABLED_ATTR}}": 'aria-disabled="true" tabindex="-1"' if previous is None else "",
            "{{NEXT_DISABLED_ATTR}}": 'aria-disabled="true" tabindex="-1"' if following is None else "",
        }
        page = template
        for placeholder, replacement in substitutions.items():
            page = page.replace(placeholder, replacement)
        (OUTPUT_DIR / f"{code}.html").write_text(page, encoding="utf-8")

    print(f"Generated {len(codes)} region pages in static/regions")


if __name__ == "__main__":
    main()
