window.ATLAS_NAME = 'EU Data Atlas';

document.querySelectorAll('[data-atlas-name]').forEach(element => {
  element.textContent = window.ATLAS_NAME;
});

// Display only: keep the original identifiers for URLs, CSV columns and metadata.
function formatMeasureName(name) {
  return String(name ?? '')
    .replace(/_+/g, ' ')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z])([A-Z][a-z]+)/g, '$1 $2');
}

document.querySelectorAll('.measure-table a[href*="measure="]').forEach(link => {
  link.textContent = formatMeasureName(link.textContent);
});
