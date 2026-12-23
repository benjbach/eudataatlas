const number = new Intl.NumberFormat('en-US', { maximumSignificantDigits: 6 });
const format = value => number.format(value);

function drawRange(cell, entry, year, value) {
  const low = Math.min(0, entry.low);
  const high = Math.max(0, entry.high);
  const scale = d3.scaleLinear([low, high], [0, 100]);
  const peers = entry.national ? 'countries' : 'regions';
  const label = `${year} · All ${peers}: ${format(entry.low)} to ${format(entry.high)}. Selected: ${format(value)}`;
  cell.title = label;
  const track = d3.select(cell).append('div').attr('class', 'profile-track')
    .attr('role', 'img').attr('aria-label', label);
  track.append('span').style('left', scale(entry.low) + '%')
    .style('width', (scale(entry.high) - scale(entry.low)) + '%');
  track.append('i').style('left', scale(value) + '%');
}

function drawTrend(cell, points) {
  const x = d3.scaleLinear(d3.extent(points, p => p[0]), [4, 116]);
  const y = d3.scaleLinear(d3.extent(points, p => p[1]), [23, 4]);
  const line = d3.line().x(p => x(p[0])).y(p => y(p[1])).defined(Boolean);
  const segments = [];
  points.forEach((point, i) => {
    if (i && point[0] > points[i - 1][0] + 1) segments.push(null);
    segments.push(point);
  });
  const label = points.map(([year, value]) => `${year}: ${format(value)}`).join('\n');
  cell.title = label;
  const svg = d3.select(cell).append('svg').attr('viewBox', '0 0 120 27')
    .attr('preserveAspectRatio', 'none').attr('role', 'img').attr('aria-label', label);
  svg.append('path').attr('d', line(segments)).attr('fill', 'none').attr('stroke', 'currentColor')
    .attr('stroke-width', 1.5).attr('vector-effect', 'non-scaling-stroke');
  svg.selectAll('circle').data(points).join('circle')
    .attr('cx', p => x(p[0])).attr('cy', p => y(p[1]))
    .attr('r', (_, i) => i === points.length - 1 ? 3 : 1.6).attr('fill', 'currentColor');
}

export function renderProfile(container, entries, active, pageUrl, suffixFor, signal) {
  const table = document.createElement('table');
  table.className = 'profile-table';
  table.innerHTML = `<thead><tr><th scope="col">Measure</th><th scope="col">Range</th>
    <th scope="col">Trend</th><th scope="col">Latest</th></tr></thead>`;
  const body = table.createTBody();
  for (const entry of entries) {
    const row = body.insertRow();
    const name = document.createElement('th');
    name.scope = 'row';
    row.append(name);
    const link = document.createElement('a');
    link.href = pageUrl(entry.name);
    link.dataset.measureTarget = entry.name;
    link.textContent = formatMeasureName(entry.name);
    const scope = entry.national ? 'National' : 'Regional';
    link.title = `${formatMeasureName(entry.name)} · ${formatMeasureName(entry.field)} · ${scope}`;
    link.setAttribute('aria-label', `${formatMeasureName(entry.name)}, ${scope} data`);
    const label = document.createElement('span');
    label.className = 'profile-label';
    label.append(link);
    name.append(label);
    if (entry.name === active) row.className = 'current-measure';
    const range = row.insertCell();
    const trend = row.insertCell();
    const latest = row.insertCell();
    if (!entry.points.length) {
      latest.textContent = '—';
      latest.title = 'No data';
      continue;
    }
    const [year, value] = entry.points.at(-1);
    drawRange(range, entry, year, value);
    drawTrend(trend, entry.points);
    latest.textContent = format(value) + suffixFor(entry.name);
    latest.title = `${formatMeasureName(entry.field)} · ${year}: ${value}${suffixFor(entry.name)}`;
    const date = document.createElement('small');
    date.textContent = year;
    label.append(date);
  }
  const nav = document.createElement('nav');
  nav.className = 'profile-pages';
  nav.setAttribute('aria-label', 'Measure pages');
  nav.innerHTML = `<button type="button">Previous</button>
    <select aria-label="Measure range"></select><button type="button">Next</button>`;
  const [previous, picker, next] = nav.children;
  container.replaceChildren(table, nav);

  const rows = Array.from(body.rows);
  let pages = [];
  let first = 0;
  function showPage(page) {
    first = pages[page];
    const end = pages[page + 1] ?? rows.length;
    rows.forEach((row, i) => { row.hidden = i < first || i >= end; });
    picker.selectedIndex = page;
    previous.disabled = page === 0;
    next.disabled = page === pages.length - 1;
  }

  function fitPages() {
    // Measure real row heights so long numbers and narrow layouts still fit.
    rows.forEach(row => { row.hidden = false; });
    const available = container.clientHeight - nav.offsetHeight - table.tHead.getBoundingClientRect().height - 1;
    pages = [0];
    let height = 0;
    rows.forEach((row, i) => {
      const rowHeight = row.getBoundingClientRect().height;
      if (height && height + rowHeight > available) {
        pages.push(i);
        height = 0;
      }
      height += rowHeight;
    });
    picker.replaceChildren(...pages.map((start, i) => {
      const end = pages[i + 1] ?? rows.length;
      return new Option(`${start + 1}–${end} of ${rows.length}`, i);
    }));
    showPage(pages.findLastIndex(start => start <= first));
  }
  previous.onclick = () => showPage(picker.selectedIndex - 1);
  next.onclick = () => showPage(picker.selectedIndex + 1);
  picker.onchange = () => showPage(picker.selectedIndex);
  const observer = new ResizeObserver(fitPages);
  observer.observe(container);
  signal.addEventListener('abort', () => observer.disconnect(), { once: true });
  fitPages();
}
