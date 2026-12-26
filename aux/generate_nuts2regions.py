#!/usr/bin/env python3
"""Build a region directory from measure coverage and local NUTS editions."""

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
