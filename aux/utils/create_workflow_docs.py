"""Rebuild docs/data-{flow,workflow}.{html,svg} with Python's standard library.

Run from any directory. STEPS describes the atlas data pipeline, not general
imports or styles. Both renderers use it. Add new file keys to FILES. The directed
graph layout is calculated automatically from the dependency list.
"""
import argparse
import json
from random import Random
from collections import defaultdict
from graphlib import TopologicalSorter
from itertools import combinations
from statistics import mean
import csv
from html import escape
from pathlib import Path
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[2]
DOCS = ROOT / "docs"
FILES = {
    "create_workflow_docs.py": "aux/utils/create_workflow_docs.py",
    "downloadNUTS3.py": "aux/data_preparation/downloadNUTS3.py",
    "prepare_measure_maps.py": "aux/data_preparation/prepare_measure_maps.py",
    "compare_nuts2_changes.py": "aux/analysis/compare_nuts2_changes.py",
    "raw": "data/raw/measures/*.dta",
    "csv": "data/measures/measure_*.csv",
    "txt": "data/measures/measure_*.txt",
    "meta": "data/analysis/data_coverage.json",
    "zip": "data/geo/geo-temporal/**/*.svg.zip",
    "names": "data/geo/geo-temporal/ref-*/NUTS_AT_*.csv",
    "maps": "data/geo/geo-temporal/NUTS_*.svg",
    "ed": "data/geo/geo-temporal/editions.json",
    "ids": "data/geo/region_codes.json",
    "remote": "data/geo/NUTS_*_2024_*_{code}.svg",
    "changes": "data/analysis/region_changes.json",
    "spes": "data/spes/spes_*.csv",
    "colors": "data/aux/colors.csv",
    "calculate_colors.py": "aux/data_preparation/calculate_colors.py",
    "analyze_data_coverage.py": "aux/analysis/analyze_data_coverage.py",
    "analyze_distance_mds.py": "aux/analysis/analyze_distance_mds.py",
    "tags": "data/manual/measure_classification.csv",
    "descriptions": "data/manual/classification-description.csv",
    "catalog": "data/meta/measure_catalog.csv",
    "all": "data/analysis/distances_and_mds.json",
    "flags": "data/aux/flags/*.svg",
    "icons": "static/graphics/spes-icons.svg",
    "sdhd_logo": "static/graphics/SPES-logo.svg",
    "questions": "data/manual/leader_questions.json",
    "images": "static/graphics/page-*.png",
    "index": "index.html",
    "table": "static/pages/data-coverage.html",
    "out": "EUROSTAT_NUTS3/{dataset}.csv",
    "logs": "EUROSTAT_NUTS3/{inventory,failed}.csv",
    "unpack_dta2csv.py": "aux/data_preparation/unpack_dta2csv.py",
    "calculate_SPES_indices.py": "aux/spes/calculate_SPES_indices.py",
    "flow": "docs/data-flow.{html,svg}",
    "workflow": "docs/data-workflow.{html,svg}",
}


def path(key):
    if key in FILES:
        return FILES[key]
    folder = {".py": "aux", ".js": "static/js", ".html": "static/pages"}[Path(key).suffix]
    return f"{folder}/{key}"


# Each entry lists inputs, processor, outputs, and a description. For browser
# steps the outputs are pages and the description starts with a widget name.
STEPS = [
    ("Prepare measures and boundaries", "Individual measures and GISCO geography are prepared separately.", [
        ("raw tags", "unpack_dta2csv.py", "csv txt catalog",
         "Convert Stata observations, rank each numeric field by year and level, extract descriptions and publish the base catalogue."),
        ("tags", "calculate_colors.py", "colors",
         "Generate hierarchical colors and icon links from the manually maintained classification."),
        ("zip", "prepare_measure_maps.py", "maps ed ids",
         "Prepare map layers, an edition index and the regional code list. The polygon helper comes from compare_nuts2_changes.py."),
        ("zip", "compare_nuts2_changes.py", "changes",
         "Compare consecutive editions at NUTS levels 0–3. Record new IDs and percentage changes in area."),
    ]),
    ("Compute annual scores and layouts", "Run the analysis modules from the project root. Shared Python helpers live in aux/utils/utils.py.", [
        ("catalog csv tags ids names", "calculate_SPES_indices.py", "spes",
         "Score regions and countries by year. Keep source flags, national substitutions, component scores, ranks and completeness."),
        ("catalog csv tags colors spes", "analyze_data_coverage.py", "meta",
         "Compute observed coverage for original data and derived indices separately."),
        ("catalog csv tags ids names", "analyze_distance_mds.py", "all",
         "Store six distance, observation and MDS results per year from 1999. Use only original measures."),
        ("", "create_workflow_docs.py", "flow workflow",
         "Generate both interactive pages and their SVG previews from the workflow definitions in this script."),
    ]),
    ("Explore the atlas", "Each row shows the data files, the browser script and the page that uses them.", [
        ("tags colors icons sdhd_logo spes-indicators.js", "classification_treevis.js", "index",
         "Classification tree · Link domains, dimensions and individual indicators to the explorer."),
        ("questions", "leader.js", "index",
         "Homepage questions · Cycle through the manually maintained questions."),
        ("images flow workflow", "", "index",
         "Homepage cards · Link to the tools and documentation with screenshot and SVG previews."),
        ("catalog csv txt tags descriptions colors icons sdhd_logo spes spes-indicators.js", "measures.js", "measures.html",
         "Measure navigation · Follow the catalogue links to each ranked CSV and its description file. Show the SPES hierarchy and the manually written index descriptions."),
        ("csv ed maps names", "measures.js", "measures.html",
         "Regional maps · Match the boundary edition to the selected year."),
        ("csv ed flags", "measures.js", "measures.html",
         "Country bars, beeswarm and timeline · Use the observations, country codes and local flags."),
        ("catalog csv", "measures.js", "measures.html",
         "Scatterplot · Match the two measures by year and geography to calculate correlation."),
        ("remote names csv", "measures.js", "measures.html",
         "Regional inset maps · Load three SVG layers per inset, local names and observed values."),
        ("spes tags colors icons sdhd_logo", "region-profile.js", "measures.html",
         "Regional profiles · Link map hover to five parallel coordinate plots and show scores and ranks for selected regions."),
        ("spes ed maps names", "measures.js", "measures.html",
         "SDHD and domain maps · Use annual files for scores, stripes and base-measure previews."),
        ("all flags", "similarity.js", "similarity.html",
         "Annual comparisons · Display precomputed matrices and aligned layouts. Order rows and columns and color heatmaps in the browser."),
        ("zip changes", "nuts-changes.js", "nuts-changes.html",
         "Boundary changes · Load the original zipped polygons and apply the chosen area-change threshold to the JSON results."),
        ("meta", "data-coverage.js", "table",
         "Data coverage · Show missing data by year, country and region for each catalog entry."),
    ]),
    ("Optional download", "This standalone utility is independent of the atlas build.", [
        ("", "downloadNUTS3.py", "out logs",
         "Request Eurostat datasets and write inventories. OUTPUT_DIR controls the location. Generating these docs performs no downloads."),
    ]),
]


def file_examples(key):
    """Show filenames only. The node title retains the full path."""
    pattern = path(key)
    if key in {"logs", "flow", "workflow"}:
        # Expand the exact pair even when generating docs for the first time.
        prefix, options = pattern.split("{")
        choices, suffix = options.split("}")
        return [Path(prefix + choice + suffix).name for choice in choices.split(",")]
    if key == "out":
        names = sorted({p.name for folder in (ROOT, ROOT / "aux")
                        for p in (folder / "EUROSTAT_NUTS3").glob("*.csv")
                        if p.name not in {"inventory.csv", "failed.csv"}})
        # The optional download isn't part of the static site. Illustrate
        # the filename convention without requiring a network connection.
        return names[:3] or [Path(pattern).name.replace("{dataset}", code)
                             for code in ("demo_r_pjangrp3", "nama_10r_3gdp", "demo_r_d3dens")]
    if "*" not in pattern and "{code}" not in pattern:
        return []
    if key == "zip":
        pattern = "data/geo/geo-temporal/ref-*/NUTS_RG_03M_*_3035_LEVL_*.svg.zip"
    elif key == "remote":
        pattern = "data/geo/NUTS_*_2024_3035_LEVL_?_{code}.svg"
    names = sorted(p.name
                   for p in ROOT.glob(pattern.replace("{code}", "*")) if p.is_file())
    if len(names) <= 3:
        return names
    preferred = {
        "raw": ("Activity", "GDP", "LifeExp"),
        "csv": ("measure_activity", "measure_gdp", "measure_lifeexp"),
        "txt": ("measure_activity", "measure_gdp", "measure_lifeexp"),
        "spes": ("spes_total_sdhd", "spes_domain_equity", "spes_dimension_innovation"),
        "flags": ("de", "fr", "it"),
    }
    selected = [name for name in names if Path(name).stem in preferred.get(key, ())]
    for name in (names[0], names[len(names)//2], names[-1]):
        if name not in selected:
            selected.append(name)
    return selected[:3]


def dependencies():
    """Show data flow, excluding Python imports and redundant reads of outputs.

    A script updating its own input points to the updated file. STEPS keeps
    both roles for the detailed workflow. Never reverse an edge for layout.
    """
    edges = set()
    for _, _, rows in STEPS:
        for inputs, script, outputs, _ in rows:
            targets = outputs.split()
            for src in inputs.split():
                if src not in targets:
                    edges.add((src, script or outputs))
            if script:
                edges.update((script, dst) for dst in targets)
    return sorted((a, b) for a, b in edges
                  if not any(path(k).startswith(("docs/", "aux/codex/")) or k == "create_workflow_docs.py"
                             for k in (a, b)))


# Group by purpose. The download is acquisition, and map preparation
# supplies both analysis (region IDs) and display (SVGs and editions).
STAGES = {
    "DATA": "downloadNUTS3.py out logs raw tags names zip descriptions questions",
    "PREPARE": "unpack_dta2csv.py calculate_colors.py prepare_measure_maps.py csv txt catalog colors ids",
    "INDICES": "calculate_SPES_indices.py spes",
    "ANALYZE": "compare_nuts2_changes.py changes analyze_data_coverage.py meta analyze_distance_mds.py all",
    "VISUALIZE": "maps ed remote flags icons sdhd_logo images",
}


def stage(key):
    if path(key).endswith((".js", ".html")):
        return "VISUALIZE"
    for name, keys in STAGES.items():
        if key in keys.split():
            return name
    raise ValueError(f"Unclassified workflow file: {path(key)}")


# Similarity has two homepage cards pointing to different sections of one page.
PREVIEWS = {
    "index": ("atlas-index.png",),
    "measures.html": ("page-measures.png",),
    "similarity.html": ("page-similarity.png", "page-mds.png"),
    "nuts-changes.html": ("page-nuts-changes.png",),
    "table": ("page-data-coverage.png",),
}
PREVIEW_HEIGHT = 156


def rank_nodes(edges):
    """Use only the subcolumns needed for forward edges inside each stage."""
    parents, children = defaultdict(list), defaultdict(list)
    for a, b in edges:
        parents[b].append(a)
        children[a].append(b)
    order = list(TopologicalSorter(dict(parents)).static_order())
    rank = {}
    for name in STAGES:
        start = max(rank.values(), default=-1) + 1
        members = [k for k in order if stage(k) == name]
        for k in members:
            rank[k] = max([start] + [rank[p] + 1 for p in parents[k]])
        if name == "VISUALIZE":
            last = max(rank.values())
            for k in members:
                if not children[k]:
                    rank[k] = last
                elif path(k).endswith(".js") and all(path(c).endswith(".html") for c in children[k]):
                    rank[k] = last - 1
    return rank


def crossings(layers, outgoing):
    count = 0
    for left, right in zip(layers, layers[1:]):
        index = {k: i for i, k in enumerate(right)}
        ends = [i for k in left for i in sorted(index[v] for v in outgoing[k])]
        count += sum(a > b for a, b in combinations(ends, 2))
    return count


def order_layers(layers, incoming, outgoing):
    """Try reproducible starting orders, including the original topological order.

    Removing even one asset changes the virtual routes. A single sweep sequence
    can then settle in a poor local minimum, so score several complete layouts.
    """
    rng = Random(0)
    best = None
    for attempt in range(24):
        trial = [layer[:] for layer in layers]
        if attempt:
            for layer in trial:
                rng.shuffle(layer)
        candidate = refine_order(trial, incoming, outgoing)
        score = crossings(candidate, outgoing)
        if best is None or score < best_score:
            best, best_score = candidate, score
    # Mirroring all columns preserves crossings. Keep the homepage near the top.
    if "index" in best[-1] and best[-1].index("index") > (len(best[-1])-1) / 2:
        for layer in best:
            layer.reverse()
    return best


def refine_order(layers, incoming, outgoing):
    """Alternate barycentric sweeps and retain the least crossed ordering."""
    best_count = float("inf")
    for sweep in range(16):
        forward = sweep % 2 == 0
        sequence = layers if forward else layers[::-1]
        neighbors = incoming if forward else outgoing
        for adjacent, layer in zip(sequence, sequence[1:]):
            position = {k: i for i, k in enumerate(adjacent)}

            def barycenter(k):
                if not neighbors[k]:
                    return previous[k]
                return mean(position[v] for v in neighbors[k])

            previous = {k: i * len(adjacent) / len(layer) for i, k in enumerate(layer)}
            layer.sort(key=barycenter)
        count = crossings(layers, outgoing)
        if count < best_count:
            best_count = count
            best = [layer[:] for layer in layers]
    # Swap adjacent nodes whenever this removes crossings on either side.
    # This also keeps disconnected utilities out of the main pipeline.
    positions = {key: i for layer in best for i, key in enumerate(layer)}
    changed = True
    while changed:
        changed = False
        for layer in best:
            for i in range(len(layer) - 1):
                a, b = layer[i:i+2]
                gain = 0
                for links in (incoming, outgoing):
                    for left in links[a]:
                        for right in links[b]:
                            gain += (positions[left] > positions[right]) - (positions[left] < positions[right])
                if gain > 0:
                    layer[i], layer[i+1] = b, a
                    positions[a], positions[b] = i+1, i
                    changed = True
    return best


def relax_layers(layers, incoming, outgoing, heights):
    """Constrained force layout for the coordinate step of Sugiyama.

    Springs pull connected nodes into alignment, especially along long edges.
    In each column collision forces move whole blocks of touching nodes, so
    a crowded column can still move without changing its crossing order.
    """
    offsets = {}
    y = {}
    # Use the space reserved by the tall screenshot column for wider gaps
    # between files, without spreading parallel routing channels as far apart.
    available = max(sum(heights[k] for k in layer) for layer in layers)
    for layer in layers:
        packed = sum(heights[k] for k in layer)
        weights = [0.2 if isinstance(k, tuple) else 1 for k in layer]
        space = min(90, (available * .88 - packed) / sum(weights))
        padding = {k: max(0, space) * w for k, w in zip(layer, weights)}
        cursor = -(packed + sum(padding.values())) / 2
        for k in layer:
            size = heights[k] + padding[k]
            y[k] = offsets[k] = cursor + size / 2
            cursor += size

    def project(layer, targets):
        # Pool adjacent violations of the minimum centre-to-centre gaps.
        # After subtracting packed offsets, positions must be nondecreasing.
        blocks = []
        for k in layer:
            blocks.append(([k], targets[k] - offsets[k]))
            while len(blocks) > 1:
                a, u = blocks[-2]
                b, v = blocks[-1]
                if u / len(a) <= v / len(b):
                    break
                blocks[-2:] = [(a + b, u + v)]
        for keys, total in blocks:
            for k in keys:
                y[k] = offsets[k] + total / len(keys)

    for step in range(120):
        targets = {}
        for k, pos in y.items():
            neighbors = incoming[k] + outgoing[k]
            force = weight = 0
            for other in neighbors:
                delta = y[other] - pos
                # Shorter edges straighten as the simulation cools.
                stiffness = 3 if isinstance(k, tuple) and isinstance(other, tuple) else 1
                stiffness /= 1 + abs(delta) / (180 - step)
                force += stiffness * delta
                weight += stiffness
            targets[k] = pos + 0.6 * (force - 0.02 * pos) / (weight + 0.02)
        for layer in layers:
            project(layer, targets)
    top = min(y[k] - heights[k] / 2 for k in y)
    y = {k: round(v - top + 16, 1) for k, v in y.items()}
    height = max(y[k] + heights[k] / 2 for k in y) + 16
    return y, round(height)


def layout(edges, examples):
    """Sugiyama layers, virtual routing nodes, crossing reduction and vertical relaxation."""
    rank = rank_nodes(edges)
    if len({path(k) for k in rank}) != len(rank):
        raise ValueError("Two diagram nodes identify the same file")
    layers = [[] for _ in range(max(rank.values()) + 1)]
    for key in rank:
        layers[rank[key]].append(key)
    incoming, outgoing = defaultdict(list), defaultdict(list)
    routes = {}
    for a, b in edges:
        route = [a]
        for col in range(rank[a] + 1, rank[b]):
            channel = (a, b, col)
            layers[col].append(channel)
            route.append(channel)
        route.append(b)
        routes[a, b] = route
        for u, v in zip(route, route[1:]):
            incoming[v].append(u)
            outgoing[u].append(v)
    layers = order_layers(layers, incoming, outgoing)
    labels = {k: path(k).replace("/*.", "/{measure}.") if k in {"csv", "txt"} else path(k)
              for k in rank}
    widths = {}
    for k, label in labels.items():
        directory, _, filename = label.rpartition("/")
        widths[k] = round(max(90, len(filename) * 12.2, len(directory) * 7.5,
                              max(map(len, examples[k]), default=0) * 6.8) + 24)
    # Reserve separate arrowhead slots for files with many dependencies.
    boxes = {k: max(54 + 15 * len(examples[k]),
                    18 + 9 * (max(len(incoming[k]), len(outgoing[k])) - 1)) for k in rank}
    for k in PREVIEWS:
        widths[k] = max(widths[k], 306)
        boxes[k] += PREVIEW_HEIGHT + 10
    heights = {k: boxes[k] + 24 if k in rank else 15 for layer in layers for k in layer}
    y, height = relax_layers(layers, incoming, outgoing, heights)
    header = 74
    y = {k: v + header for k, v in y.items()}
    height += header
    x, spans = {}, {}
    boundaries = [0]
    previous_stage = None
    left = 22
    gap = 114
    for layer in layers:
        name = stage(next(k for k in layer if k in rank))
        if previous_stage and name != previous_stage:
            boundaries.append(left - gap / 2)
        previous_stage = name
        width = max(widths.get(k, 0) for k in layer)
        for k in layer:
            x[k] = left + width / 2
            spans[k] = (left, left + width)
        left += width + gap

    def port(k, neighbor, links):
        ordered = sorted(links[k], key=y.get)
        step = min(9, (boxes[k] - 18) / max(1, len(ordered)-1))
        return round(y[k] + step * (ordered.index(neighbor) - (len(ordered)-1)/2), 1)

    paths = {}
    for (a, b), route in routes.items():
        start = x[a] + widths[a]/2 + 1
        sy = port(a, route[1], outgoing)
        # Bend only in the open space between columns. Even steep edges
        # must clear wider boxes above or below a narrow endpoint.
        commands = [f"M{start} {sy}"]
        if start < spans[a][1]:
            start = spans[a][1]
            commands.append(f"H{start}")
        for k in route[1:]:
            end = spans[k][0] - 2
            ey = port(b, route[-2], incoming) if k == b else round(y[k], 1)
            if end <= start:
                raise ValueError(f"Non-forward edge: {a} to {b}")
            # A short horizontal lead at both ends keeps arrowheads level.
            if sy == ey:
                commands.append(f"H{end}")
            else:
                lead = 16
                bend = 12
                dy = (ey - sy) * bend / (end - start - 2 * lead)
                commands.extend([
                    f"H{start + lead - bend}",
                    f"Q{start + lead} {sy} {start + lead + bend} {sy + dy:.1f}",
                    f"L{end - lead - bend} {ey - dy:.1f}",
                    f"Q{end - lead} {ey} {end - lead + bend} {ey} H{end}",
                ])
            if k != b:
                start = spans[k][1]
                commands.append(f"H{start}")
                sy = ey
        target = x[b] - widths[b]/2 - 2
        if target > end:
            commands.append(f"H{target}")
        paths[a, b] = " ".join(commands)
    nodes = {k: (x[k], round(y[k], 1), widths[k]/2, labels[k], boxes[k]/2) for k in rank}
    width = left - gap + 22
    return nodes, paths, width, height, boundaries + [width]


GRAPH_HEADER = """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 __SIZE__" role="group" aria-label="Atlas file dependencies">
<defs><marker id="arrow" orient="auto" markerUnits="userSpaceOnUse" markerWidth="9" markerHeight="9" refX="7" refY="4"><path d="M0 0L8 4 0 8 2 4Z" fill="#abc2d7"/></marker></defs>
<style>
text{font:600 21px system-ui,sans-serif;fill:var(--ink);text-anchor:middle}
.stage{font-size:28px;letter-spacing:4px;fill:#dcebf7}
.directory{font-size:12px;font-weight:400;opacity:.82}
.example{font:11px ui-monospace,Menlo,Consolas,monospace;fill:#b5c7d7}
.node{cursor:pointer;outline:none}
.node:focus-visible > rect,.node.active > rect,.node[aria-pressed="true"] > rect{stroke:white;stroke-width:2}
.edge{fill:none;stroke:#849db5;stroke-width:1.25;marker-end:url(#arrow)}
.edge.active{stroke:#fff;stroke-width:2.1}
.dim{opacity:.13}
</style>
<rect width="100%" height="100%" fill="#101921"/>
"""

FLOW_HTML = """<!doctype html>
<html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Data flow · EU Data Atlas</title>
<style>
body{margin:0;background:#101921;color:#e2eaf2;font:14px system-ui,sans-serif}
nav{display:flex;flex-wrap:wrap;align-items:center;gap:12px;padding:12px 20px;border-bottom:1px solid #324554}
button{display:inline-flex;align-items:center;gap:9px;font:inherit;color:inherit;background:#16232e;border:1px solid #536a7e;border-radius:6px;padding:7px 12px;cursor:pointer}
button::before{content:"";width:26px;height:14px;border-radius:10px;background:radial-gradient(circle at 7px,#fff 4px,transparent 5px) #536a7e}
button[aria-pressed=true]{color:#94ccff;background:#183653;border-color:#629fd5}
button[aria-pressed=true]::before{background:radial-gradient(circle at 19px,#101921 4px,transparent 5px) #94ccff}
button:hover,button:focus-visible{border-color:white}
body{height:100dvh;display:flex;flex-direction:column}
main{overflow:auto;flex:1}
#summary{position:fixed;z-index:2;box-sizing:border-box;width:min(380px,100vw - 24px);
 padding:16px 19px;background:#1c2d3b;color:#f2f7fb;font:20px/1.4 system-ui,sans-serif;
 border:1px solid #536a7e;border-top:3px solid var(--ink);border-radius:10px;box-shadow:0 10px 32px #0007;
 overflow-wrap:anywhere;max-height:calc(100dvh - 24px);overflow:auto}
#summary strong{display:block;color:var(--ink);font-size:15px;margin-bottom:6px}
#summary a{display:block;width:fit-content;margin-top:12px;color:var(--ink);font-size:16px;font-weight:600}
body{--sidebar:clamp(345px,29vw,480px)}
nav,main{margin-right:var(--sidebar)}
#details{position:fixed;inset:0 0 0 auto;box-sizing:border-box;width:var(--sidebar);display:flex;flex-direction:column;
 background:#16232e;border-left:1px solid #476073;overflow-wrap:anywhere}
#details header{padding:18px;border-bottom:1px solid #476073}
#details h2{display:flex;justify-content:space-between;align-items:center;margin:0 0 12px;font-size:19px}
#count{font-size:13px;font-weight:400;color:#abc2d7}
#search{width:100%;box-sizing:border-box;border:1px solid #536a7e;background:#101921;color:inherit;font:inherit;border-radius:6px;padding:10px}
#search::placeholder{color:#abc2d7}
#files{overflow:auto;overscroll-behavior:contain;padding:0 18px 22px}
#files h3{margin:22px 0 6px;font-size:13px;letter-spacing:2px;color:#abc2d7}
#files details{border-bottom:1px solid #324554}
#files summary{cursor:pointer;font-weight:600;color:var(--ink);padding:10px 4px}
#files summary:hover,#files details[open]{background:#203344}
#files code{display:block;color:#abc2d7;padding:0 12px}
#files p{font-size:15px;line-height:1.55;padding:0 12px 14px;margin:10px 0 0}
@media(max-width:760px){
 nav,main{margin-right:0}
 #details{position:static;width:100%;height:42dvh;order:2;border-top:1px solid #476073}
 #details header{padding:10px 16px}
}
svg{display:block;width:100%;min-width:2600px}
main.fit svg{min-width:0;max-height:100%}
.workflow-hidden{display:none}
</style>
<body>
<nav aria-label="Workflow visibility">
  <button type="button" data-workflow="downloadNUTS3.py" aria-pressed="true" aria-controls="diagram">downloadNUTS3.py</button>
  <button type="button" id="fit" aria-pressed="false" aria-controls="diagram">Fit diagram</button>
</nav>
<section hidden id="summary" aria-label="File summary">
  <strong></strong>
  <span></span><a href="#details" aria-controls="details" aria-expanded="false">Read details</a>
</section>
<aside id="details" aria-labelledby="file-title">
  <header>
    <h2 id="file-title">Workflow files <span id="count" aria-live="polite"></span></h2>
    <input type="search" id="search" aria-label="Search workflow files" placeholder="Search files, stages or descriptions">
  </header>
  <div id="files"><p id="empty" hidden>No matching files.</p></div>
</aside>
<main id="diagram">
__SVG__
</main>
<script>
const nodes = document.querySelectorAll('.node')
const edges = document.querySelectorAll('.edge')
let pinned, selectedPage, described
const descriptions = __DESCRIPTIONS__
const summary = document.getElementById('summary')
let hideTimer
const files = document.getElementById('files')
const search = document.getElementById('search')
const readMore = summary.querySelector('a')
const entries = new Map()
const stages = new Map()
for (const heading of document.querySelectorAll('.stage')) {
  const section = document.createElement('section')
  const title = document.createElement('h3')
  title.textContent = heading.textContent
  section.append(title)
  files.append(section)
  stages.set(title.textContent, section)
}
function filterFiles() {
  const query = search.value.trim().toLowerCase()
  let count = 0
  for (const {entry, text} of entries.values()) {
    entry.hidden = !text.includes(query)
    if (!entry.hidden) count++
  }
  for (const section of stages.values()) section.hidden = !section.querySelector('details:not([hidden])')
  document.getElementById('count').textContent = count + (count === 1 ? ' file' : ' files')
  document.getElementById('empty').hidden = count !== 0
  files.scrollTop = 0
}
search.oninput = filterFiles
function describeFile(node) {
  const {path, stage} = node.dataset
  const info = descriptions[path]
  const entry = document.createElement('details')
  entry.style.setProperty('--ink', node.style.getPropertyValue('--ink'))
  const label = document.createElement('summary')
  label.textContent = path.split('/').pop()
  const code = document.createElement('code')
  code.textContent = path
  const description = document.createElement('p')
  description.textContent = info.description
  entry.append(label, code, description)
  stages.get(stage).append(entry)
  const text = [stage, path, info.summary, info.description, ...Array.from(node.querySelectorAll('.example'), t => t.textContent)]
  entries.set(node, {entry, text:text.join(' ').toLowerCase()})
}
function describe(node) {
  clearTimeout(hideTimer)
  described = node
  summary.hidden = !node
  if (!node) return
  const path = node.dataset.path
  summary.style.setProperty('--ink', node.style.getPropertyValue('--ink'))
  summary.querySelector('strong').textContent = path.split('/').pop()
  summary.querySelector('span').textContent = descriptions[path].summary
  const box = node.getBoundingClientRect()
  const x = (box.left + box.right - summary.offsetWidth) / 2
  const h = summary.offsetHeight
  const y = box.bottom + h + 22 <= innerHeight ? box.bottom + 10 : box.top - h - 10
  summary.style.left = Math.max(12, Math.min(x, innerWidth - summary.offsetWidth - 12)) + 'px'
  summary.style.top = Math.max(12, Math.min(y, innerHeight - h - 12)) + 'px'
}
function dismissSoon() {
  clearTimeout(hideTimer)
  hideTimer = setTimeout(() => {
    if (!summary.matches(':hover, :focus-within')) describe(null)
  }, 200)
}
readMore.onkeydown = event => {
  if (event.key === 'Tab' && described) {
    described.focus({preventScroll:true})
    if (event.shiftKey) event.preventDefault()
  }
}
summary.onpointerenter = () => clearTimeout(hideTimer)
summary.onpointerleave = summary.onfocusout = dismissSoon
document.getElementById('diagram').onscroll = () => describe(null)
window.addEventListener('resize', () => describe(described))
readMore.onclick = event => {
  event.preventDefault()
  if (described) openDetails(described, true)
}
function openDetails(node, focus = false) {
  describe(null)
  const {entry} = entries.get(node)
  if (entry.hidden) {
    search.value = ''
    filterFiles()
  }
  entry.open = true
  entry.scrollIntoView({block:'nearest'})
  if (focus) entry.querySelector('summary').focus({preventScroll:true})
}
function show(key) {
  const related = new Set([key])
  for (const edge of edges) {
    const {from, to} = edge.dataset
    const active = from === key || to === key
    if (active) { related.add(from); related.add(to) }
    edge.classList.toggle('active', active)
    edge.classList.toggle('dim', !!key && !active)
  }
  for (const node of nodes) {
    node.classList.toggle('dim', !!key && !related.has(node.dataset.key))
    node.classList.toggle('active', key === node.dataset.key)
  }
}
for (const node of nodes) {
  const key = node.dataset.key
  const isPage = node.hasAttribute('data-page')
  // Replace the browser's delayed SVG title with the shared HTML tooltip.
  const title = node.querySelector('title')
  node.dataset.path = title.textContent
  node.setAttribute('aria-label', title.textContent)
  node.setAttribute('aria-description', descriptions[title.textContent].summary)
  title.remove()
  describeFile(node)
  node.onfocus = node.onpointerenter = () => {
    show(selectedPage === key ? null : key)
    describe(node)
  }
  node.onblur = node.onpointerleave = () => {
    show(pinned)
    if (described === node) dismissSoon()
  }
  node.onclick = () => {
    const deselect = (isPage ? selectedPage : pinned) === key
    if (isPage) {
      selectedPage = deselect ? null : key
      pinned = null
      updateVisibility()
    } else {
      show(pinned = deselect ? null : key)
    }
    if (deselect) {
      describe(null)
      entries.get(node).entry.open = false
    } else {
      openDetails(node)
    }
  }
  node.onkeydown = e => {
    if (e.key === 'Tab' && !e.shiftKey && described === node) {
      e.preventDefault()
      readMore.focus({preventScroll:true})
      return
    }
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); node.onclick() }
  }
}
filterFiles()
const fit = document.getElementById('fit')
fit.onclick = () => fit.setAttribute('aria-pressed', document.getElementById('diagram').classList.toggle('fit'))
const toggles = document.querySelectorAll('button[data-workflow]')
const inputs = new Map([...nodes].map(node => [node.dataset.key, []]))
for (const edge of edges) inputs.get(edge.dataset.to).push(edge.dataset.from)
function updateVisibility() {
  const hidden = new Set()
  for (const toggle of toggles) {
    if (toggle.getAttribute('aria-pressed') === 'false') hidden.add(toggle.dataset.workflow)
  }
  // Keep shared consumers such as index.html visible while they have other inputs.
  for (const key of hidden) {
    for (const {dataset: {from, to}} of edges) {
      if (from === key && inputs.get(to).every(source => hidden.has(source))) hidden.add(to)
    }
  }
  if (selectedPage) {
    // Follow every incoming branch, including shared and indirect dependencies.
    const upstream = new Set([selectedPage])
    for (const key of upstream) {
      for (const source of inputs.get(key)) upstream.add(source)
    }
    for (const key of inputs.keys()) if (!upstream.has(key)) hidden.add(key)
  }
  for (const node of nodes) {
    node.classList.toggle('workflow-hidden', hidden.has(node.dataset.key))
    if (node.hasAttribute('data-page')) node.setAttribute('aria-pressed', node.dataset.key === selectedPage)
  }
  for (const edge of edges) {
    edge.classList.toggle('workflow-hidden', hidden.has(edge.dataset.from) || hidden.has(edge.dataset.to))
  }
  if (hidden.has(described?.dataset.key)) describe(null)
  if (hidden.has(pinned)) pinned = null
  show(pinned)
}
for (const toggle of toggles) {
  toggle.onclick = () => {
    toggle.setAttribute('aria-pressed', toggle.getAttribute('aria-pressed') !== 'true')
    updateVisibility()
  }
}
document.getElementById('diagram').onclick = e => { if (!e.target.closest('.node')) { describe(null); show(pinned = null) } }
document.onkeydown = e => {
  if (e.key === 'Escape') {
    if (e.target === search) return
    if (document.activeElement === readMore) described?.focus({preventScroll:true})
    describe(null)
    pinned = selectedPage = null
    updateVisibility()
  }
}
</script></body></html>"""

WORKFLOW_HTML = """<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>EU Data Atlas · Workflow explorer</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#e8eff3;color:#123046;font:15px/1.45 system-ui,sans-serif}
main{max-width:1540px;background:white;margin:auto;box-shadow:0 10px 40px #172e4112}
nav{display:flex;flex-wrap:wrap;align-items:center;gap:10px;padding:14px 3%;background:#fff;position:sticky;top:0;z-index:2;border-bottom:1px solid #c8d7df}
input,button,select{font:inherit;border:1px solid #acc1ce;border-radius:6px;padding:8px 11px;background:white;color:inherit;max-width:100%}
input{flex:1 1 270px}button{cursor:pointer;background:#11384e;color:white}button:hover{background:#176550}output{color:#425d6e;font-size:14px}
aside{padding:10px 3%;background:#f0f7fa;color:#34546a}article{overflow:auto}svg{display:block;width:100%;height:auto;min-width:1080px}
[data-key]{cursor:pointer}[data-key]:hover,[data-key]:focus{fill:#934d00;text-decoration:underline}
.hit{font-weight:bold;fill:#9d4200;text-decoration:underline}
@media print{body{background:white}nav,aside{display:none}svg{min-width:0}article{overflow:visible}}
</style></head>
<body><main><nav aria-label="Diagram filters"><a href="../" style="color:#176550;font-weight:600">← Atlas</a><a href="data-flow.html">File diagram</a><label for="q">Find a dependency</label>
<input id="q" type="search" placeholder="Try colors.csv, MDS or calculate_SPES_indices.py" autocomplete="off">
<select aria-label="Diagram section" id="section"><option value="">All sections</option></select>
<button id="clear">Show all</button><output id="count" aria-live="polite"></output></nav>
<aside>Click a filename, script or page to trace its direct connections across sections. Press Esc to reset.</aside>
<article>__SVG__</article></main>
<script>
const q=document.querySelector('#q'), section=document.querySelector('#section'), count=document.querySelector('#count');
const svg=document.querySelector('svg'), groups=[...svg.querySelectorAll('.section')];
const footer=svg.lastElementChild, strip=footer.previousElementSibling;
groups.forEach((g,i)=>section.add(new Option(g.querySelectorAll('text')[1].textContent,String(i))));
function filter(){
 const term=q.value.trim().toLowerCase();
 let y=157, n=0;
 groups.forEach((g,i)=>{
  let sy=141;
  const active=!section.value||Number(section.value)===i;
  g.querySelectorAll('.flow').forEach(row=>{
    const visible=active&&Array.from(row.querySelectorAll('text'), t => t.textContent).join(' ').toLowerCase().includes(term);
    row.style.display=visible?'':'none';
    if(!visible)return;
    n++;
    row.setAttribute('transform','translate(0 '+sy+')');
    sy+=Number(row.dataset.height);
    row.querySelectorAll('[data-key]').forEach(t=>t.classList.toggle('hit',!!term&&t.dataset.key.toLowerCase().includes(term)));
  });
  g.style.display=sy===141?'none':'';
  g.setAttribute('transform','translate(0 '+y+')');
  if(sy!==141)y+=sy;
 });
 strip.setAttribute('y',y);footer.setAttribute('y',y+39);
 svg.setAttribute('height',y+64);svg.setAttribute('viewBox','0 0 1540 '+(y+64));
 count.textContent=n===0?'No matching flows':n+' flow'+(n===1?'':'s');
}
function trace(term){
 q.value=term;section.value='';filter();window.scrollTo(0,0);
}
svg.querySelectorAll('[data-key]').forEach(t=>{
 t.setAttribute('role','button');t.setAttribute('tabindex','0');
 const activate=()=>trace(t.dataset.key);
 t.addEventListener('click',activate);
 t.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();activate()}});
});
q.addEventListener('input',filter);
section.addEventListener('change',()=>{filter();window.scrollTo(0,0)});
document.getElementById('clear').onclick=()=>trace('');
document.addEventListener('keydown',e=>{if(e.key==='Escape')trace('')});
filter();
</script></body></html>"""


def show_in_diagram(key):
    """Hide presentation artwork, keeping geographic data and flags."""
    filename = path(key)
    return (stage(key) != "VISUALIZE" or filename.startswith("data/")
            or not filename.lower().endswith((".png", ".svg")))


def render_flow():
    edges = [(a, b) for a, b in dependencies() if show_in_diagram(a) and show_in_diagram(b)]
    examples = {key: file_examples(key) for key in sorted({k for edge in edges for k in edge})}
    nodes, paths, width, height, boundaries = layout(edges, examples)
    parts = [GRAPH_HEADER.rstrip().replace("__SIZE__", f"{width} {height}")]
    for i, (name, left, right) in enumerate(zip(STAGES, boundaries, boundaries[1:])):
        if i % 2:
            parts.append(f'<rect x="{left}" width="{right-left}" height="100%" fill="#16232e"/>')
        if i:
            parts.append(f'<path d="M{left} 0V{height}" stroke="#384c5c"/>')
        parts.append(f'<text class="stage" x="{(left+right)/2}" y="45">{name}</text>')
        parts.append(f'<path d="M{left+22} 66H{right-22}" stroke="#476073"/>')
    for (a, b), route in paths.items():
        parts.append(f'<path class="edge" data-from="{a}" data-to="{b}" d="{route}"/>')
    palette = {
        ".py": ("#94ccff", "#183653"),
        ".js": ("#d0baff", "#312747"),
        ".html": ("#76edd5", "#153c3b"),
    }
    for key, (x, y, w, label, box_half) in nodes.items():
        directory, slash, filename = label.rpartition("/")
        lines = examples[key]
        half = 27 + 7.5 * len(lines)
        previews = PREVIEWS.get(key, ())
        if previews:
            half = box_half
            slot = (2*w - 12) / len(previews)
        prefix = (f'<text class="directory" x="0" y="{17-half}">{escape(directory + slash)}</text>'
                  if slash else "")
        title_y = (41 if slash else 34) - half
        fine_print = "".join(
            f'<text class="example" x="0" y="{58 - half + i*15}">{escape(name)}</text>'
            for i, name in enumerate(lines)
        )
        for i, image in enumerate(previews):
            src = Path("static/graphics") / image
            if not (ROOT / src).is_file():
                raise FileNotFoundError(src)
            fine_print += (f'<image href="../{src.as_posix()}" x="{10-w+i*slot}" y="{54-half}" '
                           f'width="{slot-8}" height="{PREVIEW_HEIGHT}" preserveAspectRatio="xMidYMid meet"/>')
        page_attrs = ' data-page="" role="button" aria-pressed="false"' if filename.endswith(".html") else ""
        ink, fill = palette.get(Path(path(key)).suffix, ("#e2eaf2", "#24313d"))
        parts.append(
            f'<g class="node" data-key="{key}" data-stage="{stage(key)}"{page_attrs} tabindex="0" style="--ink:{ink}" '
            f'transform="translate({x} {y})"><title>{escape(path(key))}</title>'
            f'<rect x="{-w}" y="{-box_half}" width="{w*2}" height="{box_half*2}" rx="8" '
            f'fill="{fill}" stroke="{ink}" stroke-opacity=".65"/>'
            f'{prefix}<text x="0" y="{title_y}">{escape(filename)}</text>{fine_print}</g>'
        )
    return "\n".join(parts + ["</svg>"])


def render_workflow():
    """Lay out searchable rows. The client uses data-height to collapse hidden rows."""
    parts = []

    def rect(x, y, width, height, fill, radius=0):
        parts.append(f'<rect x="{x}" y="{y}" width="{width}" height="{height}" '
                     f'rx="{radius}" fill="{fill}"/>')

    def text(x, y, value, size=16, color="#142e40", weight=400, key=None):
        font = "Menlo,Consolas,monospace" if key else "Helvetica,Arial,sans-serif"
        attr = f' data-key="{escape(key)}"' if key else ""
        parts.append(f'<text x="{x}" y="{y}" font-family="{font}" font-size="{size}" '
                     f'font-weight="{weight}" fill="{color}"{attr}>{escape(value)}</text>')

    def box(x, width, height, keys, fill, color, fallback=""):
        rect(x, 0, width, height, fill, 9)
        if not keys:
            text(x + 16, height/2 + 5, fallback, 15, color)
        for i, key in enumerate(keys):
            name = path(key)
            size = min(16, int((width - 32) / (.61 * len(name))))
            y = height/2 + 5 + (i - (len(keys)-1)/2)*23
            text(x + 16, y, name, size, color, 600 if x == 576 else 400, name)

    def arrow(x, y):
        parts.append(f'<path d="M{x} {y}h37m-8 -7 8 7-8 7" fill="none" stroke="#698394" '
                     'stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>')

    with (ROOT / path("catalog")).open(encoding="utf-8") as source:
        catalog = list(csv.DictReader(source))
    rect(0, 0, 1540, 157, "#102d40")
    text(42, 36, "EU DATA ATLAS     /     REPOSITORY GUIDE", 15, "#7cdeca", 700)
    text(40, 91, "How data reaches the atlas", 44, "white", 700)
    text(43, 130, "Follow each row from left to right. Select a path to see where it appears. Braces mark alternatives or placeholders and * matches filenames.", 18, "#c7dce5")
    text(1280, 36, f"{len(catalog)} MEASURES", 15, "#7cdeca", 700)

    top = 157
    for number, (title, intro, rows) in enumerate(STEPS, 1):
        browser = any(script.endswith(".js") for _, script, _, _ in rows)
        color, fill = ("#176550", "#e2f5ee") if browser else ("#185499", "#e6f0ff")
        parts.append(f'<g class="section" transform="translate(0 {top})">')
        rect(42, 28, 47, 37, color, 8)
        text(55, 53, f"{number:02}", 18, "white", 700)
        text(104, 55, title, 28, "#102d40", 700)
        text(43, 91, intro, 16, "#405e70")
        headings = ("DATA FILES", "JAVASCRIPT", "PAGE") if browser else ("READS", "PYTHON", "WRITES")
        for x, heading in zip((43, 575, 1058), headings):
            text(x, 126, heading, 14, color, 700)
        y = 141
        for inputs, script, outputs, note in rows:
            src, dst = inputs.split(), outputs.split()
            height = max(51, 23 * max(len(src), len(dst)) + 19)
            parts.append(f'<g class="flow" transform="translate(0 {y})" data-height="{height+52}">')
            fallback = "Eurostat API" if script == "downloadNUTS3.py" else "Workflow definitions in the script"
            box(42, 478, height, src, "#eaf0f4", "#183f55", fallback)
            arrow(529, height/2)
            box(576, 426, height, script.split(), fill, color, "Direct HTML links")
            arrow(1012, height/2)
            box(1058, 440, height, dst, "#e3f5ef" if browser else "#eaf0f4", "#165b49" if browser else "#183f55")
            text(45, height + 25, note, 15, "#425d6e")
            parts.append("</g>")
            y += height + 52
        parts.append("</g>")
        top += y
    rect(0, top, 1540, 64, "#102d40")
    text(43, top + 39, "Generated by aux/utils/create_workflow_docs.py   •   Shared styles, fonts and vendor libraries omitted.", 16, "#d7e8ee")
    header = (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1540 {top+64}" '
              f'width="1540" height="{top+64}" aria-label="Atlas workflow">'
              '<rect width="100%" height="100%" fill="white"/>')
    return "\n".join([header, *parts, "</svg>"])


def generate():
    for key in sorted({key for edge in dependencies() for key in edge}):
        name = path(key)
        if key in {"workflow", "flow", "out", "logs"}:
            continue
        if not any(ROOT.glob(name.replace("{code}", "*"))):
            raise FileNotFoundError(f"Missing atlas resource: {name}")

    # Embed the editable JSON so the standalone HTML works even on file://.
    descriptions = json.loads((DOCS / "workflow-descriptions.json").read_text(encoding="utf-8"))
    for edge in dependencies():
        for key in edge:
            if show_in_diagram(key):
                entry = descriptions.get(path(key), {})
                if not all(entry.get(field, "").strip() for field in ("summary", "description")):
                    raise ValueError(f"Missing workflow description for {path(key)}")
    data = json.dumps(descriptions, ensure_ascii=False).replace("<", r"\u003c")
    outputs = {}
    for stem, template, render in [
        ("data-flow", FLOW_HTML.replace("__DESCRIPTIONS__", data), render_flow),
        ("data-workflow", WORKFLOW_HTML, render_workflow),
    ]:
        svg = render()
        ET.fromstring(svg)
        outputs[f"{stem}.svg"] = svg + "\n"
        outputs[f"{stem}.html"] = template.replace("__SVG__", svg) + "\n"
    return outputs


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="Report stale or missing files without writing.")
    args = parser.parse_args()
    outputs = generate()
    if args.check:
        stale = [name for name, content in outputs.items()
                 if not (DOCS / name).is_file() or (DOCS / name).read_bytes() != content.encode()]
        if stale:
            parser.exit(1, "Regenerate " + ", ".join(stale) + "\n")
        print("All four workflow documents are current.")
        return
    DOCS.mkdir(exist_ok=True)
    for name, content in outputs.items():
        (DOCS / name).write_bytes(content.encode("utf-8"))
        print(f"Wrote docs/{name}")


if __name__ == "__main__":
    main()
