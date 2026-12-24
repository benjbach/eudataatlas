if (document.body.hasAttribute('data-measure')) import('./theme.js');
// Set per-measure endpoint colors with any CSS color string (hex, rgb(), or a named color).
      const atlasRoot = new URL('../../', document.currentScript.src);
      const atlasUrl = path => new URL(path, atlasRoot).href;
      let staticAtlas = false;
      let measureName = '';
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
      let allCountryCodes = [];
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
        return /^[A-Za-z]{2}$/.test(code);
      }

      function isNutsRegionCode(code) {
        return /^[A-Za-z]{2}[A-Za-z0-9]{1,3}$/.test(code);
      }

      function findMeasureValueIndexes(rows) {
        const metadataColumns = new Set([
          'nuts_id', 'year', 'nuts_level', 'nuts_label', 'nuts', 'nuts_name',
          'country', 'country_code', 'cntr_code', 'time_period',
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
        const rows = [];
        let row = [];
        let cell = '';
        let quoted = false;
        for (let i = 0; i < text.length; i += 1) {
          const char = text[i];
          if (quoted) {
            if (char === '"' && text[i + 1] === '"') { cell += '"'; i += 1; }
            else if (char === '"') quoted = false;
            else cell += char;
          } else if (char === '"') quoted = true;
          else if (char === ',') { row.push(cell); cell = ''; }
          else if (char === '\n' || char === '\r') {
            if (char === '\r' && text[i + 1] === '\n') i += 1;
            row.push(cell);
            if (row.some(value => value.length > 0)) rows.push(row);
            row = [];
            cell = '';
          } else cell += char;
        }
        row.push(cell);
        if (row.some(value => value.length > 0)) rows.push(row);
        return rows;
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

      function renderCoverageSummary(rows) {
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
          const hasValue = values.slice(2).some(value => value?.trim() && Number.isFinite(Number(value)));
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
          return { fraction, label: `${year}: ${(fraction * 100).toFixed(1)}% missing across countries and regions` };
        });
        appendCells('coverage-year-cells', yearCells);
        document.querySelector('#coverage-year-count').textContent = `(${orderedYears.length})`;

        const entityCells = codes => [...codes].sort().map(code => {
          const missing = orderedYears.filter(year => !available.has(`${code}\u0000${year}`)).length;
          const fraction = orderedYears.length ? missing / orderedYears.length : 0;
          return { fraction, label: `${code}: ${(fraction * 100).toFixed(1)}% of years missing` };
        });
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
        const base = staticAtlas ? 'data/geo/geo-temporal/' : 'measure-map/temporal/';
        const response = await fetch(atlasUrl(base + file));
        if (!response.ok) throw new Error(`Could not load ${file} (${response.status})`);
        return response.text();
      }

      // Compare only matching geographic IDs in consecutive calendar years.
      function annualChanges(byYear, mapForYear, countryOnly) {
        const field = countryOnly ? 'countryCodes' : 'regionCodes';
        const changes = new Map();
        let limit = 0;
        for (const [year, current] of byYear) {
          const previous = byYear.get(year - 1);
          const deltas = new Map();
          changes.set(year, deltas);
          if (!previous) continue;
          const previousCodes = new Set(mapForYear(year - 1)[field]);
          for (const code of mapForYear(year)[field]) {
            if (!previousCodes.has(code) || !previous.has(code) || !current.has(code)) continue;
            const delta = current.get(code).value - previous.get(code).value;
            deltas.set(code, delta);
            limit = Math.max(limit, Math.abs(delta));
          }
        }
        return { changes, limit };
      }

      function createYearMaps(grid, years, mapForYear, loadMap, countryOnly, selectYear) {
        const geometry = new WeakMap();
        const legend = grid.parentElement.querySelector('.change-scale');
        const changeColor = d3.scaleLinear().clamp(true);
        let changes;
        function pathsFor(svg) {
          if (!geometry.has(svg)) {
            const paths = [...svg.querySelectorAll('path')].map(path => ({
              code: path.id,
              shape: new Path2D(path.getAttribute('d')),
              rule: path.getAttribute('fill-rule') || 'nonzero',
              cx: Number(path.dataset.cx),
              cy: Number(path.dataset.cy),
            }));
            geometry.set(svg, paths);
          }
          return geometry.get(svg);
        }

        function project(ctx, svg) {
          const [x, y, width] = svg.getAttribute('viewBox').split(' ').map(Number);
          const scale = ctx.canvas.width / width;
          ctx.setTransform(scale, 0, 0, scale, -x * scale, -y * scale);
        }

        const hatch = document.createElement('canvas');
        hatch.width = hatch.height = 8;
        const ink = hatch.getContext('2d');
        let values, maximum, circles, boundary, background, axis, palette;
        const buttons = new Map();
        const visible = new Set();

        async function paint(button) {
          if (!values) return;
          const year = Number(button.dataset.year);
          const canvas = button.querySelector('canvas');
          const [map, outline] = await loadMap(mapForYear(year));
          if (!visible.has(button)) return;
          button.querySelector('.year-map-year').textContent = year;
          const ctx = canvas.getContext('2d');
          ctx.resetTransform();
          ctx.clearRect(0, 0, canvas.width, canvas.height);
          project(ctx, map);
          const missing = ctx.createPattern(hatch, 'repeat');
          const symbols = [];
          ctx.lineWidth = countryOnly ? .5 : .25;
          ctx.strokeStyle = countryOnly ? boundary : circles ? axis : background;
          for (const path of pathsFor(map)) {
            const delta = changes.get(year).get(path.code);
            if (delta === undefined || !circles) {
              ctx.fillStyle = delta === undefined ? missing : changeColor(delta);
              ctx.fill(path.shape, path.rule);
            } else {
              symbols.push({ path, value: values.get(year).get(path.code).value, delta });
            }
            ctx.stroke(path.shape);
          }
          if (outline) {
            project(ctx, outline);
            ctx.strokeStyle = boundary;
            ctx.lineWidth = .55;
            for (const path of pathsFor(outline)) {
              if (!path.code) ctx.stroke(path.shape);
            }
          }
          if (circles) {
            project(ctx, map);
            for (const { path, value, delta } of symbols.sort((a, b) => Math.abs(b.value) - Math.abs(a.value))) {
              ctx.beginPath();
              ctx.arc(path.cx, path.cy, symbolRadius(value, countryOnly ? 15 : 6, maximum), 0, Math.PI * 2);
              ctx.fillStyle = changeColor(delta);
              ctx.fill();
            }
          }
        }

        function render(button) {
          paint(button).catch(error => {
            button.querySelector('.year-map-year').textContent = button.dataset.year + ' · Map unavailable';
            console.error(error);
          });
        }
        const observer = new IntersectionObserver(entries => {
          for (const { target, isIntersecting } of entries) {
            if (isIntersecting) {
              visible.add(target);
              render(target);
            } else visible.delete(target);
          }
        }, { rootMargin: '350px' });
        for (const year of years) {
          const button = document.createElement('button');
          button.type = 'button';
          button.dataset.year = year;
          button.title = `Show ${year} on the main map`;
          const name = document.createElement('span');
          name.className = 'widget-measure';
          name.textContent = formatMeasureName(measureName);
          const label = document.createElement('span');
          label.className = 'year-map-year';
          label.textContent = year;
          const canvas = document.createElement('canvas');
          canvas.width = canvas.height = 480;
          canvas.setAttribute('aria-hidden', 'true');
          button.append(name, ' ', label, canvas);
          button.addEventListener('click', () => selectYear(year));
          grid.append(button);
          buttons.set(year, button);
          observer.observe(button);
        }

        return (year, byYear, symbolMaximum, useCircles) => {
          for (const [key, button] of buttons) button.setAttribute('aria-pressed', key === year);
          const key = [COLOR_LOW, COLOR_HIGH, monochrome()].join('/');
          if (byYear === values && useCircles === circles && key === palette) return;
          if (byYear !== values) {
            const result = annualChanges(byYear, mapForYear, countryOnly);
            changes = result.changes;
            const bound = result.limit || 1;
            changeColor.domain([-bound, -bound / 2, 0, bound / 2, bound]);
          }
          palette = key;
          values = byYear;
          circles = useCircles;
          grid.parentElement.querySelector('.change-caption').textContent =
            'Colors show change from the previous year. Orange marks decreases and green marks increases. Stronger colors show larger changes.' +
            (circles ? ' Circle area shows the magnitude of the current value.' : '');
          maximum = symbolMaximum;
          const styles = getComputedStyle(document.body);
          const color = key => styles.getPropertyValue(key).trim();
          background = color('--canvas');
          const colors = ['#e66b00', '#ffcc59', background, '#70cf89', '#008342'];
          changeColor.range(colors);
          legend.style.background = `linear-gradient(to right, ${colors.join(', ')})`;
          axis = color('--axis');
          boundary = color('--year-map-boundary');
          ink.fillStyle = color('--track');
          ink.fillRect(0, 0, 8, 8);
          ink.strokeStyle = color('--hatch');
          ink.stroke(new Path2D('M-2 2L2 -2M0 8L8 0M6 10L10 6'));
          visible.forEach(render);
        };
      }

      function symbolRadius(value, maxRadius, maximum) {
        return maximum ? maxRadius * Math.sqrt(Math.abs(value) / maximum) : 0;
      }

      function drawSymbol(layer, region, value, x, y, maxRadius, maximum) {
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
        circle.setAttribute('fill', valueColor(value));
        const label = document.createElementNS('http://www.w3.org/2000/svg', 'text');
        label.classList.add('circle-value-label');
        label.setAttribute('aria-hidden', 'true');
        label.setAttribute('x', x);
        label.setAttribute('y', y);
        label.textContent = formatMeasureValue(value);
        label.setAttribute('font-size', Math.min(radius, 2.8 * radius / label.textContent.length));
        symbol.append(circle, label);
        regionSymbols.set(region, symbol);
        layer.append(symbol);
      }

      function setWidgetYear(title, year) {
        let stamp = title.querySelector('.widget-year');
        if (!stamp) {
          const name = document.createElement('span');
          name.className = 'widget-measure';
          name.textContent = ' ' + formatMeasureName(measureName);
          stamp = document.createElement('span');
          stamp.className = 'widget-year';
          title.append(name, stamp);
        }
        stamp.textContent = ' ' + year;
      }

      function renderCsv(measureByCode, symbolMaximum, mapSvg, nutsRows, selectedYear, countryOnly, outlineSource, onCountryHover, onCountryLeave) {
        const circles = document.querySelector('input[name="map-mode"]:checked')?.value === 'circle';
        const mapCaption = document.querySelector('.map-caption');
        if (mapCaption) mapCaption.textContent =
          (circles ? 'Circle color shows the value and area shows its magnitude.' : 'Fill color shows the value on the map scale.') +
          ' Hatching marks missing data.';
        const maxRadius = countryOnly ? 15 : 6;
        const start = VALUE_MIN;
        const end = VALUE_MAX;
        COLOR_SCALE = d3.scaleLinear(
          [start, end],
          [COLOR_LOW, COLOR_HIGH],
        ).clamp(true).interpolate(monochrome() ? d3.interpolateRgb : interpolateMeasure);

        const legendGradient = document.querySelector('.map-legend-gradient');
        const cap = legendCap() * 100;
        const innerStops = Array.from({ length: 101 }, (_, index) => {
          const value = start + ((end - start) * index) / 100;
          const position = cap + ((100 - (2 * cap)) * index) / 100;
          return `${COLOR_SCALE(value)} ${position}%`;
        });
        legendGradient.style.background = monochrome()
          ? 'linear-gradient(90deg, var(--scale-low), var(--scale-high))'
          : `linear-gradient(90deg, #000 0%, #000 ${cap}%, ${innerStops.join(', ')}, #000 ${100 - cap}%, #000 100%)`;
        const startLabel = formatNumber(start);
        const endLabel = formatNumber(end);
        document.querySelector('#legend-below').textContent = `< ${startLabel}`;
        document.querySelector('#legend-min').textContent = startLabel;
        document.querySelector('#legend-max').textContent = endLabel;
        document.querySelector('#legend-above').textContent = `> ${endLabel}`;
        let rangeNote = monochrome()
          ? 'Values outside the range use the nearest endpoint shade.'
          : 'Values outside the legend range are black.';
        if (circles) rangeNote += VALUE_MIN < 0
          ? ' Circle area shows absolute value. Color shows signed value.'
          : ' Circle area is proportional to the value.';
        document.querySelector('.map-legend-labels').nextElementSibling.textContent = rangeNote;
        document.querySelector('.map-legend').setAttribute(
          'aria-label',
          `${formatMeasureName(valueColumnName)} legend for ${selectedYear}. ${startLabel} to ${endLabel}. ${rangeNote}`,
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
          region.setAttribute('fill', item ? (circles ? 'transparent' : valueColor(item.value)) : `url(#${region.dataset.hatchId})`);
          regionSymbols.get(region)?.remove();
          if (circles && item) {
            const box = region.ownerSVGElement.viewBox.baseVal;
            drawSymbol(region.parentNode, region, item.value, box.x + box.width / 2, box.y + box.height / 2,
              maxRadius * box.width * 9 / 386.5, symbolMaximum);
          }
          region.setAttribute('aria-label', `${regionName}, ${countryName}. ${formatMeasureName(valueColumnName)}: ${item ? formatMeasureValue(item.value) : 'no data'}`);
          const remoteTooltipLabel = remoteTooltipElements.get(code)?.querySelector('.map-tooltip-label');
          if (remoteTooltipLabel) remoteTooltipLabel.textContent = formatMeasureName(valueColumnName);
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
        const mappedCountries = new Set(remoteRegionCountries.values());
        svg.querySelectorAll('path[id]').forEach((region, index) => {
          originalRegionNextSiblings.set(region, region.nextSibling);
          region.dataset.originalOrder = String(index);
          const item = measureByCode.get(region.id);
          const countryCode = region.id.slice(0, 2);
          mappedCountries.add(countryCode);
          const regionName = regionNames.get(region.id) || region.id;
          const countryName = countryNames.get(countryCode) || countryCode;
          region.setAttribute('fill', item ? (circles ? 'transparent' : valueColor(item.value)) : 'url(#no-data-hatch)');
          region.dataset.baseStroke = countryOnly ? 'var(--country-boundary)' : circles ? 'var(--axis)' : 'var(--canvas)';
          region.setAttribute('stroke', region.dataset.baseStroke);
          region.dataset.baseStrokeWidth = region.getAttribute('stroke-width') || '0.05';
          region.setAttribute('tabindex', '0');
          region.setAttribute('role', 'graphics-symbol');
          region.setAttribute('aria-label', `${regionName}, ${countryName}. ${formatMeasureName(valueColumnName)}: ${item ? formatMeasureValue(item.value) : 'no data'}`);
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
          if (circles) {
            drawSymbol(symbols, region, item.value, cx, cy, maxRadius, symbolMaximum);
            return;
          }
          const label = document.createElementNS(svgNamespace, 'text');
          label.setAttribute('class', 'region-value-label');
          label.setAttribute('x', cx);
          label.setAttribute('y', cy);
          label.setAttribute('aria-hidden', 'true');
          label.textContent = formatMeasureValue(item.value);
          svg.append(label);
        });

        const countryData = allCountryCodes
          .filter(code => mappedCountries.has(code))
          .map(code => measureByCode.get(code) || { code, year: selectedYear, value: null })
          .sort((a, b) => (a.value ?? Infinity) - (b.value ?? Infinity) || a.code.localeCompare(b.code));

        // Keep bar heights comparable between years by scaling to the full
        // measure range, calculated once from every year in the CSV.
        const barPosition = d3.scaleLinear()
          .domain([Math.min(VALUE_MIN, 0), Math.max(VALUE_MAX, 0)])
          .range([0, 100]);
        const zero = barPosition(0);
        const regionsByCountry = d3.group(
          [...measureByCode.values()].filter(item => isNutsRegionCode(item.code)),
          item => item.code.slice(0, 2),
        );
        const chart = document.createElement('div');
        chart.className = 'bar-chart';
        chart.style.gridTemplateColumns = `repeat(${countryData.length}, minmax(10px, 1fr))`;
        chart.setAttribute('role', 'list');
        chart.setAttribute('aria-label', `${formatMeasureName(valueColumnName)} values by country for ${selectedYear}`);
        countryData.forEach(item => {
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
            fill.style.backgroundColor = valueColor(item.value);
            fill.title = `${item.code}: ${formatMeasureValue(item.value)} · ${item.year}`;
            track.append(fill);
          }
          const regionalValues = regionsByCountry.get(item.code) || [];
          regionalValues.forEach(region => {
            const tick = document.createElement('span');
            tick.className = 'bar-region-tick';
            tick.dataset.regionCode = region.code;
            tick.style.bottom = `${barPosition(region.value)}%`;
            tick.title = `${region.code}: ${formatMeasureValue(region.value)}`;
            track.append(tick);
          });
          const flag = document.createElement('img');
          const flagCode = item.code === 'EL' ? 'gr' : item.code.toLowerCase();
          flag.className = 'bar-flag';
          flag.src = atlasUrl(`${staticAtlas ? "data/" : ""}flags/${flagCode}.svg`);
          flag.alt = `${countryNames.get(item.code) || item.code} flag`;
          const value = document.createElement('span');
          value.className = 'bar-value';
          value.textContent = hasValue ? formatMeasureValue(item.value) : '—';
          value.title = hasValue ? `${formatMeasureValue(item.value)} · ${item.year}` : `No data for ${selectedYear}`;
          line.setAttribute('aria-label', `${countryNames.get(item.code) || item.code}: ${hasValue ? formatMeasureValue(item.value) : 'No data'} for ${selectedYear}`);
          line.title = line.getAttribute('aria-label');
          line.append(value, track, flag, code);
          line.dataset.countryCode = item.code;
          d3.select(line).datum(item);
          line.addEventListener('pointerenter', () => onCountryHover(item.code));
          line.addEventListener('pointerleave', onCountryLeave);
          chart.append(line);
        });
        document.querySelector('#measure-data').replaceChildren(chart);
        document.querySelector('#load-status').textContent = '';
        document.querySelectorAll('.measure-info .widget-title, .coverage-overview-heading').forEach(title => {
          setWidgetYear(title, selectedYear);
        });
        document.querySelector('#map-content').setAttribute('aria-label', `${countryOnly ? 'Country' : 'Regional'} map colored by ${formatMeasureName(valueColumnName)} in ${selectedYear}`);
        return regions;
      }

      // Greedily assign the closest available lane to the center line.
      // Only y changes to prevent collisions, so x always encodes the exact value.
      function packSwarm(points, height, maxDiameter) {
        let diameter = maxDiameter;
        while (true) {
          const ends = [];
          for (const point of points) {
            let lane = 0;
            while (lane < ends.length && point.x - ends[lane] < diameter) lane++;
            ends[lane] = point.x;
            point.offset = Math.ceil(lane / 2) * (lane % 2 ? -1 : 1);
          }
          if ((ends.length + 1) * diameter <= height) return diameter;
          diameter *= .9;
        }
      }

      function renderBeeswarm(regions, domain, countryOnly, year, highlight) {
        const container = document.getElementById('beeswarm');
        if (!container || !container.clientWidth) return;
        const width = container.clientWidth;
        const height = 178;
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
        const x = d3.scaleLinear().domain(domain).range([22, width - 22]);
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
        guide(median).attr('stroke-dasharray', '4 4').attr('opacity', .55)
          .attr('aria-label', `Median: ${formatMeasureValue(median)}`);
        const marker = guide(median).attr('stroke-width', 1.5).attr('display', 'none');
        bars.on('pointerenter.swarm', (_, item) => {
          if (item.value == null) return;
          const position = x(item.value);
          marker.attr('x1', position).attr('x2', position).attr('display', null);
        }).on('pointerleave.swarm pointercancel.swarm', () => marker.attr('display', 'none'));
      }

      const fadeDuration = 500;
      let leavingAnimation;
      async function switchMeasure(target, replace = false) {
        if (leavingAnimation) return;
        const url = new URL(target);
        if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
          url.searchParams.set('fade', '1');
          leavingAnimation = document.body.animate([{ opacity: 1 }, { opacity: 0 }],
            { duration: fadeDuration, easing: 'ease-in', fill: 'forwards' });
          await leavingAnimation.finished;
        }
        if (replace) window.location.replace(url.href);
        else window.location.assign(url.href);
      }

      // Restore the page when returning through the browser's back/forward cache.
      window.addEventListener('pageshow', event => {
        if (event.persisted) {
          leavingAnimation?.cancel();
          leavingAnimation = null;
        }
      });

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
            switchMeasure(url.href, true);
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

      function renderScatterChart(currentRows, comparisonRows, selectedYear, mapCodes, comparisonCountryOnly, onRegionHover, onRegionLeave, onCountryHover, onCountryLeave) {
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
        const currentCountryMode = comparisonCountryOnly;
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
        status.textContent = `${points.length} ${currentCountryMode ? 'countries' : 'regions'} in ${chartYear}${yearNote}. Each dot pairs the current measure (horizontal) with the selected measure (vertical).`;
        const width = element.clientWidth || 500;
        const height = 300;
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
          .text(formatMeasureName(valueColumnName));
        plot.append('text').attr('class', 'scatter-axis-label')
          .attr('transform', 'rotate(-90)').attr('x', -innerHeight / 2).attr('y', -36)
          .attr('text-anchor', 'middle').text(formatMeasureName(otherHeaders[otherValueIndex]));
        if (fit) {
          status.textContent += ' The dashed line shows the linear fit.';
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
        const height = 300;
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
          summaryLabel.textContent = formatMeasureName(valueColumnName);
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

      document.addEventListener('DOMContentLoaded', async () => {
        try {
          await initializeMeasure();
        } finally {
          if (document.documentElement.classList.contains('measure-entering')) {
            document.documentElement.classList.remove('measure-entering');
            document.body.animate([{ opacity: 0 }, { opacity: 1 }],
              { duration: fadeDuration, easing: 'ease-out' });
          }
        }
      });

      async function initializeMeasure() {
        const catalogStatus = document.querySelector('#load-status');
        let catalog;
        try {
          const response = await fetch(atlasUrl('measure-catalog.json'));
          if (!response.ok) throw new Error(`Measure list request failed (${response.status})`);
          catalog = await response.json();
        } catch (error) {
          catalogStatus.textContent = `Could not load the measure list: ${error.message}`;
          return;
        }

        // The Pages export points directly to CSVs already tracked in the repository.
        staticAtlas = Boolean(catalog[0]?.csv);
        const csvFor = name => atlasUrl(staticAtlas
          ? catalog.find(item => item.name === name).csv
          : `measure-data/${encodeURIComponent(name)}.csv`);
        let updateProfileColumn;
        const currentUrl = new URL(window.location.href);
        const selectedParameter = currentUrl.searchParams.get('measure');
        measureName = selectedParameter || catalog[0]?.name || '';
        const modeSelector = document.querySelector('#map-mode-selector');
        let mapMode = currentUrl.searchParams.get('mapMode') === 'circle' ? 'circle' : 'choropleth';
        if (modeSelector) modeSelector.querySelector(`input[value="${mapMode}"]`).checked = true;

        function updateAddress() {
          const url = new URL(window.location.href);
          // Consume the autoplay flag so a later manual reload starts paused.
          url.searchParams.delete('automate');
          url.searchParams.delete('fade');
          url.searchParams.set('measure', measureName);
          url.searchParams.set('mapMode', mapMode);
          window.history.replaceState(window.history.state, '', url);
        }
        updateAddress();
        const selectedIndex = catalog.findIndex(measure => measure.name === measureName);
        const menuList = document.querySelector('.measure-page-list');
        const pageUrl = name => atlasUrl(`static/measures.html?${new URLSearchParams({ measure: name, mapMode })}`);
        modeSelector?.addEventListener('change', event => {
          mapMode = event.target.value;
          updateAddress();
          document.querySelectorAll('.measure-page-name, .profile-label a').forEach(link => {
            link.href = pageUrl(link.dataset.measureTarget);
          });
        });
        menuList.replaceChildren(...catalog
          .filter(measure => measure.name !== measureName)
          .map(measure => {
            const item = document.createElement('li');
            item.className = 'measure-page-item';
            const summary = document.createElement('span');
            summary.className = 'measure-page-summary';
            const link = document.createElement('a');
            link.className = 'measure-page-name';
            link.href = pageUrl(measure.name);
            link.dataset.measureTarget = measure.name;
            link.textContent = formatMeasureName(measure.name);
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
              button.setAttribute('aria-label', `Open ${formatMeasureName(measure.name)} in the ${label.toLowerCase()}`);
              button.textContent = label;
              actions.append(button);
            }
            item.append(summary, actions);
            return item;
          }));

        document.addEventListener('click', event => {
          if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
          const link = event.target.closest('a[data-measure-target]');
          if (!link || link.target === '_blank') return;
          event.preventDefault();
          switchMeasure(link.href);
        });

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

        const selectedMeasure = catalog[selectedIndex];
        document.body.style.setProperty('--measure-original-color', selectedMeasure.colorHigh);
        document.body.dataset.measure = measureName;
        document.title = formatMeasureName(measureName);
        document.querySelector('meta[name="description"]').content = `Explore ${formatMeasureName(measureName)} values by country or region over time.`;
        document.querySelector('#map-measure-title').textContent = `${selectedIndex + 1}. ${formatMeasureName(measureName)}`;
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
        const descriptions = new Map();
        function updateDescription() {
          description.textContent = descriptions.get(valueColumnName.trim()) || 'No description available.';
        }

        // Load all columns once, without blocking the map if metadata is unavailable.
        async function loadDescriptions() {
          try {
            const response = await fetch(csvUrl.replace(/\.csv$/, '.txt'));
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
        const badges = document.querySelector('.measure-title-badges');
        if (badges) badges.replaceChildren();
        if (badges && selectedMeasure.hasEu) {
          const badge = document.createElement('span');
          badge.className = 'level-badge level-badge--eu';
          badge.textContent = 'EU27';
          badges.append(badge);
        }

        const viewport = document.querySelector('#map-viewport');
        const mapContent = document.querySelector('#map-content');
        const mapCurrentYear = document.querySelector('#map-current-year');
        const mapMeasureTitle = document.querySelector('#map-measure-title');
        const measureInfoPanel = document.querySelector('.measure-info');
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
        document.querySelectorAll('[data-measure-label]').forEach(label => { label.textContent = formatMeasureName(measureName); });
        const legendGradient = document.querySelector('.map-legend-gradient');
        let zoom = 1;
        let panX = 0;
        let panY = 0;
        let drag = null;
        let highlightedRegions = [];
        let mapRegionElements = new Map();
        let highlightedCode = null;
        let selectedRegionCode = null;
        let hoveredRegionCode = null;
        const trendDescription = document.querySelector('.trend-description');
        document.querySelectorAll('.measure-menu-bar button[data-measure-target]').forEach(button => {
          button.addEventListener('click', () => {
            const target = pageUrl(button.dataset.measureTarget);
            if (button.dataset.openMode === 'new') {
              window.open(target, '_blank', 'noopener,noreferrer');
              const dropdown = button.closest('details');
              if (dropdown) dropdown.open = false;
            } else {
              switchMeasure(target);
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
          const countryCode = !code ? null : isCountryCode(code) ? code : code.slice(0, 2);
          document.querySelectorAll('#measure-data .bar-column').forEach(column => {
            column.classList.toggle('is-highlighted', Boolean(countryCode) && column.dataset.countryCode === countryCode);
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

        function crossHighlightRegion(code) {
          hoveredRegionCode = code;
          const activeCode = code || selectedRegionCode;
          highlightedCode = activeCode;
          highlightChartSeries(activeCode);
          const region = code ? mapRegionElements.get(code) : null;
          setHighlightedRegions(region ? [region] : []);
          remoteOutlineElements.forEach((outline, remoteCode) => {
            const matchesSelected = Boolean(selectedRegionCode) && (countryOnlyPage
              ? remoteRegionCountries.get(remoteCode) === selectedRegionCode
              : remoteRegionDataCodes.get(remoteCode) === selectedRegionCode);
            const matchesHovered = Boolean(code) && (countryOnlyPage
              ? remoteRegionCountries.get(remoteCode) === code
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
          valueElement.textContent = value === 'No data' ? 'No data' : formatMeasureValue(value);
          valueElement.style.color = value === 'No data' ? 'var(--muted)' : valueTextColor(Number(value));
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
            tooltipElement.querySelector('.map-tooltip-label').textContent = formatMeasureName(valueColumnName);
            shell.append(tooltipElement);
            feature.addEventListener('pointerenter', event => {
              crossHighlightRegion(countryOnlyPage ? regionInfo.country : (regionInfo.dataCode || code));
              showRemoteTooltip(code, event);
            });
            feature.addEventListener('click', () => openRegionPage(code));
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
        let profileRequest;
        async function loadProfile(panel, code) {
          profileRequest?.abort();
          profileRequest = new AbortController();
          const { signal } = profileRequest;
          const container = panel.querySelector('.profile-content');
          container.textContent = 'Loading measures…';
          const query = new URLSearchParams({ measure: measureName, column: valueColumnIndex });
          try {
            const [module, response] = await Promise.all([
              import('./region-profile.js'),
              fetch(atlasUrl(staticAtlas ? `pages-data/${code}.json` : `region-profile/${code}.json?${query}`), { signal }),
            ]);
            if (!response.ok) throw new Error('Region profile request failed');
            const entries = await response.json();
            if (signal.aborted) return;
            updateProfileColumn?.(entries, code);
            module.renderProfile(container, entries, measureName, pageUrl, suffixFor, signal);
          } catch (error) {
            if (signal.aborted) return;
            container.textContent = 'Could not load measures. Select the region again to retry.';
            console.error(error);
          }
        }

        function openRegionPage(code) {
          if (!isNutsRegionCode(code)) return;
          const region = mapRegionElements.get(code) || remoteRegionElements.get(code);
          if (!region) return;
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
            const key = document.createElement('p');
            key.className = 'profile-key';
            key.textContent = 'Dots show the latest value against peers in the same year.';
            const container = document.createElement('div');
            container.className = 'profile-content';
            container.setAttribute('role', 'region');
            container.setAttribute('aria-label', 'Measures for the selected region');
            panel.append(title, country, key, container);
            measureInfoPanel.hidden = true;
            measureInfoPanel.after(panel);

            const alignPanel = () => {
              const mapTitleBounds = mapMeasureTitle.getBoundingClientRect();
              const mapYearBounds = mapCurrentYear.getBoundingClientRect();
              const panelBounds = panel.getBoundingClientRect();
              panel.style.paddingTop = `${Math.max(0, mapTitleBounds.top - panelBounds.top)}px`;
              const titleBounds = title.getBoundingClientRect();
              country.style.marginTop = `${Math.max(0, mapYearBounds.top - titleBounds.bottom)}px`;
            };
            window.addEventListener('resize', alignPanel);
            panel.alignToMapHeadings = alignPanel;
          }

          mapMeasureTitle.classList.add('is-region-toggle');
          mapMeasureTitle.tabIndex = 0;
          mapMeasureTitle.title = 'Click to return to measure information';
          panel.querySelector('.region-info-title').textContent = region.dataset.regionName || code;
          panel.querySelector('.region-info-country').textContent = region.dataset.countryName || code.slice(0, 2);
          loadProfile(panel, remoteRegionDataCodes.get(code) || code);
          requestAnimationFrame(() => panel.alignToMapHeadings?.());
        }
        function restoreMeasureInfo() {
          const regionInfoPanel = document.querySelector('.region-info');
          if (!regionInfoPanel || !measureInfoPanel) return;
          profileRequest?.abort();
          window.removeEventListener('resize', regionInfoPanel.alignToMapHeadings);
          regionInfoPanel.remove();
          measureInfoPanel.hidden = false;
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
            : formatMeasureValue(region.dataset.measureValue);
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
          openRegionPage(target.id);
        });
        viewport.addEventListener('pointerleave', () => showTooltip(null));
        viewport.addEventListener('pointerdown', () => showTooltip(null));
        viewport.addEventListener('pointerup', () => {
          if (drag && !drag.moved && drag.regionCode) openRegionPage(drag.regionCode);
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
          const rows = parseCsv(await csvResponse.text());
          if (!rows.length) throw new Error('The CSV file is empty.');
          renderCoverageSummary(rows);
          const valueColumnIndexes = findMeasureValueIndexes(rows);
          valueColumnIndex = valueColumnIndexes[0] ?? -1;
          if (valueColumnIndex < 0) throw new Error('The CSV does not contain a numeric measure column.');
          valueColumnName = rows[0][valueColumnIndex];
          if (descriptions.size) updateDescription();
          const allValues = rows.slice(1)
            .filter(values => values[valueColumnIndex]?.trim())
            .map(values => Number(values[valueColumnIndex]))
            .filter(Number.isFinite);
          if (!allValues.length) throw new Error('The CSV does not contain any numeric measure values.');
          VALUE_MIN = d3.min(allValues);
          VALUE_MAX = d3.max(allValues);
          const codeIndex = rows[0].indexOf('NUTS_ID');
          if (codeIndex < 0) throw new Error('The CSV is missing its NUTS_ID column.');
          const sourceCodes = [...new Set(rows.slice(1).map(values => values[codeIndex]?.trim()).filter(Boolean))];
          const hasRegionalCodes = sourceCodes.some(isNutsRegionCode);
          const countryOnly = !hasRegionalCodes && sourceCodes.some(isCountryCode);
          countryOnlyPage = countryOnly;
          const yearIndex = rows[0].indexOf('Year');
          if (yearIndex < 0) throw new Error(`The ${measureName} CSV is missing its Year column.`);
          const years = [...new Set(rows.slice(1).map(values => values[yearIndex]?.trim() ? Number(values[yearIndex]) : NaN).filter(Number.isFinite))].sort((a, b) => a - b);
          if (!years.length) throw new Error(`The ${measureName} CSV contains no years.`);
          const latestYear = years[years.length - 1];
          const editions = JSON.parse(await temporalText('editions.json'));
          const countryEdition = editions.find(edition => edition.year === 2016);
          const mapForYear = year => countryOnly ? countryEdition : editionForYear(editions, year);
          const loadMap = createMapLoader(countryOnly, countryEdition);
          const codeField = countryOnly ? 'countryCodes' : 'regionCodes';
          // Timeline series must also include IDs that only exist on older maps.
          const usedEditions = new Set(years.map(mapForYear));
          const mapCodes = new Set([...usedEditions].flatMap(edition => edition[codeField]));
          function indexYearValues() {
            const byYear = new Map(years.map(year => [year, new Map()]));
            for (const row of rows.slice(1)) {
              const code = row[codeIndex]?.trim();
              const raw = row[valueColumnIndex]?.trim();
              if (!raw || !row[yearIndex]?.trim() || (!isCountryCode(code) && !isNutsRegionCode(code))) continue;
              const year = Number(row[yearIndex]);
              const value = Number(raw);
              if (!byYear.has(year) || !Number.isFinite(value)) continue;
              const items = byYear.get(year);
              // Preserve the main map's existing tie-break for duplicate observations.
              if (!items.has(code) || value < items.get(code).value) items.set(code, { code, year, value });
            }
            return byYear;
          }
          let byYear = indexYearValues();
          // Keep the swarm scale fixed across years and include national values outside the regional range.
          const swarmCodes = new Set([...mapCodes, ...countryEdition.countryCodes]);
          function mappedExtent(codes = mapCodes) {
            return d3.extent(rows.slice(1), row => {
              if (!codes.has(row[codeIndex]?.trim()) || !row[valueColumnIndex]?.trim()) return undefined;
              const value = Number(row[valueColumnIndex]);
              return Number.isFinite(value) ? value : undefined;
            });
          }
          let domain = mappedExtent();
          let swarmDomain = mappedExtent(swarmCodes);
          function refreshSwarm() {
            renderBeeswarm(mapRegionElements, swarmDomain, countryOnly, mapCurrentYear.textContent, crossHighlightRegion);
          }
          window.addEventListener('resize', refreshSwarm);
          const remoteMapAssets = new Map(await Promise.all(REMOTE_REGIONS.map(async ({ code }) => {
            const response = await fetch(atlasUrl(staticAtlas ? `pages-data/${code}-map.json` : `measure-map/remote/${code}.json`));
            if (!response.ok) throw new Error(`A regional detail map request failed (${response.status})`);
            return [code, await response.json()];
          })));
          // Inset geometry and labels are independent of the timeline.
          buildRemoteMaps(remoteMapAssets, parseCsv(await temporalText(editions.at(-1).names)));
          allCountryCodes = [...new Set(sourceCodes.map(code => isCountryCode(code) ? code : isNutsRegionCode(code) ? code.slice(0, 2) : '').filter(Boolean))];
          let refreshScatter = () => {};
          let selectedYear = latestYear;
          const legend = legendGradient.closest('.map-legend');
          legend.setAttribute('role', 'group');
          const legendBadge = createTruncationBadge('legend-start-badge', 'Truncated Legend');
          legend.append(legendBadge);
          let requestId = 0;
          const selectYear = async year => {
            if (!years.includes(year)) return;
            const request = ++requestId;
            selectedYear = year;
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
            legendBadge.hidden = VALUE_MIN === 0;
            mapCurrentYear.textContent = String(year);
            mapContent.dataset.mapYear = String(edition.year);
            const symbolMaximum = Math.max(...domain.map(Math.abs)) || 0;
            mapRegionElements = renderCsv(byYear.get(year), symbolMaximum, mapSvg, nutsRows, year, countryOnly, outlineSvg, highlightCountryOutline, clearCountryOutlineHighlight);
            updateYearMaps?.(year, byYear, symbolMaximum, mapMode === 'circle');
            refreshSwarm();
            if (highlightedCode) crossHighlightRegion(highlightedCode);
            else setHighlightedRegions([]);
            refreshScatter();
          };
          const yearGrid = document.querySelector('.year-map-grid');
          const updateYearMaps = yearGrid && createYearMaps(yearGrid, years, mapForYear, loadMap, countryOnly, selectYear);
          await selectYear(latestYear);
          const refreshColors = () => {
            selectYear(selectedYear);
            alignMapYear();
          };
          window.addEventListener('themechange', refreshColors);
          modeSelector?.addEventListener('change', refreshColors);

          const onRegionHover = code => crossHighlightRegion(code);
          const onRegionLeave = () => crossHighlightRegion(null);
          const getRegionDetails = code => {
            const region = mapRegionElements.get(code) || remoteRegionElements.get(code);
            return region ? {
              regionName: region.dataset.regionName,
              countryName: region.dataset.countryName,
            } : null;
          };
          if (staticAtlas) {
            // Exported profiles use the default column. Recalculate a selected alternative locally.
            updateProfileColumn = (entries, code) => {
              if (valueColumnIndex === valueColumnIndexes[0]) return;
              const entry = entries.find(item => item.name === measureName);
              const target = entry.national ? code.slice(0, 2) : code;
              const series = new Map();
              for (const row of rows.slice(1)) {
                const raw = row[valueColumnIndex]?.trim();
                const id = row[codeIndex]?.trim();
                const year = Number(row[yearIndex]);
                if (!raw || !Number.isFinite(+raw) || !Number.isFinite(year)) continue;
                if (entry.national ? !isCountryCode(id) : !mapCodes.has(id)) continue;
                if (!series.has(id)) series.set(id, new Map());
                series.get(id).set(year, +raw);
              }
              entry.field = rows[0][valueColumnIndex];
              entry.points = Array.from(series.get(target) || []).sort((a, b) => a[0] - b[0]);
              const latest = entry.points.at(-1)?.[0];
              [entry.low, entry.high] = d3.extent(series.values(), values => values.get(latest));
            };
          }
          const place = countryOnly ? 'country' : 'region';
          trendDescription.textContent = `Each line tracks one ${place} over time. Height shows the value. Hover to select a year.`;
          document.querySelector('.bar-caption span')?.toggleAttribute('hidden', countryOnly);
          const swarmCaption = document.querySelector('.swarm-caption');
          if (swarmCaption) swarmCaption.textContent =
            `Each dot is one ${place}. Higher values sit farther right. Colors match the map. The dashed line marks the median. Hover over a bar to see the country value as a solid line.`;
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
              if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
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
          document.querySelectorAll('[data-measure-label]').forEach(label => { label.textContent = formatMeasureName(valueColumnName); });
          const scatterSelect = document.querySelector('#scatter-measure-select');
          const scatterStatus = document.querySelector('#scatter-status');
          const scatterMeasures = catalog.map(item => item.name).filter(name => name !== measureName);
          scatterSelect.replaceChildren(...scatterMeasures.map(name => {
            const option = document.createElement('option');
            option.value = name;
            option.textContent = formatMeasureName(name);
            return option;
          }));
          const scatterCache = new Map();
          refreshScatter = () => {
            const otherMeasure = scatterSelect.value;
            if (!otherMeasure) return;
            const comparison = scatterCache.get(otherMeasure);
            if (!comparison) return;
            const year = Number(mapCurrentYear.textContent);
            renderScatterChart(
              rows,
              comparison.rows,
              year,
              new Set(mapRegionElements.keys()),
              comparison.countryOnly,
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
                const codeIndex = comparisonRows[0].indexOf('NUTS_ID');
                const codes = comparisonRows.slice(1).map(row => row[codeIndex]?.trim()).filter(Boolean);
                scatterCache.set(otherMeasure, {
                  rows: comparisonRows,
                  countryOnly: !codes.some(isNutsRegionCode) && codes.some(isCountryCode),
                });
              }
              refreshScatter();
            } catch (error) {
              scatterStatus.textContent = `Could not load ${formatMeasureName(otherMeasure)}: ${error.message}`;
            }
          };
          scatterSelect.addEventListener('change', loadScatterMeasure);
          renderTrendChart(rows, years, mapCodes, countryOnly, selectYear, onRegionHover, onRegionLeave, getRegionDetails);
          window.addEventListener('resize', () => renderTrendChart(rows, years, mapCodes, countryOnly, selectYear, onRegionHover, onRegionLeave, getRegionDetails));
          columnOptions.addEventListener('change', event => {
            const radio = event.target.closest('input[name="measure-data-column"]');
            if (!radio || !radio.checked) return;
            const nextIndex = Number(radio.value);
            const values = rows.slice(1)
              .filter(row => row[nextIndex]?.trim())
              .map(row => Number(row[nextIndex]))
              .filter(Number.isFinite);
            if (!values.length) return;
            valueColumnIndex = nextIndex;
            byYear = indexYearValues();
            domain = mappedExtent();
            swarmDomain = mappedExtent(swarmCodes);
            const profile = document.querySelector('.region-info');
            if (profile && selectedRegionCode) loadProfile(profile, selectedRegionCode);
            valueColumnName = rows[0][valueColumnIndex];
            updateDescription();
            VALUE_MIN = d3.min(values);
            VALUE_MAX = d3.max(values);
            document.querySelectorAll('[data-measure-label]').forEach(label => { label.textContent = formatMeasureName(valueColumnName); });
            selectYear(selectedYear);
            renderTrendChart(rows, years, mapCodes, countryOnly, selectYear, onRegionHover, onRegionLeave, getRegionDetails);
            if (highlightedCode) crossHighlightRegion(highlightedCode);
            alignMapYear();
          });
          alignMapYear();
          setupAutomation(nextButton, pageUrl, currentUrl.searchParams.get('automate') === '1');
          if (scatterMeasures.length) {
            const defaultMeasure = countryOnly ? 'GDPAggregates' : 'GDP';
            const defaultIndex = scatterMeasures.findIndex(name => name.toLowerCase() === defaultMeasure.toLowerCase());
            scatterSelect.selectedIndex = defaultIndex >= 0 ? defaultIndex : Math.floor(Math.random() * scatterMeasures.length);
            loadScatterMeasure();
          }
        } catch (error) {
          status.textContent = `Could not load ${measureName}: ${error.message}`;
        }
      }
