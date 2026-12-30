'use strict';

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
  function computeOrder(selectedYears) {
    // Match the same year and counterpart in every profile, including missing slots.
    const byCountry = countries.map(() => []);
    const byMeasure = columns.map(() => []);
    for (const y of selectedYears) {
      countries.forEach((code, r) => columns.forEach((col, c) => {
        const value = normalized(col, y, code);
        byCountry[r].push(value);
        byMeasure[c].push(value);
      }));
    }
    const measureDistances = profileDistances(byMeasure);
    return {
      rows: similarityOrder(byCountry),
      cols: similarityOrder(byMeasure, measureDistances),
      measureDistances,
    };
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
  const layouts = new Map();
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
    const distances = profileDistances(matrix);
    if (plottedYear !== year) {
      if (!layouts.has(year)) layouts.set(year, metricMDS(distances));
      const points = layouts.get(year);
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
      distances: order.measureDistances, basis: basis ?? 'All years',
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

fetch('../../data/analysis/heatmap.json')
  .then(response => {
    if (!response.ok) throw new Error('Country data unavailable');
    return response.json();
  })
  .then(renderHeatmap)
  .catch(error => { document.getElementById('counts').textContent = error.message; });
