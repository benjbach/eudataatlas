from pathlib import Path

import pandas as pd

"Converts DTA data, downloaded from Eurostat, into CSV format and extracts metadata into a separate text file."

DATA_DIR = Path(__file__).resolve().parents[1] / "data"
RAW_DIR = DATA_DIR / "raw/measures"
CSV_DIR = DATA_DIR / "csv/measures"


def write_metadata(stata_file: Path, metadata_file: Path) -> None:
    with pd.io.stata.StataReader(stata_file) as reader:
        dataset_label = reader.data_label
        variable_labels = reader.variable_labels()

    lines = [f"Source: {stata_file.name}"]
    if dataset_label:
        lines.extend(["", f"Dataset description: {dataset_label}"])
    lines.extend(["", "Header descriptions:"])
    for column, description in variable_labels.items():
        description = description.strip()
        if description:
            lines.append(f"- {column}: {description}")
        else:
            lines.append(f"- {column}: No description recorded in the Stata file.")

    metadata_file.write_text("\n".join(lines) + "\n", encoding="utf-8")


def main(raw_dir: Path = RAW_DIR, csv_dir: Path = CSV_DIR) -> int:
    if not raw_dir.is_dir():
        print(f"Raw data folder not found: {raw_dir}")
        return 1

    stata_files = sorted(
        path
        for path in raw_dir.glob("*")
        if path.is_file() and path.suffix.lower() == ".dta"
    )
    if not stata_files:
        print(f"No .dta files found in {raw_dir}")
        return 0

    try:
        csv_dir.mkdir(parents=True, exist_ok=True)
    except OSError as error:
        print(f"Could not create CSV output folder {csv_dir}: {error}")
        return 1

    failures = 0
    for stata_file in stata_files:
        csv_file = csv_dir / stata_file.relative_to(raw_dir).with_suffix(".csv")
        metadata_file = csv_file.with_suffix(".txt")
        try:
            csv_file.parent.mkdir(parents=True, exist_ok=True)
            pd.read_stata(stata_file).to_csv(csv_file, index=False)
            write_metadata(stata_file, metadata_file)
        except (OSError, UnicodeError, ValueError) as error:
            print(f"Failed to convert {stata_file}: {error}")
            failures += 1
        else:
            print(f"Converted {stata_file} -> {csv_file} and {metadata_file}")

    converted = len(stata_files) - failures
    print(f"Finished: {converted} converted, {failures} failed.")
    return 1 if failures else 0


if __name__ == "__main__":
    raise SystemExit(main())
