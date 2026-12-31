      const atlasRoot = new URL('../../', document.currentScript.src);
      const atlasUrl = path => new URL(path, atlasRoot).href;
      let measureName = '';
      let selectedMeasure;
      let COLOR_LOW;
      let COLOR_HIGH = '#9696f4';
      let VALUE_MIN;
      let VALUE_MAX;
      let COLOR_SCALE;
      let valueColumnName = '';
      let valueColumnIndex = -1;
      let csvUrl = '';
      let VALUE_SUFFIX = '';
      const regionSymbols = new WeakMap();
      const originalRegionNextSiblings = new WeakMap();
      let barCountries = [];
      let barExtent;
      let countryOutlineElements = new Map();
      let remoteRegionElements = new Map();
      let remoteOutlineElements = new Map();
      let remoteTooltipElements = new Map();
      let remoteRegionCountries = new Map();
      let remoteRegionDataCodes = new Map();
      let countryOnlyPage = false;
      const REMOTE_REGIONS = [
        { code: 'NO0B2', dataCode: 'NO0B', name: 'Svalbard', country: 'NO' },
        { code: 'PT20', name: 'Açores', country: 'PT' },
        { code: 'PT30', name: 'Madeira', country: 'PT' },
        { code: 'ES70', name: 'Canarias', country: 'ES' },
        { code: 'FRY3', name: 'Guyane', country: 'FR' },
        { code: 'FRY2', name: 'Martinique', country: 'FR' },
        { code: 'FRY1', name: 'Guadeloupe', country: 'FR' },
        { code: 'FRY5', name: 'Mayotte', country: 'FR' },
        { code: 'FRY4', name: 'La Réunion', country: 'FR' },
      ];

      function isCountryCode(code) {
        return !['NA', 'EU', 'EA'].includes(code) && /^[A-Za-z]{2}$/.test(code);
      }

      function isNutsRegionCode(code) {
        return /^(?!EU|EA)[A-Za-z]{2}[A-Za-z0-9]{2}$/.test(code);
      }

      function findMeasureValueIndexes(rows) {
        const metadataColumns = new Set([
          'nuts_id', 'year', 'nuts_level', 'nuts_label', 'nuts', 'nuts_name',
          'country', 'country_code', 'cntr_code', 'time_period', 'nuts1_id',
        ]);
        const headers = rows[0].map(header => header.trim().toLowerCase());
        const candidates = headers
          .map((header, index) => ({ header, index }))
          .filter(column => !metadataColumns.has(column.header));
        return candidates.filter(({ index }) => rows.slice(1).some(values => {
          const value = values[index]?.trim();
          return value && Number.isFinite(Number(value));
        })).map(column => column.index);
      }

      function findMeasureValueIndex(rows) {
        return findMeasureValueIndexes(rows)[0] ?? -1;
      }

      function parseCsv(text) {
        const rows = d3.csvParseRows(text);
        if (!rows.length) return rows;
        // Only expose observations to charts, never provenance, scores or ranks.
        const index = rows[0].includes('substitutions') && rows[0].includes('contributors');
        const keep = rows[0].flatMap((key,i) => (index
          ? ['NUTS_ID','Year','value'].includes(key) : !key.endsWith('_rank')) ? [i] : []);
        return rows.map(row => keep.map(i => row[i]));
      }

      const monochrome = () => document.documentElement.dataset.palette === 'mono';
      const legendCap = () => monochrome() ? 0 : 0.1;

      function interpolateMeasure(low, high) {
        // Keep the exact minimum, but don't interpolate through the canvas's blue hue.
        const neutral = d3.gray(d3.lab(low).l).formatHex();
        const ramp = d3.interpolateRgb(neutral, high);
        return t => t === 0 ? low : ramp(t);
      }

      function valueColor(value) {
        if (!monochrome() && (value < VALUE_MIN || value > VALUE_MAX)) return '#000000';
        return COLOR_SCALE(value);
      }

      const formatNumber = new Intl.NumberFormat('en-US', { maximumSignificantDigits: 21 }).format;
      const formatReading = new Intl.NumberFormat('en-US', {
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
      }).format;

      function createTruncationBadge(id, label) {
        const badge = document.createElement('div');
        badge.id = id;
        badge.className = 'truncated-axis-badge';
        badge.innerHTML = '<span class="truncated-axis-icon" aria-hidden="true">⚠</span>';
        badge.append(label);
        return badge;
      }

      function formatMeasureValue(value) {
        return `${formatReading(value)}${VALUE_SUFFIX}`;
      }

      function valueTextColor(value) {
        return document.documentElement.dataset.theme === 'bright' ? 'var(--text)' : valueColor(value);
      }

      function renderCoverageSummary(rows, countryOnly) {
        const headers = rows[0];
        const codeIndex = headers.indexOf('NUTS_ID');
        const yearIndex = headers.indexOf('Year');
        const countries = new Set();
        const regions = new Set();
        const years = new Set();
        const available = new Set();
        rows.slice(1).forEach(values => {
          const code = values[codeIndex]?.trim();
          const rawYear = values[yearIndex]?.trim();
          const yearNumber = Number(rawYear);
          if (!code || !rawYear || !Number.isFinite(yearNumber)) return;
          const year = String(yearNumber);
          if (isCountryCode(code)) countries.add(code);
          else if (isNutsRegionCode(code)) regions.add(code);
          else return;
          years.add(year);
          const raw = values[valueColumnIndex]?.trim();
          const hasValue = raw && Number.isFinite(Number(raw));
          if (hasValue) available.add(`${code}\u0000${year}`);
        });
        const orderedYears = [...years].sort((a, b) => Number(a) - Number(b));
        const allCodes = [...countries, ...regions];
        const colorForMissing = fraction => `hsl(${Math.round(120 * (1 - Math.max(0, Math.min(1, fraction))))}, 65%, 38%)`;
        const appendCells = (containerId, cells) => {
          const container = document.getElementById(containerId);
          container.replaceChildren();
          cells.forEach(cell => {
            const element = document.createElement('span');
            element.className = 'summary-heat-cell';
            element.style.backgroundColor = colorForMissing(cell.fraction);
            element.style.setProperty('--missing', cell.fraction * 100 + '%');
            element.title = cell.label;
            element.setAttribute('aria-label', cell.label);
            container.append(element);
          });
        };
        const yearCells = orderedYears.map(year => {
          const missing = allCodes.filter(code => !available.has(`${code}\u0000${year}`)).length;
          const fraction = allCodes.length ? missing / allCodes.length : 0;
          return { fraction, label: `${year}: ${(fraction * 100).toFixed(1)}% missing across ${countryOnly ? 'countries' : 'regions'}` };
        });
        appendCells('coverage-year-cells', yearCells);
        document.querySelector('#coverage-year-count').textContent = `(${orderedYears.length})`;

        const entityCells = codes => [...codes].sort().map(code => {
          const missing = orderedYears.filter(year => !available.has(`${code}\u0000${year}`)).length;
          const fraction = orderedYears.length ? missing / orderedYears.length : 0;
          return { fraction, label: `${code}: ${(fraction * 100).toFixed(1)}% of years missing` };
        });
        document.querySelector('.coverage-overview-countries').hidden = !countryOnly;
        document.querySelector('.coverage-overview-regions').hidden = countryOnly;
        const countryCells = entityCells(countries);
        const regionCells = entityCells(regions);
        appendCells('coverage-country-cells', countryCells);
        appendCells('coverage-region-cells', regionCells);
        const averageMissing = cells => cells.length ? cells.reduce((sum, cell) => sum + cell.fraction, 0) / cells.length : null;
        const formatFraction = fraction => fraction === null ? '—' : `${(fraction * 100).toFixed(1)}% missing`;
        document.querySelector('#coverage-country-summary').textContent = formatFraction(averageMissing(countryCells));
        document.querySelector('#coverage-region-summary').textContent = formatFraction(averageMissing(regionCells));
      }

      function editionForYear(editions, year) {
        return editions.findLast(edition => edition.year <= year) || editions[0];
      }

      function createMapLoader(countryOnly, countryEdition) {
        const cache = new Map();
        async function readSvg(file) {
          const text = await temporalText(file);
          const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
          if (doc.querySelector('parsererror')) throw new Error(`Invalid SVG: ${file}`);
          return doc.documentElement;
        }
        function cached(file, load) {
          if (!cache.has(file)) {
            cache.set(file, load(file).catch(error => {
              cache.delete(file);
              throw error;
            }));
          }
          return cache.get(file);
        }
        return edition => Promise.all([
          cached(countryOnly ? countryEdition.countries : edition.regions, readSvg),
          countryOnly ? null : cached(countryEdition.outlines, readSvg),
          cached(edition.names, file => temporalText(file).then(parseCsv)),
        ]);
      }

      async function temporalText(file) {
        const base = 'data/geo/geo-temporal/';
        const response = await fetch(atlasUrl(base + file));
        if (!response.ok) throw new Error(`Could not load ${file} (${response.status})`);
        return response.text();
      }

      function symbolRadius(value, maxRadius, maximum) {
        return maximum ? maxRadius * Math.sqrt(Math.abs(value) / maximum) : 0;
      }

      function drawSymbol(layer, region, value, x, y, maxRadius, maximum, color, format) {
        const symbol = document.createElementNS('http://www.w3.org/2000/svg', 'g');
        const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
        circle.classList.add('map-symbol');
        circle.dataset.regionCode = region.id;
        circle.setAttribute('aria-hidden', 'true');
        circle.setAttribute('cx', x);
        circle.setAttribute('cy', y);
        // Keep area proportional to magnitude on a fixed scale across years.
        const radius = symbolRadius(value, maxRadius, maximum);
        circle.setAttribute('r', radius);
        circle.setAttribute('fill', color(value));
        const label = document.createElementNS('http://www.w3.org/2000/svg', 'text');
        label.classList.add('circle-value-label');
        label.setAttribute('aria-hidden', 'true');
        label.setAttribute('x', x);
        label.setAttribute('y', y);
        label.textContent = format(value);
        label.setAttribute('font-size', Math.min(radius, 2.8 * radius / label.textContent.length));
        symbol.append(circle, label);
        regionSymbols.set(region, symbol);
        layer.append(symbol);
      }

      function setWidgetYear(title, year) {
        let subtitle = title.parentElement.querySelector('.widget-subtitle');
        if (!subtitle) {
          subtitle = document.createElement('p');
          subtitle.className = 'widget-subtitle';
          const name = document.createElement('span');
          name.className = 'widget-measure';
          name.textContent = selectedMeasure.label || formatMeasureName(measureName);
          const stamp = document.createElement('span');
          stamp.className = 'widget-year';
          const level = document.createElement('span');
          level.className = 'widget-level';
          subtitle.append(name, ' · ', level, ' · ', stamp);
          title.after(subtitle);
        }
        subtitle.querySelector('.widget-level').textContent = countryOnlyPage ? 'Country data' : 'Regional data';
        subtitle.querySelector('.widget-year').textContent = year;
      }

      function renderCsv(measureByCode, symbolMaximum, mapSvg, nutsRows, selectedYear, countryOnly, outlineSource, onCountryHover, onCountryLeave, snapshot = null) {
        const mode = document.querySelector('input[name="map-mode"]:checked')?.value;
        document.body.classList.toggle('showing-sdhd', !!snapshot?.sdhd);
        const stripes = mode === 'stripes' && !!snapshot?.domainHatch;
        const circles = mode === 'circle';
        const legend = document.querySelector('.map-legend');
        legend.classList.toggle('has-stripes', stripes);
        if (stripes) snapshot.drawStripeKey(legend.querySelector('.stripe-key'), snapshot.previewMeasure);
        const mapCaption = document.querySelector('.map-caption');
        if (mapCaption) mapCaption.textContent =
          (stripes ? 'Each stripe’s thickness shows its domain score from 0 to 1.' : circles ? 'Circle color shows the value and area shows its magnitude.' : 'Fill color shows the value on the map scale.') +
          ' Hatching marks missing data.';
        if (mapCaption && snapshot?.rankCount) mapCaption.textContent = stripes
          ? 'Thicker stripes indicate better domain ranks.'
          : (circles ? 'Larger circles' : 'Stronger colors') + ' indicate better ranks. Hatching marks missing data.';
        const maxRadius = countryOnly ? 15 : 6;
        const start = snapshot?.min ?? VALUE_MIN;
        const end = snapshot?.max ?? VALUE_MAX;
        const mapLabel = snapshot?.name ?? (selectedMeasure.label || formatMeasureName(valueColumnName));
        const format = snapshot?.format ?? formatMeasureValue;
        const scale = d3.scaleLinear(
          [start, end],
          [COLOR_LOW, snapshot && !monochrome() ? snapshot.color : COLOR_HIGH],
        ).clamp(true).interpolate(monochrome() ? d3.interpolateRgb : interpolateMeasure);

        if (!snapshot) COLOR_SCALE = scale;
        const color = snapshot ? scale : valueColor;
        function regionFill(item, defs, code, pitch, missingId) {
          if (!item) return `url(#${missingId})`;
          if (stripes) return snapshot.domainHatch(defs, 'spes-stripes-' + code, item, pitch);
          return circles ? 'transparent' : color(item.value);
        }
        const legendGradient = document.querySelector('.map-legend-gradient');
        const cap = snapshot ? 0 : legendCap() * 100;
        const innerStops = Array.from({ length: 101 }, (_, index) => {
          const value = start + ((end - start) * index) / 100;
          const position = cap + ((100 - (2 * cap)) * index) / 100;
          return `${scale(value)} ${position}%`;
        });
        legendGradient.style.background = monochrome()
          ? 'linear-gradient(90deg, var(--scale-low), var(--scale-high))'
          : `linear-gradient(90deg, #000 0%, #000 ${cap}%, ${innerStops.join(', ')}, #000 ${100 - cap}%, #000 100%)`;
        if (snapshot) legendGradient.style.background = `linear-gradient(90deg, ${innerStops.join(', ')})`;
        const startLabel = snapshot?.rankCount ? format(start) : formatNumber(start);
        const endLabel = snapshot?.rankCount ? format(end) : formatNumber(end);
        document.querySelector('#legend-below').textContent = snapshot ? '' : `< ${startLabel}`;
        document.querySelector('#legend-min').textContent = startLabel;
        document.querySelector('#legend-max').textContent = endLabel;
        document.querySelector('#legend-above').textContent = snapshot ? '' : `> ${endLabel}`;
        let rangeNote = monochrome()
          ? 'Values outside the range use the nearest endpoint shade.'
          : 'Values outside the legend range are black.';
        if (snapshot) rangeNote = snapshot.unit
          ? `Observed values · ${snapshot.unit}`
          : 'Annual inputs. Coverage varies by ' + (countryOnly ? 'country.' : 'region.');
        if (stripes) rangeNote = 'Stripe width shows each domain score (0–1). Zero or missing scores are omitted.';
        if (circles) rangeNote += start < 0
          ? ' Circle area shows absolute value. Color shows signed value.'
          : ' Circle area is proportional to the value.';
        if (snapshot?.rankCount) rangeNote = stripes
          ? 'Thicker stripes indicate better domain ranks.'
          : `Rank among ${snapshot.rankCount} regions. First is best.` + (circles ? ' Larger circles indicate better ranks.' : '');
        document.querySelector('.map-legend-labels').nextElementSibling.textContent = rangeNote;
        document.querySelector('.map-legend').setAttribute(
          'aria-label',
          stripes ? `SDHD domains. ${rangeNote}` : `${mapLabel} legend for ${selectedYear}. ${startLabel} to ${endLabel}. ${rangeNote}`,
        );

        const nameHeaders = nutsRows[0];
        const nameIndex = nameHeaders.indexOf(nameHeaders.includes('NAME_LATN') ? 'NAME_LATN' : 'NUTS_NAME');
        const nutsCodeIndex = nameHeaders.indexOf('NUTS_ID');
        const countryCodeIndex = nameHeaders.indexOf('CNTR_CODE');
        if ([nameIndex, nutsCodeIndex, countryCodeIndex].some(index => index < 0)) {
          throw new Error('The NUTS name file is missing required columns.');
        }
        const regionNames = new Map();
        const countryNames = new Map();
        nutsRows.slice(1).forEach(values => {
          const code = values[nutsCodeIndex];
          const countryCode = values[countryCodeIndex];
          const name = values[nameIndex];
          if (code && name) regionNames.set(code, name);
          if (code === countryCode && name) countryNames.set(countryCode, name);
        });
        remoteRegionElements.forEach((region, code) => {
          const valueCode = countryOnly ? remoteRegionCountries.get(code) : remoteRegionDataCodes.get(code);
          const item = measureByCode.get(valueCode);
          const regionName = regionNames.get(code) || region.dataset.regionName || code;
          const countryCode = remoteRegionCountries.get(code) || code.slice(0, 2);
          const countryName = countryNames.get(countryCode) || countryCode;
          region.dataset.regionName = regionName;
          region.dataset.countryName = countryName;
          region.dataset.measureValue = item ? String(item.value) : 'No data';
          const inset = region.ownerSVGElement;
          const box = inset.viewBox.baseVal;
          const defs = inset.querySelector('defs');
          defs.querySelector('.domain-hatch')?.remove();
          region.setAttribute('fill', regionFill(item, defs, 'inset-' + code, box.width / 12, region.dataset.hatchId));
          regionSymbols.get(region)?.remove();
          if (circles && item) {
            drawSymbol(region.parentNode, region, item.value, box.x + box.width / 2, box.y + box.height / 2,
              maxRadius * box.width * 9 / 386.5, symbolMaximum, color, format);
          }
          region.setAttribute('aria-label', `${regionName}, ${countryName}. ${mapLabel}: ${item ? format(item.value) : 'no data'}`);
          const remoteTooltipLabel = remoteTooltipElements.get(code)?.querySelector('.map-tooltip-label');
          if (remoteTooltipLabel) remoteTooltipLabel.textContent = mapLabel;
          // Keep the accessible label, but avoid SVG's native small tooltip.
          region.querySelectorAll('title').forEach(title => title.remove());
        });

        const svg = document.importNode(mapSvg, true);
        svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
        const svgNamespace = 'http://www.w3.org/2000/svg';
        const defs = document.createElementNS(svgNamespace, 'defs');
        const pattern = document.createElementNS(svgNamespace, 'pattern');
        pattern.setAttribute('id', 'no-data-hatch');
        pattern.setAttribute('width', '8');
        pattern.setAttribute('height', '8');
        pattern.setAttribute('patternUnits', 'userSpaceOnUse');
        const patternBase = document.createElementNS(svgNamespace, 'rect');
        patternBase.setAttribute('width', '8');
        patternBase.setAttribute('height', '8');
        patternBase.setAttribute('fill', 'var(--track)');
        const hatch = document.createElementNS(svgNamespace, 'path');
        hatch.setAttribute('d', 'M-2 2L2 -2M0 8L8 0M6 10L10 6');
        hatch.setAttribute('stroke', 'var(--hatch)');
        hatch.setAttribute('stroke-width', '1');
        pattern.append(patternBase, hatch);
        defs.append(pattern);
        svg.prepend(defs);
        svg.querySelectorAll('path[id]').forEach((region, index) => {
          originalRegionNextSiblings.set(region, region.nextSibling);
          region.dataset.originalOrder = String(index);
          const item = measureByCode.get(region.id);
          const countryCode = region.id.slice(0, 2);
          const regionName = regionNames.get(region.id) || region.id;
          const countryName = countryNames.get(countryCode) || countryCode;
          region.setAttribute('fill', regionFill(item, defs, region.id, 4, 'no-data-hatch'));
          region.dataset.baseStroke = countryOnly ? 'var(--country-boundary)' : circles ? 'var(--axis)' : 'var(--canvas)';
          region.setAttribute('stroke', region.dataset.baseStroke);
          region.dataset.baseStrokeWidth = region.getAttribute('stroke-width') || '0.05';
          region.setAttribute('tabindex', '0');
          region.setAttribute('role', 'graphics-symbol');
          region.setAttribute('aria-label', `${regionName}, ${countryName}. ${mapLabel}: ${item ? format(item.value) : 'no data'}`);
          region.dataset.regionName = regionName;
          region.dataset.countryName = countryName;
          region.dataset.measureValue = item ? String(item.value) : 'No data';
          // The styled map tooltip is shown on hover; remove SVG's native tooltip.
          region.querySelectorAll('title').forEach(title => title.remove());
        });
        const mapContentElement = document.querySelector('#map-content');
        mapContentElement.replaceChildren(svg);
        mapContentElement.classList.toggle('region-links', !countryOnly);
        countryOutlineElements = new Map();
        if (outlineSource) {
          const outlineSvg = document.importNode(outlineSource, true);
          outlineSvg.setAttribute('class', 'country-highlight-overlay');
          outlineSvg.setAttribute('aria-hidden', 'true');
          outlineSvg.querySelectorAll('path[id]').forEach(path => {
            path.classList.add('country-outline');
            path.setAttribute('fill', 'none');
            path.removeAttribute('stroke');
            path.removeAttribute('stroke-width');
            path.setAttribute('pointer-events', 'none');
            countryOutlineElements.set(path.id, path);
          });
          mapContentElement.append(outlineSvg);
        }
        const regions = new Map([...svg.querySelectorAll('path[id]')].map(path => [path.id, path]));
        const symbols = svg.cloneNode(false);
        if (circles) {
          symbols.setAttribute('class', 'map-symbols');
          mapContentElement.append(symbols);
        }
        // Paint small symbols last so they stay accessible where circles overlap.
        const items = [...regions.values()].filter(region => measureByCode.has(region.id));
        if (circles) items.sort((a, b) => Math.abs(b.dataset.measureValue) - Math.abs(a.dataset.measureValue));
        items.forEach(region => {
          const item = measureByCode.get(region.id);
          const { cx, cy } = region.dataset;
          if (stripes) return;
          if (circles) {
            drawSymbol(symbols, region, item.value, cx, cy, maxRadius, symbolMaximum, color, format);
            return;
          }
          const label = document.createElementNS(svgNamespace, 'text');
          label.setAttribute('class', 'region-value-label');
          label.setAttribute('x', cx);
          label.setAttribute('y', cy);
          label.setAttribute('aria-hidden', 'true');
          label.textContent = format(item.value);
          svg.append(label);
        });

        if (snapshot) {
          mapContentElement.setAttribute('aria-label', `${countryOnly ? 'Country' : 'Regional'} ${mapLabel}, ${selectedYear}`);
          return regions;
        }

        // Country bars always compare both levels, independent of the map selection.
        const mappedCountries = new Set([...regions.keys()].map(code => code.slice(0, 2)));
        for (const country of remoteRegionCountries.values()) mappedCountries.add(country);
        const barData = barCountries.filter(code => mappedCountries.has(code))
          .map(code => measureByCode.get(code) || { code, year: selectedYear, value: null })
          .sort((a, b) => (a.value ?? Infinity) - (b.value ?? Infinity) || a.code.localeCompare(b.code));
        const grouped = d3.group([...measureByCode.values()].filter(item => isNutsRegionCode(item.code)),
          item => item.code.slice(0, 2).replace('GR', 'EL'));
        const barColor = COLOR_SCALE.copy().domain(barExtent);
        const barPosition = d3.scaleLinear()
          .domain([Math.min(barExtent[0], 0), Math.max(barExtent[1], 0)])
          .range([0, 100]);
        const zero = barPosition(0);
        const chart = document.createElement('div');
        chart.className = 'bar-chart';
        chart.style.gridTemplateColumns = `repeat(${barData.length}, minmax(10px, 1fr))`;
        chart.setAttribute('role', 'list');
        chart.setAttribute('aria-label', `${(selectedMeasure.label || formatMeasureName(valueColumnName))} values by country for ${selectedYear}`);
        barData.forEach(item => {
          const line = document.createElement('div');
          line.className = 'bar-column';
          line.setAttribute('role', 'listitem');
          const hasValue = item.value !== null;
          const code = document.createElement('span');
          code.className = 'bar-country';
          code.textContent = item.code;
          code.title = item.code;
          const track = document.createElement('div');
          track.className = `bar-track${hasValue ? '' : ' bar-track-no-data'}`;
          track.setAttribute('aria-hidden', 'true');
          if (hasValue) {
            const fill = document.createElement('div');
            fill.className = 'bar-fill';
            const position = barPosition(item.value);
            fill.style.bottom = `${Math.min(zero, position)}%`;
            fill.style.height = `${Math.abs(position - zero)}%`;
            fill.style.backgroundColor = barColor(item.value);
            fill.title = `${countryNames.get(item.code) || item.code} (${item.code}): ${formatMeasureValue(item.value)} · ${item.year}`;
            track.append(fill);
          }
          for (const region of grouped.get(item.code) || []) {
            const dot = document.createElement('span');
            dot.className = 'bar-region-tick';
            dot.dataset.regionCode = region.code;
            dot.style.bottom = `${barPosition(region.value)}%`;
            dot.title = `${regionNames.get(region.code) || region.code}: ${formatMeasureValue(region.value)}`;
            track.append(dot);
          }
          const value = document.createElement('span');
          value.className = 'bar-value';
          value.textContent = hasValue ? formatMeasureValue(item.value) : '—';
          value.title = hasValue ? `${formatMeasureValue(item.value)} · ${item.year}` : `No data for ${selectedYear}`;
          line.setAttribute('aria-label', `${countryNames.get(item.code) || item.code}: ${hasValue ? formatMeasureValue(item.value) : 'No data'} for ${selectedYear}`);
          line.title = line.getAttribute('aria-label');
          const flag = document.createElement('img');
          const flagCode = ({ EL: 'gr', UK: 'gb' })[item.code] || item.code.toLowerCase();
          flag.className = 'bar-flag';
          flag.src = atlasUrl(`data/aux/flags/${flagCode}.svg`);
          flag.alt = `${countryNames.get(item.code) || item.code} flag`;
          line.append(value, track, flag, code);
          line.dataset.areaCode = item.code;
          d3.select(line).datum(item);
          line.addEventListener('pointerenter', () => onCountryHover(item.code));
          line.addEventListener('pointerleave', onCountryLeave);
          chart.append(line);
        });
        document.querySelector('#measure-data').replaceChildren(chart);
        document.querySelector('#load-status').textContent = '';
        document.querySelectorAll('.measure-info .widget-intro > h2').forEach(title => {
          setWidgetYear(title, selectedYear);
        });
        document.querySelector('#map-content').setAttribute('aria-label', `${countryOnly ? 'Country' : 'Regional'} map colored by ${(selectedMeasure.label || formatMeasureName(valueColumnName))} in ${selectedYear}`);
        return regions;
      }

      // Greedily assign the closest available lane to the center line.
      // Overlap adjacent lanes vertically while keeping exact horizontal values.
      function packSwarm(points, height, maxDiameter) {
        const laneSpacing = .55;
        let diameter = maxDiameter;
        while (true) {
          const ends = [];
          for (const point of points) {
            let lane = 0;
            while (lane < ends.length && point.x - ends[lane] < diameter) lane++;
            ends[lane] = point.x;
            point.offset = laneSpacing * Math.ceil(lane / 2) * (lane % 2 ? -1 : 1);
          }
          if ((ends.length * laneSpacing + 1) * diameter <= height) return diameter;
          diameter *= .9;
        }
      }

      function renderBeeswarm(regions, domain, countryOnly, year, highlight) {
        const container = document.getElementById('beeswarm');
        if (!container || !container.clientWidth) return;
        const width = container.clientWidth;
        const height = 116;
        const points = [];
        for (const [code, path] of regions) {
          const value = Number(path.dataset.measureValue);
          if (!Number.isFinite(value)) continue;
          points.push({ code, value, name: path.dataset.regionName, country: path.dataset.countryName });
        }
        const summary = document.getElementById('swarm-summary');
        summary.textContent = '';
        container.replaceChildren();
        if (!points.length) {
          summary.textContent = `No mapped values for ${year}.`;
          return;
        }
        const bars = d3.selectAll('#measure-data .bar-column');
        // Include the national reference line even when it falls outside the regional range.
        const x = d3.scaleLinear().domain([Math.min(domain[0], barExtent[0]), Math.max(domain[1], barExtent[1])]).range([22, width - 22]);
        const svg = d3.select(container).append('svg').attr('height', height)
          .attr('viewBox', `0 0 ${width} ${height}`);
        svg.append('g').attr('transform', `translate(0,${height - 24})`)
          .call(d3.axisBottom(x).ticks(Math.max(2, Math.floor(width / 65)), '~s').tickSizeOuter(0));
        points.sort((a, b) => a.value - b.value || a.code.localeCompare(b.code));
        for (const point of points) point.x = x(point.value);
        const diameter = packSwarm(points, height - 30, countryOnly ? 10 : 8);
        const describe = p => [p.code, p.name !== p.code && p.name, !countryOnly && p.country,
          formatMeasureValue(p.value)].filter(Boolean).join(' · ');
        function show(event, point) {
          summary.textContent = describe(point);
          highlight(point.code);
        }
        function clear() {
          summary.textContent = '';
          highlight(null);
        }
        svg.selectAll('circle').data(points).join('circle')
          .attr('cx', p => p.x).attr('cy', p => (height - 30) / 2 + p.offset * diameter)
          .attr('r', diameter * .46).attr('data-region-code', p => p.code)
          .attr('fill', p => valueColor(p.value))
          .attr('tabindex', 0).attr('aria-label', describe)
          .on('pointerenter focus', show).on('pointerleave blur', clear);
        function guide(value) {
          return svg.append('line')
            .attr('x1', x(value)).attr('x2', x(value))
            .attr('y1', 0).attr('y2', height - 24)
            .attr('stroke', 'var(--contrast)').attr('pointer-events', 'none');
        }
        const median = d3.median(points, point => point.value);
        guide(median).attr('class', 'median-line').attr('stroke-dasharray', '4 4')
          .attr('aria-label', `Median: ${formatMeasureValue(median)}`);
        const marker = guide(median).attr('stroke-width', 1.5).attr('display', 'none');
        bars.on('pointerenter.swarm', (_, item) => {
          if (item.value == null) return;
          const position = x(item.value);
          marker.attr('x1', position).attr('x2', position).attr('display', null);
        }).on('pointerleave.swarm pointercancel.swarm', () => marker.attr('display', 'none'));
      }

      function setupAutomation(nextButton, pageUrl, resume) {
        const button = document.querySelector('.measure-automate');
        if (!button || nextButton.disabled) return;
        const progress = button.querySelector('span');
        const startTitle = button.title;
        let countdown;
        function stop() {
          countdown?.cancel();
          countdown = null;
          button.setAttribute('aria-pressed', 'false');
          button.title = startTitle;
        }
        function start() {
          button.setAttribute('aria-pressed', 'true');
          button.title = 'Stop automatic navigation';
          countdown = progress.animate(
            [{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }],
            { duration: 8000, fill: 'forwards' },
          );
          countdown.onfinish = () => {
            const url = new URL(pageUrl(nextButton.dataset.measureTarget));
            url.searchParams.set('automate', '1');
            window.location.replace(url.href);
          };
        }
        button.disabled = false;
        button.addEventListener('click', () => countdown ? stop() : start());
        window.addEventListener('pagehide', stop);
        if (resume) start();
      }

      function scatterFit(points) {
        const [left, right] = d3.extent(points, p => p.x);
        if (!(left < right)) return null;
        const meanX = d3.mean(points, p => p.x);
        const meanY = d3.mean(points, p => p.y);
        const xx = d3.sum(points, p => (p.x - meanX) ** 2);
        const yy = d3.sum(points, p => (p.y - meanY) ** 2);
        const xy = d3.sum(points, p => (p.x - meanX) * (p.y - meanY));
        const r = d3.min(points, p => p.y) === d3.max(points, p => p.y)
          ? null : xy / Math.sqrt(xx * yy);
        const predict = value => meanY + (xy / xx) * (value - meanX);
        // Avoid magnifying floating-point noise when the fit is exact.
        const tolerance = 16 * Number.EPSILON * d3.max(points, p => Math.abs(p.y));
        for (const point of points) {
          const error = point.y - predict(point.x);
          point.residual = Math.abs(error) <= tolerance ? 0 : error;
        }
        const rmse = Math.sqrt(d3.mean(points, p => p.residual ** 2));
        return { left, right, predict, r, rmse };
      }

      function renderScatterChart(currentRows, comparisonRows, selectedYear, mapCodes, currentCountryMode, onRegionHover, onRegionLeave, onCountryHover, onCountryLeave) {
        const element = document.querySelector('#scatter-chart');
        const status = document.querySelector('#scatter-status');
        const stats = document.querySelector('#scatter-stats');
        stats.textContent = '';
        const currentHeaders = currentRows[0];
        const otherHeaders = comparisonRows[0];
        const currentCodeIndex = currentHeaders.indexOf('NUTS_ID');
        const otherCodeIndex = otherHeaders.indexOf('NUTS_ID');
        const currentYearIndex = currentHeaders.indexOf('Year');
        const otherYearIndex = otherHeaders.indexOf('Year');
        const otherValueIndex = findMeasureValueIndex(comparisonRows);
        const valuesByYear = new Map();
        const addValue = (target, year, code, value) => {
          if (!target.has(year)) target.set(year, new Map());
          target.get(year).set(code, value);
        };
        const validScatterCode = code => currentCountryMode
          ? isCountryCode(code)
          : mapCodes.has(code) && code.length > 2;
        currentRows.slice(1).forEach(row => {
          const code = row[currentCodeIndex]?.trim();
          const rawValue = row[valueColumnIndex]?.trim();
          const value = Number(rawValue);
          const year = Number(row[currentYearIndex]);
          if (validScatterCode(code) && rawValue && Number.isFinite(year) && Number.isFinite(value)) addValue(valuesByYear, year, code, value);
        });
        const otherValuesByYear = new Map();
        const allComparisonValues = [];
        comparisonRows.slice(1).forEach(row => {
          const code = row[otherCodeIndex]?.trim();
          const rawValue = row[otherValueIndex]?.trim();
          const value = Number(rawValue);
          const year = Number(row[otherYearIndex]);
          if (validScatterCode(code) && rawValue && Number.isFinite(year) && Number.isFinite(value)) {
            addValue(otherValuesByYear, year, code, value);
            allComparisonValues.push(value);
          }
        });
        const yearsWithSharedValues = [...valuesByYear.keys()]
          .filter(year => otherValuesByYear.has(year) && [...valuesByYear.get(year).keys()].some(code => otherValuesByYear.get(year).has(code)))
          .sort((a, b) => a - b);
        const chartYear = yearsWithSharedValues.includes(selectedYear) ? selectedYear : yearsWithSharedValues.at(-1);
        setWidgetYear(document.querySelector('#scatter-title'), chartYear ?? selectedYear);
        const currentValues = valuesByYear.get(chartYear) || new Map();
        const comparisonValues = otherValuesByYear.get(chartYear) || new Map();
        const points = [...currentValues]
          .filter(([code]) => comparisonValues.has(code))
          .map(([code, x]) => ({ code, x, y: comparisonValues.get(code) }));
        if (!points.length) {
          d3.select(element).selectAll('*').remove();
          status.textContent = `No shared ${currentCountryMode ? 'country' : 'region'} data for these measures.`;
          return;
        }
        const yearNote = chartYear === selectedYear ? '' : ' (latest shared year)';
        status.textContent = `${points.length} ${currentCountryMode ? 'countries' : 'regions'} in ${chartYear}${yearNote}.`;
        const width = element.clientWidth || 500;
        const height = 240;
        const fit = scatterFit(points);
        const margin = { top: 10, right: 12, bottom: 42, left: 48 };
        const innerWidth = width - margin.left - margin.right;
        const innerHeight = height - margin.top - margin.bottom;
        let xDomain = [VALUE_MIN, VALUE_MAX];
        if (xDomain[0] === xDomain[1]) xDomain = [xDomain[0] - 1, xDomain[1] + 1];
        const yDomain = d3.extent(allComparisonValues);
        if (yDomain[0] === yDomain[1]) { yDomain[0] -= 1; yDomain[1] += 1; }
        const x = d3.scaleLinear(xDomain, [0, innerWidth]).nice();
        const y = d3.scaleLinear(yDomain, [innerHeight, 0]).nice();
        const svg = d3.select(element).html('').append('svg').attr('viewBox', `0 0 ${width} ${height}`);
        const plot = svg.append('g').attr('transform', `translate(${margin.left},${margin.top})`);
        plot.append('g').attr('class', 'scatter-grid')
          .call(d3.axisLeft(y).ticks(5).tickSize(-innerWidth));
        plot.append('g').attr('class', 'scatter-axis')
          .attr('transform', `translate(0,${innerHeight})`).call(d3.axisBottom(x).ticks(5));
        plot.append('text').attr('class', 'scatter-axis-label')
          .attr('x', innerWidth / 2).attr('y', innerHeight + 36).attr('text-anchor', 'middle')
          .text((selectedMeasure.label || formatMeasureName(valueColumnName)));
        plot.append('text').attr('class', 'scatter-axis-label')
          .attr('transform', 'rotate(-90)').attr('x', -innerHeight / 2).attr('y', -36)
          .attr('text-anchor', 'middle').text(formatMeasureName(otherHeaders[otherValueIndex]));
        if (fit) {
          const { left, right, predict, r, rmse } = fit;
          const number = d3.format('.3~g');
          stats.textContent = `Pearson r = ${r === null ? '—' : r.toFixed(3)} · RMSE = ${number(rmse)}`;
          const fittedY = value => y(predict(value));
          plot.append('svg').attr('width', innerWidth).attr('height', innerHeight)
            .attr('overflow', 'hidden').attr('pointer-events', 'none')
            .append('line').attr('aria-label', 'Linear trend')
            .attr('x1', x(left)).attr('y1', fittedY(left))
            .attr('x2', x(right)).attr('y2', fittedY(right))
            .attr('stroke', 'var(--contrast)').attr('stroke-width', 1.5)
            .attr('stroke-dasharray', '5 4').attr('opacity', .75);
        } else {
          stats.textContent = 'Correlation and RMSE need two distinct X values.';
        }
        plot.selectAll('.scatter-dot').data(points).join('circle')
          .attr('class', 'scatter-dot').attr('data-region-code', point => point.code)
          .attr('cx', point => x(point.x)).attr('cy', point => y(point.y)).attr('r', 3.5)
          .on('pointerenter', (event, point) => {
            onRegionHover(point.code);
            if (currentCountryMode) onCountryHover(point.code);
          })
          .on('pointerleave', () => {
            onRegionLeave();
            if (currentCountryMode) onCountryLeave();
          });
      }

      function renderTrendChart(rows, years, mapCodes, countryOnly, onYearHover, onRegionHover, onRegionLeave, getRegionDetails) {
        const chartElement = document.querySelector('#trend-chart');
        const headers = rows[0];
        const codeIndex = headers.indexOf('NUTS_ID');
        const yearIndex = headers.indexOf('Year');
        const valueIndex = valueColumnIndex;
        const valuesByRegion = new Map();
        rows.slice(1).forEach(values => {
          const code = values[codeIndex];
          const rawYear = values[yearIndex];
          const rawValue = values[valueIndex];
          if (!rawYear?.trim() || !rawValue?.trim()) return;
          const year = Number(values[yearIndex]);
          const value = Number(rawValue);
          if (!code || (countryOnly ? code.length !== 2 : code.length <= 2) || !mapCodes.has(code) || !Number.isFinite(year) || !Number.isFinite(value)) return;
          if (!valuesByRegion.has(code)) valuesByRegion.set(code, new Map());
          valuesByRegion.get(code).set(year, value);
        });

        const chartYears = d3.range(d3.min(years), d3.max(years) + 1);
        const series = [...valuesByRegion].map(([code, yearValues]) => ({
          code,
          values: chartYears.map(year => ({ year, value: yearValues.has(year) ? yearValues.get(year) : null })),
        }));
        const width = chartElement.clientWidth || 720;
        const height = 240;
        const margin = { top: 10, right: 10, bottom: 30, left: 42 };
        const innerWidth = width - margin.left - margin.right;
        const innerHeight = height - margin.top - margin.bottom;
        const x = d3.scaleLinear(d3.extent(chartYears), [0, innerWidth]);
        const minimumValue = d3.min(series, item => d3.min(item.values, point => point.value));
        const dataMaximum = d3.max(series, item => d3.max(item.values, point => point.value));
        const maximumValue = Math.max(0, dataMaximum || 0);
        const yMaximum = VALUE_SUFFIX === '%' ? 100 : maximumValue;
        const truncatesAxis = Number.isFinite(minimumValue)
          && Number.isFinite(dataMaximum)
          && dataMaximum > minimumValue
          && Math.abs(minimumValue) > Math.abs(dataMaximum - minimumValue) / 2;
        const yDomain = truncatesAxis
          ? [minimumValue, Math.max(minimumValue, VALUE_SUFFIX === '%' ? Math.min(yMaximum, dataMaximum) : dataMaximum)]
          : [0, yMaximum || 1];
        const y = d3.scaleLinear(yDomain, [innerHeight, 0]);
        let axisBadge = document.querySelector('#trend-axis-badge');
        if (!axisBadge) {
          axisBadge = createTruncationBadge('trend-axis-badge', 'Truncated Axis');
          document.querySelector('.trend-widget-footer').prepend(axisBadge);
        }
        axisBadge.hidden = !truncatesAxis;
        const line = d3.line()
          .defined(point => point.value !== null)
          .x(point => x(point.year))
          .y(point => y(point.value));
        const svg = d3.select(chartElement).html('')
          .append('svg')
          .attr('viewBox', `0 0 ${width} ${height}`)
          .attr('role', 'img')
          .attr('aria-label', `${headers[valueIndex]} trends over time for ${series.length} ${countryOnly ? 'countries' : 'NUTS regions'}`);
        const summary = document.querySelector('.trend-hover-summary');
        const summaryRegion = summary.querySelector('.trend-hover-region');
        const summaryCountry = summary.querySelector('.trend-hover-country');
        const summaryLabel = summary.querySelector('.trend-hover-label');
        const summaryValue = summary.querySelector('.trend-hover-value');
        function resetLineSummary() {
          summaryRegion.textContent = '--';
          summaryCountry.textContent = '--';
          summaryLabel.textContent = '--';
          summaryValue.textContent = '--';
          summaryValue.style.color = 'var(--accent)';
        }
        resetLineSummary();
        summary.hidden = false;
        function updateLineSummary(code, year) {
          const details = getRegionDetails(code);
          const item = series.find(candidate => candidate.code === code);
          const point = item?.values.find(candidate => candidate.year === year);
          if (!details || !item) return;
          summaryRegion.textContent = details.regionName || code;
          summaryCountry.textContent = details.countryName || '';
          summaryLabel.textContent = (selectedMeasure.label || formatMeasureName(valueColumnName));
          if (point?.value === null || point?.value === undefined) {
            summaryValue.textContent = 'No data';
            summaryValue.style.color = 'var(--muted)';
          } else {
            summaryValue.textContent = formatMeasureValue(point.value);
            summaryValue.style.color = valueTextColor(point.value);
          }
          summary.hidden = false;
        }
        const plot = svg.append('g').attr('transform', `translate(${margin.left},${margin.top})`);

        plot.append('g')
          .attr('class', 'trend-grid')
          .call(d3.axisLeft(y).ticks(5).tickSize(-innerWidth).tickFormat(value => `${formatNumber(value)}${VALUE_SUFFIX}`));
        plot.append('g')
          .attr('class', 'trend-axis')
          .attr('transform', `translate(0,${innerHeight})`)
          .call(d3.axisBottom(x).ticks(Math.min(6, chartYears.length)).tickFormat(d3.format('d')));
        plot.append('rect')
          .attr('class', 'trend-pointer-area')
          .attr('width', innerWidth)
          .attr('height', innerHeight)
          .attr('fill', 'transparent')
          .attr('pointer-events', 'all');
        const regionLines = plot.append('g')
          .attr('class', 'trend-lines')
          .selectAll('path')
          .data(series)
          .join('path')
          .attr('class', countryOnly ? 'region-line country-line' : 'region-line')
          .attr('data-region-code', item => item.code)
          .attr('d', item => line(item.values));
        regionLines.append('title').text(item => item.code);
        let activeRegionCode = null;
        regionLines
          .on('pointerenter', (event, item) => {
            activeRegionCode = item.code;
            onRegionHover(item.code);
            updateLineSummary(item.code, activeYear);
          })
          .on('pointerleave', () => {
            activeRegionCode = null;
            resetLineSummary();
            onRegionLeave();
          });

        const cursor = plot.append('g').attr('class', 'year-cursor').style('display', 'none');
        cursor.append('line').attr('y1', 0).attr('y2', innerHeight);
        cursor.append('text').attr('y', -3);
        let lastHoveredYear = null;
        let activeYear = years[years.length - 1];
        svg.on('pointermove', event => {
          const [pointerX] = d3.pointer(event, plot.node());
          const position = Math.max(0, Math.min(innerWidth, pointerX));
          const targetYear = x.invert(position);
          const year = years.reduce((closest, candidate) =>
            Math.abs(candidate - targetYear) < Math.abs(closest - targetYear) ? candidate : closest,
          years[0]);
          cursor.style('display', null).attr('transform', `translate(${x(year)},0)`);
          cursor.select('text').text(String(year));
          activeYear = year;
          if (year !== lastHoveredYear) {
            lastHoveredYear = year;
            onYearHover(year);
          }
          if (activeRegionCode) {
            onRegionHover(activeRegionCode);
            updateLineSummary(activeRegionCode, activeYear);
          }
        }).on('pointerleave', () => {
          activeRegionCode = null;
          resetLineSummary();
          onRegionLeave();
        });
      }

      document.addEventListener('DOMContentLoaded', initializeMeasure);

      async function initializeMeasure() {
        const catalogStatus = document.querySelector('#load-status');
        let catalog, hierarchy;
        try {
          const [base, palette, tags] = await Promise.all([
            d3.csv(atlasUrl('data/meta/measure_catalog.csv')),
            import('./region-profile.js?v=sdhd3').then(module => module.profileColors),
            d3.text(atlasUrl('data/manual/measure_classification.csv')),
          ]);
          const eu = new Set(d3.csvParse(tags.slice(tags.indexOf('\n')+1)).filter(r => r.EU27).map(r => r.measure));
          hierarchy = palette;
          document.documentElement.style.setProperty('--sdhd-color', palette.find(row => row.type === 'total').color);
          const colors = new Map(palette.map(row => [row.id, row.color]));
          catalog = base.map(r => ({name:r.measure_id, csv:r.csv, txt:r.txt, hasEu:eu.has(r.measure_id),
            colorHigh:colors.get(r.measure_id) || '#bfc3c7'}));
          for (const row of palette.filter(r => r.type !== 'measure')) {
            catalog.push({name:row.id, label:row.name, csv:'data/spes/'+row.id+'.csv', colorHigh:row.color});
          }
        } catch (error) {
          catalogStatus.textContent = `Could not load the measure list: ${error.message}`;
          return;
        }

        const csvFor = name => atlasUrl(catalog.find(item => item.name === name).csv);
        const currentUrl = new URL(window.location.href);
        const requestedRegion = currentUrl.searchParams.get('region')?.trim().toUpperCase();
        const selectedParameter = currentUrl.searchParams.get('measure');
        const requestedProfile = currentUrl.searchParams.get('profileMeasure');
        const { indicators } = await import('./spes-indicators.js?v=sdhd3');
        const { scoreNames, displayLabels } = await import('./region-profile.js?v=sdhd3');
        const requestedScore = scoreNames.has(selectedParameter) ? selectedParameter : null;
        const baseMeasure = currentUrl.searchParams.get('baseMeasure');
        measureName = requestedScore
          ? catalog.find(item => item.name === baseMeasure)?.name || catalog[0]?.name
          : selectedParameter || catalog[0]?.name || '';
        let pinnedMap = null;
        const modeSelector = document.querySelector('#map-mode-selector');
        const stripeRadio = modeSelector.querySelector('input[value="stripes"]');
        const isSdhdIndex = measureName === 'spes_total_sdhd';
        stripeRadio.parentElement.hidden = !isSdhdIndex;
        let mapMode = currentUrl.searchParams.get('mapMode') === 'circle' ? 'circle' : 'choropleth';
        if (modeSelector) modeSelector.querySelector(`input[value="${mapMode}"]`).checked = true;

        if (isSdhdIndex && currentUrl.searchParams.get('mapMode') === 'stripes') stripeRadio.checked = true;

        function updateAddress(active = pinnedMap) {
          const url = new URL(window.location.href);
          // Consume the autoplay flag so a later manual reload starts paused.
          url.searchParams.delete('automate');
          url.searchParams.delete('sdhd');
          url.searchParams.delete('fade');
          if (scoreNames.has(active)) {
            url.searchParams.set('measure', active);
            url.searchParams.set('baseMeasure', measureName);
            url.searchParams.delete('profileMeasure');
          } else {
            url.searchParams.set('measure', measureName);
            url.searchParams.delete('baseMeasure');
          }
          url.searchParams.set('mapMode', stripeRadio.checked ? 'stripes' : mapMode);
          window.history.replaceState(window.history.state, '', url);
        }
        updateAddress(requestedScore);
        const selectedIndex = catalog.findIndex(measure => measure.name === measureName);
        const menuList = document.querySelector('.measure-page-list');
        let requestedLevel = currentUrl.searchParams.get('level');
        const pageUrl = name => {
          const params = new URLSearchParams({measure: name, mapMode});
          if (requestedLevel) params.set('level', requestedLevel);
          return atlasUrl(`static/pages/measures.html?${params}`);
        };
        function openMeasure(id) {
          const key = scoreNames.has(id) ? id.replaceAll('-', '_') : id;
          const target = new URL(pageUrl(key));
          target.searchParams.set('year', profileYear);
          const column = indicators[key]?.[1];
          if (column) target.searchParams.set('column', column);
          const region = document.querySelector('.region-info')?.dataset.region;
          if (region) target.searchParams.set('region', region);
          window.location.assign(target.href);
        }
        modeSelector?.addEventListener('change', event => {
          if (!stripeRadio.checked) mapMode = event.target.value;
          renderClassification();
          updateAddress();
          document.querySelectorAll('.measure-page-name').forEach(link => {
            link.href = pageUrl(link.dataset.measureTarget);
          });
        });
        const spesEntries = new Map(hierarchy
          .filter(row => row.type !== 'measure' || row.parent)
          .map(row => [row.id, row]));
        function styleSpesLink(link, row) {
          link.classList.add('spes-link');
          link.style.setProperty('--spes-color', row.color);
          if (row.icon) {
            d3.select(link).append('svg:svg').attr('aria-hidden', 'true')
              .classed('domain-icon', row.type === 'domain')
              .classed('sdhd-icon', row.type === 'total')
              .append('use').attr('href', row.icon.startsWith('#') ? row.icon : atlasUrl(row.icon))
              .attr('width', '100%').attr('height', '100%');
          }
        }

        // Group the dropdown independently of Previous, Next and autoplay.
        const groupOrder = { total: 0, domain: 1, dimension: 2, measure: 3 };
        const menuGroup = item => groupOrder[spesEntries.get(item.name)?.type] ?? 4;
        menuList.replaceChildren(...catalog
          .filter(measure => measure.name !== measureName)
          .sort((a, b) => menuGroup(a) - menuGroup(b))
          .map(measure => {
            const item = document.createElement('li');
            item.className = 'measure-page-item';
            const summary = document.createElement('span');
            summary.className = 'measure-page-summary';
            const link = document.createElement('a');
            link.className = 'measure-page-name';
            link.href = pageUrl(measure.name);
            link.dataset.measureTarget = measure.name;
            const entry = spesEntries.get(measure.name);
            if (entry) styleSpesLink(link, entry);
            link.append(measure.label || formatMeasureName(measure.name));
            summary.append(link);
            if (measure.hasEu) {
              const badge = document.createElement('span');
              badge.className = 'level-badge level-badge--eu level-badge--small';
              badge.textContent = 'EU27';
              summary.append(badge);
            }
            const actions = document.createElement('span');
            actions.className = 'measure-page-actions';
            for (const [mode, label] of [['same', 'Same tab'], ['new', 'New tab']]) {
              const button = document.createElement('button');
              button.type = 'button';
              button.dataset.measureTarget = measure.name;
              button.dataset.openMode = mode;
              button.setAttribute('aria-label', `Open ${measure.label || formatMeasureName(measure.name)} in the ${label.toLowerCase()}`);
              button.textContent = label;
              actions.append(button);
            }
            item.append(summary, actions);
            return item;
          }));

        const previousButton = document.querySelector('[data-measure-direction="previous"]');
        const nextButton = document.querySelector('[data-measure-direction="next"]');
        for (const [button, targetIndex] of [[previousButton, selectedIndex - 1], [nextButton, selectedIndex + 1]]) {
          const target = catalog[targetIndex];
          button.disabled = !target;
          if (target) button.dataset.measureTarget = target.name;
          else delete button.dataset.measureTarget;
        }
        if (selectedIndex < 0) {
          catalogStatus.textContent = `Unknown measure: ${selectedParameter}. Choose a measure from the menu.`;
          return;
        }

        selectedMeasure = catalog[selectedIndex];
        document.body.style.setProperty('--measure-original-color', selectedMeasure.colorHigh);
        document.title = (selectedMeasure.label || formatMeasureName(measureName));
        document.querySelector('meta[name="description"]').content = `Explore ${(selectedMeasure.label || formatMeasureName(measureName))} values by country or region over time.`;
        document.querySelector('#map-measure-title').textContent = `${selectedIndex + 1}. ${(selectedMeasure.label || formatMeasureName(measureName))}`;
        function updatePalette() {
          const styles = getComputedStyle(document.documentElement);
          COLOR_LOW = styles.getPropertyValue('--canvas').trim();
          COLOR_HIGH = monochrome()
            ? styles.getPropertyValue('--scale-high').trim()
            : selectedMeasure.colorHigh;
          document.body.style.setProperty('--measure-color-high', COLOR_HIGH);
        }
        updatePalette();
        window.addEventListener('themechange', updatePalette);
        csvUrl = csvFor(measureName);
        const description = document.querySelector('.measure-description');
        const classificationWidget = document.querySelector('.classification-widget');
        const tree = classificationWidget.querySelector('.spes-tree');
        const header = classificationWidget.closest('.measure-header');
        const coverage = header.querySelector('.coverage-overview');
        const root = hierarchy.find(row => row.type === 'total');
        const branches = new Map();
        for (const row of spesEntries.values()) {
          if (row === root) continue;
          const parent = row.type === 'domain' ? root.name : row.parent;
          if (!branches.has(parent)) branches.set(parent, []);
          branches.get(parent).push(row);
        }
        const expanded = new Set();
        function renderClassification() {
          const active = scoreNames.has(pinnedMap) ? pinnedMap.replaceAll('-', '_') : pinnedMap || measureName;
          const item = spesEntries.get(active);
          classificationWidget.hidden = !item;
          const coverageParent = item ? header.parentElement : header;
          if (coverage.parentElement !== coverageParent) coverageParent.append(coverage);
          tree.replaceChildren();
          if (!item) return;
          // Keep the selected path visible even while exploring other branches.
          const ancestors = new Set();
          const dimension = item.type === 'measure' ? hierarchy.find(r => r.name === item.parent && r.type === 'dimension')
            : item.type === 'dimension' ? item : null;
          if (dimension) ancestors.add(dimension.parent);
          if (item.type === 'domain' || item.type === 'dimension') ancestors.add(item.name);
          if (item.type === 'measure') ancestors.add(item.parent);
          // Only separate siblings when their child columns would overlap.
          const freeLine = [2, 2, 2, 2];
          const isOpen = row => row.type !== 'measure' &&
            (row === root || ancestors.has(row.name) || expanded.has(row.name));
          function firstFree(row, depth) {
            const first = isOpen(row) && branches.get(row.name)?.[0];
            return Math.max(freeLine[depth], first ? firstFree(first, depth + 1) : 0);
          }
          const cell = (tag, cls, depth, line) => {
            const node = document.createElement(tag);
            node.className = cls;
            node.style.gridColumn = depth + 1;
            node.style.gridRow = line;
            tree.append(node);
            return node;
          };
          ['Domains', 'Dimensions', 'Measures'].forEach((label, i) => {
            cell('strong', 'tree-heading', i + 1, 1).textContent = label;
          });
          function draw(row, depth, line) {
            const term = cell('div', 'tree-term', depth, line);
            const link = document.createElement('a');
            const url = new URL(pageUrl(row.id));
            if (profileYear) url.searchParams.set('year', profileYear);
            const column = row.id === measureName ? valueColumnName : indicators[row.id]?.[1];
            if (column) url.searchParams.set('column', column);
            link.href = url.href;
            styleSpesLink(link, row);
            link.append(displayLabels[row.id] || row.name);
            if (row === item) link.setAttribute('aria-current', 'page');
            term.append(link);
            const children = row.type === 'measure' ? [] : branches.get(row.name) || [];
            if (!children.length) return;
            const fixed = row === root || ancestors.has(row.name);
            const open = isOpen(row);
            if (!fixed) {
              const toggle = document.createElement('button');
              toggle.type = 'button';
              toggle.dataset.branch = row.id;
              toggle.setAttribute('aria-expanded', open);
              toggle.setAttribute('aria-label', (open ? 'Collapse ' : 'Expand ') + row.name);
              toggle.textContent = open ? '−' : '(' + children.length + ')';
              toggle.onclick = () => {
                if (open) expanded.delete(row.name);
                else expanded.add(row.name);
                renderClassification();
                tree.querySelector('[data-branch="' + row.id + '"]').focus({preventScroll:true});
              };
              term.append(toggle);
            }
            if (!open) return;
            term.classList.add('tree-parent');
            let previous;
            for (const [i, child] of children.entries()) {
              const start = Math.max(line, firstFree(child, depth + 1));
              freeLine[depth + 1] = start + 1;
              if (previous != null && start > previous + 1) {
                cell('span', 'tree-stem', depth + 1, (previous + 1) + ' / ' + start);
              }
              const joint = cell('span', 'tree-joint', depth + 1, start);
              joint.classList.toggle('first', i === 0);
              joint.classList.toggle('last', i === children.length - 1);
              draw(child, depth + 1, start);
              previous = start;
            }
          }
          draw(root, 0, 2);
        }
        const descriptions = new Map();
        let reference;
        function updateDescription() {
          const key = selectedMeasure.label ? measureName : valueColumnName.trim();
          description.textContent = descriptions.get(key) || 'No description available.';
          if (reference) description.append(' For more information, see ', reference, '.');
        }

        // Load all columns once, without blocking the map if metadata is unavailable.
        async function loadDescriptions() {
          try {
            if (selectedMeasure.label) {
              const indices = await d3.csv(atlasUrl('data/manual/classification-description.csv'));
              const row = indices.find(index => index.id === measureName);
              if (row) descriptions.set(row.id, row.description);
              if (row?.reference_title && row.reference_url?.startsWith('https://')) {
                reference = document.createElement('a');
                reference.href = row.reference_url;
                reference.textContent = row.reference_title;
                reference.style.color = 'inherit';
                reference.style.textDecoration = 'underline';
              }
              updateDescription();
              return;
            }
            const response = await fetch(atlasUrl(selectedMeasure.txt));
            if (response.ok) {
              const text = await response.text();
              for (const [, column, label] of text.matchAll(/^- ([^:\r\n]+):[ \t]*(.*)$/gm)) {
                if (label.trim() !== 'No description recorded in the Stata file.') {
                  descriptions.set(column.trim(), label.trim());
                }
              }
            }
          } catch (error) {
            console.warn('Could not load measure descriptions', error);
          }
          updateDescription();
        }
        const suffixFor = name => name === 'Biowaste' ? ' kg/capita' : ['Activity', 'AdultLearn'].includes(name) ? '%' : '';
        VALUE_SUFFIX = suffixFor(measureName);

        const viewport = document.querySelector('#map-viewport');
        const mapContent = document.querySelector('#map-content');
        const mapCurrentYear = document.querySelector('#map-current-year');
        const mapMeasureTitle = document.querySelector('#map-measure-title');
        const measureInfoPanel = document.querySelector('.measure-info');
        const menuMeasure = document.querySelector('.info-measure-name');
        const menuRegions = document.querySelector('.info-region-names');
        const menuIndex = spesEntries.get(measureName);
        if (menuIndex && menuIndex.type !== 'measure') {
          styleSpesLink(menuMeasure, menuIndex);
          const suffix = document.createElement('span');
          suffix.className = 'info-spes-suffix';
          suffix.textContent = '(SPES)';
          menuMeasure.append(menuIndex.name, ' ', suffix);
        } else {
          menuMeasure.textContent = displayLabels[measureName] || formatMeasureName(measureName);
        }
        mapMeasureTitle.addEventListener('click', restoreMeasureInfo);
        mapMeasureTitle.addEventListener('keydown', event => {
          if (event.key !== 'Enter' && event.key !== ' ') return;
          event.preventDefault();
          restoreMeasureInfo();
        });
        const tooltip = document.querySelector('#map-tooltip');
        const tooltipRegion = document.querySelector('#map-tooltip-region');
        const tooltipCountry = document.querySelector('#map-tooltip-country');
        const tooltipMeasure = document.querySelector('#map-tooltip-measure');
        document.querySelectorAll('[data-measure-label]').forEach(label => { label.textContent = (selectedMeasure.label || formatMeasureName(measureName)); });
        const legendGradient = document.querySelector('.map-legend-gradient');
        let zoom = 1;
        let panX = 0;
        let panY = 0;
        let drag = null;
        let highlightedRegions = [];
        let mapRegionElements = new Map();
        let measureRegions = mapRegionElements;
        let previewMeasure;
        let activePreview = null;
        const formatMapValue = value => activePreview ? activePreview.format(+value) : formatMeasureValue(value);
        let highlightedCode = null;
        let selectedRegionCode = null;
        let hoveredRegionCode = null;
        let plotRegionCode = null;
        let compareProfile;
        let highlightOverview;
        let overviewRequest;
        const profileWidget = measureInfoPanel.querySelector('.measure-pcps');
        profileWidget.hidden = !menuIndex;
        async function renderOverview(year, countryOnly) {
          overviewRequest?.abort();
          overviewRequest = new AbortController();
          const { signal } = overviewRequest;
          highlightOverview = null;
          const overview = profileWidget.querySelector('.pcp-overview');
          const title = countryOnly ? 'Country' : 'Regional';
          profileWidget.classList.toggle('country-pcps', countryOnly);
          profileWidget.querySelector('h2').textContent = title + ' SPES profiles';
          setWidgetYear(profileWidget.querySelector('h2'), year);
          profileWidget.querySelector('.widget-description').textContent =
            `Each line connects one ${countryOnly ? 'country' : 'region'}’s scores across the nine SPES dimensions.`;
          overview.textContent = 'Loading profiles…';
          try {
            const { loadScores, drawProfilePlots } = await import('./region-profile.js?v=sdhd3');
            const rows = await loadScores(year, countryOnly ? 'countries' : 'regions');
            if (signal.aborted) return;
            if (!rows.length) {
              overview.textContent = `No ${title.toLowerCase()} SPES data for this year.`;
              return;
            }
            overview.replaceChildren();
            highlightOverview = drawProfilePlots(d3.select(overview), new Map(rows.map(row => [row.code, row])),
              null, signal, countryOnly ? highlightPlotCountry : highlightPlotRegion,
              countryOnly ? null : openRegionPage, previewMeasure, openMeasure, year,
              selectedMeasure.label || formatMeasureName(measureName));
            highlightOverview(remoteRegionDataCodes.get(hoveredRegionCode) || hoveredRegionCode);
          } catch (error) {
            if (signal.aborted) return;
            overview.textContent = 'Could not load profiles.';
            console.error(error);
          }
        }
        function profileCountry(code) {
          return code ? code.slice(0, 2).replace('GR', 'EL') : null;
        }
        function highlightPlotCountry(code) {
          if (code) highlightCountryOutline(code);
          else clearCountryOutlineHighlight();
        }
        const trendDescription = document.querySelector('.trend-description');
        document.querySelectorAll('.measure-menu-bar button[data-measure-target]').forEach(button => {
          button.addEventListener('click', () => {
            const target = pageUrl(button.dataset.measureTarget);
            if (button.dataset.openMode === 'new') {
              window.open(target, '_blank', 'noopener,noreferrer');
              const dropdown = button.closest('details');
              if (dropdown) dropdown.open = false;
            } else {
              window.location.assign(target);
            }
          });
        });

        function alignMapYear() {
          const mapBounds = viewport.getBoundingClientRect();
          const titleBounds = mapMeasureTitle.getBoundingClientRect();
          const yearBounds = mapCurrentYear.getBoundingClientRect();
          mapCurrentYear.style.top = `${titleBounds.bottom - mapBounds.top + 4}px`;
          const adjustedYearBounds = mapCurrentYear.getBoundingClientRect();
          const legend = document.querySelector('.map-legend');
          legend.style.top = `${adjustedYearBounds.bottom - mapBounds.top + 6}px`;
          const selector = document.querySelector('#measure-column-selector');
          selector.style.top = `${legend.getBoundingClientRect().bottom - mapBounds.top + 6}px`;
        }

        function highlightCountryOutline(code) {
          highlightChartSeries(code);
          if (countryOnlyPage) {
            const country = mapRegionElements.get(code);
            setHighlightedRegions(country ? [country] : []);
            return;
          }
          countryOutlineElements.forEach(path => {
            path.classList.remove('is-highlighted');
          });
          const outline = countryOutlineElements.get(code);
          if (outline) outline.classList.add('is-highlighted');
        }
        function clearCountryOutlineHighlight() {
          highlightChartSeries(null);
          if (countryOnlyPage) {
            setHighlightedRegions([]);
            return;
          }
          countryOutlineElements.forEach(path => {
            path.classList.remove('is-highlighted');
          });
        }

        function highlightChartSeries(code) {
          if (countryOnlyPage && !measureInfoPanel.hidden) highlightOverview?.(profileCountry(remoteRegionDataCodes.get(code) || code));
          const area = profileCountry(code);
          document.querySelectorAll('#measure-data .bar-column').forEach(column => {
            column.classList.toggle('is-highlighted', Boolean(area) && column.dataset.areaCode === area);
          });
          document.querySelectorAll('#beeswarm circle').forEach(dot => {
            const id = dot.dataset.regionCode;
            dot.classList.toggle('is-highlighted', Boolean(code) && (id === code || (isCountryCode(code) && id.startsWith(code))));
          });
          document.querySelectorAll('#trend-chart .region-line').forEach(line => {
            line.classList.toggle('is-highlighted', Boolean(code) && line.dataset.regionCode === code);
          });
          document.querySelectorAll('#scatter-chart .scatter-dot').forEach(dot => {
            dot.classList.toggle('is-highlighted', Boolean(code) && dot.dataset.regionCode === code);
          });
        }

        function updateComparison(code) {
          const panel = document.querySelector('.region-info');
          if (!panel) return;
          const id = remoteRegionDataCodes.get(code) || code;
          const selected = remoteRegionDataCodes.get(panel.dataset.region) || panel.dataset.region;
          const other = compareProfile?.(id);
          const region = mapRegionElements.get(code) || remoteRegionElements.get(code);
          const show = id && id !== selected && (region || other);
          panel.showComparison(show ? region?.dataset.regionName || other?.name || id : '',
            show ? region?.dataset.countryName || other?.country || id.slice(0, 2) : '');
        }

        function highlightPlotRegion(code) {
          // Keep the full NUTS ID for the plots, even on a country-only map.
          plotRegionCode = countryOnlyPage && code ? code.slice(0, 2).replace('GR', 'EL') : code;
          crossHighlightRegion(code);
        }

        function crossHighlightRegion(code) {
          if (!countryOnlyPage && !measureInfoPanel.hidden && code !== hoveredRegionCode) {
            highlightOverview?.(remoteRegionDataCodes.get(code) || code);
          }
          hoveredRegionCode = code;
          updateComparison(code);
          const activeCode = code || selectedRegionCode;
          highlightedCode = activeCode;
          highlightChartSeries(activeCode);
          const region = code ? mapRegionElements.get(plotRegionCode || code) : null;
          setHighlightedRegions(region ? [region] : []);
          remoteOutlineElements.forEach((outline, remoteCode) => {
            const matchesSelected = Boolean(selectedRegionCode) && (countryOnlyPage
              ? remoteRegionCountries.get(remoteCode) === selectedRegionCode
              : remoteRegionDataCodes.get(remoteCode) === selectedRegionCode);
            const matchesHovered = Boolean(code) && (countryOnlyPage
              ? remoteRegionCountries.get(remoteCode) === (plotRegionCode || code)
              : remoteRegionDataCodes.get(remoteCode) === code);
            outline.classList.toggle('is-selected', matchesSelected);
            outline.classList.toggle('is-highlighted', matchesHovered);
            const widthScale = matchesSelected ? 3 : matchesHovered ? 2 : 1;
            outline.setAttribute('stroke-width', String(Number(outline.dataset.baseStrokeWidth) * widthScale));
          });
        }

        function showRemoteTooltip(code, event) {
          const region = remoteRegionElements.get(code);
          const tooltipElement = remoteTooltipElements.get(code);
          if (!region || !tooltipElement) return;
          tooltipElement.querySelector('.remote-tooltip-region').textContent = region.dataset.regionName || code;
          tooltipElement.querySelector('.remote-tooltip-country').textContent = region.dataset.countryName || '';
          const value = region.dataset.measureValue;
          const valueElement = tooltipElement.querySelector('.remote-tooltip-value');
          valueElement.textContent = value === 'No data' ? 'No data' : formatMapValue(value);
          valueElement.style.color = value === 'No data' ? 'var(--muted)' : activePreview ? '' : valueTextColor(Number(value));
          const shell = tooltipElement.parentElement;
          const rect = shell.getBoundingClientRect();
          const x = event.clientX - rect.left;
          const y = event.clientY - rect.top;
          tooltipElement.style.display = 'block';
          tooltipElement.style.left = `${Math.max(6, Math.min(x + 10, shell.clientWidth - tooltipElement.offsetWidth - 6))}px`;
          tooltipElement.style.top = `${Math.max(6, Math.min(y + 10, shell.clientHeight - tooltipElement.offsetHeight - 6))}px`;
        }

        function buildRemoteMaps(assets, nutsRows) {
          const namespace = 'http://www.w3.org/2000/svg';
          const mapNames = new Map();
          const countryNames = new Map();
          const headers = nutsRows[0];
          const codeIndex = headers.indexOf('NUTS_ID');
          const countryIndex = headers.indexOf('CNTR_CODE');
          const nameIndex = headers.indexOf('NAME_LATN');
          nutsRows.slice(1).forEach(values => {
            const code = values[codeIndex];
            const country = values[countryIndex];
            const name = values[nameIndex];
            if (code && name) mapNames.set(code, name);
            if (code === country && name) countryNames.set(country, name);
          });
          const container = document.querySelector('#remote-map-grid');
          container.replaceChildren();
          remoteRegionElements = new Map();
          remoteOutlineElements = new Map();
          remoteTooltipElements = new Map();
          remoteRegionCountries = new Map(REMOTE_REGIONS.map(region => [region.code, region.country]));
          remoteRegionDataCodes = new Map(REMOTE_REGIONS.map(region => [region.code, region.dataCode || region.code]));

          REMOTE_REGIONS.forEach(regionInfo => {
            const code = regionInfo.code;
            const asset = assets.get(code);
            const card = document.createElement('article');
            card.className = 'remote-map-card';
            const heading = document.createElement('h3');
            heading.textContent = regionInfo.name;
            const codeLabel = document.createElement('span');
            codeLabel.textContent = ` · ${code}`;
            heading.append(codeLabel);
            const shell = document.createElement('div');
            shell.className = 'remote-map-shell';
            const svg = document.createElementNS(namespace, 'svg');
            svg.setAttribute('viewBox', '0 0 1000 1000');
            svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
            svg.setAttribute('role', 'img');
            svg.setAttribute('aria-label', `${regionInfo.name} map`);
            shell.append(svg);
            card.append(shell, heading);
            container.append(card);

            const defs = document.createElementNS(namespace, 'defs');
            const patternId = `remote-no-data-${code}`;
            const pattern = document.createElementNS(namespace, 'pattern');
            pattern.setAttribute('id', patternId);
            pattern.setAttribute('width', '8');
            pattern.setAttribute('height', '8');
            pattern.setAttribute('patternUnits', 'userSpaceOnUse');
            const base = document.createElementNS(namespace, 'rect');
            base.setAttribute('width', '8');
            base.setAttribute('height', '8');
            base.setAttribute('fill', 'var(--track)');
            const hatch = document.createElementNS(namespace, 'path');
            hatch.setAttribute('d', 'M-2 2L2 -2M0 8L8 0M6 10L10 6');
            hatch.setAttribute('stroke', 'var(--hatch)');
            hatch.setAttribute('stroke-width', '1');
            pattern.append(base, hatch);
            defs.append(pattern);
            svg.append(defs);

            const parseSvg = (text, label) => {
              const parsed = new DOMParser().parseFromString(text, 'image/svg+xml');
              if (parsed.querySelector('parsererror')) throw new Error(`The ${label} SVG for ${code} could not be parsed.`);
              return parsed;
            };
            const regionDocument = parseSvg(asset.region, 'regional detail map');
            const sourceRegion = regionDocument.querySelector(`path[id="${code}"]`);
            if (!sourceRegion) throw new Error(`The ${code} regional map feature is missing.`);
            const fillPath = document.importNode(sourceRegion, true);
            fillPath.classList.add('remote-region-fill');
            fillPath.setAttribute('fill', `url(#${patternId})`);
            fillPath.setAttribute('stroke', 'var(--canvas)');
            fillPath.setAttribute('stroke-width', '.5');
            fillPath.setAttribute('tabindex', '0');
            fillPath.setAttribute('role', 'graphics-symbol');
            fillPath.dataset.hatchId = patternId;
            fillPath.dataset.regionName = mapNames.get(code) || regionInfo.name;
            fillPath.dataset.countryName = countryNames.get(regionInfo.country) || regionInfo.country;
            fillPath.dataset.dataCode = regionInfo.dataCode || code;
            fillPath.dataset.measureValue = 'No data';
            const feature = document.createElementNS(namespace, 'g');
            feature.append(fillPath);
            svg.append(feature);
            const bounds = fillPath.getBBox();
            const side = Math.max(bounds.width, bounds.height, 1) * 1.12;
            const viewX = bounds.x + (bounds.width - side) / 2;
            const viewY = bounds.y + (bounds.height - side) / 2;
            svg.setAttribute('viewBox', `${viewX} ${viewY} ${side} ${side}`);

            const boundaryDocument = parseSvg(asset.boundary, 'country boundary');
            boundaryDocument.querySelectorAll('path').forEach(sourcePath => {
              const boundary = document.importNode(sourcePath, true);
              boundary.classList.add('remote-map-boundary');
              boundary.setAttribute('stroke-width', String(side / 160));
              boundary.setAttribute('pointer-events', 'none');
              svg.append(boundary);
            });
            const countryDocument = parseSvg(asset.country, 'country outline');
            const sourceOutline = countryDocument.querySelector(`path[id="${code}"]`);
            if (sourceOutline) {
              const outline = document.importNode(sourceOutline, true);
              outline.removeAttribute('id');
              outline.classList.add('remote-region-outline');
              outline.setAttribute('fill', 'none');
              outline.setAttribute('stroke-width', String(side / 160));
              outline.dataset.baseStrokeWidth = String(side / 160);
              outline.setAttribute('pointer-events', 'none');
              svg.append(outline);
              remoteOutlineElements.set(code, outline);
            }
            const tooltipElement = document.createElement('div');
            tooltipElement.className = 'map-tooltip remote-map-tooltip';
            tooltipElement.innerHTML = '<strong class="remote-tooltip-region"></strong><span class="remote-tooltip-country"></span><span class="map-tooltip-label"></span><strong class="map-tooltip-value remote-tooltip-value"></strong>';
            tooltipElement.querySelector('.map-tooltip-label').textContent = (selectedMeasure.label || formatMeasureName(valueColumnName));
            shell.append(tooltipElement);
            feature.addEventListener('pointerenter', event => {
              crossHighlightRegion(countryOnlyPage ? regionInfo.country : (regionInfo.dataCode || code));
              showRemoteTooltip(code, event);
            });
            shell.addEventListener('click', event => {
              handleMapClick(feature.contains(event.target) ? code : null);
            });
            feature.addEventListener('pointermove', event => showRemoteTooltip(code, event));
            feature.addEventListener('pointerleave', () => {
              tooltipElement.style.display = 'none';
              crossHighlightRegion(null);
            });
            fillPath.addEventListener('focusin', () => {
              crossHighlightRegion(countryOnlyPage ? regionInfo.country : (regionInfo.dataCode || code));
              const boundsInPage = fillPath.getBoundingClientRect();
              showRemoteTooltip(code, { clientX: boundsInPage.left + boundsInPage.width / 2, clientY: boundsInPage.top + boundsInPage.height / 2 });
            });
            fillPath.addEventListener('focusout', () => {
              tooltipElement.style.display = 'none';
              crossHighlightRegion(null);
            });
            remoteRegionElements.set(code, fillPath);
            remoteTooltipElements.set(code, tooltipElement);
          });
        }

        function updateMap() {
          mapContent.style.transform = `translate(${panX}px, ${panY}px) scale(${zoom})`;
          mapContent.classList.toggle('show-region-values', zoom >= 1.7);
        }
        let profileYear;
        let profileRequest;
        let showRanks = false;
        let refreshProfileMap;
        async function loadProfile(panel, code) {
          plotRegionCode = null;
          profileRequest?.abort();
          compareProfile = null;
          profileRequest = new AbortController();
          const { signal } = profileRequest;
          const container = panel.querySelector('.sdhd-swarm');
          container.textContent = 'Loading SDHD scores…';
          try {
            const { renderProfile } = await import('./region-profile.js?v=sdhd3');
            if (signal.aborted) return;
            signal.addEventListener('abort', () => previewMeasure(null), { once: true });
            const compare = await renderProfile(container, code, profileYear, packSwarm, signal, highlightPlotRegion, previewMeasure, openRegionPage, showRanks, openMeasure);
            if (!signal.aborted) {
              compareProfile = compare;
              updateComparison(hoveredRegionCode);
            }
          } catch (error) {
            if (signal.aborted) return;
            container.textContent = 'Could not load SDHD scores. Select the region again to retry.';
            console.error(error);
          }
        }

        function updateRegionAddress(code) {
          const url = new URL(window.location.href);
          if (code) {
            url.searchParams.set('region', code);
            if (pinnedMap && !scoreNames.has(pinnedMap)) url.searchParams.set('profileMeasure', pinnedMap);
            else url.searchParams.delete('profileMeasure');
            url.searchParams.set('year', profileYear);
            if (valueColumnName) url.searchParams.set('column', valueColumnName);
          } else {
            for (const key of ['region', 'year', 'profileMeasure']) url.searchParams.delete(key);
          }
          window.history.replaceState(window.history.state, '', url);
        }

        function handleMapClick(code) {
          if (countryOnlyPage && code) return;
          const current = document.querySelector('.region-info')?.dataset.region;
          if (!code || code === current) restoreMeasureInfo();
          else openRegionPage(code);
        }

        function openRegionPage(code, point) {
          if (!isNutsRegionCode(code)) return;
          const region = mapRegionElements.get(code) || remoteRegionElements.get(code);
          if (!region && !point) return;
          plotRegionCode = null;
          selectedRegionCode = mapRegionElements.has(code)
            ? code
            : countryOnlyPage
              ? remoteRegionCountries.get(code) || code
              : remoteRegionDataCodes.get(code) || code;
          crossHighlightRegion(selectedRegionCode);

          let panel = document.querySelector('.region-info');
          if (!panel) {
            panel = document.createElement('div');
            panel.className = 'region-info';
            panel.setAttribute('aria-live', 'polite');
            const title = document.createElement('h1');
            title.className = 'region-info-title';
            const country = document.createElement('p');
            country.className = 'region-info-country';
            const container = document.createElement('div');
            container.className = 'sdhd-swarm';
            container.setAttribute('role', 'region');
            container.setAttribute('aria-label', 'SDHD scores across all regions');
            const header = document.createElement('header');
            header.className = 'region-heading';
            const arrow = document.createElement('span');
            arrow.className = 'region-comparison-arrow';
            arrow.textContent = '↔';
            const subtitle = document.createElement('span');
            subtitle.textContent = 'compared to';
            arrow.append(subtitle);
            const otherTitle = title.cloneNode(false);
            const toolbar = document.createElement('div');
            toolbar.className = 'region-toolbar';
            const key = document.createElement('div');
            key.className = 'region-hover-legend';
            for (const [color, result] of [['green', 'better'], ['red', 'worse']]) {
              const line = document.createElement('span');
              line.className = color;
              line.textContent = `${color} = this region scores ${result}`;
              key.append(line);
            }
            const otherCountry = country.cloneNode(false);
            header.append(title, country, arrow, otherTitle, otherCountry);
            const rankToggle = document.createElement('div');
            rankToggle.className = 'region-rank-toggle';
            rankToggle.setAttribute('role', 'radiogroup');
            rankToggle.setAttribute('aria-label', 'Region chart display');
            for (const mode of ['Values', 'Ranks']) {
              const label = document.createElement('label');
              const input = document.createElement('input');
              input.type = 'radio';
              input.name = 'region-display';
              input.value = mode;
              input.checked = (mode === 'Ranks') === showRanks;
              const text = document.createElement('span');
              text.textContent = mode;
              label.append(input, text);
              rankToggle.append(label);
            }
            rankToggle.addEventListener('change', event => {
              showRanks = event.target.value === 'Ranks';
              container.setAttribute('aria-label', showRanks ? 'Regional rankings' : 'SDHD scores across all regions');
              const selected = panel.dataset.region;
              loadProfile(panel, remoteRegionDataCodes.get(selected) || selected);
              if (pinnedMap) refreshProfileMap();
            });
            toolbar.append(rankToggle, key);
            menuMeasure.parentElement.hidden = true;
            menuRegions.replaceChildren(header, toolbar);
            menuRegions.hidden = false;
            panel.append(container);
            panel.showComparison = (name, place) => {
              if (otherTitle.textContent === name && otherCountry.textContent === place) return;
              header.classList.toggle('has-comparison', Boolean(name));
              otherTitle.textContent = name;
              otherCountry.textContent = place;
            };
            measureInfoPanel.hidden = true;
            measureInfoPanel.after(panel);

          }

          panel.dataset.region = code;
          panel.showComparison('', '');
          updateRegionAddress(code);
          mapMeasureTitle.classList.add('is-region-toggle');
          mapMeasureTitle.tabIndex = 0;
          mapMeasureTitle.title = 'Click to return to measure information';
          menuRegions.querySelector('.region-info-title').textContent = region?.dataset.regionName || point?.name || code;
          menuRegions.querySelector('.region-info-country').textContent = region?.dataset.countryName || point?.country || code.slice(0, 2);
          loadProfile(panel, remoteRegionDataCodes.get(code) || code);
        }
        function restoreMeasureInfo() {
          const regionInfoPanel = document.querySelector('.region-info');
          if (!regionInfoPanel || !measureInfoPanel) return;
          if (pinnedMap && !scoreNames.has(pinnedMap)) previewMeasure(null, true);
          plotRegionCode = null;
          profileRequest?.abort();
          compareProfile = null;
          menuRegions.hidden = true;
          menuRegions.replaceChildren();
          menuMeasure.parentElement.hidden = false;
          regionInfoPanel.remove();
          if (showRanks) {
            showRanks = false;
            if (pinnedMap) refreshProfileMap();
          }
          selectedRegionCode = null;
          crossHighlightRegion(null);
          updateRegionAddress(null);
          measureInfoPanel.hidden = false;
          highlightOverview?.(null);
          window.dispatchEvent(new Event('resize'));
          mapMeasureTitle.classList.remove('is-region-toggle');
          mapMeasureTitle.removeAttribute('tabindex');
          mapMeasureTitle.removeAttribute('title');
        }
        function showTooltip(region, x, y) {
          if (!region) {
            crossHighlightRegion(null);
            tooltip.style.display = 'none';
            return;
          }
          crossHighlightRegion(region.id);
          tooltipRegion.textContent = region.dataset.regionName || region.id;
          tooltipCountry.textContent = region.dataset.countryName || '';
          tooltipMeasure.textContent = region.dataset.measureValue === 'No data'
            ? 'No data'
            : formatMapValue(region.dataset.measureValue);
          tooltip.style.display = 'block';
          const left = Math.min(x + 14, viewport.clientWidth - tooltip.offsetWidth - 8);
          const top = Math.min(y + 14, viewport.clientHeight - tooltip.offsetHeight - 8);
          tooltip.style.left = `${Math.max(8, left)}px`;
          tooltip.style.top = `${Math.max(8, top)}px`;
        }
        function setHighlightedRegions(regions) {
          const selectedRegion = selectedRegionCode ? mapRegionElements.get(selectedRegionCode) : null;
          const nextRegions = [...new Set([selectedRegion, ...regions].filter(Boolean))];
          const previousSet = new Set(highlightedRegions);
          const nextSet = new Set(nextRegions);
          highlightedRegions.slice().reverse().forEach(region => {
            if (nextSet.has(region)) return;
            region.classList.remove('plot-hover');
            regionSymbols.get(region)?.classList.remove('is-highlighted');
            region.setAttribute('stroke', region.dataset.baseStroke);
            region.setAttribute('stroke-width', region.dataset.baseStrokeWidth);
            const parent = region.parentNode;
            const nextSibling = originalRegionNextSiblings.get(region);
            if (nextSibling && nextSibling.parentNode === parent) parent.insertBefore(region, nextSibling);
            else parent.append(region);
          });
          highlightedRegions = nextRegions;
          highlightedRegions.forEach(region => {
            regionSymbols.get(region)?.classList.add('is-highlighted');
            region.classList.toggle('plot-hover', region.id === plotRegionCode);
            const isSelected = region === selectedRegion;
            region.setAttribute('stroke', countryOnlyPage ? 'var(--country-outline)' : isSelected ? 'var(--contrast)' : '#000');
            const baseWidth = Number.parseFloat(region.dataset.baseStrokeWidth) || 0.05;
            region.setAttribute('stroke-width', String(baseWidth * (isSelected ? 30 : 20)));
            if (!previousSet.has(region)) region.parentNode.append(region);
          });
        }
        function zoomAt(nextZoom, x = viewport.clientWidth / 2, y = viewport.clientHeight / 2) {
          const next = Math.max(1, Math.min(8, nextZoom));
          const ratio = next / zoom;
          panX = x - (x - panX) * ratio;
          panY = y - (y - panY) * ratio;
          zoom = next;
          updateMap();
        }
        function mapHit(target) {
          if (!(target instanceof Element)) return null;
          return mapRegionElements.get(target.dataset.regionCode || target.closest('path[id]')?.id);
        }
        viewport.addEventListener('wheel', event => {
          if (event.target instanceof Element && event.target.closest('.atlas-logo, .map-legend, .measure-column-selector, .map-measure-navigation, #map-measure-title')) return;
          event.preventDefault();
          const rect = viewport.getBoundingClientRect();
          zoomAt(zoom * Math.exp(-event.deltaY * 0.001), event.clientX - rect.left, event.clientY - rect.top);
        }, { passive: false });
        viewport.addEventListener('pointerdown', event => {
          if (event.target instanceof Element && event.target.closest('.atlas-logo, .map-legend, .measure-column-selector, .map-measure-navigation, #map-measure-title')) return;
          const hit = mapHit(event.target);
          drag = {
            x: event.clientX - panX,
            y: event.clientY - panY,
            startX: event.clientX,
            startY: event.clientY,
            moved: false,
            regionCode: hit?.id || null,
          };
          viewport.setPointerCapture(event.pointerId);
        });
        viewport.addEventListener('pointermove', event => {
          if (drag) {
            if (Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) > 4) drag.moved = true;
            panX = event.clientX - drag.x;
            panY = event.clientY - drag.y;
            updateMap();
            showTooltip(null);
            return;
          }
          const target = mapHit(event.target);
          if (!target) {
            showTooltip(null);
            return;
          }
          const rect = viewport.getBoundingClientRect();
          showTooltip(target, event.clientX - rect.left, event.clientY - rect.top);
        });
        mapContent.addEventListener('keydown', event => {
          if (event.key !== 'Enter' && event.key !== ' ') return;
          const target = event.target instanceof Element ? event.target.closest('path[id]') : null;
          if (!target) return;
          event.preventDefault();
          handleMapClick(target.id);
        });
        viewport.addEventListener('pointerleave', () => showTooltip(null));
        viewport.addEventListener('pointerdown', () => showTooltip(null));
        viewport.addEventListener('pointerup', () => {
          if (drag && !drag.moved) handleMapClick(drag.regionCode);
          drag = null;
        });
        viewport.addEventListener('pointercancel', () => { drag = null; });
        legendGradient.addEventListener('pointermove', event => {
          const rect = legendGradient.getBoundingClientRect();
          const position = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
          const cap = legendCap();
          if (cap && (position <= cap || position >= 1 - cap)) {
            tooltip.style.display = 'none';
            setHighlightedRegions([]);
            return;
          }
          const scalePosition = (position - cap) / (1 - (2 * cap));
          const hoveredValue = VALUE_MIN + scalePosition * (VALUE_MAX - VALUE_MIN);
          const matches = [...mapContent.querySelectorAll('path[id]')]
            .filter(region => region.dataset.measureValue !== 'No data' && Math.abs(Number(region.dataset.measureValue) - hoveredValue) <= 1)
            .sort((a, b) => Number(a.dataset.originalOrder) - Number(b.dataset.originalOrder));
          tooltip.style.display = 'none';
          setHighlightedRegions(matches);
        });
        legendGradient.addEventListener('pointerleave', () => setHighlightedRegions([]));
        mapContent.addEventListener('focusin', event => {
          const target = event.target.closest('path[id]');
          if (!target) return;
          setHighlightedRegions([target]);
          const bounds = target.getBoundingClientRect();
          const rect = viewport.getBoundingClientRect();
          showTooltip(target, bounds.left + bounds.width / 2 - rect.left, bounds.top + bounds.height / 2 - rect.top);
        });
        mapContent.addEventListener('focusout', () => showTooltip(null));
        updateMap();
        alignMapYear();
        window.addEventListener('resize', alignMapYear);

        const status = document.querySelector('#load-status');
        try {
          loadDescriptions();
          const csvResponse = await fetch(csvUrl);
          if (!csvResponse.ok) throw new Error(`${measureName}.csv request failed (${csvResponse.status})`);
          const sourceRows = parseCsv(await csvResponse.text());
          if (!sourceRows.length) throw new Error('The CSV file is empty.');
          const headers = sourceRows[0];
          const codeIndex = headers.indexOf('NUTS_ID');
          const yearIndex = headers.indexOf('Year');
          if (codeIndex < 0 || yearIndex < 0) throw new Error('Expected NUTS_ID and Year columns.');
          const valueColumnIndexes = findMeasureValueIndexes(sourceRows);
          const requestedColumn = currentUrl.searchParams.get('column');
          valueColumnIndex = valueColumnIndexes.find(index => headers[index] === requestedColumn)
            ?? valueColumnIndexes[0] ?? -1;
          if (valueColumnIndex < 0) throw new Error('The CSV does not contain a numeric measure column.');
          valueColumnName = headers[valueColumnIndex];
          if (descriptions.size) updateDescription();
          // Check actual observations per column, not empty placeholder rows in annual files.
          const observed = (row, column) => row[yearIndex]?.trim() && row[column]?.trim()
            && Number.isFinite(+row[yearIndex]) && Number.isFinite(+row[column]);
          function levelsFor(column) {
            const has = test => sourceRows.some(row => test(row[codeIndex]?.trim()) && observed(row, column));
            return { countries: has(isCountryCode), regions: has(isNutsRegionCode) };
          }
          const switcher = document.querySelector('.level-switch');
          const editions = JSON.parse(await temporalText('editions.json'));
          const countryEdition = editions.find(edition => edition.year === 2016);
          const loaders = {
            countries: createMapLoader(true, countryEdition),
            regions: createMapLoader(false, countryEdition),
          };
          let level, countryOnly, rows, years, mapCodes, byYear, domain;
          const mapForYear = year => countryOnly ? countryEdition : editionForYear(editions, year);
          const loadMap = edition => loaders[level](edition);

          function configureLevel(preference) {
            const levels = levelsFor(valueColumnIndex);
            countryOnly = levels.countries && (!levels.regions || preference === 'countries');
            countryOnlyPage = countryOnly;
            level = countryOnly ? 'countries' : 'regions';
            const matchesLevel = countryOnly ? isCountryCode : isNutsRegionCode;
            rows = sourceRows.filter((row,i) => !i || matchesLevel(row[codeIndex]?.trim()));
            const validRows = rows.slice(1).filter(row => observed(row, valueColumnIndex));
            if (!validRows.length) throw new Error('No observations at this geographic level.');
            [VALUE_MIN, VALUE_MAX] = d3.extent(validRows, row => +row[valueColumnIndex]);
            const barRows = sourceRows.slice(1).filter(row => {
              const code = row[codeIndex]?.trim();
              return isCountryCode(code) || isNutsRegionCode(code);
            });
            barCountries = [...new Set(barRows.map(row => profileCountry(row[codeIndex].trim())))];
            barExtent = d3.extent(barRows, row => observed(row, valueColumnIndex) ? +row[valueColumnIndex] : undefined);
            years = [...new Set(validRows.map(row => +row[yearIndex]))].sort((a,b) => a-b);
            const codeField = countryOnly ? 'countryCodes' : 'regionCodes';
            const usedEditions = new Set(years.map(mapForYear));
            mapCodes = new Set([...usedEditions].flatMap(edition => edition[codeField]));
            byYear = indexYearValues(barRows);
            domain = mappedExtent();
            renderCoverageSummary(rows, countryOnly);
            switcher.hidden = !(levels.countries && levels.regions);
            for (const button of switcher.querySelectorAll('button')) {
              button.setAttribute('aria-pressed', button.dataset.level === level);
            }
            const place = countryOnly ? 'country' : 'region';
            trendDescription.textContent = `Each line follows one ${place} over time, and hovering selects the year shown in the other charts.`;
            document.querySelector('.swarm-caption').textContent =
              `Each dot represents one ${place}, and the dashed line marks the median.`;
            document.querySelector('.scatter-caption').textContent =
              `Each dot pairs two values for one ${place}, and the dashed line shows the linear fit.`;
          }
          function indexYearValues(observations) {
            const byYear = new Map(years.map(year => [year, new Map()]));
            for (const row of observations) {
              const code = row[codeIndex]?.trim();
              const raw = row[valueColumnIndex]?.trim();
              if (!raw || !row[yearIndex]?.trim()) continue;
              const year = Number(row[yearIndex]);
              const value = Number(raw);
              if (!byYear.has(year) || !Number.isFinite(value)) continue;
              const items = byYear.get(year);
              // Preserve the main map's existing tie-break for duplicate observations.
              if (!items.has(code) || value < items.get(code).value) items.set(code, { code, year, value });
            }
            return byYear;
          }
          function mappedExtent(codes = mapCodes) {
            return d3.extent(rows.slice(1), row => {
              if (!codes.has(row[codeIndex]?.trim()) || !row[valueColumnIndex]?.trim()) return undefined;
              const value = Number(row[valueColumnIndex]);
              return Number.isFinite(value) ? value : undefined;
            });
          }
          configureLevel(requestedLevel);
          function refreshSwarm() {
            renderBeeswarm(measureRegions, domain, countryOnly, selectedYear, crossHighlightRegion);
          }
          window.addEventListener('resize', refreshSwarm);
          const remoteMapAssets = new Map(await Promise.all(REMOTE_REGIONS.map(async ({ code }) => {
            async function loadLayer(layer) {
              const file = `NUTS_${layer}_${code}.svg`;
              const response = await fetch(atlasUrl(`data/geo/${file}`));
              if (!response.ok) throw new Error(`Could not load ${file} (${response.status})`);
              return response.text();
            }
            const [boundary, country, region] = await Promise.all([
              loadLayer('BN_03M_2024_3035_LEVL_0'),
              loadLayer('RG_03M_2024_3035_LEVL_0'),
              loadLayer('RG_10M_2024_3035_LEVL_2'),
            ]);
            return [code, { boundary, country, region }];
          })));
          // Inset geometry and labels are independent of the timeline.
          buildRemoteMaps(remoteMapAssets, parseCsv(await temporalText(editions.at(-1).names)));
          let refreshScatter = () => {};
          let selectedYear;
          const legend = legendGradient.closest('.map-legend');
          legend.setAttribute('role', 'group');
          const legendBadge = createTruncationBadge('legend-start-badge', 'Truncated Legend');
          legend.append(legendBadge);
          const measureTitle = mapMeasureTitle.textContent;

          let hoveredMap = null;
          const sdhdStyle = {
            sdhd: true, name: 'SDHD', min: 0, max: 1, format: d3.format('.3f'),
            get color() { return getComputedStyle(document.documentElement).getPropertyValue('--sdhd-color').trim(); },
          };
          let requestId = 0;
          const selectYear = async year => {
            if (!years.includes(year)) return;
            const request = ++requestId;
            const yearChanged = selectedYear !== year;
            selectedYear = year;
            if (menuIndex && profileYear !== year) renderOverview(year, countryOnly);
            profileYear = year;
            if (yearChanged || !tree.childElementCount) renderClassification();
            const panel = document.querySelector('.region-info');
            if (yearChanged && panel) {
              const id = panel.dataset.region;
              loadProfile(panel, remoteRegionDataCodes.get(id) || id);
            }
            const snapshotId = hoveredMap || pinnedMap || (isSdhdIndex && stripeRadio.checked ? 'SDHD' : null);
            if (snapshotId) {
              try {
                const { loadScores, profileMap, domainHatch, drawStripeKey, rankedRows, positionLabel } = await import('./region-profile.js?v=sdhd3');
                const source = await loadScores(profileYear, level);
                const scores = showRanks ? rankedRows(source) : source;
                if (request !== requestId) return;
                const sdhd = snapshotId === 'SDHD';
                const snapshot = sdhd
                  ? { ...sdhdStyle, domainHatch, drawStripeKey, previewMeasure, values: new Map(scores.map(row => [row.code, row])) }
                  : profileMap(snapshotId, scores);
                if (!snapshot) throw new Error('Regional map unavailable');
                if (showRanks) {
                  const count = scores[0]?.rankCounts[snapshot.name] || 0;
                  snapshot.rankCount = count;
                  snapshot.format = value => positionLabel(value, count);
                  snapshot.name += ' rank';
                  snapshot.min = 0;
                  snapshot.max = 1;
                }
                const isScore = sdhd || scoreNames.has(snapshotId) || showRanks;
                const edition = mapForYear(year);
                const [svg, outlines, names] = await loadMap(edition);
                if (request !== requestId) return;
                if (!isScore) {
                  const [min, max] = d3.extent(snapshot.values.values(), row => row.value);
                  snapshot.min = Math.min(0, min ?? 0);
                  snapshot.max = Math.max(0, max ?? 1);
                  if (snapshot.min === snapshot.max) snapshot.max = 1;
                }
                // The timeline still drives the original charts while a score is pinned.
                if (yearChanged || !measureRegions.size) {
                  const [map, borders, regionNames] = await loadMap(mapForYear(year));
                  if (request !== requestId) return;
                  const maximum = Math.max(...domain.map(Math.abs)) || 0;
                  measureRegions = renderCsv(byYear.get(year), maximum, map, regionNames, year, countryOnly,
                    borders, highlightCountryOutline, clearCountryOutlineHighlight);
                  refreshSwarm();
                  refreshScatter();
                }
                activePreview = snapshot;
                countryOnlyPage = countryOnly;
                legendBadge.hidden = true;
                mapMeasureTitle.textContent = snapshot.name;
                mapCurrentYear.textContent = String(year);
                if (panel) updateRegionAddress(panel.dataset.region);
                mapContent.dataset.mapYear = String(edition.year);
                tooltip.querySelector('.map-tooltip-label').textContent = snapshot.name;
                document.querySelector('#measure-column-selector').hidden = true;
                mapRegionElements = renderCsv(snapshot.values, Math.max(-snapshot.min, snapshot.max),
                  svg, names, year, countryOnly, outlines, highlightCountryOutline, clearCountryOutlineHighlight, snapshot);
                // A dot can receive pointerenter before the SDHD map finishes loading.
                crossHighlightRegion(hoveredRegionCode);
                alignMapYear();
              } catch (error) {
                if (request !== requestId) return;
                status.textContent = error.message;
                if (hoveredMap) await previewMeasure(null);
                else await previewMeasure(null, true);
              }
              return;
            }
            const edition = mapForYear(year);
            let assets;
            try {
              assets = await loadMap(edition);
            } catch (error) {
              if (request === requestId) status.textContent = error.message;
              return;
            }
            // Rapid pointer movement can complete requests out of order.
            if (request !== requestId) return;
            const [mapSvg, outlineSvg, nutsRows] = assets;
            activePreview = null;
            legendBadge.hidden = VALUE_MIN === 0;
            mapCurrentYear.textContent = String(year);
            mapContent.dataset.mapYear = String(edition.year);
            const symbolMaximum = Math.max(...domain.map(Math.abs)) || 0;
            measureRegions = renderCsv(byYear.get(year), symbolMaximum, mapSvg, nutsRows, year, countryOnly, outlineSvg, highlightCountryOutline, clearCountryOutlineHighlight);
            mapRegionElements = measureRegions;
            countryOnlyPage = countryOnly;
            mapMeasureTitle.textContent = measureTitle;
            tooltip.querySelector('.map-tooltip-label').textContent = (selectedMeasure.label || formatMeasureName(valueColumnName));
            document.querySelector('#measure-column-selector').hidden = valueColumnIndexes.length <= 1;
            const activePanel = document.querySelector('.region-info');
            if (activePanel) updateRegionAddress(activePanel.dataset.region);
            refreshSwarm();
            if (highlightedCode) crossHighlightRegion(highlightedCode);
            else setHighlightedRegions([]);
            refreshScatter();
          };
          // Hover changes only the rendered map. A click changes the return target too.
          previewMeasure = async (id, pin = false) => {
            if (pin && id === 'SDHD') return openMeasure('spes_total_sdhd');
            const previous = hoveredMap || pinnedMap;
            hoveredMap = pin ? null : id;
            if (pin) {
              pinnedMap = id;
              renderClassification();
              stripeRadio.parentElement.hidden = !isSdhdIndex || !!id;
              if (id && stripeRadio.checked) {
                modeSelector.querySelector(`input[value="${mapMode}"]`).checked = true;
              }
              updateAddress();
              const panel = document.querySelector('.region-info');
              if (panel) updateRegionAddress(panel.dataset.region);
            }
            if (previous === (hoveredMap || pinnedMap)) return;
            showTooltip(null);
            await selectYear(selectedYear);
            alignMapYear();
          };
          const requestedYear = Number(currentUrl.searchParams.get('year'));
          await selectYear(years.includes(requestedYear) ? requestedYear : years.at(-1));
          refreshProfileMap = () => {
            selectYear(selectedYear);
            alignMapYear();
          };
          window.addEventListener('themechange', refreshProfileMap);
          modeSelector?.addEventListener('change', refreshProfileMap);

          const onRegionHover = code => crossHighlightRegion(code);
          const onRegionLeave = () => crossHighlightRegion(null);
          const getRegionDetails = code => {
            const region = mapRegionElements.get(code) || remoteRegionElements.get(code);
            return region ? {
              regionName: region.dataset.regionName,
              countryName: region.dataset.countryName,
            } : null;
          };
          const columnSelector = document.querySelector('#measure-column-selector');
          columnSelector.hidden = valueColumnIndexes.length <= 1;
          const columnOptions = columnSelector.querySelector('.measure-column-options');
          columnOptions.replaceChildren(...valueColumnIndexes.map(index => {
            const label = document.createElement('label');
            label.className = 'measure-column-option';
            const radio = document.createElement('input');
            radio.type = 'radio';
            radio.name = 'measure-data-column';
            radio.value = String(index);
            radio.checked = index === valueColumnIndex;
            const text = document.createElement('span');
            text.textContent = formatMeasureName(rows[0][index]);
            label.append(radio, text);
            return label;
          }));
          if (!columnSelector.hidden) {
            const radios = [...columnOptions.querySelectorAll('input[type="radio"]')];
            document.addEventListener('keydown', event => {
              if (activePreview || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return;
              if (event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
              const target = event.target;
              if (target.isContentEditable || target.closest('select, textarea, details, input:not([name="measure-data-column"])')) return;
              event.preventDefault();
              const index = radios.findIndex(radio => radio.checked);
              const step = event.key === 'ArrowDown' ? 1 : -1;
              const next = radios[(index + step + radios.length) % radios.length];
              next.focus({ preventScroll: true });
              next.click();
              next.scrollIntoView({ block: 'nearest', inline: 'nearest' });
            });
          }
          document.querySelectorAll('[data-measure-label]').forEach(label => { label.textContent = (selectedMeasure.label || formatMeasureName(valueColumnName)); });
          const scatterSelect = document.querySelector('#scatter-measure-select');
          const scatterStatus = document.querySelector('#scatter-status');
          const scatterMeasures = catalog.map(item => item.name).filter(name => name !== measureName);
          scatterSelect.replaceChildren(...scatterMeasures.map(name => {
            const option = document.createElement('option');
            option.value = name;
            option.textContent = catalog.find(item => item.name === name)?.label || formatMeasureName(name);
            return option;
          }));
          const scatterCache = new Map();
          refreshScatter = () => {
            const otherMeasure = scatterSelect.value;
            if (!otherMeasure) return;
            const comparison = scatterCache.get(otherMeasure);
            if (!comparison) return;
            const year = selectedYear;
            renderScatterChart(
              rows,
              comparison,
              year,
              new Set(measureRegions.keys()),
              countryOnly,
              onRegionHover,
              onRegionLeave,
              highlightCountryOutline,
              clearCountryOutlineHighlight,
            );
          };
          const loadScatterMeasure = async () => {
            document.querySelector('#scatter-stats').textContent = '';
            document.querySelector('#scatter-chart').replaceChildren();
            const otherMeasure = scatterSelect.value;
            if (!otherMeasure) {
              scatterStatus.textContent = 'No other measures are available.';
              return;
            }
            scatterStatus.textContent = `Loading ${formatMeasureName(otherMeasure)}…`;
            try {
              if (!scatterCache.has(otherMeasure)) {
                const response = await fetch(csvFor(otherMeasure));
                if (!response.ok) throw new Error(`Request failed (${response.status})`);
                const comparisonRows = parseCsv(await response.text());
                scatterCache.set(otherMeasure, comparisonRows);
              }
              refreshScatter();
            } catch (error) {
              scatterStatus.textContent = `Could not load ${formatMeasureName(otherMeasure)}: ${error.message}`;
            }
          };
          scatterSelect.addEventListener('change', loadScatterMeasure);
          const drawTrends = () => renderTrendChart(rows, years, mapCodes, countryOnly,
            selectYear, onRegionHover, onRegionLeave, getRegionDetails);
          drawTrends();
          window.addEventListener('resize', drawTrends);
          function switchView(preference, column) {
            valueColumnIndex = column;
            valueColumnName = headers[column];
            configureLevel(preference);
            requestedLevel = level;
            const year = years.includes(selectedYear) ? selectedYear : years.at(-1);
            const url = new URL(location.href);
            url.searchParams.set('level', level);
            url.searchParams.set('column', valueColumnName);
            url.searchParams.set('year', year);
            if (countryOnly) {
              if (measureInfoPanel.hidden) restoreMeasureInfo();
              url.searchParams.delete('region');
              url.searchParams.delete('profileMeasure');
            }
            history.replaceState(history.state, '', url);
            menuList.querySelectorAll('.measure-page-name').forEach(link => {
              link.href = pageUrl(link.dataset.measureTarget);
            });
            // Stripe and preview maps also need fresh chart data when the year stays the same.
            measureRegions = new Map();
            profileYear = null;
            document.querySelectorAll('[data-measure-label]').forEach(label => {
              label.textContent = selectedMeasure.label || formatMeasureName(valueColumnName);
            });
            hoveredRegionCode = plotRegionCode = highlightedCode = null;
            updateDescription();
            selectYear(year);
            renderClassification();
            drawTrends();
            alignMapYear();
          }
          switcher.addEventListener('click', event => {
            const target = event.target.closest('button[data-level]');
            if (target && target.dataset.level !== level) switchView(target.dataset.level, valueColumnIndex);
          });
          columnOptions.addEventListener('change', event => {
            const radio = event.target.closest('input[name="measure-data-column"]');
            if (radio?.checked) switchView(level, Number(radio.value));
          });
          alignMapYear();
          if (requestedScore) {
            await previewMeasure(requestedScore, true);
          } else if (!countryOnly && requestedRegion && requestedProfile) {
            await previewMeasure(requestedProfile, true);
          }
          if (requestedRegion && !countryOnly) {
            // A swarm can include regions absent from the current map edition.
            let point;
            if (!mapRegionElements.has(requestedRegion) && !remoteRegionElements.has(requestedRegion)) {
              const { loadScores } = await import('./region-profile.js?v=sdhd3');
              point = (await loadScores(profileYear)).find(row => row.code === requestedRegion);
            }
            openRegionPage(requestedRegion, point);
            if (!selectedRegionCode) updateRegionAddress(null);
          }
          setupAutomation(nextButton, pageUrl, currentUrl.searchParams.get('automate') === '1');
          if (scatterMeasures.length) {
            const defaultMeasure = measureName === 'GDP' ? 'LifeExp' : 'GDP';
            const defaultIndex = scatterMeasures.findIndex(name => name.toLowerCase() === defaultMeasure.toLowerCase());
            scatterSelect.selectedIndex = defaultIndex >= 0 ? defaultIndex : Math.floor(Math.random() * scatterMeasures.length);
            loadScatterMeasure();
          }
        } catch (error) {
          status.textContent = `Could not load ${measureName}: ${error.message}`;
        }
      }
