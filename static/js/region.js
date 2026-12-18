import('./theme.js');
(() => {
  const regionCode = document.body.dataset.regionCode;
  const mapObject = document.querySelector('.region-map object');
  const spokes = [...document.querySelectorAll('.region-atlas-visual .atlas-spoke')];
  const differenceBars = [...document.querySelectorAll('.region-atlas-visual .atlas-spoke-difference')];
  if (!regionCode || !mapObject || !spokes.length) return;

  let measureValues = [];
  mapObject.addEventListener('load', bindMapHover);

  function valueFor(measure, code) {
    if (!code) return null;
    const regionValue = measure.regions?.[code];
    if (Number.isFinite(regionValue)) return regionValue;
    const countryValue = measure.countries?.[code.slice(0, 2)];
    return Number.isFinite(countryValue) ? countryValue : null;
  }

  function showDifferences(code) {
    differenceBars.forEach((bar, index) => {
      const measure = measureValues[index];
      const currentValue = measure && valueFor(measure, regionCode);
      const hoveredValue = measure && valueFor(measure, code);
      const range = measure?.maximum - measure?.minimum;
      if (!code || code === regionCode || currentValue === null || hoveredValue === null || !Number.isFinite(range) || range <= 0) {
        bar.classList.remove('is-active', 'is-higher', 'is-lower');
        bar.setAttribute('y2', '330');
        return;
      }

      const difference = hoveredValue - currentValue;
      const length = Math.min(175, Math.abs(difference) / range * 175);
      bar.setAttribute('y2', String(330 - length));
      bar.classList.toggle('is-higher', difference > 0);
      bar.classList.toggle('is-lower', difference < 0);
      bar.classList.toggle('is-active', difference !== 0);
    });
  }

  function bindMapHover() {
    const mapDocument = mapObject.contentDocument;
    const mapSvg = mapDocument?.documentElement;
    if (!mapSvg || mapSvg.dataset.differenceHoverBound) return;
    mapSvg.dataset.differenceHoverBound = 'true';
    mapDocument.addEventListener('pointerover', event => {
      const link = event.target.closest('a[href]');
      if (!link) return;
      const filename = new URL(link.getAttribute('href'), mapObject.data).pathname.split('/').pop();
      const code = filename.replace(/\.html$/i, '').toUpperCase();
      if (measureValues.some(measure => measure.regions?.[code] !== undefined || measure.countries?.[code.slice(0, 2)] !== undefined)) {
        showDifferences(code);
      }
    });
    mapDocument.addEventListener('pointerout', event => {
      const link = event.target.closest('a[href]');
      const nextLink = event.relatedTarget?.closest?.('a[href]');
      if (link && !nextLink) showDifferences(null);
    });
  }

  fetch('measure-values.json')
    .then(response => {
      if (!response.ok) throw new Error(`Measure values request failed (${response.status})`);
      return response.json();
    })
    .then(values => {
      measureValues = values;
      bindMapHover();
    })
    .catch(error => console.error('Could not load regional comparison values.', error));
})();
