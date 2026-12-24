'use strict';

// Metric MDS: minimize squared errors in the observed pair distances.
// Skip unobserved pairs (sentinel 2) and items without a comparison.
function metricMDS(distances) {
  const ids = distances.map((_, i) => i).filter(i =>
    distances[i].some((d, j) => i !== j && d <= 1));
  const n = ids.length;
  if (!n) return [];
  let best = Infinity, layout = [];
  // Deterministic starts keep repeated visits to a year reproducible.
  for (const step of [1, 2.37, 5.13]) {
    const points = ids.map((id, i) => {
      const angle = 2 * Math.PI * step * i / n;
      return { id, x: .2 * Math.cos(angle), y: .2 * Math.sin(angle) };
    });
    let previous = Infinity;
    for (let iteration = 0; iteration < 240; iteration++) {
      const dx = new Float64Array(n), dy = new Float64Array(n);
      let stress = 0;
      for (let i = 0; i < n; i++) {
        const a = points[i];
        for (let j = 0; j < i; j++) {
          const b = points[j];
          const target = distances[a.id][b.id];
          if (target > 1) continue;
          const x = a.x - b.x, y = a.y - b.y;
          const length = Math.sqrt(x*x + y*y);
          const error = length - target;
          stress += error * error;
          const factor = error / (length || 1);
          dx[i] -= factor*x;
          dx[j] += factor*x;
          dy[i] -= factor*y;
          dy[j] += factor*y;
        }
      }
      if (previous - stress < 1e-10 || iteration === 239) {
        if (stress < best) { best = stress; layout = points; }
        break;
      }
      previous = stress;
      points.forEach((p, i) => { p.x += dx[i]/n; p.y += dy[i]/n; });
    }
  }
  return layout;
}

function plotCountries(svg, points, labels) {
  svg.replaceChildren();
  if (!points.length) return;
  const xs = points.map(p => p.x), ys = points.map(p => p.y);
  const midX = (Math.min(...xs) + Math.max(...xs)) / 2;
  const midY = (Math.min(...ys) + Math.max(...ys)) / 2;
  const scale = 416 / Math.max(Math.max(...xs)-Math.min(...xs), Math.max(...ys)-Math.min(...ys), 1e-8);
  const placed = [];
  function add(parent, tag, attrs) {
    const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
    parent.append(el);
    return el;
  }
  const dots = points.map(({ id, x, y }) => ({
    id, x: 250 + (x-midX)*scale, y: 250 + (y-midY)*scale,
  }));
  for (const { id, x, y } of dots) {
    const group = add(svg, 'g', { 'data-id': id, tabindex: 0, role: 'img', 'aria-label': labels[id].textContent });
    // Keep the flag centered on its coordinate unless it overlaps another flag.
    let tx = x, ty = y;
    for (let k = 1; k < 500; k++) {
      if (tx >= 12 && ty >= 9 && tx <= 488 && ty <= 491 &&
          !placed.some(p => Math.abs(tx-p.x) < 24 && Math.abs(ty-p.y) < 18)) break;
      const radius = 6 * Math.sqrt(k);
      tx = x + radius * Math.cos(k * 2.4);
      ty = y + radius * Math.sin(k * 2.4);
    }
    placed.push({ x: tx, y: ty });
    if (tx !== x) add(group, 'line', { x1:x, y1:y, x2:tx, y2:ty });
    add(group, 'image', {
      href: labels[id].querySelector('img').src,
      x: tx - 10, y: ty - 7.5, width: 20, height: 15,
    });
  }
}
