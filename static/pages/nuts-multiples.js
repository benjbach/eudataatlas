const colors = getComputedStyle(document.documentElement);
const yellow = colors.getPropertyValue('--changed').trim();
const gray = colors.getPropertyValue('--unchanged').trim();
const threshold = document.querySelector('#threshold');
const maps = document.querySelectorAll('.maps object');
let activeId = null;
function highlight(id) {
  for (const map of maps) {
    const doc = map.contentDocument;
    if (activeId) doc?.getElementById(activeId)?.classList.remove('active-region');
    if (id) doc?.getElementById(id)?.classList.add('active-region');
  }
  activeId = id;
}

const tooltip = document.querySelector('#region-id');
function showRegion(event, map) {
  const id = event.target.closest('path[id]')?.id;
  if (!id) return clearHighlight();
  if (id !== activeId) {
    highlight(id);
    tooltip.textContent = id;
    tooltip.hidden = false;
  }
  // Pointer coordinates are relative to the embedded SVG document.
  const rect = map.getBoundingClientRect();
  const x = rect.left + event.clientX;
  const y = rect.top + event.clientY;
  const left = x + 12 + tooltip.offsetWidth > innerWidth ? x - tooltip.offsetWidth - 12 : x + 12;
  const top = y + 12 + tooltip.offsetHeight > innerHeight ? y - tooltip.offsetHeight - 12 : y + 12;
  tooltip.style.left = left + 'px';
  tooltip.style.top = top + 'px';
}

function clearHighlight() {
  if (activeId) highlight(null);
  tooltip.hidden = true;
}

for (const map of maps) {
  const caption = map.closest('figure').querySelector('figcaption span');
  let total;
  function updateMap() {
    const regions = map.contentDocument?.querySelectorAll('path[data-change]');
    if (!regions?.length) return;
    const added = map.contentDocument.querySelectorAll('path[data-new]').length;
    let count = 0;
    for (const region of regions) {
      const changed = Number(region.dataset.change) > Number(threshold.value);
      region.setAttribute('fill', changed ? yellow : gray);
      if (changed) count++;
    }
    caption.textContent = total + ' · ' + added + ' new · ' + count + ' changed';
  }
  function connectMap() {
    const svg = map.contentDocument?.documentElement;
    if (svg?.localName !== 'svg') return;
    total = svg.querySelectorAll('path[id]').length + ' regions';
    caption.textContent = total;
    // Each embedded SVG has its own document and stylesheet.
    const style = svg.ownerDocument.createElementNS(svg.namespaceURI, 'style');
    style.textContent = `
      svg { background: transparent; }
      path { cursor: crosshair; }
      .active-region { fill: #40dfff; stroke: white; stroke-width: 1.4; }
    `;
    svg.append(style);
    svg.addEventListener('pointerover', event => showRegion(event, map));
    svg.addEventListener('pointermove', event => showRegion(event, map));
    svg.addEventListener('pointerleave', clearHighlight);
    if (activeId) highlight(activeId);
    updateMap();
  }
  map.addEventListener('load', connectMap);
  map.addEventListener('pointerleave', clearHighlight);
  threshold.addEventListener('change', updateMap);
  map.addEventListener('error', () => { caption.textContent = 'Map unavailable'; });
}

const levelPicker = document.getElementById('nuts-level');
function showLevel(level) {
  clearHighlight();
  levelPicker.querySelector(`input[value="${level}"]`).checked = true;
  document.title = `NUTS ${level} boundary changes by year`;
  for (const map of maps) {
    const year = map.dataset.year;
    map.closest('figure').querySelector('figcaption span').textContent = 'Loading…';
    map.setAttribute('aria-label', `NUTS ${level} regional boundaries in Europe, ${year}`);
    map.data = `maps/NUTS_RG_03M_${year}_3035_LEVL_${level}.svg`;
  }
}
levelPicker.addEventListener('change', event => {
  const url = new URL(location.href);
  url.searchParams.set('level', event.target.value);
  history.replaceState(null, '', url);
  showLevel(event.target.value);
});
const initialLevel = new URL(location.href).searchParams.get('level');
showLevel(/^[0-3]$/.test(initialLevel) ? initialLevel : '0');
