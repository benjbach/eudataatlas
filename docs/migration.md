# Atlas data migration

The static site now reads the annual workflow outputs. The legacy files have been removed. The [build instructions](../README.md#refresh-the-data) and [workflow diagram](data-flow.html) describe the active pipeline.

## Build and verification

Run the five modules in the README in order, then run `python3 -m aux.codex.validate_atlas` and `python3 aux/utils/create_workflow_docs.py --check`. The inputs are local Stata files, geographic reference tables and the manual classification. Run from the repository root. No download is part of the build.

- 173 source measures and description files. All 633,462 original rows match the previous exports field by field, and all 173 descriptions match byte for byte. The generated catalogue excludes SPES indices and classifications. Eight sources lack a usable description for the first numeric variable. The catalogue leaves those descriptions empty.
- 9 dimensions, 4 domains and SDHD for 425 historical NUTS 2 IDs and 49 country codes over 50 years. Rows without usable components have empty values and ranks. The source and SPES series retain their full histories.
- 187 coverage entries and 156 layouts. Six comparisons per year from 1999 through 2024 share one JSON file of about 68 MB. Its full contents load on the similarity page.
- Browser checks under a project subpath covered the tree, table, default map, GDP and innovation profiles for DE11, rank switching, domain selection, MDS switching and ordering across years.

## Interpretation and review

The direction and opposite_columns fields in [measure_classification.csv](../data/manual/measure_classification.csv) are editorial estimates. Check mixed-topic files in particular. A neutral direction sorts larger values first without implying better performance. The source files rank numeric fields by geography level within year. Ties use competition ranks. Duplicate observations for an ID and year use the smallest available reading per field, in line with map rendering.

SPES uses specific source columns and rate conversions documented in [the calculator](../aux/spes/calculate_SPES_indices.py). Its normalized values use common bounds across years. A component rank is based on the oriented SPES score and can differ from its raw measure rank. A component's raw column keeps the explicit reading. Its source records whether the calculation used a local observation, national fallback, national observation or no data. Maps of original readings never fill gaps from another geography.

The analytical population includes retired regions. A region can receive a score entirely from national inputs, including years outside its map edition. Compare substitutions to contributors before interpreting a rank. The SDHD file has 423 scored regions in 2023, 138 with national inputs only. In 2024, 191 regions have scores and no score uses more than two indicators. These are partial estimates.

[Similarity](../static/pages/similarity.html) uses the first meaningful numeric sub-measure per source. [SPES scope](../static/pages/similarity.html?scope=spes) restricts that same selection to 27 tagged source files. Neither scope includes derived indices. The heatmap keeps its existing 33-country selection. MDS includes all comparable geographies. Missing regional inputs can use national values. The repeated NA geographic placeholder is retained in exports but excluded from rankings and analysis. Distances are RMS differences over shared inputs. The observations matrix counts these inputs, including substitutions. Unsupported pairs remain null and only receive a unit distance during layout fitting. Coordinates use classical MDS and orthogonal Procrustes alignment. Both matrices store their lower triangle, including the diagonal. Read element (i,j) at [max(i,j)][min(i,j)]. Display scales, heatmap ordering and percentiles remain in JavaScript.

## Live page dependencies

| Page | Runtime data |
| --- | --- |
| `index.html` | Manual questions and classification, generated colors and icons |
| `static/pages/measures.html` | `data/meta/measure_catalog.csv` links to CSV and TXT files in `data/measures/`, annual `data/spes/` indices, [index descriptions](../data/manual/classification-description.csv), manual classification, colors, flags, geographic editions, names and inset maps |
| `static/pages/similarity.html` | `data/analysis/distances_and_mds.json` and flags |
| `static/pages/data-coverage.html` | `data/analysis/data_coverage.json` |
| `static/pages/nuts-changes.html` | `data/analysis/region_changes.json` and zipped regional SVGs from `data/geo/geo-temporal/` |
| `docs/data-flow.html`, `docs/data-workflow.html` | Embedded graphs from `aux/utils/create_workflow_docs.py` |

The audit ran all seven pages in Chrome under a project subpath with the legacy files omitted. A separate clean build using only raw measures, manual inputs, geographic reference tables and region codes reproduced all 364 annual output files byte for byte. The map preparation workflow stays separate. The validator follows local script references and imports, rejects known legacy paths and checks both links in every catalogue row.

## Completed cleanup

[File-by-file inventory](legacy-files.csv) records 801 paths totaling 101,571,659 bytes at audit time. All listed files were removed. Status describes the original audit.

- 176 byte-identical copies include 173 descriptions, the root 2024 NUTS table, an extra 2027 regional ZIP and the previous similarity screenshot.
- 173 old measure CSVs preserve the original fields in the same order in the ranked exports.
- 448 superseded files include old results, scripts, draft documentation and three full-size maps. Historical snapshots can differ from annual calculations. The new annual series replace those snapshots.
- The four review items were the unused Flask server and three unreferenced images.

| Previous paths | Active replacement |
| --- | --- |
| `data/csv/measures/` | `data/measures/measure_*.csv` and `.txt` |
| `data/meta/measures.csv`, `data/meta/measure-catalog.json` | `data/meta/measure_catalog.csv`, `data/aux/colors.csv`, manual classification and coverage JSON |
| `data/csv/nuts2regions.csv`, `data/csv/regions/`, `data/meta/spes_scores.csv` | `data/spes/spes_*.csv` and the geography helper in `aux/utils.py` |
| `aux/generate_nuts2regions.py`, `aux/spes_calculation/calculate_SPES_indices.py`, `aux/spes_sdhd.py` | `aux/spes/calculate_SPES_indices.py` and `aux/utils.py` |
| `aux/analyze_measure_data.py` | `aux/analysis/analyze_data_coverage.py` |
| `aux/build_atlas_data.py`, `aux/generate_mds_regions_allmeasures.py`, `data/analysis/heatmap.json`, `data/mds/mds.json` | Catalogue exporter and `aux/analysis/analyze_distance_mds.py` |
| `static/js/classification.js` | `static/js/classification_treevis.js` |
| `static/js/heatmap.js`, `static/js/heatmap-mds.js`, `static/js/heatmap-order.js`, `static/js/measure-comparison.js`, `static/js/region-similarity.js` | `static/js/similarity.js` |
| `docs/proposed-data-flow.html` and `.svg` | Regenerated workflow documentation |

The static nginx service serves the annual workflow directly. It no longer mounts `data/csv` or `data/mds`.

Keep the manual inputs, original Stata archives (including the separate `data/raw/nuts/` collection), shared flags, inset maps, geographic source packages and generated editions. The 2021 and 2024 GISCO packages have identical metadata PDF and XML files. Keep those with their respective archives. The unpacker was updated in place and refreshes only the current exports.

## SPES index descriptions

The atlas uses SDHD as its local identifier for the four-domain approach described by SPES as [SHDI](https://www.sustainabilityperformances.eu/sustainable-human-development-index/). The [project framework](https://www.sustainabilityperformances.eu/framework-sustainable-human-development/) and [SPES report D3.1](https://www.sustainabilityperformances.eu/wp-content/uploads/2023/10/SPES-D3.1_29_DEF.pdf) provide the conceptual background. The descriptions follow the atlas calculator’s 27 inputs and scoring directions. Edit the manual CSV directly, keeping the IDs aligned with the index filenames.
