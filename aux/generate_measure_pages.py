#!/usr/bin/env python3
"""Generate one static visualization page per configured measure."""

import csv
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MEASURES = ("Activity", "AdultLearn", "Biowaste")
TEMPLATE = ROOT / "static/pagetemplates/measures.html"
DATA_DIR = ROOT / "data/csv/measures"
OUTPUT_DIR = ROOT / "static/pages"


def main():
    template = TEMPLATE.read_text(encoding="utf-8")
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)

    for measure in MEASURES:
        csv_path = DATA_DIR / f"{measure}.csv"
        with csv_path.open(newline="", encoding="utf-8-sig") as source:
            headers = next(csv.reader(source), [])
        if len(headers) < 3:
            raise ValueError(f"{csv_path} must contain a third value column")
        html = template.replace("{{MEASURE}}", measure)
        (OUTPUT_DIR / f"{measure}.html").write_text(html, encoding="utf-8")
        print(f"Generated static/pages/{measure}.html ({headers[2]})")


if __name__ == "__main__":
    main()
