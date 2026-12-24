'use strict';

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
  const layouts = new WeakMap();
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
    if (!layouts.has(distances)) layouts.set(distances, metricMDS(distances));
    const points = layouts.get(distances);
    plottedDistances = distances;
    svg.replaceChildren();
    plot.querySelector('p').textContent = points.length
      ? `${points.length} measures · Nearby points have similar country profiles. Hover or focus a point to identify it.`
      : 'No measures share country observations for this selection.';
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
