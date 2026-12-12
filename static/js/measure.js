// Set per-measure endpoint colors with any CSS color string (hex, rgb(), or a named color).
      const measureName = document.body.dataset.measure;
      const COLOR_LOW = document.body.dataset.colorLow || '#333';
      const COLOR_HIGH = document.body.dataset.colorHigh || '#9696f4';
      let VALUE_MIN;
      let VALUE_MAX;
      let COLOR_SCALE;
      let valueColumnName = '';
      let valueColumnIndex = -1;
      const csvUrl = `/measure-data/${encodeURIComponent(measureName)}.csv`;
      const VALUE_SUFFIX = measureName === 'Biowaste' ? ' kg/capita' : ['Activity', 'AdultLearn'].includes(measureName) ? '%' : '';
      const originalRegionNextSiblings = new WeakMap();
      let latestCountryOrder = new Map();
      let allCountryCodes = [];
      let countryOutlineElements = new Map();
      let countryOnlyPage = false;

      function findMeasureValueIndex(rows) {
        const metadataColumns = new Set([
          'nuts_id', 'year', 'nuts_level', 'nuts_label', 'nuts', 'nuts_name',
          'country', 'country_code', 'cntr_code', 'time_period',
        ]);
        const headers = rows[0].map(header => header.trim().toLowerCase());
        const candidates = headers
          .map((header, index) => ({ header, index }))
          .filter(column => !metadataColumns.has(column.header));
        const numericCandidate = candidates.find(({ index }) => rows.slice(1).some(values => {
          const value = values[index]?.trim();
          return value && Number.isFinite(Number(value));
        }));
        return numericCandidate?.index ?? candidates[0]?.index ?? -1;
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

      function valueColor(value) {
        if (value < VALUE_MIN || value > VALUE_MAX) return '#000000';
        return COLOR_SCALE(value);
      }

      function formatMeasureValue(value) {
        return `${Number(value).toFixed(1)}${VALUE_SUFFIX}`;
      }

      function renderCsv(rows, svgText, nutsRows, selectedYear, countryOnly, bordersSvgText, countryOutlinesSvgText, onCountryHover, onCountryLeave) {
        const headers = rows[0];
        const codeIndex = headers.indexOf('NUTS_ID');
        const yearIndex = headers.indexOf('Year');
        const valueIndex = valueColumnIndex;
        if (codeIndex < 0 || yearIndex < 0 || valueIndex < 0 || headers.length <= valueIndex) {
          throw new Error('Expected NUTS_ID and Year columns, plus a third value column.');
        }
        valueColumnName = headers[valueIndex];

        const allData = rows.slice(1).flatMap(values => {
          const code = values[codeIndex];
          const rawYear = values[yearIndex];
          const rawValue = values[valueIndex];
          if (!rawYear?.trim() || !rawValue?.trim()) return [];
          const year = Number(values[yearIndex]);
          const value = Number(rawValue);
          if (!code || code.length < 2 || !/[A-Za-z]/.test(code) || year !== selectedYear || !Number.isFinite(value)) return [];
          return [{ code, year, value }];
        }).sort((a, b) => b.value - a.value || a.code.localeCompare(b.code));
        if (!allData.length) throw new Error(`No ${measureName} values are available for ${selectedYear}.`);

        VALUE_MIN = d3.min(allData, item => item.value);
        VALUE_MAX = d3.max(allData, item => item.value);
        COLOR_SCALE = d3.scaleLinear(
          [VALUE_MIN, VALUE_MAX],
          [COLOR_LOW, COLOR_HIGH],
        ).clamp(true).interpolate(d3.interpolateHcl);

        const legendGradient = document.querySelector('.map-legend-gradient');
        const cap = 10;
        const innerStops = Array.from({ length: 101 }, (_, index) => {
          const value = VALUE_MIN + ((VALUE_MAX - VALUE_MIN) * index) / 100;
          const position = cap + ((100 - (2 * cap)) * index) / 100;
          return `${COLOR_SCALE(value)} ${position}%`;
        });
        legendGradient.style.background = `linear-gradient(90deg, #000 0%, #000 ${cap}%, ${innerStops.join(', ')}, #000 ${100 - cap}%, #000 100%)`;
        document.querySelector('#legend-below').textContent = `< ${VALUE_MIN}`;
        document.querySelector('#legend-min').textContent = String(VALUE_MIN);
        document.querySelector('#legend-max').textContent = String(VALUE_MAX);
        document.querySelector('#legend-above').textContent = `> ${VALUE_MAX}`;
        document.querySelector('.map-legend').setAttribute(
          'aria-label',
          `${measureName} value legend for ${selectedYear}. Values below ${VALUE_MIN} and above ${VALUE_MAX} are black.`,
        );

        const mapData = allData.filter(item => countryOnly ? item.code.length === 2 : item.code.length >= 3);
        const countryValues = new Map((countryOnly ? mapData : allData.filter(item => item.code.length === 2))
          .map(item => [item.code, item]));
        const countryData = allCountryCodes
          .map(code => countryValues.get(code) || { code, year: selectedYear, value: null })
          .sort((a, b) => (latestCountryOrder.get(a.code) ?? Number.MAX_SAFE_INTEGER) - (latestCountryOrder.get(b.code) ?? Number.MAX_SAFE_INTEGER) || a.code.localeCompare(b.code));
        const measureByCode = new Map(mapData.map(item => [item.code, item]));
        const nameHeaders = nutsRows[0];
        const nameIndex = nameHeaders.indexOf('NAME_LATN');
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

        const svgDocument = new DOMParser().parseFromString(svgText, 'image/svg+xml');
        if (svgDocument.querySelector('parsererror')) throw new Error('The regional map SVG could not be parsed.');
        const svg = document.importNode(svgDocument.documentElement, true);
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
        patternBase.setAttribute('fill', '#273139');
        const hatch = document.createElementNS(svgNamespace, 'path');
        hatch.setAttribute('d', 'M-2 2L2 -2M0 8L8 0M6 10L10 6');
        hatch.setAttribute('stroke', '#91a5b2');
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
          region.setAttribute('fill', item ? valueColor(item.value) : 'url(#no-data-hatch)');
          region.setAttribute('stroke', '#11171c');
          region.dataset.baseStrokeWidth = region.getAttribute('stroke-width') || '0.05';
          region.setAttribute('tabindex', '0');
          region.setAttribute('role', 'graphics-symbol');
          region.setAttribute('aria-label', `${regionName}, ${countryName}. ${measureName}: ${item ? formatMeasureValue(item.value) : 'no data'}`);
          region.dataset.regionName = regionName;
          region.dataset.countryName = countryName;
          region.dataset.measureValue = item ? String(item.value) : 'No data';
          const title = document.createElementNS('http://www.w3.org/2000/svg', 'title');
          title.textContent = `${regionName}, ${countryName} · ${measureName}: ${item ? formatMeasureValue(item.value) : 'No data'}`;
          region.append(title);
        });
        const mapContentElement = document.querySelector('#map-content');
        mapContentElement.replaceChildren(svg);
        countryOutlineElements = new Map();
        if (!countryOnly && bordersSvgText) {
          const borderDocument = new DOMParser().parseFromString(bordersSvgText, 'image/svg+xml');
          if (borderDocument.querySelector('parsererror')) throw new Error('The country boundary SVG could not be parsed.');
          const borderSvg = document.importNode(borderDocument.documentElement, true);
          borderSvg.setAttribute('class', 'country-boundary-overlay');
          borderSvg.setAttribute('aria-hidden', 'true');
          borderSvg.setAttribute('pointer-events', 'none');
          borderSvg.querySelectorAll('path').forEach(path => {
            path.classList.add('country-boundary');
            path.setAttribute('fill', 'none');
            path.removeAttribute('stroke');
            path.removeAttribute('stroke-width');
          });
          mapContentElement.append(borderSvg);

          if (countryOutlinesSvgText) {
            const outlineDocument = new DOMParser().parseFromString(countryOutlinesSvgText, 'image/svg+xml');
            if (outlineDocument.querySelector('parsererror')) throw new Error('The country outline SVG could not be parsed.');
            const outlineSvg = document.importNode(outlineDocument.documentElement, true);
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
        }
        svg.querySelectorAll('path[id]').forEach(region => {
          const item = measureByCode.get(region.id);
          if (!item) return;
          const bounds = region.getBBox();
          const label = document.createElementNS(svgNamespace, 'text');
          label.setAttribute('class', 'region-value-label');
          label.setAttribute('x', String(bounds.x + bounds.width / 2));
          label.setAttribute('y', String(bounds.y + bounds.height / 2));
          label.setAttribute('aria-hidden', 'true');
          label.textContent = formatMeasureValue(item.value);
          svg.append(label);
        });

        const maxValue = Math.max(...countryData.filter(item => item.value !== null).map(item => item.value), 0);
        const chart = document.createElement('div');
        chart.className = 'bar-chart';
        chart.style.gridTemplateColumns = `repeat(${countryData.length}, minmax(0, 1fr))`;
        chart.setAttribute('role', 'list');
        chart.setAttribute('aria-label', `${valueColumnName} values by country for ${selectedYear}`);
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
            fill.style.height = `${maxValue ? (item.value / maxValue) * 100 : 0}%`;
            fill.style.backgroundColor = valueColor(item.value);
            fill.title = `${item.code}: ${formatMeasureValue(item.value)} · ${item.year}`;
            track.append(fill);
          }
          const flag = document.createElement('img');
          const flagCode = item.code === 'EL' ? 'gr' : item.code.toLowerCase();
          flag.className = 'bar-flag';
          flag.src = `/flags/${flagCode}.svg`;
          flag.alt = `${countryNames.get(item.code) || item.code} flag`;
          const value = document.createElement('span');
          value.className = 'bar-value';
          value.textContent = hasValue ? formatMeasureValue(item.value) : '—';
          value.title = hasValue ? `${formatMeasureValue(item.value)} · ${item.year}` : `No data for ${selectedYear}`;
          line.setAttribute('aria-label', `${countryNames.get(item.code) || item.code}: ${hasValue ? formatMeasureValue(item.value) : 'No data'} for ${selectedYear}`);
          line.append(value, track, flag, code);
          line.dataset.countryCode = item.code;
          line.addEventListener('pointerenter', () => onCountryHover(item.code));
          line.addEventListener('pointerleave', onCountryLeave);
          chart.append(line);
        });
        document.querySelector('#measure-data').replaceChildren(chart);
        document.querySelector('#load-status').textContent = `${countryData.length} countries shown for ${selectedYear}.`;
        document.querySelector('#year-description').textContent = `${valueColumnName} values by country for ${selectedYear}.`;
        document.querySelector('#map-content').setAttribute('aria-label', `${countryOnly ? 'Country' : 'Regional'} map colored by ${valueColumnName} in ${selectedYear}`);
        return new Map([...svg.querySelectorAll('path[id]')].map(region => [region.id, region]));
      }

      function renderTrendChart(rows, years, mapCodes, countryOnly, onYearHover, onRegionHover, onRegionLeave) {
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
        const maximumValue = Math.max(0, d3.max(series, item => d3.max(item.values, point => point.value ?? 0)) || 0);
        const yMaximum = VALUE_SUFFIX === '%' ? 100 : maximumValue;
        const y = d3.scaleLinear([0, yMaximum || 1], [innerHeight, 0]);
        const line = d3.line()
          .defined(point => point.value !== null)
          .x(point => x(point.year))
          .y(point => y(point.value));
        const svg = d3.select(chartElement).html('')
          .append('svg')
          .attr('viewBox', `0 0 ${width} ${height}`)
          .attr('role', 'img')
          .attr('aria-label', `${headers[valueIndex]} trends over time for ${series.length} ${countryOnly ? 'countries' : 'NUTS regions'}`);
        const plot = svg.append('g').attr('transform', `translate(${margin.left},${margin.top})`);

        plot.append('g')
          .attr('class', 'trend-grid')
          .call(d3.axisLeft(y).ticks(5).tickSize(-innerWidth).tickFormat(value => `${value}${VALUE_SUFFIX}`));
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
          })
          .on('pointerleave', () => {
            activeRegionCode = null;
            onRegionLeave();
          });

        const cursor = plot.append('g').attr('class', 'year-cursor').style('display', 'none');
        cursor.append('line').attr('y1', 0).attr('y2', innerHeight);
        cursor.append('text').attr('y', -3);
        let lastHoveredYear = null;
        svg.on('pointermove', event => {
          const [pointerX] = d3.pointer(event, plot.node());
          const position = Math.max(0, Math.min(innerWidth, pointerX));
          const targetYear = x.invert(position);
          const year = years.reduce((closest, candidate) =>
            Math.abs(candidate - targetYear) < Math.abs(closest - targetYear) ? candidate : closest,
          years[0]);
          cursor.style('display', null).attr('transform', `translate(${x(year)},0)`);
          cursor.select('text').text(String(year));
          if (year !== lastHoveredYear) {
            lastHoveredYear = year;
            onYearHover(year);
            if (activeRegionCode) onRegionHover(activeRegionCode);
          }
        }).on('pointerleave', () => {
          activeRegionCode = null;
          onRegionLeave();
        });
      }

      document.addEventListener('DOMContentLoaded', async () => {
        const viewport = document.querySelector('#map-viewport');
        const mapContent = document.querySelector('#map-content');
        const tooltip = document.querySelector('#map-tooltip');
        const tooltipRegion = document.querySelector('#map-tooltip-region');
        const tooltipCode = document.querySelector('#map-tooltip-code');
        const tooltipCountry = document.querySelector('#map-tooltip-country');
        const tooltipMeasure = document.querySelector('#map-tooltip-measure');
        document.querySelectorAll('[data-measure-label]').forEach(label => { label.textContent = measureName; });
        const legendGradient = document.querySelector('.map-legend-gradient');
        let zoom = 1;
        let panX = 0;
        let panY = 0;
        let drag = null;
        let highlightedRegions = [];
        let mapRegionElements = new Map();
        let highlightedCode = null;
        const trendRegion = document.querySelector('#trend-region');
        const trendCountry = document.querySelector('#trend-country');
        const trendValue = document.querySelector('#trend-value');
        const trendDescription = document.querySelector('.trend-description');
        document.querySelectorAll('.measure-menu-bar button[data-page-url]').forEach(button => {
          button.addEventListener('click', () => {
            const target = button.dataset.pageUrl;
            if (button.dataset.openMode === 'new') {
              window.open(target, '_blank', 'noopener,noreferrer');
              const dropdown = button.closest('details');
              if (dropdown) dropdown.open = false;
            } else {
              window.location.assign(target);
            }
          });
        });

        function updateTrendTitle(code) {
          if (!code) {
            trendRegion.textContent = '—';
            trendCountry.textContent = '—';
            trendValue.textContent = '—';
            trendValue.style.color = '';
            return;
          }
          const region = mapRegionElements.get(code);
          if (!region) return;
          trendRegion.textContent = region.dataset.regionName;
          trendCountry.textContent = region.dataset.countryName;
          if (region.dataset.measureValue === 'No data') {
            trendValue.textContent = 'No data';
            trendValue.style.color = '#9baab4';
          } else {
            trendValue.textContent = formatMeasureValue(region.dataset.measureValue);
            trendValue.style.color = valueColor(Number(region.dataset.measureValue));
          }
        }

        function highlightCountryOutline(code) {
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
          if (countryOnlyPage) {
            setHighlightedRegions([]);
            return;
          }
          countryOutlineElements.forEach(path => {
            path.classList.remove('is-highlighted');
          });
        }

        function highlightChartSeries(code) {
          document.querySelectorAll('#trend-chart .region-line').forEach(line => {
            line.classList.toggle('is-highlighted', Boolean(code) && line.dataset.regionCode === code);
          });
        }

        function crossHighlightRegion(code) {
          highlightedCode = code;
          highlightChartSeries(code);
          updateTrendTitle(code);
          const region = code ? mapRegionElements.get(code) : null;
          setHighlightedRegions(region ? [region] : []);
        }

        function updateMap() {
          mapContent.style.transform = `translate(${panX}px, ${panY}px) scale(${zoom})`;
          mapContent.classList.toggle('show-region-values', zoom >= 1.7);
        }
        function showTooltip(region, x, y) {
          if (!region) {
            crossHighlightRegion(null);
            tooltip.style.display = 'none';
            return;
          }
          crossHighlightRegion(region.id);
          tooltipRegion.textContent = region.dataset.regionName || region.id;
          tooltipCode.textContent = `NUTS_ID: ${region.id}`;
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
          if (regions.length === highlightedRegions.length && regions.every((region, index) => region === highlightedRegions[index])) return;
          highlightedRegions.slice().reverse().forEach(region => {
            region.setAttribute('stroke', '#11171c');
            region.setAttribute('stroke-width', region.dataset.baseStrokeWidth);
            const parent = region.parentNode;
            const nextSibling = originalRegionNextSiblings.get(region);
            if (nextSibling && nextSibling.parentNode === parent) parent.insertBefore(region, nextSibling);
            else parent.append(region);
          });
          highlightedRegions = regions;
          highlightedRegions.forEach(region => {
            region.setAttribute('stroke', '#000');
            const baseWidth = Number.parseFloat(region.dataset.baseStrokeWidth) || 0.05;
            region.setAttribute('stroke-width', String(baseWidth * 20));
            region.parentNode.append(region);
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
        viewport.addEventListener('wheel', event => {
          event.preventDefault();
          const rect = viewport.getBoundingClientRect();
          zoomAt(zoom * Math.exp(-event.deltaY * 0.001), event.clientX - rect.left, event.clientY - rect.top);
        }, { passive: false });
        viewport.addEventListener('pointerdown', event => {
          drag = { x: event.clientX - panX, y: event.clientY - panY };
          viewport.setPointerCapture(event.pointerId);
        });
        viewport.addEventListener('pointermove', event => {
          if (drag) {
            panX = event.clientX - drag.x;
            panY = event.clientY - drag.y;
            updateMap();
            showTooltip(null);
            return;
          }
          const target = event.target instanceof Element ? event.target.closest('path[id]') : null;
          if (!target || !mapContent.contains(target)) {
            showTooltip(null);
            return;
          }
          const rect = viewport.getBoundingClientRect();
          showTooltip(target, event.clientX - rect.left, event.clientY - rect.top);
        });
        viewport.addEventListener('pointerleave', () => showTooltip(null));
        viewport.addEventListener('pointerdown', () => showTooltip(null));
        viewport.addEventListener('pointerup', () => { drag = null; });
        viewport.addEventListener('pointercancel', () => { drag = null; });
        legendGradient.addEventListener('pointermove', event => {
          const rect = legendGradient.getBoundingClientRect();
          const position = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
          const cap = 0.1;
          if (position <= cap || position >= 1 - cap) {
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

        const status = document.querySelector('#load-status');
        try {
          const csvResponse = await fetch(csvUrl);
          if (!csvResponse.ok) throw new Error(`${measureName}.csv request failed (${csvResponse.status})`);
          const rows = parseCsv(await csvResponse.text());
          if (!rows.length) throw new Error('The CSV file is empty.');
          valueColumnIndex = findMeasureValueIndex(rows);
          if (valueColumnIndex < 0) throw new Error('The CSV does not contain a numeric measure column.');
          valueColumnName = rows[0][valueColumnIndex];
          const codeIndex = rows[0].indexOf('NUTS_ID');
          if (codeIndex < 0) throw new Error('The CSV is missing its NUTS_ID column.');
          const sourceCodes = [...new Set(rows.slice(1).map(values => values[codeIndex]?.trim()).filter(Boolean))];
          const countryOnly = sourceCodes.length > 0 && sourceCodes.every(code => /^[A-Za-z]{2}$/.test(code));
          countryOnlyPage = countryOnly;
          const mapUrl = countryOnly ? '/measure-map/countries.svg' : '/measure-map/map.svg';
          const [mapResponse, namesResponse, regionCodesResponse, bordersResponse, countryOutlinesResponse] = await Promise.all([
            fetch(mapUrl),
            fetch('/measure-map/nuts.csv'),
            countryOnly ? Promise.resolve(null) : fetch('/measure-map/region-codes.json'),
            countryOnly ? Promise.resolve(null) : fetch('/measure-map/country-borders.svg'),
            countryOnly ? Promise.resolve(null) : fetch('/measure-map/countries.svg'),
          ]);
          if (!mapResponse.ok) throw new Error(`Map request failed (${mapResponse.status})`);
          if (!namesResponse.ok) throw new Error(`NUTS names request failed (${namesResponse.status})`);
          if (regionCodesResponse && !regionCodesResponse.ok) throw new Error(`Region code list request failed (${regionCodesResponse.status})`);
          if (bordersResponse && !bordersResponse.ok) throw new Error(`Country boundaries request failed (${bordersResponse.status})`);
          if (countryOutlinesResponse && !countryOutlinesResponse.ok) throw new Error(`Country outline request failed (${countryOutlinesResponse.status})`);
          const [svgText, namesText, regionCodes, bordersSvgText, countryOutlinesSvgText] = await Promise.all([
            mapResponse.text(),
            namesResponse.text(),
            regionCodesResponse ? regionCodesResponse.json() : Promise.resolve([]),
            bordersResponse ? bordersResponse.text() : Promise.resolve(''),
            countryOutlinesResponse ? countryOutlinesResponse.text() : Promise.resolve(''),
          ]);
          const nutsRows = parseCsv(namesText);
          if (!rows.length) throw new Error('The CSV file is empty.');
          if (!nutsRows.length) throw new Error('The NUTS names file is empty.');
          const yearIndex = rows[0].indexOf('Year');
          if (yearIndex < 0) throw new Error(`The ${measureName} CSV is missing its Year column.`);
          const years = [...new Set(rows.slice(1).map(values => values[yearIndex]?.trim() ? Number(values[yearIndex]) : NaN).filter(Number.isFinite))].sort((a, b) => a - b);
          if (!years.length) throw new Error(`The ${measureName} CSV contains no years.`);
          const latestYear = years[years.length - 1];
          const valueIndex = valueColumnIndex;
          const latestCountryValues = new Map();
          rows.slice(1).forEach(values => {
            const code = values[codeIndex]?.trim();
            const year = Number(values[yearIndex]);
            const rawValue = values[valueIndex];
            if (!rawValue?.trim()) return;
            const value = Number(rawValue);
            if (code?.length === 2 && year === latestYear && Number.isFinite(value)) latestCountryValues.set(code, value);
          });
          const everyCountry = [...new Set(sourceCodes.map(code => code.length === 2 ? code : code.length >= 3 ? code.slice(0, 2) : '').filter(Boolean))];
          allCountryCodes = everyCountry;
          const orderedCountries = [...latestCountryValues]
            .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
            .map(([code]) => code);
          everyCountry.filter(code => !latestCountryValues.has(code)).sort().forEach(code => orderedCountries.push(code));
          latestCountryOrder = new Map(orderedCountries.map((code, index) => [code, index]));
          const selectYear = year => {
            if (!years.includes(year)) return;
            document.querySelector('#current-year').textContent = String(year);
            mapRegionElements = renderCsv(rows, svgText, nutsRows, year, countryOnly, bordersSvgText, countryOutlinesSvgText, highlightCountryOutline, clearCountryOutlineHighlight);
            const activeRegion = highlightedCode ? mapRegionElements.get(highlightedCode) : null;
            setHighlightedRegions(activeRegion ? [activeRegion] : []);
            if (highlightedCode) updateTrendTitle(highlightedCode);
          };
          selectYear(years[years.length - 1]);
          const onRegionHover = code => crossHighlightRegion(code);
          const onRegionLeave = () => crossHighlightRegion(null);
          const mapCodes = countryOnly ? new Set(mapRegionElements.keys()) : new Set(regionCodes);
          trendDescription.textContent = `Each line shows ${valueColumnName} over time for one ${countryOnly ? 'country' : 'NUTS region'}. Hover over the chart to move the map through the years, or hover over a line to highlight its ${countryOnly ? 'country' : 'region'}. Gaps indicate years without data.`;
          renderTrendChart(rows, years, mapCodes, countryOnly, selectYear, onRegionHover, onRegionLeave);
          window.addEventListener('resize', () => renderTrendChart(rows, years, mapCodes, countryOnly, selectYear, onRegionHover, onRegionLeave));
        } catch (error) {
          status.textContent = `Could not load ${measureName}.csv: ${error.message}`;
        }
      });
