#!/usr/bin/env python3
"""Generate one static visualization page per configured measure."""

import csv
import html
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
TEMPLATE = ROOT / "static/pagetemplates/measure.html"
DATA_DIR = ROOT / "data/csv"
OUTPUT_DIR = ROOT / "static/pages"
METADATA_FILE = ROOT / "data/meta/measures.csv"


def badge_markup(row, small=False):
    size_class = " level-badge--small" if small else ""
    badges = []
    if row.get("EU27", "").strip():
        badges.append(f'<span class="level-badge level-badge--eu{size_class}">EU27</span>')
    return "".join(badges)


def main():
    template = TEMPLATE.read_text(encoding="utf-8")
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)

    csv_files = sorted(
        (path for folder in ("measures", "nuts") for path in (DATA_DIR / folder).glob("*.csv") if not path.name.startswith(".")),
        key=lambda path: (path.stem.casefold(), path.as_posix().casefold()),
    )
    stems = [path.stem for path in csv_files]
    if len(stems) != len(set(stems)):
        raise ValueError("CSV filenames must be unique across data/csv to generate stem-named pages")
    with METADATA_FILE.open(newline="", encoding="utf-8-sig") as source:
        metadata = {row["measure"]: row for row in csv.DictReader(source)}

    for index, csv_path in enumerate(csv_files):
        measure = csv_path.stem
        if measure not in metadata:
            raise ValueError(f"{measure} is missing from {METADATA_FILE}")
        measure_badges = badge_markup(metadata[measure])
        color_high = f"hsl({metadata[measure]['color_hue']}, 72%, 62%)"
        with csv_path.open(newline="", encoding="utf-8-sig") as source:
            headers = next(csv.reader(source), [])
        if "NUTS_ID" not in headers or "Year" not in headers or len(headers) < 3:
            raise ValueError(f"{csv_path} must contain NUTS_ID, Year, and a value column")
        menu_items = []
        for other_path in csv_files:
            other = other_path.stem
            if other == measure:
                continue
            escaped = html.escape(other, quote=True)
            href = f"{escaped}.html"
            menu_items.append(
                '<li class="measure-page-item">'
                '<span class="measure-page-summary">'
                f'<a class="measure-page-name" href="{href}">{escaped}</a>'
                f'{badge_markup(metadata[other], small=True)}'
                '</span>'
                '<span class="measure-page-actions">'
                f'<button type="button" data-page-url="{href}" data-open-mode="same" aria-label="Open {escaped} in the same tab">Same tab</button>'
                f'<button type="button" data-page-url="{href}" data-open-mode="new" aria-label="Open {escaped} in a new tab">New tab</button>'
                '</span></li>'
            )

        previous = csv_files[index - 1].stem if index > 0 else ""
        following = csv_files[index + 1].stem if index + 1 < len(csv_files) else ""
        substitutions = {
            "{{MEASURE}}": measure,
            "{{MEASURE_BADGES}}": measure_badges,
            "{{COLOR_HIGH}}": color_high,
            "{{MEASURE_MENU_ITEMS}}": "\n".join(menu_items),
            "{{PREVIOUS_URL}}": f"{html.escape(previous, quote=True)}.html" if previous else "#",
            "{{NEXT_URL}}": f"{html.escape(following, quote=True)}.html" if following else "#",
            "{{PREVIOUS_DISABLED}}": "" if previous else "disabled",
            "{{NEXT_DISABLED}}": "" if following else "disabled",
        }
        page_html = template
        for placeholder, replacement in substitutions.items():
            page_html = page_html.replace(placeholder, replacement)
        (OUTPUT_DIR / f"{measure}.html").write_text(page_html, encoding="utf-8")
        print(f"Generated static/pages/{measure}.html")


if __name__ == "__main__":
    main()
