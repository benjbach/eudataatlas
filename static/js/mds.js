const get = id => document.getElementById(id);
const plot = get('plot');
const tip = get('tip');
const level = get('level');
const label = p => p.name === p.id ? p.id : p.id + ' · ' + p.name;
const percent = value => (value * 100).toFixed(1) + '%';
let atlas;
let data;
let next;
let dots;
let connector;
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

function animate(time) {
  frame = null;
  if (rotating && lastTime !== null) {
    angle = (angle + (time - lastTime) * radiansPerMs) % (2 * Math.PI);
  }
  lastTime = time;
  positionPoints();
  if (rotating) frame = requestAnimationFrame(animate);
}

function updateRotation() {
  lastTime = null;
  get('rotation').textContent = rotating ? 'Stop animation' : 'Start animation';
  if (rotating && positions && frame == null) frame = requestAnimationFrame(animate);
}
get('rotation').onclick = () => {
  rotating = !rotating;
  updateRotation();
};
document.addEventListener('visibilitychange', () => { lastTime = null; });
updateRotation();

function updateConnector() {
  for (const [end, id] of [[1, 'first'], [2, 'second']]) {
    const dot = dots[get(id).value];
    for (const axis of ['x', 'y']) connector.setAttribute(axis + end, dot.getAttribute('c' + axis));
  }
}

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
  updateConnector();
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
    button.style.setProperty('--swatch', countryColors.get(code));
    const name = countryName(code);
    button.textContent = `${code === 'GR' ? 'EL/GR' : code} · ${name}`;
    button.addEventListener('pointerenter', () => highlightCountry(code));
    button.addEventListener('pointerleave', () => highlightCountry(pinnedCountry));
    button.addEventListener('click', () => {
      pinnedCountry = pinnedCountry === code ? null : code;
      highlightCountry(pinnedCountry);
    });
    return button;
  }));
}

function compare() {
  const a = Number(get('first').value);
  const b = Number(get('second').value);
  get('distance').textContent = data.distances[a][b].toFixed(2);
  get('coverage').textContent = `${data.points[a].id} and ${data.points[b].id} share data for ${data.sharedCounts[a][b]} of ${atlas.measures.length} measures before filling gaps.`;
  dots.forEach((dot, i) => dot.classList.toggle('selected', i === a || i === b));
  updateConnector();
  plot.append(dots[a], dots[b]);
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
  connector = svg('line', { stroke: '#ffaf54', 'stroke-dasharray': '4 3', 'pointer-events': 'none' });
  positions = [];
  dots = points.map((point, i) => {
    const cx = x(point.x);
    const cy = y(point.y);
    const code = countryOf(point);
    const country = countryName(code);
    const place = point.name.trim() === country ? label(point) : label(point) + ' · ' + country;
    const dot = svg('circle', {
      cx, cy, r: level.value === 'regions' ? 4.5 : 6,
      fill: countryColors.get(code), 'data-country': code,
      role: 'button', tabindex: 0, 'aria-label': place,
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
    function choose() {
      get(next).value = String(i);
      next = next === 'first' ? 'second' : 'first';
      compare();
    }
    dot.addEventListener('pointerenter', show);
    dot.addEventListener('focus', show);
    dot.addEventListener('pointerleave', () => { tip.hidden = true; });
    dot.addEventListener('blur', () => { tip.hidden = true; });
    dot.addEventListener('click', event => { if (!dragged || !event.detail) choose(); });
    dot.addEventListener('keydown', event => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        choose();
      }
    });
    return dot;
  });
  positionPoints();
  updateRotation();
  compare();
  highlightCountry(pinnedCountry);
}

function showLevel() {
  zoom = 1;
  get('zoom-value').textContent = '100%';
  panX = panY = 0;
  data = atlas[level.value];
  pinnedCountry = null;
  drawLegend();
  next = 'first';
  const years = atlas.measures.map(m => m.year);
  get('metadata').textContent = `${data.points.length} ${level.value} · ${atlas.measures.length} measures · Source years ${Math.min(...years)}–${Math.max(...years)}`;
  get('fit').textContent = percent(data.varianceExplained[0] + data.varianceExplained[1]) + ' of variation shown';
  get('method').textContent = level.value === 'regions'
    ? 'Regions use NUTS 2 codes from across the available editions. For national-only measures, regions share their country’s value.'
    : 'Countries use published national values where available. For measures with no national series in the selected year, the country value is the unweighted mean of its reporting regions.';
  const skipped = atlas.measures.filter(m => !data.activeMeasures.includes(m.measure));
  get('excluded').textContent = 'Measures without enough variation to affect distances: ' + skipped.map(m => m.measure).join(', ') + '.';
  const options = data.points.map((point, i) => [label(point), i]);
  for (const id of ['first', 'second']) {
    const select = get(id);
    select.replaceChildren(...options.map(([name, i]) => new Option(name, i)));
    select.value = id === 'first' ? '0' : '1';
    select.onchange = compare;
  }
  draw();
}

async function start() {
  level.value = new URLSearchParams(location.search).get('level') === 'countries' ? 'countries' : 'regions';
  const response = await fetch('../../data/mds/mds.json');
  if (!response.ok) throw Error('Could not load the combined layout.');
  atlas = await response.json();
  // Assign colors once across both views, independent of which countries are visible.
  const codes = new Set([...atlas.countries.points, ...atlas.regions.points].map(countryOf));
  [...codes].sort().forEach((code, index) => {
    const hue = Math.round(index * 137.508) % 360;
    const lightness = [57, 73, 46, 65][index % 4];
    countryColors.set(code, `hsl(${hue} 74% ${lightness}%)`);
  });
  get('status').hidden = true;
  get('view').hidden = false;
  level.onchange = () => {
    history.replaceState(null, '', '?level=' + level.value);
    showLevel();
  };
  get('labels').onchange = draw;
  window.addEventListener('resize', draw);
  showLevel();
}
start().catch(error => {
  get('status').hidden = false;
  get('status').textContent = error.message;
});
