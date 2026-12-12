import csv
import os
import re
from pathlib import Path

from flask import Flask, abort, jsonify, render_template, request, send_from_directory


app = Flask(__name__)
app.config["TEMPLATES_AUTO_RELOAD"] = True
CSV_FILE = Path(os.environ.get("CSV_FILE", "/app/data/data.csv"))


def read_csv():
    with CSV_FILE.open(newline="", encoding="utf-8-sig") as csv_file:
        reader = csv.DictReader(csv_file)
        if not reader.fieldnames:
            raise ValueError("The CSV file must include a header row.")
        return reader.fieldnames, list(reader)


@app.get("/")
def index():
    csv_dir = Path(__file__).parent / "data/csv"
    csv_files = sorted(csv_dir.rglob("*.csv"), key=lambda path: (path.stem.casefold(), path.as_posix().casefold()))
    spokes = [
        {
            "name": path.stem,
            "angle": index * 360 / len(csv_files),
            "hue": index * 360 / len(csv_files),
        }
        for index, path in enumerate(csv_files)
    ]
    measures = [path.stem for path in csv_files]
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
