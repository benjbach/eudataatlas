// Display only: keep the original identifiers for URLs, CSV columns and metadata.
function formatMeasureName(name) {
  return String(name ?? '')
    .replace(/_+/g, ' ')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z])([A-Z][a-z]+)/g, '$1 $2');
}
