'use strict';

// RMS distance keeps comparisons on the same scale even with incomplete data.
function profileDistance(a, b) {
  let total = 0;
  let shared = 0;
  for (let k = 0; k < a.length; k++) {
    if (a[k] == null || b[k] == null) continue;
    total += (a[k] - b[k]) ** 2;
    shared++;
  }
  return shared ? Math.sqrt(total / shared) : 2;
}

function profileDistances(profiles) {
  const n = profiles.length;
  const distance = profiles.map(() => new Float64Array(n));
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      distance[i][j] = distance[j][i] = profileDistance(profiles[i], profiles[j]);
    }
  }
  return distance;
}

function similarityOrder(profiles, distance = profileDistances(profiles)) {
  const empty = [];
  const clusters = [];
  profiles.forEach((values, id) => {
    if (values.some(v => v != null)) clusters.push({ id, ids: [id] });
    else empty.push(id);
  });
  if (!clusters.length) return empty;
  const n = profiles.length;

  // Average-linkage clustering. Reuse the left cluster's distance slot at each merge.
  const linkage = distance.map(row => row.slice());
  while (clusters.length > 1) {
    let a, b, best = Infinity;
    for (let i = 0; i < clusters.length; i++) {
      for (let j = i + 1; j < clusters.length; j++) {
        const d = linkage[clusters[i].id][clusters[j].id];
        if (d < best) { best = d; a = i; b = j; }
      }
    }
    const left = clusters[a], right = clusters[b];
    const ids = left.ids.concat(right.ids);
    for (const { id } of clusters) {
      if (id === left.id || id === right.id) continue;
      linkage[left.id][id] = linkage[id][left.id] =
        (linkage[left.id][id] * left.ids.length + linkage[right.id][id] * right.ids.length) / ids.length;
    }
    clusters[a] = { id: left.id, ids, left, right };
    clusters.splice(b, 1);
  }

  // Optimal leaf ordering. For each pair of endpoints store the cheapest
  // path through their subtree and the edge joining its two children.
  const cost = profiles.map(() => new Float64Array(n).fill(Infinity));
  const bridge = profiles.map(() => new Int32Array(n));
  const via = new Float64Array(n);
  const exit = new Int32Array(n);
  // A full traversal must end in the child opposite its starting leaf.
  function otherEnds(node, start) {
    if (!node.left) return node.ids;
    return node.left.ids.includes(start) ? node.right.ids : node.left.ids;
  }
  function solve(node) {
    if (!node.left) {
      cost[node.id][node.id] = 0;
      return;
    }
    solve(node.left);
    solve(node.right);
    const L = node.left.ids, R = node.right.ids;
    const entries = R.map(id => otherEnds(node.right, id));
    for (const start of L) {
      const ends = otherEnds(node.left, start);
      for (const entry of R) {
        via[entry] = Infinity;
        for (const end of ends) {
          const candidate = cost[start][end] + distance[end][entry];
          if (candidate < via[entry]) {
            via[entry] = candidate;
            exit[entry] = end;
          }
        }
      }
      for (let k = 0; k < R.length; k++) {
        const finish = R[k];
        for (const entry of entries[k]) {
          const candidate = via[entry] + cost[entry][finish];
          if (candidate < cost[start][finish]) {
            cost[start][finish] = cost[finish][start] = candidate;
            bridge[start][finish] = exit[entry];
            bridge[finish][start] = entry;
          }
        }
      }
    }
  }
  const root = clusters[0];
  solve(root);
  let first = root.id, last = root.id, best = Infinity;
  if (root.left) {
    for (const i of root.left.ids) for (const j of root.right.ids) {
      if (cost[i][j] < best) { first = i; last = j; best = cost[i][j]; }
    }
  }
  const order = [];
  function visit(i, j) {
    if (i === j) { order.push(i); return; }
    visit(i, bridge[i][j]);
    visit(bridge[j][i], j);
  }
  visit(first, last);
  if (first > last) order.reverse();
  return order.concat(empty);
}
