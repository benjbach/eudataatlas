"""Generate separate regional and country MDS layouts across all measures.

Read data/csv/measures. Each CSV contributes the column
and year chosen by snapshot, so years can differ by measure.

The regional layout includes every observed four-character NUTS 2 code in
data/geo/region_codes.json. For country-only measures, each region inherits
its country's value. The country layout uses two-letter national codes
excluding EU and EA. If a measure has no national values in the chosen year,
use each country's unweighted mean of available NUTS 2 values.

Each layout includes the union of codes across measures. Standardize each
measure separately and fill remaining gaps with its mean.

Used by the Region similarity widget in static/pages/similarity.html.
"""

import csv
import json
import re
from collections import defaultdict
from statistics import fmean

import numpy as np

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


def national_values(path, field, year):
    result = {}
    with path.open(encoding="utf-8-sig", newline="") as stream:
        for row in csv.DictReader(stream):
            code = row["NUTS_ID"].strip().upper()
            if code in {"EA", "EU"} or not re.fullmatch("[A-Z]{2}", code):
                continue
            try:
                value = float(row[field])
                if float(row["Year"]) == year and np.isfinite(value):
                    result[code] = value
            except (TypeError, ValueError):
                continue
    return result


def collect():
    region_codes = set(json.loads((DATA / "geo/region_codes.json").read_text()))
    metadata, regional, national = [], [], []
    for path in sorted((DATA / "csv/measures").glob("*.csv"), key=lambda p: p.stem.lower()):
        column, level, year, values = snapshot(path)
        # Keep NUTS 2 distinct from overlapping NUTS 1 totals.
        regions = {k: float(v) for k, v in values.items() if k in region_codes and len(k) == 4}
        countries = national_values(path, column, year)
        source = "national"
        if not countries:
            groups = defaultdict(list)
            for code, value in regions.items():
                groups[code[:2]].append(value)
            countries = {code: fmean(group) for code, group in groups.items()}
            source = "regional mean"
        metadata.append(dict(measure=path.stem, column=column, year=year,
                             regionSource=level, countrySource=source))
        regional.append(regions)
        national.append(countries)
    codes = sorted(set().union(*regional))
    for j, info in enumerate(metadata):
        if info["regionSource"] == "countries":
            regional[j] = {k: national[j][k[:2]] for k in codes if k[:2] in national[j]}
    return metadata, regional, national


def layout(columns, names, measures):
    codes = sorted(set().union(*columns))
    matrix = np.array([[column.get(code, np.nan) for column in columns] for code in codes])
    observed = np.isfinite(matrix)
    # Standardize observed entries only. Missing entries get the column mean
    # (zero after standardization). Constant columns contribute zero distance.
    z = np.zeros_like(matrix)
    active = []
    for j, info in enumerate(measures):
        mask = observed[:, j]
        values = matrix[mask, j]
        if len(values) < 2 or values.max() == values.min():
            continue
        z[mask, j] = (values - values.mean()) / values.std()
        active.append(info["measure"])

    squared = np.array([np.sum((z - row) ** 2, axis=1) for row in z])
    # Double-center the squared distance matrix for classical metric MDS.
    means = squared.mean(axis=1)
    gram = -0.5 * (squared - means[:, None] - means[None, :] + means.mean())
    eigenvalues, vectors = np.linalg.eigh(gram)
    top = np.maximum(eigenvalues[-2:][::-1], 0)
    coords = vectors[:, -2:][:, ::-1] * np.sqrt(top)
    for axis in coords.T:
        if axis[np.argmax(abs(axis))] < 0:
            axis *= -1
    points = [dict(id=code, name=names.get(code, code), x=float(x), y=float(y),
                   coverage=int(observed[i].sum())) for i, (code, (x, y)) in enumerate(zip(codes, coords))]
    return dict(points=points, activeMeasures=active,
                varianceExplained=(top / np.trace(gram)).tolist())


def main():
    names = {}
    for edition in names_by_edition().values():
        names.update(edition)
    measures, regions, countries = collect()
    output = dict(measures=measures, regions=layout(regions, names, measures),
                  countries=layout(countries, names, measures))
    dest = DATA / "mds/mds.json"
    dest.parent.mkdir(exist_ok=True)
    dest.write_text(json.dumps(output, ensure_ascii=False, allow_nan=False, separators=(",", ":")) + "\n")
    for level in ("regions", "countries"):
        result = output[level]
        print(level, len(result["points"]), len(result["activeMeasures"]),
              sum(result["varianceExplained"]), [m["measure"] for m in measures if m["measure"] not in result["activeMeasures"]])


if __name__ == "__main__":
    main()
