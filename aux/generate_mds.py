"""Generate exact, single-measure classical MDS layouts for the atlas."""
import csv
import json
import re
from collections import defaultdict
from decimal import Decimal, InvalidOperation
from pathlib import Path

DATA = Path(__file__).resolve().parents[1] / "data"
METADATA = set("nuts_id year nuts_level nuts_label nuts nuts_name country country_code cntr_code time_period".split())


def names_by_edition():
    names = {}
    for file in sorted((DATA / "geo/geo-temporal").glob("ref-*/NUTS_AT_*.csv")):
        with file.open(encoding="utf-8-sig", newline="") as stream:
            names[int(file.stem[-4:])] = {
                r["NUTS_ID"]: r.get("NAME_LATN") or r["NUTS_NAME"] for r in csv.DictReader(stream)
            }
    return names


def snapshot(path):
    with path.open(encoding="utf-8-sig", newline="") as stream:
        reader = csv.reader(stream)
        headers = next(reader)
        code_idx, year_idx = headers.index("NUTS_ID"), headers.index("Year")
        rows = list(reader)
    for idx, column in enumerate(headers):
        if column.lower().strip() in METADATA:
            continue
        regions, countries = defaultdict(dict), defaultdict(dict)
        for row in rows:
            if len(row) <= max(idx, year_idx, code_idx):
                continue
            code = row[code_idx].strip().upper()
            if code.startswith(("EA", "EU")) or not re.fullmatch(r"[A-Z]{2}[A-Z0-9]{0,3}", code):
                continue
            try:
                year = Decimal(row[year_idx])
                value = Decimal(row[idx])
            except InvalidOperation:
                continue
            if not (year.is_finite() and year == int(year) and value.is_finite()):
                continue
            series = countries if len(code) == 2 else regions
            series[int(year)][code] = value
        for level, series in (("regions", regions), ("countries", countries)):
            if series:
                year = max((y for y in series if len(series[y]) >= 2), default=max(series))
                return column, level, year, series[year]
    raise ValueError(f"No usable observations in {path}")


def layout(path, names):
    column, level, year, observations = snapshot(path)
    editions = sorted(names, key=lambda y: (y > year, abs(year - y)))
    # With d(i,j) = |vi - vj|, double-centering squared distances gives
    # B = (v - mean(v))(v - mean(v))^T. Its only nonzero MDS axis is v - mean(v).
    mean = sum(observations.values()) / len(observations)
    points = []
    values = []
    for code, value in sorted(observations.items(), key=lambda pair: (pair[1], pair[0])):
        name = next((names[y][code] for y in editions if code in names[y]), code)
        points.append(dict(id=code, name=name, value=float(value), x=float(value - mean), y=0))
        values.append(value)
    # Row and column indices both follow points, including identical values.
    distances = [[float(abs(a - b)) for b in values] for a in values]
    return dict(measure=path.stem, column=column, year=year, level=level,
                mean=float(mean), points=points, distances=distances)


def main():
    output = DATA / "mds"
    output.mkdir(exist_ok=True)
    names = names_by_edition()
    paths = sorted((path for folder in ("measures", "nuts") for path in (DATA / "csv" / folder).glob("*.csv")))
    if len({p.stem.lower() for p in paths}) != len(paths):
        raise ValueError("Measure names must be unique ignoring case")
    for path in paths:
        result = layout(path, names)
        file = output / f"{path.stem.lower()}-mds.json"
        file.write_text(json.dumps(result, ensure_ascii=False, allow_nan=False, separators=(",", ":")) + "\n")
    print(f"Generated {len(paths)} layouts in {output}")


if __name__ == "__main__":
    main()
