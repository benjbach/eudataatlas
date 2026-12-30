"""Build the static atlas data files from local inputs using only the standard library."""
import csv
import json
import math
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


MEASURE_METADATA = {
    "nuts_id", "year", "nuts_level", "nuts_label", "nuts", "nuts_name",
    "country", "country_code", "cntr_code", "time_period",
}

# EU-27 plus six additional countries, using the codes in the local CSVs.
HEATMAP_COUNTRIES = set(
    "AT BE BG HR CY CZ DK EE FI FR DE EL HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE "
    "UK XK BA AL RS TR".split()
)


def build_heatmap(catalog):
    """Keep only country observations for the first numeric country field."""
    columns = []
    countries = set()
    for entry in catalog:
        values = {}
        field = None
        with (ROOT / entry["csv"]).open(encoding="utf-8-sig", newline="") as source:
            rows = csv.reader(source)
            headers = next(rows)
            code_index, year_index = headers.index("NUTS_ID"), headers.index("Year")
            candidates = [i for i, h in enumerate(headers) if h.strip().lower() not in MEASURE_METADATA]
            for row in rows:
                if len(row) <= max(code_index, year_index):
                    continue
                code = row[code_index].strip()
                if code not in HEATMAP_COUNTRIES:
                    continue
                try:
                    year = float(row[year_index])
                except ValueError:
                    continue
                if not year.is_integer():
                    continue
                countries.add(code)
                for i in candidates:
                    if i >= len(row) or (field is not None and i > field):
                        break
                    if not row[i]:
                        continue
                    try:
                        value = float(row[i])
                    except ValueError:
                        continue
                    if not math.isfinite(value):
                        continue
                    if field != i:
                        field = i
                        values.clear()
                    values.setdefault(int(year), {})[code] = value
                    break
        columns.append(dict(name=entry["name"], field=headers[field] if field is not None else None, values=values))
    write_json("data/analysis/heatmap.json", {"countries": sorted(countries), "columns": columns})


def build_catalog():
    with (ROOT / "data/meta/measures.csv").open(encoding="utf-8-sig", newline="") as stream:
        metadata = {row["measure"]: row for row in csv.DictReader(stream)}
    catalog = []
    for path in sorted((ROOT / "data/csv/measures").glob("*.csv"), key=lambda p: p.stem.casefold()):
        if path.stem not in metadata:
            continue
        row = metadata[path.stem]
        hue = float(row["color_hue"])
        catalog.append({
            "colorHigh": f"hsl({hue:g}, 72%, 62%)",
            "hasEu": bool(row["EU27"].strip()),
            "hue": hue,
            "name": path.stem,
            "csv": path.relative_to(ROOT).as_posix(),
        })
    return catalog


def write_json(path, data):
    output = ROOT / path
    output.parent.mkdir(exist_ok=True)
    output.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":"), allow_nan=False) + "\n",
                      encoding="utf-8")


def build():
    catalog = build_catalog()
    write_json("data/meta/measure-catalog.json", catalog)
    build_heatmap(catalog)
    print(f"Exported catalog and heatmap data for {len(catalog)} measures.")


if __name__ == "__main__":
    build()
