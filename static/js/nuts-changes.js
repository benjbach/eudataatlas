const grid = document.querySelector('.maps');
const threshold = document.querySelector('#threshold');
const levelPicker = document.querySelector('#nuts-level');
const tooltip = document.querySelector('#region-id');
let request;
let activeId;

function highlight(id) {
  grid.querySelectorAll('.active-region').forEach(path => path.classList.remove('active-region'));
  activeId = id;
  tooltip.hidden = !id;
  if (!id) return;
  tooltip.textContent = id;
  grid.querySelectorAll(`path[data-code="${CSS.escape(id)}"]`).forEach(path => path.classList.add('active-region'));
}

grid.addEventListener('pointermove', event => {
  const id = event.target.dataset.code;
  if (id !== activeId) highlight(id);
  if (!id) return;
  const {clientX: x, clientY: y} = event;
  tooltip.style.left = (x + 12 + tooltip.offsetWidth > innerWidth ? x - tooltip.offsetWidth - 12 : x + 12) + 'px';
  tooltip.style.top = (y + 12 + tooltip.offsetHeight > innerHeight ? y - tooltip.offsetHeight - 12 : y + 12) + 'px';
});
grid.addEventListener('pointerleave', () => highlight(null));

async function fetchFile(url, signal) {
  const response = await fetch(url, {signal});
  if (!response.ok) throw new Error(`${url} returned ${response.status}`);
  return response;
}

async function loadGeometry(year, level, signal) {
  const name = `NUTS_RG_03M_${year}_3035_LEVL_${level}.svg.zip`;
  const url = `../../data/geo/geo-temporal/ref-nuts-${year}-03m.svg/${name}`;
  const buffer = await (await fetchFile(url, signal)).arrayBuffer();
  // Each local GISCO ZIP has one deflated SVG. Skip its local header, filename
  // and extra field, and decode just the compressed entry, not the directory.
  const header = new DataView(buffer);
  if (header.getUint32(0, true) !== 0x04034b50 || header.getUint16(8, true) !== 8 ||
      (header.getUint16(6, true) & 9)) throw new Error('Unsupported GISCO archive: ' + name);
  const offset = 30 + header.getUint16(26, true) + header.getUint16(28, true);
  const compressed = new Uint8Array(buffer, offset, header.getUint32(18, true));
  const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  const xml = await new Response(stream).text();
  const paths = new DOMParser().parseFromString(xml, 'image/svg+xml').querySelectorAll('path[id]');
  if (!paths.length) throw new Error('Missing polygons in ' + name);
  return paths;
}

function updateMap(figure) {
  const paths = figure.querySelectorAll('path[data-code]');
  if (!paths.length) return;
  let changed = 0, added = 0;
  const limit = Number(threshold.value);
  for (const path of paths) {
    if (path.classList.contains('new')) added++;
    const exceeds = Number(path.dataset.change) > limit;
    path.classList.toggle('changed', exceeds);
    if (exceeds) changed++;
  }
  const summary = figure.dataset.baseline ? '' : ` · ${added} new · ${changed} changed`;
  figure.querySelector('span').textContent = paths.length + ' regions' + summary;
}
threshold.addEventListener('change', () => grid.querySelectorAll('figure').forEach(updateMap));

async function renderMap(figure, year, level, changes, signal) {
  try {
    const paths = await loadGeometry(year, level, signal);
    if (signal.aborted) return;
    const added = new Set(changes.new);
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    // Keep the European extent fixed across GISCO's three vertical origins.
    const top = year < 2021 ? 160 : year === '2021' ? 198.45 : 198.7;
    svg.setAttribute('viewBox', `415 ${top} 384 334`);
    svg.setAttribute('aria-label', `NUTS ${level} regional boundaries in Europe, ${year}`);
    svg.setAttribute('stroke-width', level === '3' ? '0.4' : '0.65');
    for (const source of paths) {
      const path = document.createElementNS(ns, 'path');
      path.dataset.code = source.id;
      path.setAttribute('d', source.getAttribute('d'));
      if (added.has(source.id)) path.classList.add('new');
      else if (!figure.dataset.baseline) {
        const value = changes.changePct[source.id];
        if (!Number.isFinite(value)) throw new Error(`Missing change for ${year} ${source.id}`);
        path.dataset.change = value;
      }
      if (source.id === activeId) path.classList.add('active-region');
      svg.append(path);
    }
    figure.append(svg);
    updateMap(figure);
  } catch (error) {
    if (signal.aborted) return;
    figure.querySelector('span').textContent = 'Map unavailable';
    console.error(error);
  }
}

function showLevel(level, analysis) {
  request?.abort();
  request = new AbortController();
  highlight(null);
  grid.replaceChildren();
  levelPicker.querySelector(`input[value="${level}"]`).checked = true;
  document.title = `NUTS ${level} boundary changes by year`;
  Object.entries(analysis[level]).forEach(([year, changes], i) => {
    const figure = document.createElement('figure');
    if (!i) figure.dataset.baseline = 'true';
    const caption = document.createElement('figcaption');
    const status = document.createElement('span');
    status.textContent = 'Loading…';
    caption.append(year + ' ', status);
    figure.append(caption);
    grid.append(figure);
    renderMap(figure, year, level, changes, request.signal);
  });
}

async function start() {
  const initial = new URL(location.href).searchParams.get('level');
  levelPicker.disabled = true;
  const analysis = await (await fetchFile('../../data/analysis/region_changes.json')).json();
  levelPicker.addEventListener('change', event => {
    const url = new URL(location.href);
    url.searchParams.set('level', event.target.value);
    history.replaceState(null, '', url);
    showLevel(event.target.value, analysis);
  });
  showLevel(/^[0-3]$/.test(initial) ? initial : '0', analysis);
  levelPicker.disabled = false;
}

start().catch(error => {
  grid.textContent = 'Could not load regional changes.';
  console.error(error);
});
