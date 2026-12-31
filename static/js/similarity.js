// Annual Python outputs supply all distances and positions. The view selects
// the displayed countries and computes only heatmap scales and leaf order.
const scope = new URLSearchParams(location.search).get('scope') === 'spes' ? 'spes' : 'all';
const shown = new Set('AT BE BG HR CY CZ DK EE FI FR DE EL HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE UK XK BA AL RS TR'.split(' '));
let analysis;

function heatmapData() {
  const {metadata, years} = analysis;
  const countries = Object.values(years)[0].countries_all.ids.filter(id => shown.has(id));
  const columns = metadata.groups[scope].map(name => ({
    name, field:metadata.columns[name],
    values:Object.fromEntries(Object.entries(years).map(([year,r]) => [year,r.countryValues[name]])),
  }));
  return {countries, columns};
}

function comparisonData(year,type,ids) {
  const source = analysis.years[year][type+'_'+scope];
  const indices = ids.map(id => source.ids.indexOf(id));
  const expand = (rows,missing) => indices.map(i => indices.map(j =>
    rows[Math.max(i,j)][Math.min(i,j)] ?? missing));
  const points = indices.flatMap((index,id) => {
    const pair = source.coordinates[index];
    return pair ? [{id,x:pair[0],y:pair[1]}] : [];
  });
  return {points,distances:expand(source.distances,2),counts:expand(source.observations,0)};
}

// Pool annual comparisons by shared observation count for all-years ordering.
// The actual matrix and MDS always follow the current slider year.
function pooled(parts) {
  if (parts.length === 1) return parts[0].distances;
  return parts[0].distances.map((row,i) => row.map((_,j) => {
    let count = 0, sum = 0;
    for (const part of parts) {
      count += part.counts[i][j];
      sum += part.counts[i][j] * part.distances[i][j] ** 2;
    }
    return count ? Math.sqrt(sum/count) : 2;
  }));
}

function similarityOrder(profiles, distance) {
  const empty = [];
  const clusters = [];
  profiles.forEach((values, id) => {
    if (values.some(v => v != null)) clusters.push({ id, ids: [id] });
    else empty.push(id);
  });
  if (!clusters.length) return empty;
  const n = profiles.length;

  // Average-linkage clustering. Reuse the left cluster's distance slot at each merge.
  const linkage = distance.map(row => row.slice());
  while (clusters.length > 1) {
    let a, b, best = Infinity;
    for (let i = 0; i < clusters.length; i++) {
      for (let j = i + 1; j < clusters.length; j++) {
        const d = linkage[clusters[i].id][clusters[j].id];
        if (d < best) { best = d; a = i; b = j; }
      }
    }
    const left = clusters[a], right = clusters[b];
    const ids = left.ids.concat(right.ids);
    for (const { id } of clusters) {
      if (id === left.id || id === right.id) continue;
      linkage[left.id][id] = linkage[id][left.id] =
        (linkage[left.id][id] * left.ids.length + linkage[right.id][id] * right.ids.length) / ids.length;
    }
    clusters[a] = { id: left.id, ids, left, right };
    clusters.splice(b, 1);
  }

  // Optimal leaf ordering. For each pair of endpoints store the cheapest
  // path through their subtree and the edge joining its two children.
  const cost = profiles.map(() => new Float64Array(n).fill(Infinity));
  const bridge = profiles.map(() => new Int32Array(n));
  const via = new Float64Array(n);
  const exit = new Int32Array(n);
  // A full traversal must end in the child opposite its starting leaf.
  function otherEnds(node, start) {
    if (!node.left) return node.ids;
    return node.left.ids.includes(start) ? node.right.ids : node.left.ids;
  }
  function solve(node) {
    if (!node.left) {
      cost[node.id][node.id] = 0;
      return;
    }
    solve(node.left);
    solve(node.right);
    const L = node.left.ids, R = node.right.ids;
    const entries = R.map(id => otherEnds(node.right, id));
    for (const start of L) {
      const ends = otherEnds(node.left, start);
      for (const entry of R) {
        via[entry] = Infinity;
        for (const end of ends) {
          const candidate = cost[start][end] + distance[end][entry];
          if (candidate < via[entry]) {
            via[entry] = candidate;
            exit[entry] = end;
          }
        }
      }
      for (let k = 0; k < R.length; k++) {
        const finish = R[k];
        for (const entry of entries[k]) {
          const candidate = via[entry] + cost[entry][finish];
          if (candidate < cost[start][finish]) {
            cost[start][finish] = cost[finish][start] = candidate;
            bridge[start][finish] = exit[entry];
            bridge[finish][start] = entry;
          }
        }
      }
    }
  }
  const root = clusters[0];
  solve(root);
  let first = root.id, last = root.id, best = Infinity;
  if (root.left) {
    for (const i of root.left.ids) for (const j of root.right.ids) {
      if (cost[i][j] < best) { first = i; last = j; best = cost[i][j]; }
    }
  }
  const order = [];
  function visit(i, j) {
    if (i === j) { order.push(i); return; }
    visit(i, bridge[i][j]);
    visit(bridge[j][i], j);
  }
  visit(first, last);
  if (first > last) order.reverse();
  return order.concat(empty);
}

function plotCountries(svg, points, labels) {
  svg.replaceChildren();
  if (!points.length) return;
  const xs = points.map(p => p.x), ys = points.map(p => p.y);
  const midX = (Math.min(...xs) + Math.max(...xs)) / 2;
  const midY = (Math.min(...ys) + Math.max(...ys)) / 2;
  const scale = 416 / Math.max(Math.max(...xs)-Math.min(...xs), Math.max(...ys)-Math.min(...ys), 1e-8);
  const placed = [];
  function add(parent, tag, attrs) {
    const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
    parent.append(el);
    return el;
  }
  const dots = points.map(({ id, x, y }) => ({
    id, x: 250 + (x-midX)*scale, y: 250 + (y-midY)*scale,
  }));
  for (const { id, x, y } of dots) {
    const group = add(svg, 'g', { 'data-id': id, tabindex: 0, role: 'img', 'aria-label': labels[id].textContent });
    // Keep the flag centered on its coordinate unless it overlaps another flag.
    let tx = x, ty = y;
    for (let k = 1; k < 500; k++) {
      if (tx >= 12 && ty >= 9 && tx <= 488 && ty <= 491 &&
          !placed.some(p => Math.abs(tx-p.x) < 24 && Math.abs(ty-p.y) < 18)) break;
      const radius = 6 * Math.sqrt(k);
      tx = x + radius * Math.cos(k * 2.4);
      ty = y + radius * Math.sin(k * 2.4);
    }
    placed.push({ x: tx, y: ty });
    if (tx !== x) add(group, 'line', { x1:x, y1:y, x2:tx, y2:ty });
    add(group, 'image', {
      href: labels[id].querySelector('img').src,
      x: tx - 10, y: ty - 7.5, width: 20, height: 15,
    });
  }
}


function measureComparison({ names, countryLabels, detail, mark, body }) {
  const panel = document.getElementById('measure-comparison');
  const get = selector => panel.querySelector(selector);
  const left = get('#transposed'), right = get('#measure-scores');
  const normalize = get('.normalize-similarity'), mode = get('.view-switch');
  const plot = get('#measure-plot'), svg = plot.querySelector('svg');
  const axis = get('#measure-axis');
  const labels = names.map(() => get('#measure-labels').appendChild(document.createElement('div')));
  const flags = countryLabels.map(label => label.querySelector('img').cloneNode());
  const headers = countryLabels.map((_, i) => {
    const span = document.createElement('span');
    span.className = 'country-flag';
    span.style.setProperty('--level', i % 3);
    return get('#country-axis').appendChild(span);
  });

  let state, raw, scores, plottedDistances;
  let normalizedScale = false, mds = false;
  let linkedColumns = [];
  const rowGuides = [left, right].map(canvas => {
    const guide = document.createElement('div');
    guide.className = 'linked-measure';
    guide.hidden = true;
    canvas.parentElement.append(guide);
    return guide;
  });

  const selection = get('#brushed-measures');
  const labelArea = get('#measure-labels');
  const leaders = get('#measure-leaders');
  const ruler = document.createElement('canvas').getContext('2d');
  function layoutLabels() {
    const indices = state.cols.flatMap((id, i) =>
      selected.has(id) || linkedColumns.includes(i) ? [i] : []);
    leaders.replaceChildren();
    labelArea.classList.toggle('expanded', indices.length > 0);
    if (!indices.length) return;
    const { width, height } = labelArea.getBoundingClientRect();
    if (!width || !height) return;
    const rowY = i => (i + .5) * height / names.length;
    const pitch = Math.min(18, height / indices.length);
    const font = Math.min(13, pitch * .82);
    const textEnd = width - Math.min(48, width * .26);
    const blockHeight = indices.length * pitch;
    const center = (rowY(indices[0]) + rowY(indices.at(-1))) / 2;
    const start = Math.max(0, Math.min(height - blockHeight, center - blockHeight / 2));
    function add(parent, tag, attrs) {
      const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
      for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
      parent.append(node);
      return node;
    }
    const top = Math.min(start, rowY(indices[0]) - 3);
    const bottom = Math.max(start + blockHeight, rowY(indices.at(-1)) + 3);
    add(leaders, 'rect', { x: 0, y: top, width, height: bottom - top, fill: 'var(--canvas)' });
    indices.forEach((index, rank) => {
      const y = start + (rank + .5) * pitch;
      const target = rowY(index);
      const active = linkedColumns.includes(index);
      const group = add(leaders, 'g', { class: active ? 'linked' : '' });
      add(group, 'path', { d: `M${textEnd+3},${y} H${textEnd+6} L${width-5},${target} H${width}` });
      const name = names[state.cols[index]];
      ruler.font = `${active ? 'bold ' : ''}${font}px Arial`;
      const size = font * Math.min(1, (textEnd - 2) / ruler.measureText(name).width);
      add(group, 'text', { x: textEnd, y, 'font-size': size, 'font-family': 'Arial' }).textContent = name;
    });
  }
  new ResizeObserver(() => { if (state) layoutLabels(); }).observe(labelArea);
  const bands = [left, right].map(canvas => {
    const band = document.createElement('div');
    band.className = 'brush-band';
    band.hidden = true;
    canvas.parentElement.append(band);
    return band;
  });
  const selected = new Set();
  function markPoints() {
    svg.querySelectorAll('circle').forEach(dot =>
      dot.classList.toggle('brushed', selected.has(+dot.dataset.id)));
  }
  function brush(start, end) {
    selected.clear();
    const first = Math.min(start, end), last = Math.max(start, end);
    if (start != null) {
      for (let i = first; i <= last; i++) selected.add(state.cols[i]);
    }
    for (const band of bands) {
      band.hidden = !selected.size;
      if (!band.hidden) {
        band.style.top = (100 * first / names.length) + '%';
        band.style.height = (100 * selected.size / names.length) + '%';
      }
    }
    markPoints();
    selection.hidden = !selected.size;
    selection.querySelector('strong').textContent = selected.size + (selected.size === 1 ? ' measure' : ' measures');
    layoutLabels();
  }
  let drag = null;
  function resetDrag() {
    if (!drag) return;
    const { canvas, pointer } = drag;
    drag = null;
    if (canvas.hasPointerCapture(pointer)) canvas.releasePointerCapture(pointer);
    brush();
    clear();
  }
  window.addEventListener('blur', resetDrag);
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') resetDrag();
  });

  // Render one pixel per observation. CSS scales both grids to the same row height.
  function paint(canvas, count, value) {
    canvas.width = count;
    canvas.height = names.length;
    const ctx = canvas.getContext('2d');
    state.cols.forEach((id, r) => {
      for (let c = 0; c < count; c++) {
        const score = value(id, c);
        if (score == null) continue;
        ctx.fillStyle = state.colors[Math.round(score * 255)];
        ctx.fillRect(c, r, 1, 1);
      }
    });
  }

  function drawPlot() {
    const { distances } = state;
    if (plottedDistances === distances) return;
    const points = state.points;
    plottedDistances = distances;
    svg.replaceChildren();
    plot.querySelector('p').textContent = points.length
      ? `${points.length} measures · Nearby points have similar regional profiles. Hover or focus a point to identify it.`
      : 'No measures share regional observations for this selection.';
    if (!points.length) return;
    const xs = points.map(p => p.x), ys = points.map(p => p.y);
    const midX = (Math.min(...xs) + Math.max(...xs)) / 2;
    const midY = (Math.min(...ys) + Math.max(...ys)) / 2;
    const scale = Math.min(560 / (Math.max(...xs) - Math.min(...xs) || 1e-8),
                           460 / (Math.max(...ys) - Math.min(...ys) || 1e-8));
    for (const { id, x, y } of points) {
      const dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      dot.dataset.id = id;
      dot.setAttribute('cx', 300 + (x-midX)*scale);
      dot.setAttribute('cy', 250 + (y-midY)*scale);
      dot.setAttribute('r', 4.5);
      dot.setAttribute('tabindex', 0);
      dot.setAttribute('aria-label', names[id]);
      svg.append(dot);
    }
    markPoints();
  }

  function drawRight() {
    if (mds) return drawPlot();
    scores = normalizedScale ? normalizeSimilarities(raw) : raw;
    paint(right, names.length, (id, c) => scores[id][state.cols[c]]);
  }

  function update(next) {
    // The ordering basis stays fixed while the timeline changes.
    if (state?.distances !== next.distances) {
      get('.measure-basis').textContent = next.basis;
      raw = next.distances.map(row => Array.from(row, d => d > 1 ? null : 1 - d));
    }
    if (drag && state.cols.some((id, i) => id !== next.cols[i])) resetDrag();
    state = next;
    const { rows, cols, matrix } = state;
    rows.forEach((id, i) => {
      if (headers[i].firstChild !== flags[id]) headers[i].replaceChildren(flags[id]);
      headers[i].title = countryLabels[id].textContent;
    });
    axis.replaceChildren();
    cols.forEach((id, i) => {
      labels[i].textContent = labels[i].title = names[id];
      if (i % 10 === 0) {
        const tick = document.createElement('span');
        tick.style.left = (100 * i / cols.length) + '%';
        tick.textContent = id + 1;
        axis.append(tick);
      }
    });
    paint(left, rows.length, (id, c) => matrix[rows[c]][id]);
    drawRight();
  }

  function link(ids, country) {
    if (!state) return;
    const { cols, rows } = state;
    headers.forEach((el, i) => el.classList.toggle('linked', rows[i] === country));
    svg.querySelectorAll('circle').forEach(el => el.classList.toggle('linked', ids.includes(+el.dataset.id)));
    // Highlight the corresponding measure columns in the original heatmap.
    for (const index of linkedColumns) {
      for (const row of body.rows) row.cells[index+1].classList.remove('linked-column');
    }
    linkedColumns = ids.map(id => cols.indexOf(id)).filter(i => i >= 0);
    layoutLabels();
    for (const guide of rowGuides) {
      guide.hidden = !linkedColumns.length;
      if (linkedColumns.length) guide.style.top = (100 * linkedColumns[0] / cols.length) + '%';
    }
    for (const index of linkedColumns) {
      for (const row of body.rows) row.cells[index+1].classList.add('linked-column');
    }
  }

  function clear() {
    panel.querySelectorAll('.crosshair').forEach(el => { el.hidden = true; });
    detail.hidden = true;
    mark([]);
    link([]);
  }
  function show(text, x, y) {
    detail.textContent = text;
    detail.hidden = false;
    detail.style.left = Math.max(4, Math.min(x+12, innerWidth-detail.offsetWidth-8)) + 'px';
    detail.style.top = (y+detail.offsetHeight+20 < innerHeight ? y+12 : y-detail.offsetHeight-8) + 'px';
  }
  function inspect(canvas, r, c) {
    const { rows, cols, matrix, year } = state;
    const pair = canvas === right;
    const id = cols[r], other = pair ? cols[c] : rows[c];
    const value = pair ? scores[id][other] : matrix[other][id];
    const rect = canvas.getBoundingClientRect();
    const box = canvas.nextElementSibling;
    box.hidden = false;
    box.style.setProperty('--x', (100*c/canvas.width)+'%');
    box.style.setProperty('--w', (100/canvas.width)+'%');
    const country = pair ? undefined : other;
    mark(pair ? [] : [country]);
    link(pair ? [id, other] : [id], country);
    let text = pair ? `${names[id]} × ${names[other]}` : `${names[id]} · ${countryLabels[other].textContent}`;
    text += '\n' + (pair ? state.basis : year) + ' · ';
    if (value == null) text += pair ? 'No shared data' : 'No data';
    else if (pair) {
      text += 'Similarity ' + raw[id][other].toFixed(3);
      if (normalizedScale) text += '\nNormalized ' + value.toFixed(3);
    } else text += 'Normalized ' + value.toFixed(3);
    show(text, rect.left + (c+.5)*rect.width/canvas.width, rect.top + (r+.5)*rect.height/canvas.height);
  }
  for (const canvas of [left, right]) {
    let r = 0, c = 0;
    function position(event) {
      const rect = canvas.getBoundingClientRect();
      return [
        Math.max(0, Math.min(canvas.height-1, Math.floor((event.clientY-rect.top)*canvas.height/rect.height))),
        Math.max(0, Math.min(canvas.width-1, Math.floor((event.clientX-rect.left)*canvas.width/rect.width))),
      ];
    }
    canvas.addEventListener('pointerdown', e => {
      if (drag || !e.isPrimary || e.button !== 0) return;
      e.preventDefault();
      canvas.setPointerCapture(e.pointerId);
      [r, c] = position(e);
      drag = { canvas, start: r, pointer: e.pointerId };
      clear();
      brush(r, r);
    });
    canvas.addEventListener('pointermove', e => {
      const [row, col] = position(e);
      if (drag && (drag.canvas !== canvas || e.pointerId !== drag.pointer)) return;
      // Recover if the release happened outside the browser.
      if (drag && !(e.buttons & 1)) resetDrag();
      if (drag) {
        if (row !== r) {
          r = row;
          brush(drag.start, r);
        }
        return;
      }
      if (row === r && col === c && !detail.hidden) return;
      r = row;
      c = col;
      inspect(canvas, r, c);
    });
    for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      canvas.addEventListener(event, e => {
        if (drag?.canvas === canvas && drag.pointer === e.pointerId) resetDrag();
      });
    }
    canvas.addEventListener('focus', () => inspect(canvas, r, c));
    canvas.addEventListener('keydown', e => {
      const step = { ArrowRight:[0,1], ArrowLeft:[0,-1], ArrowDown:[1,0], ArrowUp:[-1,0] }[e.key];
      if (!step) return;
      e.preventDefault();
      r = Math.max(0, Math.min(canvas.height-1, r+step[0]));
      c = Math.max(0, Math.min(canvas.width-1, c+step[1]));
      labels[r].scrollIntoView({ block:'nearest', inline:'nearest' });
      inspect(canvas, r, c);
    });
    canvas.addEventListener('blur', clear);
    canvas.addEventListener('pointerleave', clear);
  }
  function identify(e) {
    const el = e.target;
    if (!el.matches('circle')) return;
    const id = +el.dataset.id;
    link([id]);
    const rect = el.getBoundingClientRect();
    show(names[id], rect.right, rect.top);
  }
  svg.addEventListener('pointerover', identify);
  svg.addEventListener('focusin', identify);
  svg.addEventListener('pointerout', clear);
  svg.addEventListener('focusout', clear);
  normalize.addEventListener('click', () => {
    normalizedScale = !normalizedScale;
    normalize.setAttribute('aria-pressed', String(normalizedScale));
    drawRight();
  });
  mode.addEventListener('click', () => {
    clear();
    mds = !mds;
    mode.setAttribute('aria-pressed', String(mds));
    normalize.hidden = get('#measure-map').hidden = mds;
    plot.hidden = !mds;
    axis.style.visibility = mds ? 'hidden' : '';
    drawRight();
  });
  return { update, link };
}


function prepareHeatmap({ countries, columns }) {
  const coverage = new Map();
  for (const column of columns) {
    let low = Infinity;
    let high = -Infinity;
    for (const [year, row] of Object.entries(column.values)) {
      const values = Object.values(row);
      coverage.set(+year, (coverage.get(+year) || 0) + values.length);
      for (const value of values) {
        low = Math.min(low, value);
        high = Math.max(high, value);
      }
    }
    column.low = low;
    column.high = high;
  }
  const years = [...coverage.keys()].sort((a, b) => a - b);
  const initial = years.reduce((a, b) => coverage.get(b) >= coverage.get(a) ? b : a);
  return { countries, columns, years, initial };
}

function normalized(column, year, code) {
  const value = column.values[year]?.[code];
  if (value == null) return null;
  return column.low === column.high ? .5 : (value - column.low) / (column.high - column.low);
}

function normalizeSimilarities(scores) {
  // Nonempty profiles have self-similarity 1, so the upper endpoint is fixed.
  let low = 1;
  for (const row of scores) {
    for (const score of row) if (score !== null && score < low) low = score;
  }
  if (low === 1) return scores;
  return scores.map(row => row.map(score => score === null ? null : (score - low) / (1 - low)));
}

function renderHeatmap(data) {
  const { countries, columns, years, initial } = prepareHeatmap(data);
  const main = document.querySelector('main');
  main.style.setProperty('--country-count', countries.length);
  main.style.setProperty('--measure-count', columns.length);
  main.querySelector('col.measure-columns').span = columns.length;
  const body = main.querySelector('tbody');
  const header = main.querySelector('thead tr');
  const slider = document.getElementById('year');
  const matrixView = main.querySelector('.matrix');
  const highlight = document.getElementById('column-highlight');
  const detail = document.getElementById('detail');
  const hoverMeasure = document.getElementById('hover-measure');
  const names = columns.map((col, i) => `${i + 1}. ${formatMeasureName(col.name)}`);
  let year = initial;
  let active;
  const scheme = document.getElementById('scheme');
  const legend = main.querySelector('.scale');
  const regions = new Intl.DisplayNames(['en'], { type: 'region' });
  const countryLabels = countries.map(code => {
    const iso = ({ EL: 'GR', UK: 'GB' })[code] || code;
    const name = ({ BA: 'Bosnia & Herzeg.', XK: 'Kosovo', TR: 'Turkey' })[code] || regions.of(iso);
    const flag = new Image();
    flag.alt = '';
    flag.src = `../../data/flags/${iso.toLowerCase()}.svg`;
    const label = document.createElement('span');
    label.append(name, flag);
    return label;
  });
  const rowControl = document.getElementById('rows');
  const columnControl = document.getElementById('columns');
  rowControl.disabled = columnControl.disabled = false;
  const rowIds = countries.map((_, i) => i);
  const columnIds = columns.map((_, i) => i);
  let rows = rowIds, cols = columnIds;
  const orderYear = document.getElementById('order-year');
  const orderAll = document.getElementById('order-all');
  const orderSource = document.getElementById('order-source');
  let basis = initial;
  let order;
  let allYearsOrder;
  const annual = new Map();
  function views(y) {
    if (!annual.has(y)) annual.set(y, {
      country: comparisonData(y,'countries',countries),
      measures: comparisonData(y,'measures',columns.map(c => c.name)),
    });
    return annual.get(y);
  }
  function computeOrder(selectedYears) {
    function ordered(key) {
      const matrix = pooled(selectedYears.map(y => views(y)[key]));
      return similarityOrder(matrix.map((r,i) => [r[i] === 2 ? null : 1]),matrix);
    }
    return {rows:ordered('country'),cols:ordered('measures')};
  }
  function applyOrder() {
    rows = rowControl.value === 'similar' ? order.rows : rowIds;
    cols = columnControl.value === 'similar' ? order.cols : columnIds;
    const enabled = rows !== rowIds || cols !== columnIds;
    orderSource.textContent = enabled ? `Similarity based on ${basis ?? 'all years'}` : 'Similarity off';
    orderYear.disabled = orderAll.disabled = !enabled;
  }
  function reorder(selectedYear) {
    basis = selectedYear;
    order = basis === null ? (allYearsOrder ??= computeOrder(years)) : computeOrder([basis]);
    applyOrder();
    draw();
  }
  orderYear.addEventListener('click', () => reorder(year));
  orderAll.addEventListener('click', () => reorder(null));
  document.getElementById('first').textContent = years[0];
  document.getElementById('last').textContent = years.at(-1);
  slider.min = 0;
  slider.max = years.length - 1;
  slider.value = years.indexOf(initial);
  slider.disabled = false;
  names.forEach((name, i) => {
    const th = document.createElement('th');
    th.scope = 'col';
    th.setAttribute('aria-label', name);
    if (i % 10 === 0) th.textContent = i + 1;
    header.append(th);
  });
  const plots = main.querySelectorAll('.country-mds');

  let plottedYear;
  const cells = countries.map(code => {
    const row = body.insertRow();
    const label = document.createElement('th');
    label.scope = 'row';
    label.title = code;
    row.append(label);
    const measures = columns.map(() => {
      const cell = row.insertCell();
      cell.className = 'measure-cell';
      return cell;
    });
    return measures;
  });
  let similarities, rawSimilarities;
  let normalize = false;
  const panels = Array.from(main.querySelectorAll('.pair-panel'), panel => {
    panel.append(document.getElementById('pair-template').content.cloneNode(true));
    panel.querySelector('col.similarity-columns').span = countries.length;
    const pairs = panel.querySelector('[data-pairs]');
    const pairBody = pairs.querySelector('tbody');
    const pairHeader = pairs.querySelector('thead tr');
    const button = panel.querySelector('.normalize-similarity');
    button.disabled = false;
    button.addEventListener('click', () => {
      normalize = !normalize;
      for (const view of panels) view.button.setAttribute('aria-pressed', String(normalize));
      draw();
    });
    const matrixLabels = countryLabels.map(label => label.cloneNode(true));
    const flags = countryLabels.map(label => label.querySelector('img').cloneNode());
    const countryHeaders = countries.map((_, i) => {
      const th = document.createElement('th');
      th.scope = 'col';
      th.className = 'country-flag';
      // Stagger the flags so their centers align with the narrow columns.
      th.style.setProperty('--level', i % 3);
      pairHeader.append(th);
      return th;
    });
    const pairCells = countries.map(() => {
      const row = pairBody.insertRow();
      const label = document.createElement('th');
      label.scope = 'row';
      row.append(label);
      return countries.map(() => row.insertCell());
    });
    return { pairs, pairBody, countryHeaders, pairCells, flags, matrixLabels, button };
  });

  const comparison = measureComparison({ names, countryLabels, detail, mark, body });
  const upper = document.getElementById('upper-comparison');
  const toggle = document.getElementById('toggle-mds');
  upper.querySelector('.similarity-tools').append(toggle);
  upper.append(upper.querySelector('.upper-plot'), upper.querySelector('.mds-note'));
  toggle.disabled = false;
  toggle.addEventListener('click', () => {
    const showMDS = toggle.getAttribute('aria-pressed') !== 'true';
    hide();
    toggle.setAttribute('aria-pressed', String(showMDS));
    for (const el of upper.querySelectorAll('[data-pairs], .matrix-note, .normalize-similarity')) {
      el.hidden = showMDS;
    }
    upper.querySelector('.upper-plot').hidden = !showMDS;
    upper.querySelector('.mds-note').hidden = !showMDS;
  });

  function mark(ids) {
    const selected = new Set(ids);
    rows.forEach((id, r) => {
      const on = selected.has(id);
      body.rows[r].classList.toggle('linked', on);
      for (const { pairBody, countryHeaders, pairCells } of panels) {
        pairBody.rows[r].classList.toggle('linked', on);
        countryHeaders[r].classList.toggle('linked', on);
        for (const row of pairCells) row[r].classList.toggle('linked-column', on);
      }
    });
    main.querySelectorAll('.country-mds g').forEach(g => g.classList.toggle('linked', selected.has(+g.dataset.id)));
  }

  function inspect(cell) {
    active = cell;
    const similarity = !!cell.closest('[data-pairs]');
    const position = cell.cellIndex - 1;
    const i = similarity ? rows[position] : cols[position];
    const id = cell.parentElement.parentElement.tagName === 'TBODY'
      ? rows[cell.parentElement.sectionRowIndex] : undefined;
    mark([id, similarity ? i : undefined]);
    comparison.link(similarity ? [] : [i], id);
    highlight.hidden = similarity || position < 0;
    detail.hidden = true;
    hoverMeasure.textContent = '';
    if (position < 0) return;
    const rect = cell.getBoundingClientRect();
    const viewport = matrixView.getBoundingClientRect();
    const bounds = cell.closest('table').tBodies[0].getBoundingClientRect();
    if (!similarity) {
      const left = rect.left - viewport.left;
      highlight.style.left = (left + matrixView.scrollLeft) + 'px';
      highlight.style.top = (bounds.top - viewport.top) + 'px';
      highlight.style.width = rect.width + 'px';
      highlight.style.height = bounds.height + 'px';
      hoverMeasure.textContent = names[i];
      const width = hoverMeasure.offsetWidth;
      hoverMeasure.style.left = Math.max(0, Math.min(left, viewport.width - width)) + 'px';
    }
    if (cell.tagName === 'TH') return;
    const code = countries[id];
    if (similarity) {
      const score = similarities[id][i];
      detail.textContent = `${countryLabels[id].textContent} × ${countryLabels[i].textContent}\n${year} · ` +
        (score === null ? 'No shared data' : `Similarity ${rawSimilarities[id][i].toFixed(3)}`);
      if (normalize && score !== null) detail.textContent += `\nNormalized ${score.toFixed(3)}`;
    } else {
      const column = columns[i];
      const score = normalized(column, year, code);
      const field = column.field ? ` · ${column.field}` : '';
      detail.textContent = `${names[i]}${field}\n${countryLabels[id].textContent} (${code}) · ${year} · ` +
        (score === null ? 'No data' : `${column.values[year][code]}\nNormalized ${score.toFixed(3)}`);
    }
    detail.hidden = false;
    detail.style.left = Math.max(4, Math.min(rect.right + 8, innerWidth - detail.offsetWidth - 8)) + 'px';
    detail.style.top = (rect.bottom + detail.offsetHeight + 12 < Math.min(innerHeight, bounds.bottom)
      ? rect.bottom + 6 : rect.top - detail.offsetHeight - 6) + 'px';
  }
  function hide() {
    active = null;
    mark([]);
    comparison.link([]);
    highlight.hidden = true;
    hoverMeasure.textContent = '';
    hoverMeasure.style.left = '';
    detail.hidden = true;
  }
  function paletteColors() {
    const interpolate = window.d3?.['interpolate' + scheme.value];
    if (interpolate) {
      const reverse = scheme.value === 'Greys' && document.documentElement.dataset.theme !== 'bright';
      return Array.from({ length: 256 }, (_, i) => interpolate((reverse ? 255 - i : i) / 255));
    }
    // Keep the original local palette available if D3 cannot load.
    const ramp = getComputedStyle(main).getPropertyValue('--ramp').split(',');
    // Sample the legend once so the cells and legend share the same colors.
    const ctx = document.createElement('canvas').getContext('2d');
    const gradient = ctx.createLinearGradient(.5, 0, 255.5, 0);
    ramp.forEach((color, i) => gradient.addColorStop(i / (ramp.length - 1), color.trim()));
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 256, 1);
    const pixels = ctx.getImageData(0, 0, 256, 1).data;
    return Array.from({ length: 256 }, (_, i) =>
      `rgb(${pixels[i*4]},${pixels[i*4+1]},${pixels[i*4+2]})`);
  }
  let colors;
  function refreshPalette() {
    colors = paletteColors();
    legend.style.background = 'linear-gradient(to right,' + colors.join(',') + ')';
    draw();
  }
  function draw() {
    year = years[slider.value];
    document.getElementById('current').textContent = year;
    slider.setAttribute('aria-valuetext', year);
    const matrix = countries.map(code => columns.map(col => normalized(col, year, code)));
    // The ordering may be frozen on another year, but scores always follow the slider.
    const {country,measures} = views(year);
    const {distances,points} = country;
    if (plottedYear !== year) {
      updateRegionYear(year);
      for (const svg of plots) plotCountries(svg, points, countryLabels);
      main.querySelectorAll('.plot-year').forEach(el => { el.textContent = year; });
      const note = points.length
        ? `${points.length} countries share data with at least one other country. Nearby flags indicate similar values across shared measures. The plot approximates the original distances in two dimensions.`
        : 'No countries share enough data for a comparison this year.';
      main.querySelectorAll('.mds-note').forEach(el => { el.textContent = note; });
      plottedYear = year;
    }
    rawSimilarities = distances.map(row =>
      Array.from(row, distance => distance > 1 ? null : 1 - distance));
    similarities = normalize ? normalizeSimilarities(rawSimilarities) : rawSimilarities;
    rows.forEach((id, r) => {
      const name = countryLabels[id].textContent;
      for (const { countryHeaders, flags, pairBody, matrixLabels } of panels) {
        countryHeaders[r].setAttribute('aria-label', name);
        countryHeaders[r].title = name;
        if (countryHeaders[r].firstChild !== flags[id]) countryHeaders[r].replaceChildren(flags[id]);
        const matrixLabel = pairBody.rows[r].cells[0];
        if (matrixLabel.firstChild !== matrixLabels[id]) matrixLabel.replaceChildren(matrixLabels[id]);
      }
      const th = body.rows[r].cells[0];
      if (th.firstChild !== countryLabels[id]) th.replaceChildren(countryLabels[id]);
      th.title = countries[id];
    });
    cols.forEach((id, i) => {
      const th = header.cells[i + 1];
      th.setAttribute('aria-label', names[id]);
      th.title = names[id];
      th.textContent = i % 10 === 0 ? id + 1 : '';
    });
    let count = 0;
    function paint(cell, score) {
      cell.style.backgroundColor = score === null ? '' : colors[Math.round(score * 255)];
      cell.setAttribute('aria-label', score === null ? 'No data' : score.toFixed(3));
    }
    cells.forEach((row, r) => row.forEach((cell, i) => {
      const score = matrix[rows[r]][cols[i]];
      if (score !== null) count++;
      paint(cell, score);
    }));
    for (const { pairCells } of panels) {
      pairCells.forEach((row, r) => row.forEach((cell, i) => {
        paint(cell, similarities[rows[r]][rows[i]]);
      }));
    }
    comparison.update({
      matrix, rows, cols, colors, year,
      distances: measures.distances, points: measures.points, basis: year,
    });
    document.getElementById('counts').textContent =
      `${countries.length} countries · ${columns.length} measures · ${count.toLocaleString()} values`;
    if (active) inspect(active);
  }
  slider.addEventListener('input', draw);
  scheme.disabled = !window.d3;
  let mono = document.documentElement.dataset.palette === 'mono';
  let lastColor = 'Magma';
  if (!window.d3) scheme.replaceChildren(new Option('Atlas'));
  else if (mono) scheme.value = 'Greys';
  scheme.addEventListener('change', () => {
    if (scheme.value !== 'Greys') lastColor = scheme.value;
    refreshPalette();
  });
  window.addEventListener('themechange', () => {
    const nextMono = document.documentElement.dataset.palette === 'mono';
    if (window.d3 && mono !== nextMono) scheme.value = nextMono ? 'Greys' : lastColor;
    mono = nextMono;
    refreshPalette();
  });
  for (const control of [rowControl, columnControl]) {
    control.addEventListener('change', () => {
      applyOrder();
      draw();
    });
  }
  function bindTable(view, grid) {
    const table = view.querySelector('table');
    let focusCell = grid[0][0];
    focusCell.tabIndex = 0;
    table.addEventListener('pointerover', event => {
      const cell = event.target.closest('td, th');
      if (cell) inspect(cell);
    });
    table.addEventListener('pointerleave', hide);
    table.addEventListener('focusin', event => {
      focusCell.tabIndex = -1;
      focusCell = event.target;
      focusCell.tabIndex = 0;
      inspect(focusCell);
    });
    table.addEventListener('focusout', hide);
    view.addEventListener('scroll', () => {
      if (active && document.activeElement === active) inspect(active);
      else hide();
    });
    table.addEventListener('keydown', event => {
      const step = { ArrowRight: [0,1], ArrowLeft: [0,-1], ArrowDown: [1,0], ArrowUp: [-1,0] }[event.key];
      if (!step) return;
      event.preventDefault();
      grid[focusCell.parentElement.sectionRowIndex + step[0]]?.[focusCell.cellIndex - 1 + step[1]]?.focus();
    });
  }
  bindTable(matrixView, cells);
  for (const { pairs, pairCells } of panels) bindTable(pairs, pairCells);
  function inspectPoint(event) {
    const group = event.target.closest('g');
    if (!group) return;
    const id = +group.dataset.id;
    mark([id]);
    comparison.link([], id);
    const rect = group.querySelector('image').getBoundingClientRect();
    detail.textContent = countryLabels[id].textContent;
    detail.hidden = false;
    detail.style.left = Math.min(rect.right + 8, innerWidth - detail.offsetWidth - 8) + 'px';
    detail.style.top = rect.top - detail.offsetHeight - 6 + 'px';
  }
  for (const svg of plots) {
    svg.addEventListener('pointerover', inspectPoint);
    svg.addEventListener('focusin', inspectPoint);
    svg.addEventListener('pointerout', hide);
    svg.addEventListener('focusout', hide);
  }
  function reposition() {
    if (active) inspect(active);
    else detail.hidden = true;
  }
  window.addEventListener('resize', reposition);
  window.addEventListener('scroll', reposition);
  order = computeOrder([initial]);
  applyOrder();
  refreshPalette();
}


const get = id => document.getElementById('mds-' + id);
const plot = get('plot');
const tip = get('tip');
const level = get('level');
const label = p => p.name === p.id ? p.id : p.id + ' · ' + p.name;
const percent = value => (value * 100).toFixed(1) + '%';
let atlas;
let data;
let dots;
let positions;
let zoom = 1;
let panX = 0;
let panY = 0;
const pointers = new Map();
let dragged = false;
let frame;
const radiansPerMs = 0.5 * Math.PI / 180 / 1000;
let angle = 0;
let centerX, centerY;
let rotating = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
let lastTime = null;
let visible = false;

// Keep the two heatmaps responsive while the regional plot is off screen.
new IntersectionObserver(([entry]) => {
  visible = entry.isIntersecting;
  updateRotation();
}).observe(plot);

function animate(time) {
  frame = null;
  if (visible && rotating && lastTime !== null) {
    angle = (angle + (time - lastTime) * radiansPerMs) % (2 * Math.PI);
  }
  lastTime = time;
  positionPoints();
  if (visible && rotating) frame = requestAnimationFrame(animate);
}

function updateRotation() {
  lastTime = null;
  get('rotation').textContent = rotating ? 'Stop animation' : 'Start animation';
  if (visible && rotating && positions && frame == null) frame = requestAnimationFrame(animate);
}
get('rotation').onclick = () => {
  rotating = !rotating;
  updateRotation();
};
document.addEventListener('visibilitychange', () => { lastTime = null; });
updateRotation();

function positionPoints() {
  if (!positions) return;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  positions.forEach(({ x, y, text }, i) => {
    const dx = x - centerX;
    const dy = y - centerY;
    const cx = (centerX + dx * cos - dy * sin) * zoom + panX;
    const cy = (centerY + dx * sin + dy * cos) * zoom + panY;
    dots[i].setAttribute('cx', cx);
    dots[i].setAttribute('cy', cy);
    if (text) {
      text.setAttribute('x', cx + 6);
      text.setAttribute('y', cy - 6);
    }
  });
}

function changeView(factor, x, y, dx = 0, dy = 0) {
  const scale = Math.max(.5, Math.min(20, zoom * factor));
  panX = x + dx - (x - panX) * scale / zoom;
  panY = y + dy - (y - panY) * scale / zoom;
  zoom = scale;
  tip.hidden = true;
  get('zoom-value').textContent = Math.round(zoom * 100) + '%';
  if (frame == null) frame = requestAnimationFrame(animate);
}

function resetView() {
  angle = 0;
  zoom = 1;
  get('zoom-value').textContent = '100%';
  panX = panY = 0;
  tip.hidden = true;
  positionPoints();
}

get('reset').onclick = resetView;
for (const [id, factor] of [['zoom-in', 1.4], ['zoom-out', 1 / 1.4]]) {
  get(id).onclick = () => changeView(factor, plot.clientWidth / 2, plot.clientHeight / 2);
}
plot.addEventListener('wheel', event => {
  event.preventDefault();
  const rect = plot.getBoundingClientRect();
  const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? rect.height : 1);
  changeView(Math.exp(-delta * .002), event.clientX - rect.left, event.clientY - rect.top);
}, { passive: false });

function gesture() {
  const [a, b = a] = pointers.values();
  const rect = plot.getBoundingClientRect();
  return {
    x: (a.clientX + b.clientX) / 2 - rect.left,
    y: (a.clientY + b.clientY) / 2 - rect.top,
    span: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
  };
}

plot.addEventListener('pointerdown', event => {
  if (event.button !== 0 || pointers.size >= 2) return;
  dragged = pointers.size > 0;
  pointers.set(event.pointerId, event);
  event.target.setPointerCapture(event.pointerId);
});
plot.addEventListener('pointermove', event => {
  const start = pointers.get(event.pointerId);
  if (!start || (!dragged && Math.hypot(event.clientX - start.clientX, event.clientY - start.clientY) < 4)) return;
  dragged = true;
  plot.classList.add('dragging');
  const before = gesture();
  pointers.set(event.pointerId, event);
  const after = gesture();
  changeView(before.span ? after.span / before.span : 1, before.x, before.y, after.x - before.x, after.y - before.y);
});
for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
  plot.addEventListener(type, event => {
    pointers.delete(event.pointerId);
    if (!pointers.size) plot.classList.remove('dragging');
  });
}
const countryNames = new Intl.DisplayNames(['en'], { type: 'region' });
const countryName = code => countryNames.of(code === 'UK' ? 'GB' : code);
const countryColors = new Map();
const countryOf = point => {
  const code = point.id.slice(0, 2);
  return code === 'EL' ? 'GR' : code;
};
let pinnedCountry = null;

function highlightCountry(code) {
  for (const mark of plot.querySelectorAll('[data-country]')) {
    mark.classList.toggle('dim', Boolean(code) && mark.dataset.country !== code);
  }
  for (const button of get('legend').children) {
    button.classList.toggle('active', button.dataset.country === code);
    button.setAttribute('aria-pressed', button.dataset.country === pinnedCountry);
  }
}

function drawLegend() {
  const codes = [...new Set(data.points.map(countryOf))].sort();
  get('legend').replaceChildren(...codes.map(code => {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.country = code;
    const flag = new Image();
    flag.alt = '';
    flag.src = `../../data/flags/${code === 'UK' ? 'gb' : code.toLowerCase()}.svg`;
    button.append(flag, countryName(code));
    button.addEventListener('pointerenter', () => highlightCountry(code));
    button.addEventListener('pointerleave', () => highlightCountry(pinnedCountry));
    button.addEventListener('click', () => {
      pinnedCountry = pinnedCountry === code ? null : code;
      highlightCountry(pinnedCountry);
    });
    return button;
  }));
}

function svg(tag, attributes) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  plot.append(node);
  return node;
}

function draw() {
  if (!data || !plot.clientWidth) return;
  const points = data.points;
  const width = plot.clientWidth;
  const height = Math.min(640, Math.max(360, width * .54));
  plot.replaceChildren();
  tip.hidden = true;
  plot.setAttribute('height', height);
  const xs = points.map(p => p.x);
  const ys = points.map(p => p.y);
  const midX = (Math.max(...xs) + Math.min(...xs)) / 2;
  const midY = (Math.max(...ys) + Math.min(...ys)) / 2;
  centerX = width / 2;
  centerY = height / 2;
  // Fit the entire sweep so points stay visible at every angle at 100%.
  const radius = Math.max(...points.map(p => Math.hypot(p.x - midX, p.y - midY)));
  const scale = Math.max(1, Math.min(width, height) / 2 - 36) / (radius || 1);
  const x = value => width / 2 + (value - midX) * scale;
  const y = value => height / 2 - (value - midY) * scale;
  positions = [];
  dots = points.map(point => {
    const cx = x(point.x);
    const cy = y(point.y);
    const code = countryOf(point);
    const country = countryName(code);
    const place = point.name.trim() === country ? label(point) : label(point) + ' · ' + country;
    const dot = svg('circle', {
      cx, cy, r: level.value === 'regions' ? 4.5 : 6,
      fill: countryColors.get(code), 'data-country': code,
      role: 'img', tabindex: 0, 'aria-label': place,
    });
    const text = get('labels').checked ? svg('text', { 'data-country': code }) : null;
    if (text) text.textContent = point.id;
    positions.push({ x: cx, y: cy, text });
    function show() {
      tip.textContent = place + ' · ' + point.coverage + '/' + atlas.measures.length + ' measures';
      tip.hidden = false;
      const frame = tip.parentElement.getBoundingClientRect();
      const bounds = dot.getBoundingClientRect();
      tip.style.left = Math.max(0, Math.min(bounds.left - frame.left, frame.width - tip.offsetWidth)) + 'px';
      tip.style.top = bounds.top - frame.top - tip.offsetHeight - 6 + 'px';
    }
    dot.addEventListener('pointerenter', show);
    dot.addEventListener('focus', show);
    dot.addEventListener('pointerleave', () => { tip.hidden = true; });
    dot.addEventListener('blur', () => { tip.hidden = true; });
    return dot;
  });
  positionPoints();
  updateRotation();
  highlightCountry(pinnedCountry);
}

function showLevel() {
  zoom = 1;
  get('zoom-value').textContent = '100%';
  panX = panY = 0;
  data = atlas[level.value];
  pinnedCountry = null;
  drawLegend();
  get('metadata').textContent = `${data.points.length} ${level.value} · ${atlas.measures.length} measures · ${atlas.year}`;
  get('fit').textContent = percent(data.fit) + ' of positive eigenvalue sum shown';
  draw();
}

function updateRegionYear(year) {
  const initial = !atlas;
  const {metadata,years} = analysis;
  atlas = {year,measures:metadata.groups[scope]};
  for (const key of ['countries','regions']) {
    const source = years[year][key+'_'+scope];
    const points = source.ids.flatMap((id,i) => {
      const xy = source.coordinates[i];
      return xy ? [{id, name:metadata.names[id] || id, x:xy[0], y:xy[1],
        coverage:source.observations[i][i]}] : [];
    });
    atlas[key] = {points,fit:source.fit};
  }
  if (!initial) return showLevel();
  level.value = new URLSearchParams(location.search).get('level') === 'countries' ? 'countries' : 'regions';
  // Assign colors once across both views, independent of which countries are visible.
  const codes = new Set(years[year].countries_all.ids);
  [...codes].sort().forEach((code, index) => {
    const hue = Math.round(index * 137.508) % 360;
    const lightness = [57, 73, 46, 65][index % 4];
    countryColors.set(code, `hsl(${hue} 74% ${lightness}%)`);
  });
  get('status').hidden = true;
  get('view').hidden = false;
  level.onchange = () => {
    const url = new URL(location.href);
    url.searchParams.set('level', level.value);
    history.replaceState(null, '', url);
    showLevel();
  };
  get('labels').onchange = draw;
  window.addEventListener('resize', draw);
  showLevel();
  if (location.hash === '#region-heading') document.getElementById('region-heading').scrollIntoView();
}

try {
  analysis = await d3.json('../../data/analysis/distances_and_mds.json');
  renderHeatmap(heatmapData());
} catch(error) {
  console.error(error);
  get('status').hidden = false;
  get('status').textContent = document.getElementById('counts').textContent = error.message;
}
