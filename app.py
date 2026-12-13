import csv
import json
import os
import re
from pathlib import Path

from flask import Flask, abort, jsonify, render_template, request, send_from_directory


app = Flask(__name__)
app.config["TEMPLATES_AUTO_RELOAD"] = True
CSV_FILE = Path(os.environ.get("CSV_FILE", "/app/data/data.csv"))
REMOTE_REGION_CODES = ("NO0B2", "PT20", "PT30", "ES70", "FRY3", "FRY2", "FRY1", "FRY5", "FRY4")


def read_csv():
    with CSV_FILE.open(newline="", encoding="utf-8-sig") as csv_file:
        reader = csv.DictReader(csv_file)
        if not reader.fieldnames:
            raise ValueError("The CSV file must include a header row.")
        return reader.fieldnames, list(reader)


@app.get("/")
def index():
    project_dir = Path(__file__).parent
    csv_dir = project_dir / "data/csv"
    csv_files = sorted(csv_dir.rglob("*.csv"), key=lambda path: (path.stem.casefold(), path.as_posix().casefold()))
    with (project_dir / "data/meta/measures.csv").open(newline="", encoding="utf-8-sig") as source:
        metadata = {row["measure"]: row for row in csv.DictReader(source)}
    spokes = [
        {
            "name": path.stem,
            "angle": index * 360 / len(csv_files),
            "hue": float(metadata[path.stem]["color_hue"]),
        }
        for index, path in enumerate(csv_files)
    ]
    measures = []

    def parse_coverage(value):
        try:
            parsed = json.loads(value or "{}")
            return parsed if isinstance(parsed, dict) else {}
        except (TypeError, json.JSONDecodeError):
            return {}

    def heat_color(fraction):
        # Low missingness is green, high missingness is red.
        hue = round(120 * (1 - max(0, min(1, fraction))))
        return f"hsl({hue}, 65%, 38%)"

    def entity_cells(raw_value):
        fractions = parse_coverage(raw_value)
        cells = []
        for code, raw_fraction in sorted(fractions.items()):
            try:
                fraction = max(0, min(1, float(raw_fraction)))
            except (TypeError, ValueError):
                continue
            cells.append({
                "code": code,
                "percent": f"{fraction:.0%}",
                "color": heat_color(fraction),
            })
        return cells

    for path in csv_files:
        row = metadata[path.stem]
        badges = []
        if row.get("EU27", "").strip():
            badges.append({"label": "EU27", "kind": "eu"})
        country_by_year = parse_coverage(row.get("country_coverage_by_year"))
        region_by_year = parse_coverage(row.get("region_coverage_by_year"))
        years = sorted(set(country_by_year) | set(region_by_year), key=lambda year: float(year))

        country_total = sum(int(country_by_year.get(year, {}).get("n_total", 0)) for year in years)
        country_missing = sum(int(country_by_year.get(year, {}).get("n_without_data", 0)) for year in years)
        country_missing_fraction = country_missing / country_total if country_total else None
        region_missing_raw = (row.get("region_missing_fraction") or "").strip()
        region_missing_fraction = float(region_missing_raw) if region_missing_raw else None

        year_heat = []
        for year in years:
            year_country = country_by_year.get(year, {})
            year_region = region_by_year.get(year, {})
            total = int(year_country.get("n_total", 0)) + int(year_region.get("n_total", 0))
            missing = int(year_country.get("n_without_data", 0)) + int(year_region.get("n_without_data", 0))
            if total:
                fraction = missing / total
                year_heat.append({
                    "year": year,
                    "percent": f"{fraction:.0%}",
                    "color": heat_color(fraction),
                })
        measures.append({
            "name": path.stem,
            "hue": float(row["color_hue"]),
            "badges": badges,
            "has_country": bool(row.get("country", "").strip()),
            "has_region": bool(row.get("region", "").strip()),
            "has_eu": bool(row.get("EU27", "").strip()),
            "years_count": len(years),
            "year_heat": year_heat,
            "country_missing_fraction": country_missing_fraction,
            "region_missing_fraction": region_missing_fraction,
            "country_cells": entity_cells(row.get("country_missing_fraction_by_code")),
            "region_cells": entity_cells(row.get("region_missing_fraction_by_code")),
        })
    return render_template("index.html", spokes=spokes, measures=measures)


@app.get("/measure-data/<measure_name>.csv")
def measure_data(measure_name):
    if not re.fullmatch(r"[A-Za-z][A-Za-z0-9_-]*", measure_name):
        abort(404)
    csv_root = Path(__file__).parent / "data/csv"
    matches = list(csv_root.rglob(f"{measure_name}.csv"))
    if not matches:
        abort(404)
    return send_from_directory(matches[0].parent, matches[0].name)


@app.get("/measure-catalog.json")
def measure_catalog():
    project_dir = Path(__file__).parent
    csv_dir = project_dir / "data/csv"
    csv_files = sorted(
        (path for path in csv_dir.rglob("*.csv") if path.stem and not path.name.startswith(".")),
        key=lambda path: (path.stem.casefold(), path.as_posix().casefold()),
    )
    with (project_dir / "data/meta/measures.csv").open(newline="", encoding="utf-8-sig") as source:
        metadata = {row["measure"]: row for row in csv.DictReader(source)}

    catalog = []
    for path in csv_files:
        row = metadata.get(path.stem)
        if row is None:
            continue
        try:
            hue = float(row["color_hue"])
        except (KeyError, TypeError, ValueError):
            hue = 240.0
        catalog.append({
            "name": path.stem,
            "hue": hue,
            "colorHigh": f"hsl({hue:g}, 72%, 62%)",
            "hasEu": bool(row.get("EU27", "").strip()),
        })
    return jsonify(catalog)


@app.get("/measure-map/map.svg")
def measure_map():
    return send_from_directory(
        Path(__file__).parent / "data/geo",
        "NUTS_RG_10M_2024_3035_LEVL_2.svg",
    )


@app.get("/measure-map/countries.svg")
def country_map():
    return send_from_directory(
        Path(__file__).parent / "data/geo",
        "NUTS_RG_03M_2024_3035_LEVL_0.svg",
    )


@app.get("/measure-map/country-borders.svg")
def country_borders():
    return send_from_directory(
        Path(__file__).parent / "data/geo",
        "NUTS_BN_03M_2024_3035_LEVL_0.svg",
    )


@app.get("/measure-map/nuts.csv")
def nuts_names():
    return send_from_directory(Path(__file__).parent / "data/geo", "NUTS_AT_2024.csv")


@app.get("/measure-map/region-codes.json")
def region_codes():
    return send_from_directory(Path(__file__).parent / "data/geo", "region_codes.json")


@app.get("/measure-map/remote/<region_code>.json")
def remote_region_maps(region_code):
    if region_code not in REMOTE_REGION_CODES:
        abort(404)
    geo_dir = Path(__file__).parent / "data/geo"
    sources = {
        "boundary": f"NUTS_BN_03M_2024_3035_LEVL_0_{region_code}.svg",
        "country": f"NUTS_RG_03M_2024_3035_LEVL_0_{region_code}.svg",
        "region": f"NUTS_RG_10M_2024_3035_LEVL_2_{region_code}.svg",
    }
    try:
        maps = {key: (geo_dir / filename).read_text(encoding="utf-8") for key, filename in sources.items()}
    except FileNotFoundError:
        abort(404)
    return jsonify(code=region_code, **maps)


@app.get("/flags/<flag_code>.svg")
def country_flag(flag_code):
    return send_from_directory(Path(__file__).parent / "data/flags", f"{flag_code.lower()}.svg")


@app.get("/api/data")
def data():
    try:
        columns, rows = read_csv()
    except FileNotFoundError:
        return jsonify(error=f"CSV file not found: {CSV_FILE.name}"), 500
    except (OSError, UnicodeError, csv.Error, ValueError) as error:
        return jsonify(error=f"Could not read CSV file: {error}"), 500

    filter_column = request.args.get("column", "")
    filter_value = request.args.get("value", "").strip()
    search = request.args.get("q", "").strip().casefold()

    if filter_column and filter_column not in columns:
        return jsonify(error=f"Unknown CSV column: {filter_column}"), 400

    if filter_value and filter_column:
        expected = filter_value.casefold()
        rows = [
            row for row in rows
            if (row.get(filter_column) or "").casefold() == expected
        ]
    if search:
        rows = [
            row for row in rows
            if any(search in (value or "").casefold() for value in row.values())
        ]

    return jsonify(columns=columns, rows=rows[:5000], truncated=len(rows) > 5000)


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=8000)
