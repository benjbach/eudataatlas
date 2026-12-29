import csv
from collections import defaultdict
import json
import math
import os
import re
from functools import lru_cache
from pathlib import Path

from flask import Flask, abort, jsonify, redirect, render_template, request, send_from_directory, url_for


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


def measure_color(hue):
    return f"hsl({hue:g}, 72%, 62%)"


@app.get("/docs/<any('data-flow', 'data-workflow'):document>.<extension>")
def data_flow(document, extension):
    if extension not in {"html", "svg"}:
        abort(404)
    return send_from_directory(Path(__file__).parent / "docs", f"{document}.{extension}")


@app.get("/")
def index():
    schemes = {key: defaultdict(list) for key in ("Eurostats", "SPES")}
    meta = Path(__file__).parent / "data/meta"
    with (meta / "measures.csv").open(newline="", encoding="utf-8-sig") as source:
        colors = {row["measure"]: measure_color(float(row["color_hue"])) for row in csv.DictReader(source)}
    domains = {}
    with (meta / "classification.csv").open(encoding="utf-8-sig", newline="") as source:
        next(source)  # Group headings above the CSV field names
        for row in csv.DictReader(source):
            name = row["measure"]
            label = re.sub(r"(?<=[a-z])(?=[A-Z])", " ", name.replace("_", " "))
            measure = (name, label, row["description (from meta data)"])
            for key, groups in schemes.items():
                groups[row[key].strip()].append(measure)

            domain, dimension = row["SPES-Domain"], row["SPES-Dimension"]
            if domain and dimension:
                domains.setdefault(domain, {}).setdefault(dimension, []).append(name)

    trees = {key: radial_tree(groups) for key, groups in schemes.items()}
    return render_template("index.html", trees=trees, colors=colors, domains=domains,
                           indicators=SPES_INDICATORS)


# Public indicator labels and non-default columns for the two-level SPES view.
SPES_INDICATORS = {
    "GDP": ("GDP per capita", "GDPc"),
    "Employment_20_64": ("Employment (ages 20–64)", "Emp_2064_T"),
    "HHIncome": ("Disposable income", "HHIncPc"),
    "GERD": ("R&D expenditure", None),
    "Patent": ("Patent applications", None),
    "EmpTech": ("Knowledge-intensive employment", None),
    "LifeExp": ("Life expectancy", None),
    "InfMort": ("Infant mortality", None),
    "UnmetHealth": ("Access to healthcare", None),
    "AROP": ("Poverty risk", None),
    "MatDepr": ("Material deprivation", None),
    "LTUnemp": ("Long-term unemployment", None),
    "Education": ("Tertiary education", "TertT"),
    "EarlyLeave": ("Early school leaving", None),
    "AdultLearn": ("Lifelong learning", None),
    "AirPollution": ("PM2.5 concentration", "AirPollutionB"),
    "Emissions": ("Greenhouse gas emissions", None),
    "ResourceProductivity": ("Resource consumption", "DMC"),
    "Renewable": ("Renewable energy", None),
    "Recycling": ("Recycling", None),
    "EnergyProductivity": ("Energy efficiency", None),
    "QualityGov": ("Government quality", None),
    "Participation": ("Electoral participation", "Participation"),
    "Dim4": ("Institutional impartiality", "EQI_Impart"),
    "Crimes": ("Recorded crimes", None),
    "Corruption": ("Perceived corruption", None),
    "OECD_Regional": ("Personal safety (homicide rate)", "HOMIC_RA"),
}


def radial_tree(groups):
    # Reserve extra space for captions when there are many small branches.
    gap = 2 if len(groups) <= 5 else 5
    total = sum(map(len, groups.values()))
    step = 360 / (total + gap * len(groups))
    branches = []
    slot = gap / 2
    for pillar, measures in sorted(groups.items()):
        angle = (slot + (len(measures) - 1) / 2) * step - 90
        leaves = []
        for name, label, description in sorted(measures, key=lambda item: item[1].casefold()):
            leaf_angle = slot * step - 90
            delta = math.radians(leaf_angle - angle)
            # Cubic curve in the pillar's local coordinate system, tangent to both radii.
            x, y = math.cos(delta), math.sin(delta)
            path = f"M215,0 C352,0 {352*x:.2f},{352*y:.2f} {490*x:.2f},{490*y:.2f}"
            leaves.append((name, label, description, leaf_angle, path))
            slot += 1
        branches.append((pillar, angle, leaves))
        slot += gap
    return branches


@app.get("/static/pages/regionchanges.html")
def data_coverage():
    project_dir = Path(__file__).parent
    csv_dir = project_dir / "data/csv"
    csv_files = sorted(csv_dir.rglob("*.csv"), key=lambda path: (path.stem.casefold(), path.as_posix().casefold()))
    with (project_dir / "data/meta/measures.csv").open(newline="", encoding="utf-8-sig") as source:
        metadata = {row["measure"]: row for row in csv.DictReader(source)}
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
        if path.stem not in metadata:
            continue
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
    return render_template("regionchanges.html", measures=measures)


@app.get("/measure-data/<measure_name>.csv", defaults={"extension": "csv"})
@app.get("/measure-data/<measure_name>.txt", defaults={"extension": "txt"})
def measure_data(measure_name, extension):
    if not re.fullmatch(r"[A-Za-z][A-Za-z0-9_-]*", measure_name):
        abort(404)
    csv_root = Path(__file__).parent / "data/csv"
    matches = list(csv_root.rglob(f"{measure_name}.{extension}"))
    if not matches:
        abort(404)
    return send_from_directory(matches[0].parent, matches[0].name)


@app.get("/mds.html")
def mds_page():
    return redirect(url_for("static", filename="js/mds.html", level=request.args.get("level")))


@app.get("/data/meta/classification.csv")
def classification_csv():
    return send_from_directory(Path(__file__).parent / "data/meta", "classification.csv")


@app.get("/data/nuts2regions.csv")
def nuts2_regions():
    return send_from_directory(Path(__file__).parent / "data/csv", "nuts2regions.csv")


@app.get("/data/mds/<filename>")
def mds_data(filename):
    if filename != "mds.json" and not filename.endswith("-mds.json"):
        abort(404)
    return send_from_directory(Path(__file__).parent / "data/mds", filename)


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
            "colorHigh": measure_color(hue),
            "hasEu": bool(row.get("EU27", "").strip()),
        })
    return jsonify(catalog)


# Match the measure page's default numeric column, ignoring identifiers.
PROFILE_METADATA = {
    "nuts_id", "year", "nuts_level", "nuts_label", "nuts", "nuts_name",
    "country", "country_code", "cntr_code", "time_period",
}


@lru_cache(maxsize=200)
def profile_series(path, modified, requested_column):
    # Cache the numeric series across region clicks. The file timestamp invalidates edits.
    series = {}
    with path.open(newline="", encoding="utf-8-sig") as source:
        reader = csv.reader(source)
        headers = next(reader)
        code_index = headers.index("NUTS_ID")
        year_index = headers.index("Year")
        indexes = [i for i, name in enumerate(headers)
                   if name.strip().lower() not in PROFILE_METADATA]
        if requested_column in indexes:
            indexes = [requested_column]
        # Keep the first column with numeric data, even when its first rows are empty.
        chosen = None
        for row in reader:
            if len(row) <= max(code_index, year_index):
                continue
            try:
                year = int(row[year_index])
            except ValueError:
                continue
            for index in indexes:
                if index >= len(row) or (chosen is not None and index > chosen):
                    break
                if not row[index]:
                    continue
                try:
                    value = float(row[index])
                except ValueError:
                    continue
                if not math.isfinite(value):
                    continue
                if index != chosen:
                    chosen = index
                    series.clear()
                series.setdefault(row[code_index].strip(), {})[year] = value
                break
    return (headers[chosen] if chosen is not None else ""), series


@app.get("/region-profile/<code>.json")
def region_profile(code):
    root = Path(__file__).parent / "data"
    regions = set(json.loads((root / "geo/region_codes.json").read_text()))
    if code not in regions:
        abort(404)
    active = request.args.get("measure")
    column = request.args.get("column", type=int)
    with (root / "meta/measures.csv").open(newline="", encoding="utf-8-sig") as source:
        metadata = {row["measure"]: row for row in csv.DictReader(source)}
    result = []
    for path in sorted((root / "csv").rglob("*.csv"), key=lambda p: p.stem.casefold()):
        name = path.stem
        if name not in metadata or path.name.startswith("."):
            continue
        national = not metadata[name]["region"].strip()
        field, series = profile_series(path, path.stat().st_mtime_ns, column if name == active else None)
        points = sorted(series.get(code[:2] if national else code, {}).items())
        entry = dict(name=name, field=field, national=national, points=points)
        if points:
            year = points[-1][0]
            peers = [values[year] for key, values in series.items()
                     if year in values and ((len(key) == 2 and key.isalpha()) if national else key in regions)]
            entry.update(low=min(peers), high=max(peers))
        result.append(entry)
    return jsonify(result)


@app.get("/pages/nuts<int(min=0,max=3):level>-multiples.html")
def nuts_multiples(level):
    return redirect(url_for("static", filename=f"pages/nuts{level}-multiples.html"))


@app.get("/measure-map/temporal/<path:filename>")
def temporal_map(filename):
    if filename != "editions.json" and not filename.endswith((".svg", ".csv")):
        abort(404)
    return send_from_directory(Path(__file__).parent / "data/geo/geo-temporal", filename)


@app.get("/measure-map/map.svg")
def measure_map():
    return send_from_directory(
        Path(__file__).parent / "data/geo/geo-temporal",
        "NUTS_RG_03M_2027_3035_LEVL_2.svg",
    )


@app.get("/measure-map/countries.svg")
def country_map():
    return send_from_directory(
        Path(__file__).parent / "data/geo/geo-temporal",
        "NUTS_RG_03M_2016_3035_LEVL_0.svg",
    )


@app.get("/measure-map/country-borders.svg")
def country_borders():
    return send_from_directory(
        Path(__file__).parent / "data/geo/geo-temporal",
        "NUTS_BN_03M_2016_3035_LEVL_0.svg",
    )


@app.get("/measure-map/nuts.csv")
def nuts_names():
    return send_from_directory(Path(__file__).parent / "data/geo/geo-temporal", "ref-nuts-2027-03m.svg/NUTS_AT_2027.csv")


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


@app.get("/data/flags/<flag_code>.svg")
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
