# CSV Explorer

A small web app that serves a CSV-backed JSON API and a browser UI for filtering,
viewing, and charting the data.

## Atlas data flow

Open the [interactive diagram](docs/data-flow.html) and hover over or select a
file to highlight its connections. Two-way arrows indicate dependencies in both
directions. The [standalone SVG](docs/data-flow.svg) shows the same graph.
Use the [workflow explorer](docs/data-workflow.html) to search and filter the detailed steps.

## Run with Docker

```sh
docker compose up --build
```

Open [http://localhost:8000](http://localhost:8000). Compose mounts the app
source, templates, static assets, and data into the container read-only. Edit
the files on your host and reload the browser to see changes; CSV edits are
loaded by the API on each request. Python changes trigger Flask's development
reloader and template changes are re-read automatically, without restarting the
container. The interactive debugger is disabled.

Replace `data/data.csv` with your CSV (including a header row) to use another
dataset. The app detects numeric columns for chart values and uses the other
columns as chart labels. The Compose setup uses Flask's development server and
should not be used as a production deployment.

The API is available at `/api/data`. Optional query parameters:

- `column` and `value` filter for an exact, case-insensitive column value.
- `q` searches all columns for a case-insensitive substring.

The API returns at most 5,000 matching rows and indicates when results were
truncated.

## Convert Stata files to CSV

The converter searches `data/raw/` and all its subfolders for `.dta` files, then
writes the corresponding `.csv` and `.txt` metadata files under `data/csv/`:

```sh
pip install -r aux/requirements.txt
python aux/dta2csv.py
```

It reports each conversion and exits with a non-zero status if any files fail.
Each text file lists the source dataset and descriptions recorded for each
header in the Stata variable labels. Headers without a recorded label are
identified explicitly. Subfolder structure is preserved under `data/csv/`.

## Download Eurostat NUTS 3 datasets

Run the Eurostat downloader as a one-off Docker Compose job:

```sh
docker compose --profile download run --rm nuts3-download
```

CSV files and the download inventories are written to `aux/EUROSTAT_NUTS3/` on
the host. The downloader image installs its own dependencies and can be rebuilt
with `docker compose --profile download build nuts3-download`.

## Run locally

```sh
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
CSV_FILE=./data/data.csv flask --app app run --port 8000
```

## GitHub Pages

In Settings → Pages, select **Deploy from a branch**, **main**, and **/(root)**.
The checked-in static site uses the existing CSVs, maps, and flags. Flask is only
needed for local development and rebuilding the export.

After changing data, the homepage template, or exported API responses, run
`python build_pages.py` from the repository root with the dependencies in
`requirements.txt` installed. Include `index.html`, `measure-catalog.json`,
`pages-data/`, and `.nojekyll` in the commit along with the source changes.
To preview the export, run `python -m http.server 8080 --bind 127.0.0.1` and
open [the local site](http://127.0.0.1:8080/).
