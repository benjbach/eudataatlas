# EU Data Atlas

The atlas is a static website. Edit `index.html` for the landing page and
`static/pages/` for the visualizations. The browser builds the classification
tree and coverage table from the annual workflow outputs.

## Atlas data flow

Open the [interactive diagram](docs/data-flow.html) and hover over or select a
file to highlight its connections. Arrows run from left to right. When a script updates a file in
place, the arrow points to the updated file. The workflow explorer lists both
its read and write operations. The [standalone SVG](docs/data-flow.svg) shows the same graph.
Use the [workflow explorer](docs/data-workflow.html) to search and filter the detailed steps.

Hover over a node or focus it for a summary. Select the node or **Read details**
to expand its entry in the workflow sidebar. Search by stage, filename, path
or description and select any listed file to expand or collapse its details.
Selecting an HTML page also filters the diagram to its upstream dependencies.
Edit [workflow descriptions](docs/workflow-descriptions.json) by repository path
or file pattern. Regenerate the pages to embed the updated text for offline use.

Regenerate both pages and their SVG previews with
`python3 aux/utils/create_workflow_docs.py`. The script uses the Python standard
library. Edit `STEPS` to change the documented dependencies. The graph
layout updates automatically. Run `python3 aux/utils/create_workflow_docs.py --check` to
verify that the four outputs match the generator without writing files.

## Preview locally

From the repository root, run `python3 -m http.server 8000 --bind 127.0.0.1`
or `docker compose up --build web` and open [the atlas](http://localhost:8000).
Docker serves the same website with nginx and mounts the assets read-only.
Use HTTP so the browser can request the CSV, JSON and SVG files.

Edit `data/manual/leader_questions.json` to change the homepage questions.

## Refresh the data

Use Python 3 with `pip install -r aux/requirements.txt`. From the repository root run

```sh
python3 -m aux.data_preparation.unpack_dta2csv
python3 -m aux.data_preparation.calculate_colors
python3 -m aux.spes.calculate_SPES_indices
python3 -m aux.analysis.analyze_data_coverage
python3 -m aux.analysis.analyze_distance_mds
python3 -m aux.codex.validate_atlas
python3 aux/utils/create_workflow_docs.py
```

See [migration notes](docs/migration.md) for calculation choices, outputs and the
legacy inventory. The manual classification is an input. Rebuild after edits.
The site reads the generated files directly. The similarity page accepts
`?scope=spes` to restrict the comparisons to tagged measures.

## Regional boundary changes

Run `python3 aux/compare_nuts2_changes.py` with Shapely 2 installed after
changing GISCO archives in `data/geo/geo-temporal/`. Commit the resulting
`data/analysis/region_changes.json`. Each NUTS level and year lists new IDs
and absolute percentage area changes from the preceding edition. The first
edition is the baseline. The page reads the original zipped SVGs directly
using the browser’s `DecompressionStream` API and applies the selected threshold.

## GitHub Pages

Publish the repository root on the main branch. Commit the static files,
including the generated JSON and `.nojekyll`. The site uses relative URLs
so the same files work under a project path such as `/eudataatlas/`.

## Convert Stata files to CSV

The converter searches only `data/raw/measures/` for `.dta` files, then
writes the corresponding `.csv` and `.txt` metadata files under `data/measures/`:

```sh
pip install -r aux/requirements.txt
python -m aux.data_preparation.unpack_dta2csv
```

It reports the number of conversions and exits with a non-zero status if any files fail.
Each text file lists the source dataset and descriptions recorded for each
header in the Stata variable labels. Headers without a recorded label are
identified explicitly. The archived datasets in `data/raw/nuts/` are excluded.

## Download Eurostat NUTS 3 datasets

Run the Eurostat downloader as a one-off Docker Compose job:

```sh
docker compose --profile download run --rm nuts3-download
```

CSV files and the download inventories are written to `aux/EUROSTAT_NUTS3/` on
the host. The downloader image installs its own dependencies and can be rebuilt
with `docker compose --profile download build nuts3-download`.
