#!/usr/bin/env python3
"""Summarize data ranges and country/regional coverage for each measure CSV.

The stored value range uses the first numeric measure column and regional rows
(or country rows for country-only files), across every year. Coverage columns
are JSON so the results stay together in measures.csv and can be regenerated
whenever source data changes.
"""

import csv
import json
import math
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA_DIR = ROOT / "data/csv/measures"
METADATA_FILE = ROOT / "data/meta/measures.csv"
OUTPUT_COLUMNS = [
    "description",
    "value_min",
    "value_max",
    "country_coverage_by_year",
    "region_coverage_by_year",
    "country_missing_fraction_by_code",
    "region_missing_fraction_by_code",
    "region_missing_fraction",
]
COUNTRY_CODE = re.compile(r"^[A-Za-z]{2}$")
REGION_CODE = re.compile(r"^[A-Za-z]{2}[A-Za-z0-9]{1,3}$")


def measure_description(path):
    """Prefer the first measure after Year, even when NUTS_ID follows Year."""
    text = path.with_suffix(".txt").read_text(encoding="utf-8-sig")
    before_year = None
    seen_year = False
    for line in text.splitlines():
        if not line.startswith("- "):
            continue
        name, _, description = line[2:].partition(":")
        name = name.strip().casefold()
        if name == "year":
            seen_year = True
            continue
        if name in {"country", "nuts", "nuts_id", "nuts1_id", "nuts_level", "nuts_label"}:
            continue
        description = description.strip()
        if description == "No description recorded in the Stata file.":
            description = ""
        if seen_year:
            return description
        if before_year is None:
            before_year = description
    # Some files put the measure before Year.
    return before_year or ""


def finite_number(raw_value):
    try:
        value = float((raw_value or "").strip())
    except (TypeError, ValueError):
        return None
    return value if math.isfinite(value) else None


def fraction_json(values):
    return json.dumps(values, ensure_ascii=False, separators=(",", ":"), sort_keys=True)


def analyze_file(path):
    with path.open(newline="", encoding="utf-8-sig") as source:
        reader = csv.DictReader(source)
        if not reader.fieldnames or "NUTS_ID" not in reader.fieldnames or "Year" not in reader.fieldnames:
            raise ValueError(f"{path} must have NUTS_ID and Year columns")
        metadata_columns = {
            "NUTS_ID", "YEAR", "CNTR_CODE", "NAME_LATN", "NUTS_NAME",
            "NUTS_LEVEL", "NUTS_LABEL", "COUNTRY", "COUNTRY_CODE", "TIME_PERIOD",
        }
        value_columns = [column for column in reader.fieldnames if column.upper() not in metadata_columns]
        records = list(reader)
        value_column = next((
            column for column in value_columns
            if any(finite_number(row.get(column)) is not None for row in records)
        ), None)
        years = set()
        countries = set()
        regions = set()
        observed = set()
        regional_values = []
        country_values = []

        for row in records:
            code = (row.get("NUTS_ID") or "").strip()
            raw_year = (row.get("Year") or "").strip()
            if not code or not raw_year:
                continue
            try:
                year_number = float(raw_year)
                year = str(int(year_number)) if year_number.is_integer() else str(year_number)
            except ValueError:
                continue

            if COUNTRY_CODE.fullmatch(code):
                countries.add(code)
                is_region = False
            elif REGION_CODE.fullmatch(code) and not code.upper().startswith("EU27"):
                regions.add(code)
                is_region = True
            else:
                continue

            if value_column:
                value = finite_number(row.get(value_column))
                if value is not None:
                    (regional_values if is_region else country_values).append(value)

            years.add(year)
            has_data = False
            for column in value_columns:
                try:
                    if math.isfinite(float((row.get(column) or "").strip())):
                        has_data = True
                        break
                except ValueError:
                    continue
            if has_data:
                observed.add((code, year))

    sorted_years = sorted(years, key=float)

    def yearly_coverage(codes):
        total = len(codes)
        result = {}
        for year in sorted_years:
            with_data = sum((code, year) in observed for code in codes)
            without_data = total - with_data
            result[year] = {
                "with_data": round(with_data / total, 6) if total else None,
                "without_data": round(without_data / total, 6) if total else None,
                "n_with_data": with_data,
                "n_without_data": without_data,
                "n_total": total,
            }
        return fraction_json(result)

    country_missing = {
        code: round(
            sum((code, year) not in observed for year in sorted_years) / len(sorted_years),
            6,
        )
        for code in sorted(countries)
    } if sorted_years else {}
    region_missing_by_code = {
        code: round(
            sum((code, year) not in observed for year in sorted_years) / len(sorted_years),
            6,
        )
        for code in sorted(regions)
    } if sorted_years else {}
    region_missing = (
        round(
            sum((code, year) not in observed for code in regions for year in sorted_years)
            / (len(regions) * len(sorted_years)),
            6,
        )
        if regions and sorted_years
        else ""
    )

    return {
        "value_min": min(regional_values) if regional_values else min(country_values) if country_values else "",
        "value_max": max(regional_values) if regional_values else max(country_values) if country_values else "",
        "country_coverage_by_year": yearly_coverage(countries),
        "region_coverage_by_year": yearly_coverage(regions),
        "country_missing_fraction_by_code": fraction_json(country_missing),
        "region_missing_fraction_by_code": fraction_json(region_missing_by_code),
        "region_missing_fraction": region_missing,
    }


def main():
    with METADATA_FILE.open(newline="", encoding="utf-8-sig") as source:
        reader = csv.DictReader(source)
        original_fields = reader.fieldnames or []
        rows = list(reader)
    if not original_fields or "measure" not in original_fields:
        raise ValueError(f"{METADATA_FILE} must contain a measure column")

    data_files = {path.stem: path for path in DATA_DIR.glob("*.csv")}
    if len(data_files) != len(list(DATA_DIR.glob("*.csv"))):
        raise ValueError(f"CSV basenames under {DATA_DIR} must be unique")
    output_fields = original_fields + [column for column in OUTPUT_COLUMNS if column not in original_fields]
    for row in rows:
        path = data_files.get(row["measure"])
        if path is None:
            raise FileNotFoundError(f"Missing data CSV for measure {row['measure']}")
        row["description"] = measure_description(path)
        row.update(analyze_file(path))

    with METADATA_FILE.open("w", newline="", encoding="utf-8") as destination:
        writer = csv.DictWriter(destination, fieldnames=output_fields)
        writer.writeheader()
        writer.writerows(rows)
    print(f"Updated coverage for {len(rows)} measures in {METADATA_FILE.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
