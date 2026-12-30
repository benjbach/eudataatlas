#!/usr/bin/env python3
"""Build the atlas's NUTS 2 region directory from local measure coverage.

Run from the repository root with python3 aux/generate_nuts2regions.py.

Region selection
    Collect the four-character keys in region_missing_fraction_by_code across
    all rows of data/meta/measures.csv. A region can appear in just one measure.
    The missing fraction itself does not affect inclusion. Intersect these keys
    with data/geo/region_codes.json to exclude aggregates such as EU28.

Names and historical coverage
    Read the local NUTS attribute tables in data/geo/geo-temporal/ref-*/.
    Keep historical IDs, including retired ones, and use the latest nonempty
    name for each ID. Prefer NAME_LATN over NUTS_NAME. Historical GR codes
    keep their original region IDs but use EL for the country name lookup.
    Validate region and country names before opening the output for writing.

Output and rebuild order
    Replace data/csv/nuts2regions.csv with one row per ID, sorted by NUTS_ID.
    The three columns are NUTS_ID, NUTS_NAME and country (the country name).
    This rebuild removes any previously calculated scores and ranks. Run
    python3 -m aux.spes_calculation.calculate_SPES_indices next to restore those columns.
"""

import csv
import json
from pathlib import Path

DATA = Path(__file__).resolve().parents[1] / "data"
OUTPUT = DATA / "csv/nuts2regions.csv"


def main():
    with (DATA / "meta/measures.csv").open(encoding="utf-8-sig", newline="") as source:
        codes = {
            code
            for row in csv.DictReader(source)
            for code in json.loads(row["region_missing_fraction_by_code"] or "{}")
            if len(code) == 4
        }

    # Four-character coverage keys also include aggregates such as EU28.
    region_ids = set(json.loads((DATA / "geo/region_codes.json").read_text(encoding="utf-8")))
    selected = codes & region_ids
    if not selected:
        raise ValueError("No matching NUTS 2 regions in measure coverage")

    # Read oldest first so retired IDs survive and newer names take precedence.
    editions = (DATA / "geo/geo-temporal").glob("ref-*/NUTS_AT_*.csv")
    names = {}
    countries = {}
    for path in sorted(editions, key=lambda p: p.stem):
        with path.open(encoding="utf-8-sig", newline="") as source:
            for row in csv.DictReader(source):
                code = row["NUTS_ID"]
                name = (row.get("NAME_LATN") or "").strip() or row["NUTS_NAME"].strip()
                if name:
                    names[code] = name
                    # Keep historical Greek IDs but group them with modern EL regions.
                    country = row["CNTR_CODE"]
                    countries[code] = "EL" if country == "GR" else country

    missing = [code for code in sorted(selected) if code not in names or countries[code] not in names]
    if missing:
        raise ValueError(f"Missing region or country names for {missing}")

    with OUTPUT.open("w", encoding="utf-8", newline="") as destination:
        writer = csv.writer(destination, lineterminator="\n")
        writer.writerow(["NUTS_ID", "NUTS_NAME", "country"])
        for code in sorted(selected):
            writer.writerow([code, names[code], names[countries[code]]])
    print(f"Wrote {len(selected)} regions to {OUTPUT}")
    if codes - selected:
        print("Outside the local NUTS 2 index:", ", ".join(sorted(codes - selected)))


if __name__ == "__main__":
    main()
