import { loadSpesColors } from './spes-indicators.js?v=sdhd3';
let scores;
// The classification is authoritative. The display labels below also fix the
// order of axes so they remain comparable as the slider changes year.
const classification = await d3.text(new URL('../../data/manual/measure_classification.csv',import.meta.url));
const tags = new Map(d3.csvParse(classification.slice(classification.indexOf('\n')+1))
  .filter(row => row['SPES-Dimension']).map(row => [row.measure,row]));
const dimensions = {};
const iconLinks = new Map();
const atlasRoot = new URL('../../', import.meta.url);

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

export const displayLabels = {
  GDP: 'GDP per capita', Employment_20_64: 'Employment (ages 20–64)', HHIncome: 'Disposable income',
  GERD: 'R&D expenditure', Patent: 'Patent applications', EmpTech: 'Knowledge-intensive employment',
  LifeExp: 'Life expectancy', InfMort: 'Infant mortality', UnmetHealth: 'Unmet healthcare needs',
  AROP: 'Poverty risk', MatDepr: 'Material deprivation', LTUnemp: 'Long-term unemployment',
  Education: 'Tertiary education', EarlyLeave: 'Early school leaving', AdultLearn: 'Lifelong learning',
  AirPollution: 'PM2.5 concentration', Emissions: 'Greenhouse gas emissions', ResourceProductivity: 'Domestic material consumption',
  Renewable: 'Renewable energy', Recycling: 'Recycling', EnergyProductivity: 'Energy efficiency',
  QualityGov: 'Government quality', Participation: 'Electoral participation', Dim4: 'Institutional impartiality',
  Crimes: 'Recorded crimes', Corruption: 'Perceived corruption', OECD_Regional: 'Homicide rate',
};
const measures = {};
for (const [id,label] of Object.entries(displayLabels)) {
  const row = tags.get(id);
  if (!row) continue;
  const domain = row['SPES-Domain'];
  const dim = row['SPES-Dimension'].replace('Economic opportunities','Economic opportunity');
  const children = dimensions[domain] ??= [];
  if (!children.includes(dim)) children.push(dim);
  (measures[dim] ??= {})[id] = label;
}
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
export const profileColors = await loadSpesColors();
const palette = new Map(profileColors.map(row => [row.id, row.color]));

const fields = [...domains, ...Object.values(dimensions).flat()].map(name => [
  name, 'spes-' + (domains.includes(name) ? 'domain-' : 'dimension-') + name.toLowerCase().replaceAll(' ', ''),
]);

const scoreIds = new Map(fields);
export const scoreNames = new Map(fields.map(([name, id]) => [id, name]));

for (const group of Object.values(measures)) {
  for (const [id, label] of Object.entries(group)) {
    fields.push([label]);
    measureUnits.set(label, units[id]);
  }
}

// Join the fourteen annual files once. Explicit readings are retained
// separately so a national substitute never becomes an observed map value.
async function annualScores() {
  const colors = profileColors;
  const labels = new Map([...measureIds].map(([label,id]) => [id,label]));
  const indices = colors.filter(r => r.type !== 'measure');
  for (const row of indices) {
    const name = row.type === 'total' ? 'SDHD' : scoreNames.get(row.id.replaceAll('_','-'));
    if (row.icon) iconLinks.set(name, row.icon.startsWith('#') ? row.icon : new URL(row.icon, atlasRoot).href);
  }
  const years = new Map();
  await Promise.all(indices.map(async index => {
    const name = index.type === 'total' ? 'SDHD' : scoreNames.get(index.id.replaceAll('_','-'));
    if (!name) throw new Error('Unrecognized SPES index '+index.id);
    const rows = await d3.csv(new URL('data/spes/'+index.id+'.csv', atlasRoot));
    const components = rows.columns.filter(key => key.endsWith('_score')).map(key => key.slice(0,-6));
    const national = new Map(rows.filter(r => r.NUTS_ID.length === 2).map(r => [r.Year+r.NUTS_ID,r]));
    for (const r of rows) {
      const code = r.NUTS_ID;
      if (code.length !== 4 && code.length !== 2) continue;
      if (!years.has(+r.Year)) years.set(+r.Year,new Map());
      const group = years.get(+r.Year);
      if (!group.has(code)) group.set(code,{code,scoresByName:{},ranks:{},substituted:new Set()});
      const point = group.get(code);
      point.ranks[name] = r.rank;
      if (index.type === 'total') {
        Object.assign(point,{name:r.NUTS_NAME,country:r.country,value:r.value ? +r.value : null});
      } else point.scoresByName[name] = r.value ? +r.value : null;
      for (const key of components) {
        const label = labels.get(key);
        point.ranks[label] = r[key+'_rank'];
        let raw = r[key+'_raw'];
        if (r[key+'_source'] === 'national_fallback') {
          point.substituted.add(label);
          raw = national.get(r.Year+code.slice(0,2).replace('GR','EL'))?.[key+'_raw'];
        }
        point.scoresByName[label] = raw && r[key+'_score'] ? +raw : null;
      }
    }
  }));
  // Keep the two populations separate for ranks, axis ranges and medians.
  function population(group, length) {
    const rows = [...group.values()].filter(r => r.code.length === length && r.value != null)
      .sort((a,b) => a.code.localeCompare(b.code));
    const counts = Object.fromEntries(['SDHD',...fields.map(([name]) => name)].map(name =>
      [name, rows.filter(row => Number(row.ranks[name]) > 0).length]));
    for (const row of rows) row.counts = counts;
    return rows;
  }
  for (const [year,group] of years) {
    years.set(year, {regions: population(group, 4), countries: population(group, 2)});
  }
  return years;
}

export async function loadScores(year, level = 'regions') {
  scores ??= annualScores().catch(error => { scores = null; throw error; });
  return (await scores).get(+year)?.[level] || [];
}

// Keep the cached observations intact. In rank view, every plot uses the
// fraction of ranked positions at or below this position, including ties.
const rankCache = new WeakMap();
export function rankedRows(rows) {
  if (rankCache.has(rows)) return rankCache.get(rows);
  const counts = rows[0]?.counts;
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

// A measure and a dimension can share a name (e.g. Innovation).
// Match the CSV's stable IDs rather than indexing colors by display text.
function colorId(name) {
  return scoreIds.get(name)?.replaceAll('-', '_') ?? measureIds.get(name);
}

function colorPlot(selection, name) {
  const id = colorId(name);
  return selection.classed('sdhd-plot', true).attr('data-color-id', id)
    .style('--series-color', palette.get(id));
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
    if (value != null && !row.substituted.has(name)) values.set(row.code, { code: row.code, value });
  }
  return {
    id, name, unit, values, ...(score ? { min: 0, max: 1 } : {}), format: value => formatReading(value, unit),
    color: palette.get(colorId(name)),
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

const ordinalRules = new Intl.PluralRules('en', { type: 'ordinal' });
const ordinalSuffix = { one: 'st', two: 'nd', few: 'rd', other: 'th' };

function rankLabel(region, name) {
  const rank = region?.ranks[name];
  return rank ? ordinal(rank) : 'Unranked';
}

function rankPercent(region, name, total) {
  const rank = region?.ranks[name];
  total = region?.rankCounts?.[name] ?? region?.counts?.[name] ?? total;
  return rank && total ? '(' + (100 * rank / total).toFixed(1) + '%)' : '';
}

function showReading(element, region, name, value, total) {
  element.append('b').attr('class', 'sdhd-rank').text(rankLabel(region, name));
  const percent = rankPercent(region, name, total);
  if (percent) element.append('small').attr('class', 'sdhd-percent')
    .attr('title', 'Rank divided by ' + (region?.rankCounts?.[name] ?? region?.counts?.[name] ?? total) + ' regions').text(percent);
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

const swarmHeight = 94;
const swarmAxisSpace = 32;

function drawParallelCoordinates(host, regions, selectedCode, signal, highlightRegion, selectRegion, preview, domain = null) {
  const rows = [...regions.values()];
  const current = regions.get(selectedCode);
  const countries = rows[0].code.length === 2;
  const top = 6;
  const barWidth = 13;
  const scales = new Map();
  const bars = [];
  const baseMeasures = Boolean(domain);
  const names = domain
    ? dimensions[domain].flatMap(dimension => Object.values(measures[dimension]))
    : Object.values(dimensions).flat();
  const ranks = Boolean(rows[0].rankCounts);
  const raw = baseMeasures && !ranks;
  const subject = baseMeasures ? `${names.length} ${domain} measures` : 'nine SPES dimensions';
  const svg = host.append('svg').attr('role', 'group')
    .attr('aria-label', `${countries ? 'Country' : 'Regional'} ${ranks ? 'ranks' : 'values'} across ${subject}. Hatched axes and gaps indicate missing data.`);
  const bracketHeight = domain ? 70 : 0;
  const brackets = svg.selectAll('.pcp-bracket').data(dimensions[domain] ?? [])
    .join('g').attr('class', 'pcp-bracket');
  brackets.each(function(name) {
    const group = colorPlot(d3.select(this), name);
    mapControl(group, name, preview);
    group.append('rect').attr('fill', 'transparent').attr('y', -bracketHeight).attr('height', bracketHeight);
    group.append('path').attr('stroke', 'var(--plot-color)');
    appendIcon(group, name, 19, 'var(--plot-color)', 2);
    group.append('text').attr('text-anchor', 'middle');
  });
  const markerLayer = svg.append('g').attr('pointer-events', 'none');
  const axisLayer = svg.append('g');
  const axes = axisLayer.selectAll('g').data(names).join('g');
  axes.each(function(name) {
    const axis = colorPlot(d3.select(this), name);
    mapControl(axis, name, preview);
    axis.on('focus.map', () => preview(scoreIds.get(name) ?? measureIds.get(name)))
      .on('blur.map', () => preview(null));
    const value = current?.scoresByName[name];
    const y = d3.scaleLinear().range([swarmHeight, top]);
    if (raw) y.domain(measureRange(regions, name));
    scales.set(name, y);
    const bar = axis.append('g').attr('transform', `translate(${-barWidth / 2},0)`);
    const reading = ranks ? rankLabel(current, name) : formatReading(value, measureUnits.get(name));
    bar.append('title').text(`${name}: ${reading}`);
    const track = bar.append('rect').attr('class', 'pcp-track').attr('width', barWidth).attr('y', top)
      .attr('height', swarmHeight - top).attr('fill', 'var(--track)');
    if (value != null) {
      bar.append('rect').attr('width', barWidth).attr('y', Math.min(y(0), y(value)))
        .attr('height', Math.abs(y(0) - y(value))).attr('fill', 'var(--plot-color)');
    }
    if (y(0) < swarmHeight) {
      bar.append('rect').attr('width', barWidth).attr('height', 1).attr('y', y(0)).attr('fill', 'var(--heading)');
    }
    const difference = bar.append('rect').attr('width', barWidth);
    const marker = markerLayer.append('circle').attr('class', 'pcp-marker')
      .attr('r', 5).attr('display', 'none');
    const median = d3.median(rows, row => row.scoresByName[name]);
    const tick = median == null ? null : bar.append('line')
      .attr('class', 'median-line pcp-median').attr('pointer-events', 'none')
      .attr('x1', 0).attr('x2', barWidth).attr('y1', y(median)).attr('y2', y(median));
    bars.push({ name, value, difference, marker, y, track, median, tick });
    const caption = axis.append('g').attr('class', 'pcp-label');
    caption.append('line').attr('y1', swarmHeight).attr('stroke', 'var(--plot-color)').attr('opacity', .5);
    if (!baseMeasures) appendIcon(caption, name, 18, 'var(--plot-color)', 2)
      .attr('x', -9).attr('y', swarmHeight + 5);
    caption.append('text').attr('text-anchor','middle');
    caption.append('title').text(name + ': ' + reading);
    axis.append('rect').attr('x', -barWidth/2).attr('y', top)
      .attr('width',barWidth).attr('height',swarmHeight-top).attr('fill','transparent')
      .append('title').text(name + ': ' + reading);
  });
  const ends = svg.append('g').attr('class', 'pcp-scale');
  ends.append('text').attr('y', top + 8).text(ranks ? '1st' : raw ? 'Max' : '1');
  ends.append('text').attr('y', swarmHeight).text(ranks ? 'Last' : raw ? 'Min' : '0');

  const tip = host.append('div').attr('class', 'pcp-tooltip').attr('role', 'tooltip')
    .property('hidden', true).node();
  function moveTip(event) {
    const { clientX: x, clientY: y } = event;
    const left = x + 12 + tip.offsetWidth > innerWidth - 8 ? x - tip.offsetWidth - 12 : x + 12;
    const top = y + 12 + tip.offsetHeight > innerHeight - 8 ? y - tip.offsetHeight - 12 : y + 12;
    tip.style.left = Math.max(8, left) + 'px';
    tip.style.top = Math.max(8, top) + 'px';
  }
  const lines = svg.append('g').selectAll('path').data(rows).join('path')
    .attr('class', 'pcp-region').attr('data-region-code', row => row.code)
    .on('pointerenter', (event, row) => {
      highlightRegion(row.code);
      tip.textContent = countries ? row.name || row.code : [row.name || row.code, row.country].filter(Boolean).join(' · ');
      tip.hidden = false;
      moveTip(event);
    })
    .on('pointermove', moveTip)
    .on('pointerleave pointercancel', () => {
      tip.hidden = true;
      highlightRegion(null);
    })
    .on('click', !selectRegion ? null : (_, row) => {
      tip.hidden = true;
      if (row.code !== selectedCode) selectRegion(row.code, row);
    });
  const selected = svg.append('path').attr('class', 'pcp-selected');
  const comparison = svg.append('path').attr('class', 'pcp-comparison');
  axisLayer.raise();
  markerLayer.raise();
  const paths = new Map();
  let hoveredCode = null;
  function compare(code) {
    hoveredCode = code;
    const other = regions.get(code);
    // A neutral track is not a missing value when no region is in focus.
    for (const { name, track, median, tick } of bars) {
      const reading = (current ?? other)?.scoresByName[name];
      tick?.classed('median-below-selected', reading != null &&
        median >= Math.min(0, reading) && median <= Math.max(0, reading));
      const missing = median == null || (current && current.scoresByName[name] == null)
        || (other && other.scoresByName[name] == null);
      track.attr('fill', missing ? 'url(#no-data-hatch)' : 'var(--track)');
    }
    // Without a pinned region, the hovered profile supplies the line and bars.
    if (!selectedCode) {
      selected.attr('d', paths.get(code) ?? null);
      for (const { name, difference, y } of bars) {
        const score = other?.scoresByName[name];
        difference.attr('fill', 'var(--plot-color)')
          .attr('y', score == null ? y(0) : Math.min(y(0), y(score)))
          .attr('height', score == null ? 0 : Math.abs(y(0) - y(score)));
      }
      return;
    }
    comparison.attr('d', paths.get(code) ?? null);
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

  let drawnWidth;
  function draw() {
    const width = svg.node().clientWidth;
    if (!width || width === drawnWidth) return;
    drawnWidth = width;
    const stagger = (width - 22) / names.length < 74;
    const x = d3.scalePoint().domain(names).padding(stagger ? 1 : .5).range([22, width]);
    const available = x.step() * (stagger ? 2 : 1) - 6;
    let bottom = swarmHeight;
    for (const { name, marker } of bars) marker.attr('cx', x(name));
    axes.attr('transform', name => `translate(${x(name)},0)`);
    brackets.each(function(name) {
      const group = d3.select(this);
      const positions = Object.values(measures[name]).map(x);
      const first = positions[0], last = positions.at(-1);
      const center = (first + last) / 2;
      const span = last - first + x.step() - 6;
      group.select('rect').attr('x', center - span / 2).attr('width', span);
      group.select('path').attr('d', `M${first},-9H${last}` + positions.map(px => `M${px},-9v9`).join(''));
      const label = group.select('text').attr('transform', null).text(name);
      if (label.node().getComputedTextLength() > span && name.includes(' ')) {
        const [head, ...tail] = name.replace(' and ', ' & ').split(' ');
        label.text('');
        label.append('tspan').attr('x', 0).attr('y', -15).text(head);
        label.append('tspan').attr('x', 0).text(tail.join(' ')).attr('y', 0);
      }
      const bounds = label.node().getBBox();
      const scale = Math.min(1, span / bounds.width);
      group.select('use').attr('x', center - 9.5).attr('y', -17 + bounds.y * scale - 22);
      label.attr('transform', `translate(${center},-17) scale(${scale})`);
    });
    // Stagger narrow axes so adjacent labels can each use two columns.
    for (const lane of [0, 1]) {
      const start = lane ? bottom + 7 : swarmHeight + (baseMeasures ? 8 : 26);
      axes.filter((_, i) => (stagger ? i % 2 : 0) === lane).each(function(name) {
        const caption = d3.select(this).select('.pcp-label');
        const label = caption.select('text').text('');
        const words = name.replace(' and ', ' & ').split(' ');
        let y = start + 12;
        const line = () => label.append('tspan').attr('x', 0).attr('y', y);
        let span = line();
        for (let word of words) {
          const prior = span.text();
          span.text(prior ? prior + ' ' + word : word);
          if (span.node().getComputedTextLength() <= available) continue;
          if (prior) {
            span.text(prior);
            y += 14;
            span = line().text(word);
          }
          while (span.node().getComputedTextLength() > available && word.length > 3) {
            let at = word.length - 2;
            while (at > 2 && span.text(word.slice(0,at)+'-').node().getComputedTextLength() > available) at--;
            span.text(word.slice(0,at)+'-');
            word = word.slice(at);
            y += 14;
            span = line().text(word);
          }
        }
        caption.select('line').attr('y2', baseMeasures ? start - 2 : swarmHeight + 3);
        bottom = Math.max(bottom, y + 5);
      });
      if (!stagger) break;
    }
    svg.attr('viewBox', `0 ${-bracketHeight} ${width} ${bottom + bracketHeight}`);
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
  const observer = new ResizeObserver(() => requestAnimationFrame(() => { if (!signal.aborted) draw(); }));
  draw();
  observer.observe(svg.node());
  signal.addEventListener('abort', () => observer.disconnect(), { once: true });
  return compare;
}

export function drawProfilePlots(panel, regions, code, signal, highlightRegion, selectRegion, previewMap, openMeasure, year, measureLabel) {
  // Hover previews just the map. Activating a PCP control opens the full page.
  const preview = (id, activate) => activate ? openMeasure(id) : previewMap(id);
  const pcp = panel.append('div').attr('class', 'sdhd-pcp');
  const compareLines = drawParallelCoordinates(pcp, regions, code, signal, highlightRegion, selectRegion, preview);
  const domainGrid = panel.append('div').attr('class', 'domain-pcp-grid');
  const compareDomains = domains.map(domain => {
    const widget = domainGrid.append('section').attr('class', 'widget domain-pcp');
    const title = colorPlot(widget.append('h3').attr('class', 'widget-title'), domain);
    domainLabel(title, domain);
    mapControl(title, domain, preview);
    const subtitle = widget.append('p').attr('class', 'widget-subtitle');
    subtitle.append('span').attr('class', 'widget-measure').text(measureLabel || regions.get(code)?.name || code);
    const countryData = regions.keys().next().value.length === 2;
    subtitle.node().append(' · ');
    subtitle.append('span').attr('class', 'widget-level').text(countryData ? 'Country data' : 'Regional data');
    subtitle.node().append(' · ');
    subtitle.append('span').attr('class', 'widget-year').text(year);
    widget.append('p').attr('class', 'widget-description')
      .text(`Each line connects the measures grouped under ${new Intl.ListFormat('en').format(dimensions[domain].map(name => name.toLowerCase()))}.`);
    const plot = widget.append('div').attr('class', 'sdhd-pcp sdhd-pcp-measures');
    return drawParallelCoordinates(plot, regions, code, signal, highlightRegion, selectRegion, preview, domain);
  });
  const dimensionAxes = pcp.selectAll('.sdhd-plot');
  domainGrid.selectAll('.pcp-bracket')
    .on('pointerenter.axis focus.axis', (_, name) => {
      dimensionAxes.classed('linked-dimension', dimension => dimension === name);
    })
    .on('pointerleave.axis blur.axis', () => dimensionAxes.classed('linked-dimension', false));

  return hovered => {
    compareLines(hovered);
    for (const update of compareDomains) update(hovered);
  };
}

export async function renderProfile(container, code, year, packSwarm, signal, highlightRegion, preview, selectRegion, ranks, openMeasure) {
  const source = await loadScores(year);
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
  const comparePlots = drawProfilePlots(panel, regions, code, signal, highlightRegion, selectRegion, preview, openMeasure, year);
  const controls = panel.append('div').attr('class', 'sdhd-view-controls');
  const explanation = controls.append('span');
  const toggle = controls.append('button').attr('type', 'button');
  const grid = panel.append('div').attr('class', 'sdhd-columns');
  const left = grid.append('div').attr('class', 'sdhd-domains');
  const center = grid.append('div').attr('class', 'sdhd-dimensions');
  const right = grid.append('div').attr('class', 'sdhd-measures');
  const buttons = new Map();
  const groups = new Map();
  const caption = ranks
    ? ''
    : rows.some(p => p.code === code)
    ? `${year} · Highlighted among ${rows.length} regions. SDHD, domains and dimensions use a 0–1 scale. Measures use their original units. N/A marks missing values.`
    : `No SDHD score for ${code}. Showing all ${rows.length} scored regions.`;
  detail.text(caption);
  const format = d3.format('.3f');
  const compareGlyph = drawDomainGlyph(glyph, regions.get(code), regions.size, preview);
  const comparisons = new Map();
  function showSwarms(visible) {
    container.dataset.view = visible ? 'swarms' : 'plots';
    grid.property('hidden', !visible);
    toggle.attr('aria-expanded', visible).text(visible ? 'Hide beeswarms' : 'Show beeswarms');
    explanation.text(visible ? 'Select a domain, then a dimension to explore its measures.' : '');
  }
  toggle.on('click', () => showSwarms(grid.property('hidden')));
  showSwarms(container.dataset.view === 'swarms');
  let hovered = null;

  function compare(otherCode) {
    const other = otherCode !== code && regions.get(otherCode);
    const next = other ? other.code : null;
    if (hovered === next) return other;
    hovered = next;
    compareGlyph(other || null);
    comparePlots(hovered);
    for (const update of comparisons.values()) update(hovered);
    detail.text(other
      ? `${other.name} · ${other.code} · SDHD ${rankLabel(other, 'SDHD')} ${rankPercent(other, 'SDHD', regions.size)}${ranks ? '' : ' · ' + format(other.value)}. Circles mark the hovered region’s position.`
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
      if (name === 'SDHD') {
        const label = heading.append('span').attr('class', 'domain-label');
        appendIcon(label.append('svg').attr('viewBox', '0 0 24 24').attr('aria-hidden', 'true'),
          name, 24, 'none', 0);
        label.append('span').text(name);
      } else heading.text(name);
      showReading(heading.append('span'), selected, name, selected?.value, regions.size);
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

    const observer = new ResizeObserver(() => requestAnimationFrame(() => { if (!signal.aborted) draw(); }));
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
