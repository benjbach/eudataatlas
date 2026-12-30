let scores;
const dimensions = {
  Productivity: ['Economic opportunity', 'Innovation'],
  Equity: ['Social wellbeing', 'Social inclusion', 'Human capital'],
  Sustainability: ['Environmental impact', 'Green transition'],
  Empowerment: ['Governance and democracy', 'Crime and corruption'],
};
const iconLinks = new Map();
const atlasRoot = new URL('../../', import.meta.url);

async function loadIconLinks() {
  const csv = await d3.text(new URL('data/manual/classification.csv', atlasRoot));
  // The first row contains group headings, followed by the column names.
  const rows = d3.csvParse(csv.slice(csv.indexOf('\n') + 1));
  for (const row of rows) {
    for (const field of ['SPES-Domain', 'SPES-Dimension']) {
      const name = row[field] === 'Economic opportunities' ? 'Economic opportunity' : row[field];
      const link = row[field + '-Icon'];
      if (name && link && !iconLinks.has(name)) iconLinks.set(name, new URL(link, atlasRoot).href);
    }
  }
}

function appendIcon(parent, name, size, stroke, weight) {
  return parent.append('use').attr('href', iconLinks.get(name) ?? null)
    .attr('width', size).attr('height', size).attr('aria-hidden', 'true')
    .attr('stroke', stroke).attr('stroke-width', weight);
}

function domainBadge(parent, name) {
  const icon = parent.append('g').attr('class', 'domain-badge').attr('aria-hidden', 'true');
  icon.append('rect').attr('width', 32).attr('height', 32).attr('rx', 16);
  appendIcon(icon, name, 24, '#10171d', name === 'Equity' ? 3.5 : 2.2)
    .attr('x', 4).attr('y', 4);
  return icon;
}

function domainLabel(parent, name) {
  const label = parent.append('span').attr('class', 'domain-label');
  domainBadge(label.append('svg').attr('viewBox', '0 0 32 32').attr('aria-hidden', 'true'), name);
  label.append('span').text(name);
}

const measures = {
  'Economic opportunity': { GDP: 'GDP per capita', Employment_20_64: 'Employment (ages 20–64)', HHIncome: 'Disposable income' },
  Innovation: { GERD: 'R&D expenditure', Patent: 'Patent applications', EmpTech: 'Knowledge-intensive employment' },
  'Social wellbeing': { LifeExp: 'Life expectancy', InfMort: 'Infant mortality', UnmetHealth: 'Unmet healthcare needs' },
  'Social inclusion': { AROP: 'Poverty risk', MatDepr: 'Material deprivation', LTUnemp: 'Long-term unemployment' },
  'Human capital': { Education: 'Tertiary education', EarlyLeave: 'Early school leaving', AdultLearn: 'Lifelong learning' },
  'Environmental impact': { AirPollution: 'PM2.5 concentration', Emissions: 'Greenhouse gas emissions', ResourceProductivity: 'Domestic material consumption' },
  'Green transition': { Renewable: 'Renewable energy', Recycling: 'Recycling', EnergyProductivity: 'Energy efficiency' },
  'Governance and democracy': { QualityGov: 'Government quality', Participation: 'Electoral participation', Dim4: 'Institutional impartiality' },
  'Crime and corruption': { Crimes: 'Recorded crimes', Corruption: 'Perceived corruption', OECD_Regional: 'Homicide rate' },
};
const units = {
  GDP: 'PPS', Employment_20_64: 'thousand', HHIncome: 'PPS per capita',
  GERD: 'PPP per capita (2005)', Patent: 'per million', EmpTech: '%',
  LifeExp: 'years', InfMort: 'per 1,000 births', UnmetHealth: '%',
  AROP: '%', MatDepr: '%', LTUnemp: '%', Education: '%', EarlyLeave: '%', AdultLearn: '%',
  AirPollution: 'µg/m³', Emissions: 't per capita', ResourceProductivity: 'thousand tonnes',
  Renewable: '%', Recycling: '%', EnergyProductivity: 'PPS/kg oil equivalent',
  QualityGov: 'z-score', Participation: '%', Dim4: 'z-score',
  Crimes: 'offences', Corruption: 'CPI', OECD_Regional: 'per 100,000',
};
const measureUnits = new Map();
const domains = Object.keys(dimensions);
// Keep each dimension close to its domain hue and vary lightness for its measures.
const hues = { Productivity: 207, Equity: 278, Sustainability: 151, Empowerment: 34 };
const palette = new Map();
for (const domain of domains) {
  palette.set(domain, [hues[domain], 0]);
  const children = dimensions[domain];
  children.forEach((dimension, i) => {
    const hue = hues[domain] + (children.length === 2 ? [-9, 9] : [-13, 4, 17])[i];
    palette.set(dimension, [hue, 0]);
    Object.values(measures[dimension]).forEach((name, j) => {
      palette.set(name, [hue, [-8, 0, 8][j]]);
    });
  });
}
const fields = [...domains, ...Object.values(dimensions).flat()].map(name => [
  name, 'spes-' + (domains.includes(name) ? 'domain-' : 'dimension-') + name.toLowerCase().replaceAll(' ', ''),
]);

const scoreIds = new Map(fields);
export const scoreNames = new Map(fields.map(([name, id]) => [id, name]));

for (const group of Object.values(measures)) {
  for (const [id, label] of Object.entries(group)) {
    fields.push([label, 'spes-raw-' + id, 'spes-measure-' + id]);
    measureUnits.set(label, units[id]);
  }
}

function parseScore(row) {
  const value = Number(row.sdhd);
  if (!row.sdhd?.trim() || !Number.isFinite(value)) return null;
  const scoresByName = {};
  const ranks = { SDHD: row['sdhd-rank'] };
  for (const [name, field, scoreField = field] of fields) {
    ranks[name] = row[scoreField + '-rank'];
    const raw = row[field];
    scoresByName[name] = raw?.trim() && Number.isFinite(+raw) ? +raw : null;
  }
  return { code: row.NUTS_ID, name: row.NUTS_NAME, country: row.country, value, scoresByName, ranks };
}

export function loadScores(url) {
  // Share the same score snapshot between selections, even during a pending load.
  scores ??= Promise.all([
    d3.csv(url, parseScore),
    loadIconLinks().catch(error => console.warn('SPES icons unavailable', error)),
  ]).then(([rows]) => rows).catch(error => {
    scores = null;
    throw error;
  });
  return scores;
}

// Keep the cached observations intact. In rank view, every plot uses the
// fraction of ranked positions at or below this position, including ties.
const rankCache = new WeakMap();
export function rankedRows(rows) {
  if (rankCache.has(rows)) return rankCache.get(rows);
  const names = ['SDHD', ...fields.map(([name]) => name)];
  const counts = Object.fromEntries(names.map(name =>
    [name, rows.filter(row => Number(row.ranks[name]) > 0).length]));
  const result = rows.map(row => {
    const position = name => {
      const rank = Number(row.ranks[name]);
      return rank > 0 ? (counts[name] + 1 - rank) / counts[name] : null;
    };
    return { ...row, rankCounts: counts, value: position('SDHD'),
      scoresByName: Object.fromEntries(fields.map(([name]) => [name, position(name)])) };
  });
  rankCache.set(rows, result);
  return result;
}

function ordinal(rank) {
  return rank + ordinalSuffix[ordinalRules.select(Number(rank))];
}

export function positionLabel(position, count) {
  if (position == null || !count) return 'Unranked';
  const rank = Math.max(1, Math.min(count, Math.round(count + 1 - position * count)));
  return ordinal(rank);
}

function colorPlot(selection, name) {
  const [hue, shade] = palette.get(name);
  return selection.classed('sdhd-plot', true)
    .style('--plot-hue', hue).style('--plot-shade', shade + '%');
}

function formatReading(value, unit) {
  if (value == null) return 'N/A';
  if (!unit) return d3.format('.3f')(value);
  return d3.format(',.3~f')(value) + (unit === '%' ? '%' : ' ' + unit);
}

const measureIds = new Map(Object.values(measures).flatMap(group =>
  Object.entries(group).map(([id, name]) => [name, id])));

export function profileMap(id, rows) {
  const score = scoreNames.has(id);
  const name = scoreNames.get(id) || [...measureIds].find(([, key]) => key === id)?.[0];
  if (!name) return null;
  const unit = measureUnits.get(name);
  const values = new Map();
  for (const row of rows) {
    const value = row.scoresByName[name];
    if (value != null) values.set(row.code, { code: row.code, value });
  }
  const [hue, shade] = palette.get(name);
  return {
    id, name, unit, values, ...(score ? { min: 0, max: 1 } : {}), format: value => formatReading(value, unit),
    get color() {
      const bright = document.documentElement.dataset.theme === 'bright';
      const lightness = bright ? 33 : 71;
      const saturation = score ? (bright ? .80 : .77) : .56;
      return d3.hsl(hue, saturation, (lightness + shade) / 100).formatHex();
    },
  };
}

function mapControl(widget, name, preview) {
  const id = name === 'SDHD' ? name : scoreIds.get(name) ?? measureIds.get(name);
  widget.attr('role', 'button').attr('tabindex', 0)
    .attr('aria-label', 'Show ' + name + ' on the map')
    .style('cursor', 'pointer')
    .on('pointerenter.map', event => {
      if (event.pointerType !== 'touch') preview(id);
    })
    .on('pointerleave.map', () => preview(null))
    .on('click.map', () => preview(id, true))
    .on('keydown.map', event => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      preview(id, true);
    });
}

const quadrants = [
  ['Productivity', -1, -1], ['Equity', 1, -1],
  ['Sustainability', -1, 1], ['Empowerment', 1, 1],
];
const sideFor = score => Math.sqrt(Math.max(0, Math.min(1, score)));

export function drawStripeKey(key, preview) {
  key.replaceChildren();
  for (const name of domains) {
    const button = colorPlot(d3.select(key).append('button'), name)
      .attr('type', 'button').attr('title', 'Show ' + name + ' on the map')
      .on('click', () => preview(scoreIds.get(name), true));
    domainLabel(button, name);
  }
}

export function domainHatch(defs, id, row, pitch) {
  const unit = pitch / domains.length;
  const widths = domains.map(name => unit * Math.max(0, Math.min(1, row.scoresByName[name] ?? 0)));
  const total = d3.sum(widths);
  if (!total) return 'var(--canvas)';
  const pattern = d3.select(defs).append('pattern').attr('id', id)
    .attr('class', 'domain-hatch').attr('patternUnits', 'userSpaceOnUse')
    .attr('width', total).attr('height', pitch).attr('patternTransform', 'rotate(45)');
  // Paint through the tile edge so antialiasing blends adjacent colors, never the canvas.
  let x = 0;
  domains.forEach((name, i) => {
    if (!widths[i]) return;
    colorPlot(pattern.append('rect'), name)
      .attr('x', x).attr('width', total - x).attr('height', pitch).attr('fill', 'var(--plot-color)');
    x += widths[i];
  });
  return `url(#${id})`;
}

function scoreControl(element, name, preview) {
  function activate(event) {
    event.stopPropagation();
    preview(scoreIds.get(name), true);
  }
  element.attr('role', 'button').attr('tabindex', 0).style('cursor', 'pointer')
    .attr('aria-label', 'Show ' + name + ' on the map')
    .on('click.score', activate)
    .on('keydown.score', event => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      activate(event);
    });
}

function drawDomainGlyph(svg, region, total, preview) {
  const differences = [];
  const labels = [];
  svg.attr('viewBox', '-101 -151 202 302').attr('role', 'group');
  for (const [name, dx, dy] of quadrants) {
    const score = region?.scoresByName[name];
    const rank = rankLabel(region, name);
    const percent = rankPercent(region, name, total);
    const label = [region?.rankCounts ? name : name + ': ' + formatReading(score), rank, percent].filter(Boolean).join(' ');
    labels.push(label);
    const band = colorPlot(svg.append('g'), name)
      .attr('transform', `translate(${dx < 0 ? -101 : 1} ${dy < 0 ? -151 : 103})`);
    band.append('rect').attr('width', 100).attr('height', 48).attr('fill', 'var(--canvas)');
    domainBadge(band, name).attr('transform', `translate(39,${dy < 0 ? 4 : 22}) scale(.6875)`);
    band.append('text').attr('x', 50).attr('text-anchor', 'middle').attr('y', dy < 0 ? 42 : 15)
      .attr('font-size', 13).attr('font-weight', 700)
      .attr('fill', 'var(--plot-color)').text(name);
    // Mirror each quadrant around the common inner corner, with a small central gap.
    const group = colorPlot(svg.append('g'), name)
      .attr('transform', `scale(${dx} ${dy}) translate(1 1)`);
    mapControl(group, name, preview);
    group.append('title').text(label);
    group.append('rect').attr('width', 100).attr('height', 100).attr('fill', 'var(--glyph-track)');
    if (score == null) continue;
    const side = 100 * sideFor(score);
    group.append('rect').attr('width', side).attr('height', side).attr('fill', 'var(--plot-color)');
    const difference = group.append('path').attr('pointer-events', 'none');
    differences.push({ name, side, difference });
    const reading = svg.append('text')
      .attr('x', 0).attr('y', 0)
      .attr('text-anchor', 'middle').attr('pointer-events', 'none')
      .attr('fill', 'var(--heading)').attr('stroke', 'var(--canvas)')
      .attr('stroke-width', 3).attr('stroke-linejoin', 'round').attr('paint-order', 'stroke');
    reading.append('tspan').attr('font-size', percent ? 22 : 15).attr('font-weight', 700).text(rank);
    reading.append('tspan').attr('x', 0).attr('dy', 20).attr('font-size', 17).text(percent);

    // Keep both lines together, allowing space for the text outline.
    const box = reading.node().getBBox();
    const width = box.width + 6;
    const height = box.height + 6;
    const fit = side / Math.max(width, height);
    const inside = fit >= .85;
    if (inside) reading.attr('fill', '#000').attr('stroke', 'none');
    // The full-width gray strip is above the score in the top row and below it in the bottom row.
    const x = dx * (inside ? 1 + side / 2 : 51);
    const y = dy * (inside ? 1 + side / 2 : 51 + side / 2);
    const scale = inside ? Math.min(1, fit) : Math.min(1, 100 / width, (100 - side) / height);
    reading.attr('transform', `translate(${x} ${y}) scale(${scale}) translate(${-box.x - box.width / 2} ${-box.y - box.height / 2})`);
  }
  svg.attr('aria-label', (region?.rankCounts ? 'Larger squares indicate better ranks. ' : 'Square area shows each domain score from 0 to 1. ') + labels.join(', '));
  return other => {
    svg.classed('comparing', Boolean(other));
    for (const { name, side, difference } of differences) {
      const score = other?.scoresByName[name];
      const color = score == null ? null : comparisonColor(region, other, name);
      if (!color) {
        difference.attr('d', null);
        continue;
      }
      // The L between the two squares has area proportional to the score difference.
      const hovered = 100 * sideFor(score);
      const a = Math.min(side, hovered);
      const b = Math.max(side, hovered);
      difference.attr('fill', color).attr('d', `M${a},0H${b}V${b}H0V${a}H${a}Z`);
    }
  };
}

function addHistogram(parent, name, regions, rankCount) {
  const bins = Array.from({ length: 20 }, () => []);
  let total = 0;
  for (const region of regions.values()) {
    const value = region.scoresByName[name];
    if (!Number.isFinite(value)) continue;
    bins[Math.min(bins.length - 1, Math.floor(value * bins.length))].push(value);
    total++;
  }
  const peak = Math.max(1, ...bins.map(bin => bin.length));
  const histogram = parent.append('div').attr('class', 'sdhd-histogram')
    .attr('role', 'img').attr('aria-label', `${name} distribution across ${total} regions, ${rankCount ? 'best rank at right' : 'from 0 to 1'}`);
  bins.forEach((bin, i) => {
    const low = rankCount ? positionLabel(d3.min(bin), rankCount) : (i / bins.length).toFixed(2);
    const high = rankCount ? positionLabel(d3.max(bin), rankCount) : ((i + 1) / bins.length).toFixed(2);
    const range = low === high ? low : `${low}–${high}`;
    histogram.append('span')
      .attr('title', bin.length ? `${range} · ${bin.length} ${bin.length === 1 ? 'region' : 'regions'}` : null)
      .style('--frequency', (100 * bin.length / peak) + '%');
  });
}

const ordinalRules = new Intl.PluralRules('en', { type: 'ordinal' });
const ordinalSuffix = { one: 'st', two: 'nd', few: 'rd', other: 'th' };

function rankLabel(region, name) {
  const rank = region?.ranks[name];
  return rank ? ordinal(rank) : 'Unranked';
}

function rankPercent(region, name, total) {
  const rank = region?.ranks[name];
  total = region?.rankCounts?.[name] ?? total;
  return rank && total ? '(' + (100 * rank / total).toFixed(1) + '%)' : '';
}

function showReading(element, region, name, value, total) {
  element.append('b').attr('class', 'sdhd-rank').text(rankLabel(region, name));
  const percent = rankPercent(region, name, total);
  if (percent) element.append('small').attr('class', 'sdhd-percent')
    .attr('title', 'Rank divided by ' + (region?.rankCounts?.[name] ?? total) + ' regions').text(percent);
  if (region?.rankCounts) return;
  element.append('span').attr('class', 'sdhd-value').text(formatReading(value, measureUnits.get(name)));
}

// SPES ranks account for indicators where a smaller raw value is better.
function comparisonColor(selected, other, name) {
  const base = Number(selected?.ranks[name]);
  const rank = Number(other?.ranks[name]);
  if (!base || !rank || base === rank) return null;
  return rank < base ? 'var(--lower)' : 'var(--higher)';
}

function measureRange(regions, name) {
  const [min, max] = d3.extent(regions.values(), row => row.scoresByName[name]);
  return min || max ? [Math.min(0, min), Math.max(0, max)] : [0, 1];
}

function drawDomainBars(host, selected, regions, expandAll, expanded, preview) {
  const values = selected?.scoresByName || {};
  const rankCounts = regions.values().next().value?.rankCounts;
  const markers = [];
  const sections = new Map();
  function syncExpansion() {
    for (const [name, { list, toggle }] of sections) {
      const open = expanded.has(name);
      list.property('hidden', !open);
      toggle.attr('aria-expanded', open).attr('title', open ? 'Collapse measures' : 'Expand measures');
    }
    expandAll.text(expanded.size === sections.size ? 'Collapse all' : 'Expand all');
  }
  function addBar(parent, name, unit) {
    const value = values[name];
    if (!unit) addHistogram(parent, name, regions, rankCounts?.[name]);
    const track = parent.append('div').attr('class', 'sdhd-track');
    const scale = d3.scaleLinear().range([0, 100]);
    if (unit && !rankCounts) {
      scale.domain(measureRange(regions, name));
      if (scale.domain()[0] < 0) track.append('b').style('left', scale(0) + '%');
    }
    if (value == null) track.classed('no-score', true);
    else track.append('div')
      .style('margin-left', Math.min(scale(0), scale(value)) + '%')
      .style('width', Math.abs(scale(value) - scale(0)) + '%');
    const median = d3.median(regions.values(), row => row.scoresByName[name]);
    if (median != null) {
      const label = 'Regional median: ' + (rankCounts ? positionLabel(median, rankCounts[name]) : formatReading(median, unit));
      track.attr('title', label).attr('role', 'img').attr('aria-label', label);
      track.append('span').attr('class', 'sdhd-median')
        .classed('median-below-selected', value != null && median < value)
        .style('left', scale(median) + '%');
    }
    const difference = track.append('span').attr('class', 'bar-difference').property('hidden', true);
    const marker = track.append('i').property('hidden', true);
    markers.push({ name, marker, difference, scale });
  }

  for (const domain of domains) {
    const column = colorPlot(host.append('section'), domain);
    const domainWidget = column.append('div').attr('class', 'score-widget');
    scoreControl(domainWidget, domain, preview);
    const title = domainWidget.append('h3');
    domainLabel(title, domain);
    showReading(title.append('span'), selected, domain, values[domain], regions.size);
    addBar(domainWidget, domain);
    for (const dimension of dimensions[domain]) {
      const group = colorPlot(column.append('section').attr('class', 'sdhd-dimension'), dimension);
      const listId = 'sdhd-measures-' + dimension.toLowerCase().replaceAll(' ', '-');
      const widget = group.append('div').attr('class', 'score-widget');
      scoreControl(widget, dimension, preview);
      const heading = widget.append('h4');
      const label = heading.append('span').attr('class', 'dimension-label');
      const icon = label.append('svg').attr('viewBox', '0 0 24 24').attr('aria-hidden', 'true');
      appendIcon(icon, dimension, 24, 'var(--plot-color)', 2);
      label.node().append(dimension);
      showReading(heading.append('span'), selected, dimension, values[dimension], regions.size);
      addBar(widget, dimension);
      const toggle = group.append('button').attr('type', 'button')
        .attr('class', 'dimension-toggle').attr('aria-controls', listId)
        .attr('aria-label', dimension + ' measures').attr('aria-expanded', 'false');
      const list = group.append('ul').attr('id', listId).property('hidden', true);
      sections.set(dimension, { list, toggle });
      toggle.on('click', () => {
        if (!expanded.delete(dimension)) expanded.add(dimension);
        syncExpansion();
      });
      for (const name of Object.values(measures[dimension])) {
        const unit = measureUnits.get(name);
        const item = colorPlot(list.append('li'), name);
        mapControl(item, name, preview);
        item.append('span').text(name);
        showReading(item.append('strong'), selected, name, values[name], regions.size);
        addBar(item, name, unit);
      }
    }
  }
  expandAll.on('click', () => {
    if (expanded.size === sections.size) expanded.clear();
    else for (const name of sections.keys()) expanded.add(name);
    syncExpansion();
  });
  syncExpansion();
  return otherCode => {
    const other = regions.get(otherCode);
    host.classed('comparing', Boolean(other));
    for (const { name, marker, difference, scale } of markers) {
      const score = other?.scoresByName[name];
      const base = values[name];
      const color = comparisonColor(selected, other, name);
      marker.property('hidden', score == null);
      difference.property('hidden', score == null || base == null || !color);
      if (score == null) continue;
      const position = scale(score);
      marker.style('left', position + '%').style('background-color', color);
      if (base == null || !color) continue;
      difference.style('left', Math.min(position, scale(base)) + '%')
        .style('width', Math.abs(position - scale(base)) + '%')
        .style('background-color', color);
    }
  };
}

const swarmHeight = 94;
const swarmAxisSpace = 32;

function drawParallelCoordinates(host, regions, selectedCode, signal, highlightRegion, selectRegion, baseMeasures = false) {
  const rows = [...regions.values()];
  const current = regions.get(selectedCode);
  const top = 6;
  const barWidth = 7;
  const scales = new Map();
  const bars = [];
  const dimensionsInOrder = Object.values(dimensions).flat();
  const names = baseMeasures
    ? dimensionsInOrder.flatMap(dimension => Object.values(measures[dimension]))
    : dimensionsInOrder;
  const ranks = Boolean(rows[0].rankCounts);
  const raw = baseMeasures && !ranks;
  const height = swarmHeight + (baseMeasures ? 170 : swarmAxisSpace);
  const subject = baseMeasures ? '27 SPES base measures' : 'nine SPES dimensions';
  const svg = host.append('svg').attr('role', 'group')
    .attr('aria-label', `Regional ${ranks ? 'ranks' : 'values'} across ${subject}. Gaps indicate missing data.`);
  const markerLayer = svg.append('g').attr('pointer-events', 'none');
  const axes = svg.append('g').selectAll('g').data(names).join('g');
  axes.each(function(name) {
    const axis = colorPlot(d3.select(this), name);
    const value = current?.scoresByName[name];
    const y = d3.scaleLinear().range([swarmHeight, top]);
    if (raw) y.domain(measureRange(regions, name));
    scales.set(name, y);
    const bar = axis.append('g').attr('transform', `translate(${-barWidth / 2},0)`);
    const reading = ranks ? rankLabel(current, name) : formatReading(value, measureUnits.get(name));
    bar.append('title').text(`${name}: ${reading}`);
    bar.append('rect').attr('width', barWidth).attr('y', top)
      .attr('height', swarmHeight - top).attr('fill', 'var(--track)');
    if (value != null) {
      bar.append('rect').attr('width', barWidth).attr('y', Math.min(y(0), y(value)))
        .attr('height', Math.abs(y(0) - y(value))).attr('fill', 'var(--plot-color)');
    } else {
      bar.append('text').attr('x', barWidth + 3).attr('y', top + 8).text('N/A');
    }
    if (y(0) < swarmHeight) {
      bar.append('rect').attr('width', barWidth).attr('height', 1).attr('y', y(0)).attr('fill', 'var(--heading)');
    }
    const difference = bar.append('rect').attr('width', barWidth);
    const marker = markerLayer.append('circle').attr('class', 'pcp-marker')
      .attr('r', 5).attr('display', 'none');
    bars.push({ name, value, difference, marker, y });
    if (baseMeasures) {
      const label = axis.append('text').attr('text-anchor', 'end')
        .attr('transform', `translate(3,${swarmHeight + 9}) rotate(-65)`).text(name);
      label.append('title').text(`${name}: ${reading}`);
      return;
    }
    const caption = axis.append('g').attr('class', 'pcp-dimension-label');
    appendIcon(caption, name, 16, 'var(--plot-color)', 2).attr('y', -8);
    const label = caption.append('text').attr('x', 19);
    const words = name.replace(' and ', ' & ').split(' ');
    label.append('tspan').attr('x', 19).attr('y', words.length > 1 ? -2 : 3).text(words[0]);
    if (words.length > 1) label.append('tspan').attr('x', 19).attr('y', 9).text(words.slice(1).join(' '));
    axis.append('title').text(name);
  });
  const ends = svg.append('g').attr('class', 'pcp-scale');
  ends.append('text').attr('y', top + 8).text(ranks ? '1st' : raw ? 'Max' : '1');
  ends.append('text').attr('y', swarmHeight).text(ranks ? 'Last' : raw ? 'Min' : '0');

  const lines = svg.append('g').selectAll('path').data(rows).join('path')
    .attr('class', 'pcp-region').attr('data-region-code', row => row.code)
    .on('pointerenter', (_, row) => highlightRegion(row.code))
    .on('pointerleave', () => highlightRegion(null))
    .on('click', (_, row) => {
      if (row.code !== selectedCode) selectRegion(row.code, row);
    });
  lines.append('title').text(row => row.name + ' · ' + row.country);
  const selected = svg.append('path').attr('class', 'pcp-selected');
  const comparison = svg.append('path').attr('class', 'pcp-comparison');
  markerLayer.raise();
  const paths = new Map();
  let hoveredCode = null;
  function compare(code) {
    hoveredCode = code;
    comparison.attr('d', paths.get(code) ?? null);
    const other = regions.get(code);
    svg.classed('comparing', Boolean(other));
    for (const { name, value, difference, marker, y } of bars) {
      const score = other?.scoresByName[name];
      const color = comparisonColor(current, other, name);
      marker.attr('display', score == null ? 'none' : null);
      if (score != null) {
        marker.attr('cy', y(score)).style('fill', color || 'var(--heading)');
      }
      if (!color || value == null || score == null) {
        difference.attr('height', 0);
        continue;
      }
      difference.attr('y', Math.min(y(value), y(score)))
        .attr('height', Math.abs(y(score) - y(value))).attr('fill', color);
    }
  }

  function draw() {
    const width = svg.node().clientWidth;
    if (!width) return;
    svg.attr('viewBox', `0 0 ${width} ${height}`);
    const x = d3.scalePoint().domain(names).range(baseMeasures ? [80, width - 22] : [44, width - 38]);
    for (const { name, marker } of bars) marker.attr('cx', x(name));
    axes.attr('transform', name => `translate(${x(name)},0)`);
    if (!baseMeasures) {
      axes.select('.pcp-dimension-label').attr('transform', function() {
        const width = this.getBBox().width;
        const scale = Math.min(1, (x.step() - 5) / width);
        return `translate(${-width * scale / 2},${swarmHeight + 17}) scale(${scale})`;
      });
    }
    lines.attr('d', row => {
      let path = '';
      let connected = false;
      names.forEach((name, i) => {
        const value = row.scoresByName[name];
        const y = scales.get(name);
        if (value == null) {
          connected = false;
          return;
        }
        // A single observation between gaps needs a visible mark of its own.
        if (!connected && row.scoresByName[names[i + 1]] == null) {
          path += `M${x(name) - 2},${y(value)}h4`;
        } else {
          path += `${connected ? 'L' : 'M'}${x(name)},${y(value)}`;
        }
        connected = true;
      });
      paths.set(row.code, path);
      return path;
    });
    selected.attr('d', paths.get(selectedCode) ?? null);
    compare(hoveredCode);
  }
  const observer = new ResizeObserver(draw);
  observer.observe(svg.node());
  signal.addEventListener('abort', () => observer.disconnect(), { once: true });
  return compare;
}

export async function renderProfile(container, code, url, packSwarm, signal, highlightRegion, preview, selectRegion, ranks) {
  const source = await loadScores(url);
  const rows = ranks ? rankedRows(source) : source;
  const rankCounts = rows[0]?.rankCounts;
  if (signal.aborted) return;
  if (!rows.length) {
    container.textContent = 'No regional SDHD scores available.';
    return;
  }

  const regions = new Map(rows.map(row => [row.code, row]));
  container.replaceChildren();
  const panel = d3.select(container);
  const summary = panel.append('div').attr('class', 'sdhd-summary');
  const glyph = summary.append('svg');
  const overall = summary.append('div');
  const detail = panel.append('p');
  const pcp = panel.append('div').attr('class', 'sdhd-pcp');
  const compareLines = drawParallelCoordinates(pcp, regions, code, signal, highlightRegion, selectRegion);
  const measurePcp = panel.append('div').attr('class', 'sdhd-pcp sdhd-pcp-measures');
  const compareMeasureLines = drawParallelCoordinates(measurePcp, regions, code, signal, highlightRegion, selectRegion, true);
  const controls = panel.append('div').attr('class', 'sdhd-view-controls');
  const explanation = controls.append('span');
  const toggle = controls.append('button').attr('type', 'button');
  const histogramToggle = controls.append('button').attr('type', 'button');
  const expandAll = controls.append('button').attr('type', 'button');
  const bars = panel.append('div').attr('class', 'sdhd-bars');
  const grid = panel.append('div').attr('class', 'sdhd-columns');
  const left = grid.append('div').attr('class', 'sdhd-domains');
  const center = grid.append('div').attr('class', 'sdhd-dimensions');
  const right = grid.append('div').attr('class', 'sdhd-measures');
  const buttons = new Map();
  const groups = new Map();
  const caption = ranks
    ? ''
    : rows.some(p => p.code === code)
    ? `Highlighted among ${rows.length} regions. SDHD, domains and dimensions use a 0–1 scale. Measures use their original units. N/A marks missing values.`
    : `No SDHD score for ${code}. Showing all ${rows.length} scored regions.`;
  detail.text(caption);
  const format = d3.format('.3f');
  const compareGlyph = drawDomainGlyph(glyph, regions.get(code), regions.size, preview);
  const comparisons = new Map();
  const expanded = container.expandedDimensions ??= new Set();
  const compareBars = drawDomainBars(bars, regions.get(code), regions, expandAll, expanded, preview);
  function setHistograms(visible) {
    container.dataset.histograms = visible ? 'shown' : 'hidden';
    bars.classed('hide-histograms', !visible);
    histogramToggle.text(visible ? 'Hide histograms' : 'Show histograms');
  }
  histogramToggle.on('click', () => setHistograms(container.dataset.histograms === 'hidden'));
  setHistograms(container.dataset.histograms !== 'hidden');
  function setView(view) {
    const showBars = view === 'bars';
    container.dataset.view = view;
    grid.property('hidden', showBars);
    bars.property('hidden', !showBars);
    histogramToggle.property('hidden', !showBars);
    expandAll.property('hidden', !showBars);
    toggle.text(showBars ? 'Show beeswarms' : 'Show bars');
    explanation.text(showBars
      ? 'Select a domain, dimension or glyph square to map its score. Use + to show individual measures. Dashed lines and ticks mark regional medians.'
      : 'Select a domain, then a dimension to explore its measures.');
  }
  toggle.on('click', () => setView(container.dataset.view === 'bars' ? 'swarms' : 'bars'));
  setView(container.dataset.view || 'bars');
  let hovered = null;

  function compare(otherCode) {
    const other = otherCode !== code && regions.get(otherCode);
    const next = other ? other.code : null;
    if (hovered === next) return other;
    hovered = next;
    compareGlyph(other || null);
    compareBars(hovered);
    compareLines(hovered);
    compareMeasureLines(hovered);
    for (const update of comparisons.values()) update(hovered);
    detail.text(other
      ? `${other.name} · ${other.code} · SDHD ${rankLabel(other, 'SDHD')} ${rankPercent(other, 'SDHD', regions.size)}${ranks ? '' : ' · ' + format(other.value)}. ${container.dataset.view === 'bars' ? 'Circles mark the hovered region’s position. ' : ''}`
      : caption);
    return other;
  }

  function addSwarm(host, name, points, compact) {
    const byCode = new Map(points.map(p => [p.code, p]));
    const selected = byCode.get(code);
    const scored = points.filter(p => p.value !== null)
      .sort((a, b) => a.value - b.value || a.code.localeCompare(b.code));
    const missing = points.filter(p => p.value === null);
    const unit = measureUnits.get(name);
    const reading = p => ranks ? rankLabel(p, name) : formatReading(p?.value, unit);
    const describe = p => [p.name, p.country, p.code, name, rankLabel(p, name), rankPercent(p, name, regions.size), ranks ? null : reading(p)].filter(Boolean).join(' · ');
    const heading = host.append(compact ? 'h3' : 'h2');
    const domain = domains.includes(name);
    if (domain || measures[name]) {
      const button = heading.append('button').attr('type', 'button')
        .attr('aria-pressed', 'false').attr('title', (domain ? 'Show dimensions for ' : 'Show measures for ') + name)
        .on('click', () => domain ? showDimensions(name) : showMeasures(name));
      buttons.set(name, button);
      if (domain) domainLabel(button, name);
      else button.text(name);
      showReading(button.append('span'), selected, name, selected?.value, regions.size);
    } else {
      showReading(heading.text(name).append('span'), selected, name, selected?.value, regions.size);
    }
    const svg = host.append('svg').attr('role', 'img')
      .attr('aria-label', `${name}: ${reading(selected)} for ${code}. ${scored.length} scores, ${missing.length} missing.`);

    function draw() {
      const width = host.node().clientWidth;
      if (!width) return;
      const height = compact ? 56 : swarmHeight;
      const x = d3.scaleLinear().range(compact ? [ranks ? 42 : 34, width - 10] : [18, width - 18]);
      if (!ranks && unit && scored.length) {
        const [min, max] = d3.extent(scored, p => p.value);
        if (min !== 0 || max !== 0) x.domain([Math.min(0, min), Math.max(0, max)]).nice(3);
        x.range([42, width - 20]);
      }
      for (const point of scored) point.x = x(point.value);
      const diameter = packSwarm(scored, height, compact ? 5 : 9);
      for (const point of scored) point.y = height / 2 + point.offset * diameter;
      svg.attr('viewBox', `0 0 ${width} ${height + (compact ? 24 : swarmAxisSpace)}`);
      svg.selectAll('*').remove();
      if (selected?.value != null) {
        const zero = x(0);
        svg.append('rect').attr('class', 'swarm-value-bar')
          .attr('x', Math.min(zero, selected.x))
          .attr('width', Math.abs(selected.x - zero))
          .attr('height', height);
      }
      const difference = svg.append('rect').attr('class', 'swarm-difference')
        .attr('height', height).attr('pointer-events', 'none');
      const median = d3.median(scored, p => p.value);
      if (median != null) {
        svg.append('line').attr('x1', x(median)).attr('x2', x(median))
          .attr('y1', height - 7).attr('y2', height + 4)
          .attr('class', 'median-line')
          .classed('median-below-selected', selected?.value != null && median < selected.value)
          .append('title').text('Regional median: ' + (rankCounts ? positionLabel(median, rankCounts[name]) : formatReading(median, unit)));
      }
      const axis = d3.axisBottom(x).tickSizeOuter(0);
      let missingRadius = 1.5;
      if (compact) {
        axis.tickSize(3);
        if (unit) axis.ticks(width < 180 ? 2 : 3, '~s');
        else axis.tickValues([0, .5, 1]).tickFormat(d3.format('~g'));
        // Keep missing observations separate from genuine zeros.
        const cols = Math.min(5, Math.max(1, missing.length));
        const lines = Math.ceil(missing.length / cols);
        const spacing = Math.min(4, (height - 6) / Math.max(1, lines));
        missingRadius = Math.min(missingRadius, spacing * .75);
        missing.forEach((point, i) => {
          point.x = 12 + (i % cols - (cols - 1) / 2) * 4;
          point.y = height / 2 + (Math.floor(i / cols) - (lines - 1) / 2) * spacing;
        });
        svg.append('line').attr('x1', 24).attr('x2', 24).attr('y2', height).attr('stroke', 'var(--border)');
        svg.append('text').attr('x', 12).attr('y', height + 18).attr('text-anchor', 'middle')
          .attr('font-size', 10).attr('fill', 'currentColor').text('N/A');
      } else {
        axis.ticks(width < 360 ? 4 : 10);
      }
      if (ranks) {
        const count = rankCounts[name];
        const ticks = compact || width < 360 ? 2 : 4;
        axis.tickValues(d3.range(ticks + 1).map(i => (1 + (count - 1) * i / ticks) / count))
          .tickFormat(position => positionLabel(position, count));
      }
      svg.append('g').attr('class', unit && !ranks ? 'measure-axis' : 'score-axis')
        .attr('transform', `translate(0,${height + 5})`).call(axis);
      const dots = svg.selectAll('circle').data(points).join('circle')
        .classed('missing', p => p.value === null)
        .attr('cx', p => p.x).attr('cy', p => p.y)
        .attr('r', p => p.value === null ? missingRadius : diameter * .45)
        .style('cursor', 'pointer')
        .on('click', (event, point) => {
          // A dot selects a region. Only the surrounding plot pins the map.
          event.stopPropagation();
          if (point.code !== code) selectRegion(point.code, point);
        })
        .on('pointerenter', (_, point) => {
          highlightRegion(point.code);
          detail.text(describe(point));
        })
        .on('pointerleave', () => {
          highlightRegion(null);
          detail.text(caption);
        });
      dots.append('title').text(describe);
      dots.filter(p => p === selected).raise().classed('selected', true)
        .attr('r', compact ? 3.5 : Math.max(4, diameter * .72));

      // A separate ring leaves the original dot and its pointer target in place.
      const ring = svg.append('circle').attr('class', 'swarm-comparison')
        .attr('r', compact ? 5 : 6).attr('pointer-events', 'none');
      function update(otherCode) {
        const other = byCode.get(otherCode);
        ring.attr('display', other ? null : 'none');
        if (other) ring.attr('cx', other.x).attr('cy', other.y);
        if (selected?.value == null || other?.value == null) {
          difference.attr('width', 0);
          return;
        }
        difference.attr('x', Math.min(selected.x, other.x))
          .attr('width', Math.abs(other.x - selected.x))
          .attr('fill', comparisonColor(selected, other, name) || 'var(--muted)');
      }
      comparisons.set(name, update);
      update(hovered);
    }

    const observer = new ResizeObserver(draw);
    observer.observe(host.node());
    signal.addEventListener('abort', () => observer.disconnect(), { once: true });
  }

  function addCompact(host, name) {
    const plot = colorPlot(host.append('div'), name);
    if (measureIds.has(name)) mapControl(plot, name, preview);
    addSwarm(plot, name, rows.map(p => ({ ...p, value: p.scoresByName[name] })), true);
  }

  function showGroup(host, key, names) {
    if (!groups.has(key)) {
      const group = host.append('div').attr('class', 'sdhd-domains')
        .attr('role', 'group').attr('aria-label', key);
      groups.set(key, group);
      for (const name of names) addCompact(group, name);
    }
    groups.get(key).property('hidden', false);
  }

  function showMeasures(dimension) {
    const previous = container.dataset.dimension;
    groups.get(previous)?.property('hidden', true);
    buttons.get(previous)?.attr('aria-pressed', false);
    container.dataset.dimension = dimension;
    buttons.get(dimension).attr('aria-pressed', true);
    showGroup(right, dimension, Object.values(measures[dimension]));
  }

  function showDimensions(domain) {
    const previous = container.dataset.domain;
    if (previous !== domain) {
      groups.get(previous)?.property('hidden', true);
      buttons.get(previous)?.attr('aria-pressed', false);
      const oldDimension = container.dataset.dimension;
      groups.get(oldDimension)?.property('hidden', true);
      buttons.get(oldDimension)?.attr('aria-pressed', false);
      delete container.dataset.dimension;
    }
    container.dataset.domain = domain;
    buttons.get(domain).attr('aria-pressed', true);
    showGroup(center, domain, dimensions[domain]);
    if (container.dataset.dimension) showMeasures(container.dataset.dimension);
  }

  mapControl(overall, 'SDHD', preview);
  addSwarm(overall, 'SDHD', rows.map(p => ({ ...p })), false);
  for (const name of domains) addCompact(left, name);
  if (buttons.has(container.dataset.domain)) showDimensions(container.dataset.domain);
  return compare;
}
