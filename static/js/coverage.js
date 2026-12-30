(async () => {
  const [catalog, metadata] = await Promise.all([
    d3.json('../../data/meta/measure-catalog.json'),
    d3.csv('../../data/meta/measures.csv'),
  ]);
  const byName = new Map(metadata.map(row => [row.measure, row]));
  const body = document.querySelector('.measure-table tbody');
  const fragment = document.createDocumentFragment();

  function add(parent, tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    parent.append(element);
    return element;
  }

  function cell(parent, key, value, year = false) {
    const fraction = Math.max(0, Math.min(1, value));
    const percent = Math.round(fraction * 100) + '%';
    const mark = add(parent, 'span', year ? 'coverage-heat' : 'coverage-heat entity-coverage-cell');
    mark.style.background = `hsl(${Math.round(120 * (1 - fraction))}, 65%, 38%)`;
    mark.style.setProperty('--missing', percent);
    mark.title = `${key}: ${percent} ${year ? 'missing across available country and regional entries' : 'of years missing'}`;
    if (!year) mark.setAttribute('aria-label', mark.title);
  }

  function entities(row, type, fraction, raw) {
    const wrap = add(add(row, 'td'), 'div', `entity-coverage-wrap ${type}-coverage-wrap`);
    add(wrap, 'span', 'entity-coverage-percent', fraction == null || fraction === '' ? '—' : (100 * fraction).toFixed(1) + '%');
    const grid = add(wrap, 'div', `entity-coverage-grid ${type}-coverage-grid`);
    grid.setAttribute('role', 'group');
    grid.setAttribute('aria-label', type + ' missing-year fractions');
    const values = JSON.parse(raw || '{}');
    for (const code of Object.keys(values).sort()) cell(grid, code, values[code]);
    if (!grid.childElementCount) add(grid, 'span', 'catalog-empty', '—');
  }

  for (const {name, hue, hasEu} of catalog) {
    const data = byName.get(name);
    const row = add(fragment, 'tr');
    add(row, 'td', 'measure-number', fragment.childElementCount);
    const header = add(row, 'th');
    header.scope = 'row';
    add(header, 'span', 'measure-hue-dot').style.setProperty('--measure-hue', hue);
    add(header, 'a', '', formatMeasureName(name)).href = 'measures.html?measure=' + encodeURIComponent(name);
    add(add(row, 'td'), 'span', hasEu ? 'level-badge level-badge--eu' : 'catalog-empty', hasEu ? 'EU27' : '—');

    const countries = JSON.parse(data.country_coverage_by_year || '{}');
    const regions = JSON.parse(data.region_coverage_by_year || '{}');
    const years = new Set([...Object.keys(countries), ...Object.keys(regions)]);
    const wrap = add(add(row, 'td'), 'div', 'years-cell');
    add(wrap, 'span', 'years-count', years.size);
    const strip = add(wrap, 'div', 'coverage-heatmap years-heatmap');
    strip.setAttribute('role', 'img');
    strip.setAttribute('aria-label', 'Overall missing data fraction by year');
    let missing = 0, total = 0;
    for (const year of [...years].sort((a, b) => a - b)) {
      const c = countries[year] || {}, r = regions[year] || {};
      missing += c.n_without_data || 0;
      total += c.n_total || 0;
      const count = (c.n_total || 0) + (r.n_total || 0);
      const gaps = (c.n_without_data || 0) + (r.n_without_data || 0);
      if (count) cell(strip, year, gaps / count, true);
    }
    entities(row, 'country', total ? missing / total : null, data.country_missing_fraction_by_code);
    entities(row, 'region', data.region_missing_fraction, data.region_missing_fraction_by_code);
  }
  body.replaceChildren(fragment);
  document.querySelector('#measure-catalog-title').textContent = `Coverage across ${catalog.length} measures`;
})().catch(error => {
  document.querySelector('#measure-catalog-title').textContent = 'Could not load coverage data.';
  console.error(error);
});
