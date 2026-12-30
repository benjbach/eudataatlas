"""Rebuild docs/data-{flow,workflow}.{html,svg} with Python's standard library.

Run from any directory. STEPS describes the atlas data pipeline, not general
imports or styles. Both renderers use it. Add new file keys to FILES. The directed
graph layout is calculated automatically from the dependency list.
"""
import argparse
from collections import defaultdict
from graphlib import TopologicalSorter
from itertools import combinations
from statistics import mean
import json
from html import escape
from pathlib import Path
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
DOCS = ROOT / "docs"
FILES = {
    "raw": "data/raw/measures/*.dta",
    "csv": "data/csv/measures/*.csv",
    "txt": "data/csv/measures/*.txt",
    "meta": "data/meta/measures.csv",
    "zip": "data/geo/geo-temporal/**/*.svg.zip",
    "names": "data/geo/geo-temporal/ref-*/NUTS_AT_*.csv",
    "maps": "data/geo/geo-temporal/NUTS_*.svg",
    "ed": "data/geo/geo-temporal/editions.json",
    "ids": "data/geo/region_codes.json",
    "remote": "data/geo/NUTS_*_2024_*_{code}.svg",
    "changes": "data/analysis/region_changes.json",
    "nuts": "data/csv/nuts2regions.csv",
    "tags": "data/manual/classification.csv",
    "detail": "data/csv/regions/{code}.csv",
    "summary": "data/meta/spes_scores.csv",
    "catalog": "data/meta/measure-catalog.json",
    "heat": "data/analysis/heatmap.json",
    "all": "data/mds/mds.json",
    "flags": "data/flags/*.svg",
    "icons": "static/graphics/spes-icons.svg",
    "questions": "data/manual/leader_questions.json",
    "images": "static/graphics/page-*.png",
    "index": "index.html",
    "table": "static/pages/data-coverage.html",
    "out": "EUROSTAT_NUTS3/{dataset}.csv",
    "logs": "EUROSTAT_NUTS3/{inventory,failed}.csv",
    "unpack_dta2csv.py": "aux/data_preparation/unpack_dta2csv.py",
    "calculate_SPES_indices.py": "aux/spes_calculation/calculate_SPES_indices.py",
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
        ("raw", "unpack_dta2csv.py", "csv txt",
         "Convert individual Stata measures and extract the original variable labels."),
        ("csv txt meta", "analyze_measure_data.py", "meta",
         "Update descriptions, value ranges and coverage by year and geography for existing metadata rows."),
        ("zip", "prepare_measure_maps.py", "maps ed ids",
         "Prepare map layers, an edition index and the regional code list. The polygon helper comes from compare_nuts2_changes.py."),
        ("zip", "compare_nuts2_changes.py", "changes",
         "Compare consecutive editions at NUTS levels 0–3. Record new IDs and percentage changes in area."),
    ]),
    ("Compute regional scores and layouts", "Build the region directory before calculating scores. Rebuilding the directory clears the score columns.", [
        ("meta ids names", "generate_nuts2regions.py", "nuts",
         "Match coverage to valid region IDs and use the latest available names, including historical regions."),
        ("nuts tags meta csv", "calculate_SPES_indices.py", "nuts detail summary",
         "Use the latest observations for tagged measures. Compute scores and ranks, flag national inputs and export regional details."),
        ("nuts tags meta csv", "spes_sdhd.py", "nuts",
         "Provide the scoring functions. When run directly, use the same inputs to refresh the regional directory only."),
        ("csv names ids", "generate_mds_regions_allmeasures.py", "all",
         "Standardize the available observations and calculate separate two-dimensional layouts for regions and countries."),
    ]),
    ("Build static resources", "Local previews and GitHub Pages use the same files.", [
        ("meta csv", "build_atlas_data.py", "catalog heat",
         "Generate the measure catalog and extract country observations for the similarity heatmaps."),
        ("", "create_workflow_docs.py", "flow workflow",
         "Generate both interactive pages and their SVG previews from the workflow definitions in this script."),
    ]),
    ("Explore the atlas", "Each row shows the data files, the browser script and the page that uses them.", [
        ("tags catalog", "classification.js", "index",
         "Classification trees · Group measures by Eurostats, SPES or the two-level SPES hierarchy."),
        ("questions", "leader.js", "index",
         "Homepage questions · Cycle through the manually maintained questions."),
        ("images flow workflow", "", "index",
         "Homepage cards · Link to the tools and documentation with screenshot and SVG previews."),
        ("catalog csv txt", "measure.js", "measures.html",
         "Measure navigation · Load the selected CSV and show the description for the active column."),
        ("csv ed maps names", "measure.js", "measures.html",
         "Maps and small multiples · Match map editions to the year and show changes between consecutive years."),
        ("csv ed flags", "measure.js", "measures.html",
         "Country bars, beeswarm and timeline · Use the observations, country codes and local flags."),
        ("catalog csv", "measure.js", "measures.html",
         "Scatterplot · Match the two measures by year and geography to calculate correlation."),
        ("remote names csv", "measure.js", "measures.html",
         "Regional inset maps · Load three SVG layers per inset, local names and observed values."),
        ("nuts tags icons", "region-profile.js", "measures.html",
         "Region profiles · Display scores, ranks, raw values, icons and both parallel coordinate plots."),
        ("nuts ed maps names", "measure.js", "measures.html",
         "SDHD and domain maps · Use the regional directory for scores, stripes and base-measure previews."),
        ("heat flags", "heatmap.js", "similarity.html",
         "Country and measure similarity · heatmap-order.js, heatmap-mds.js and measure-comparison.js calculate and display comparisons."),
        ("all flags", "mds.js", "similarity.html",
         "Region similarity · Display the saved layouts and select countries using flag buttons."),
        ("zip changes", "nuts-changes.js", "nuts-changes.html",
         "Boundary changes · Load the original zipped polygons and apply the chosen area-change threshold to the JSON results."),
        ("catalog meta", "data-coverage.js", "table",
         "Data coverage · Show missing data by year, country and region for each catalog entry."),
    ]),
    ("Optional download", "This standalone utility is independent of the atlas build.", [
        ("", "downloadNUTS3.py", "out logs",
         "Request Eurostat datasets and write inventories. OUTPUT_DIR controls the location. Generating these docs performs no downloads."),
    ]),
]


def file_examples(key):
    """Use repository-relative paths, keeping related measure examples aligned."""
    pattern = path(key)
    if key in {"logs", "flow", "workflow"}:
        # Expand the exact pair even when generating docs for the first time.
        prefix, options = pattern.split("{")
        choices, suffix = options.split("}")
        return [prefix + choice + suffix for choice in choices.split(",")]
    if key == "out":
        names = sorted({p.relative_to(ROOT).as_posix() for folder in (ROOT, ROOT / "aux")
                        for p in (folder / "EUROSTAT_NUTS3").glob("*.csv")
                        if p.name not in {"inventory.csv", "failed.csv"}})
        # The optional download isn't part of the static site. Illustrate
        # the filename convention without requiring a network connection.
        return names[:3] or [pattern.replace("{dataset}", code)
                             for code in ("demo_r_pjangrp3", "nama_10r_3gdp", "demo_r_d3dens")]
    if "*" not in pattern and "{code}" not in pattern:
        return []
    if key == "zip":
        pattern = "data/geo/geo-temporal/ref-*/NUTS_RG_03M_*_3035_LEVL_*.svg.zip"
    elif key == "remote":
        pattern = "data/geo/NUTS_*_2024_3035_LEVL_?_{code}.svg"
    names = sorted(p.relative_to(ROOT).as_posix()
                   for p in ROOT.glob(pattern.replace("{code}", "*")) if p.is_file())
    if len(names) <= 3:
        return names
    preferred = {
        "raw": ("Activity", "GDP", "LifeExp"),
        "csv": ("Activity", "GDP", "LifeExp"),
        "txt": ("Activity", "GDP", "LifeExp"),
        "detail": ("DE11", "FR10", "ITC1"),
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
    for helper in ("heatmap-order.js", "heatmap-mds.js", "measure-comparison.js"):
        edges.add((helper, "heatmap.js"))
    return sorted(edges)


def rank_nodes(edges):
    """Longest-path layering, then move inputs closer to their first consumer."""
    parents, children = defaultdict(list), defaultdict(list)
    for a, b in edges:
        parents[b].append(a)
        children[a].append(b)
    order = list(TopologicalSorter(dict(parents)).static_order())
    rank = {}
    for key in order:
        rank[key] = max((rank[p] + 1 for p in parents[key]), default=0)
    # Align final visualizations on the right, even for shorter pipelines.
    final = max(rank.values())
    for key in order:
        if path(key).endswith(".html") and not children[key]:
            rank[key] = final
    for key in reversed(order):
        if children[key]:
            latest = min(rank[c] for c in children[key]) - 1
            if len(children[key]) >= len(parents[key]):
                rank[key] = latest
    return rank


def order_layers(layers, incoming, outgoing):
    """Alternate barycentric sweeps and retain the least crossed ordering."""
    def crossings():
        count = 0
        for left, right in zip(layers, layers[1:]):
            index = {k: i for i, k in enumerate(right)}
            ends = [i for k in left for i in sorted(index[v] for v in outgoing[k])]
            count += sum(a > b for a, b in combinations(ends, 2))
        return count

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
        count = crossings()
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


def layout(edges, examples):
    """Layered DAG drawing with a reserved channel per long edge in each rank."""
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
    widths = {
        k: round(max(78, len(label) * 9.1, max(map(len, examples[k]), default=0) * 7.4) + 62)
        for k, label in labels.items()
    }
    # Reserve less vertical space for routing channels than for file labels.
    heights = {k: 68 + 16 * len(examples[k]) if k in rank else 18 for layer in layers for k in layer}
    height = max(sum(heights[k] for k in layer) for layer in layers) + 60
    x, y, spans = {}, {}, {}
    left = 32
    for layer in layers:
        width = max(widths.get(k, 0) for k in layer)
        top = (height - sum(heights[k] for k in layer)) / 2
        for k in layer:
            x[k] = left + width / 2
            y[k] = top + heights[k] / 2
            spans[k] = (left, left + width)
            top += heights[k]
        left += width + 100

    # Align neighbors while preserving order and a gap around every label.
    for sweep in range(24):
        forward = sweep % 2 == 0
        for layer in layers if forward else reversed(layers):
            indices = range(len(layer))
            for i in indices if forward else reversed(indices):
                k = layer[i]
                lo = y[layer[i-1]] + heights[layer[i-1]]/2 if i else 18
                hi = y[layer[i+1]] - heights[layer[i+1]]/2 if i+1 < len(layer) else height - 18
                target = mean(y[v] for v in incoming[k] + outgoing[k])
                y[k] = min(hi - heights[k]/2, max(lo + heights[k]/2, target))

    def port(k, neighbor, links):
        ordered = sorted(links[k], key=y.get)
        step = min(12, 32 / max(1, len(ordered)-1))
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
            mid = (start + end)/2
            commands.append(f"C{mid} {sy} {mid} {ey} {end} {ey}")
            if k != b:
                start = spans[k][1]
                commands.append(f"H{start}")
                sy = ey
        target = x[b] - widths[b]/2 - 2
        if target > end:
            commands.append(f"H{target}")
        paths[a, b] = " ".join(commands)
    nodes = {k: (x[k], round(y[k], 1), widths[k]/2, labels[k]) for k in rank}
    return nodes, paths, left - 68, height


GRAPH_HEADER = """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 __SIZE__" role="group" aria-label="Atlas file dependencies">
<defs><marker id="arrow" orient="auto" markerUnits="userSpaceOnUse" markerWidth="9" markerHeight="9" refX="7" refY="4"><path d="M0 0L8 4 0 8 2 4Z" fill="#abc2d7"/></marker></defs>
<style>
text{font:600 15px system-ui,sans-serif;fill:var(--ink);text-anchor:middle}
.directory{font-weight:400;opacity:.82}
.example{font:12px ui-monospace,Menlo,Consolas,monospace;fill:#b5c7d7}
.node{cursor:pointer;outline:none}
.node:focus-visible > rect,.node.active > rect{stroke:white;stroke-width:2}
.node-check{outline:none}
.node-check .box{fill:#101921;stroke:var(--ink);stroke-width:1.6}
.node-check:hover .box,.node-check:focus-visible .box{stroke:white;stroke-width:2.5}
.node-check .tick{display:none}
.node-check[aria-checked="true"] .box{fill:var(--ink)}
.node-check[aria-checked="true"] .tick{display:block}
.edge{fill:none;stroke:#849db5;stroke-width:1.55;marker-end:url(#arrow)}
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
main{overflow:auto;max-height:calc(100dvh - 62px)}
svg{display:block;width:100%;min-width:2600px}
.workflow-hidden{display:none}
</style>
<body>
<nav aria-label="Workflow visibility">
  <button type="button" data-workflow="downloadNUTS3.py" aria-pressed="true" aria-controls="diagram">downloadNUTS3.py</button>
  <button type="button" data-workflow="create_workflow_docs.py" aria-pressed="true" aria-controls="diagram">Workflow docs</button>
</nav>
<main id="diagram">
__SVG__
</main>
<script>
const nodes = document.querySelectorAll('.node')
const edges = document.querySelectorAll('.edge')
let pinned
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
  const check = node.querySelector('.node-check')
  check.onfocus = () => show(key)
  check.onblur = () => show(pinned)
  check.onclick = event => {
    event.stopPropagation()
    check.setAttribute('aria-checked', check.getAttribute('aria-checked') !== 'true')
  }
  check.onkeydown = event => {
    if (event.key === ' ' || event.key === 'Enter') {
      event.preventDefault()
      event.stopPropagation()
      if (!event.repeat) check.onclick(event)
    }
  }
  node.onfocus = node.onpointerenter = () => show(key)
  node.onblur = node.onpointerleave = () => show(pinned)
  node.onclick = () => show(pinned = pinned === key ? null : key)
  node.onkeydown = e => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); node.onclick() }
  }
}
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
  for (const node of nodes) node.classList.toggle('workflow-hidden', hidden.has(node.dataset.key))
  for (const edge of edges) {
    edge.classList.toggle('workflow-hidden', hidden.has(edge.dataset.from) || hidden.has(edge.dataset.to))
  }
  if (hidden.has(pinned)) pinned = null
  show(pinned)
}
for (const toggle of toggles) {
  toggle.onclick = () => {
    toggle.setAttribute('aria-pressed', toggle.getAttribute('aria-pressed') !== 'true')
    updateVisibility()
  }
}
document.getElementById('diagram').onclick = e => { if (!e.target.closest('.node')) show(pinned = null) }
document.onkeydown = e => { if (e.key === 'Escape') show(pinned = null) }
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
<input id="q" type="search" placeholder="Try nuts2regions.csv, MDS or build_atlas_data.py" autocomplete="off">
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


def render_flow():
    edges = dependencies()
    examples = {key: file_examples(key) for key in sorted({k for edge in edges for k in edge})}
    nodes, paths, width, height = layout(edges, examples)
    parts = [GRAPH_HEADER.rstrip().replace("__SIZE__", f"{width} {height}")]
    for (a, b), route in paths.items():
        parts.append(f'<path class="edge" data-from="{a}" data-to="{b}" d="{route}"/>')
    palette = {
        ".py": ("#94ccff", "#183653"),
        ".js": ("#d0baff", "#312747"),
        ".html": ("#76edd5", "#153c3b"),
    }
    for key, (x, y, w, label) in nodes.items():
        directory, slash, filename = label.rpartition("/")
        prefix = f'<tspan class="directory">{escape(directory + slash)}</tspan>' if slash else ""
        lines = examples[key]
        half = 20 + 8 * len(lines)
        fine_print = "".join(
            f'<text class="example" x="16" y="{44 - half + i*16}">{escape(name)}</text>'
            for i, name in enumerate(lines)
        )
        ink, fill = palette.get(Path(path(key)).suffix, ("#e2eaf2", "#24313d"))
        parts.append(
            f'<g class="node" data-key="{key}" tabindex="0" style="--ink:{ink}" '
            f'transform="translate({x} {y})"><title>{escape(path(key))}</title>'
            f'<rect x="{-w}" y="{-half}" width="{w*2}" height="{half*2}" rx="8" '
            f'fill="{fill}" stroke="{ink}" stroke-opacity=".65"/>'
            f'<text x="16" y="{25-half}">{prefix}{escape(filename)}</text>{fine_print}'
            f'<g class="node-check" role="checkbox" tabindex="0" aria-checked="false" '
            f'aria-label="{escape(path(key))}" transform="translate({21-w} {20-half})">'
            '<rect x="-18" y="-18" width="36" height="36" fill="transparent"/>'
            '<rect class="box" x="-10" y="-10" width="20" height="20" rx="4"/>'
            '<path class="tick" d="M-5 0 L-1 4 L6 -5" fill="none" stroke="#101921" '
            'stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></g></g>'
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

    catalog = json.loads((ROOT / path("catalog")).read_text(encoding="utf-8"))
    layout_data = json.loads((ROOT / path("all")).read_text(encoding="utf-8"))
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
            if script == "mds.js":
                regions = len(layout_data["regions"]["points"])
                countries = len(layout_data["countries"]["points"])
                note += f" The layouts contain {regions} regions and {countries} countries."
            warning = (script == "unpack_dta2csv.py" and
                       'parents[1] / "data"' in (ROOT / path(script)).read_text(encoding="utf-8"))
            if warning:
                note += " The current default paths point to aux/data/."
            text(45, height + 25, note, 15, "#a54423" if warning else "#425d6e")
            parts.append("</g>")
            y += height + 52
        parts.append("</g>")
        top += y
    rect(0, top, 1540, 64, "#102d40")
    text(43, top + 39, "Generated by aux/create_workflow_docs.py   •   Shared styles, fonts and vendor libraries omitted.", 16, "#d7e8ee")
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

    outputs = {}
    for stem, template, render in [
        ("data-flow", FLOW_HTML, render_flow),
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
