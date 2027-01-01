(async () => {
  const panel = document.querySelector('.spes');
  const chart = panel.querySelector('.spes-scroll');
  const trees = [...chart.querySelectorAll('[data-tree]')];
  const { indicators, loadSpesColors } = await import('./spes-indicators.js?v=sdhd3');
  const [catalog, csv] = await Promise.all([
    loadSpesColors(),
    d3.text('data/manual/measure_classification.csv'),
  ]);
  const measuresById = new Map(catalog.filter(row => row.type === 'measure').map(row => [row.id, row]));
  const indices = new Map(catalog.filter(row => row.type !== 'measure').map(row => [row.name, row]));
  // The first line contains group headings, followed by the field names.
  const rows = d3.csvParse(csv.slice(csv.indexOf('\n') + 1)).filter(row => measuresById.has(row.measure));

  function measureUrl(name, column) {
    const params = new URLSearchParams({ measure: name });
    if (column) params.set('column', column);
    return 'static/pages/measures.html?' + params;
  }

  function renderLevels(container) {
    const groups = d3.group(rows.filter(r => r['SPES-Dimension']), r => r['SPES-Domain'], r => r['SPES-Dimension']);
    const domains = ['Productivity', 'Equity', 'Sustainability', 'Empowerment'];
    const root = d3.hierarchy({ label: 'SDHD', children: domains.map(label => ({
      label, children: Array.from(groups.get(label), ([dimension, measures]) => ({
        label: dimension, children: measures.map(({measure: name}) => {
          const [title, column] = indicators[name] || [name];
          return { name, label: title, href: measureUrl(name, column), color: measuresById.get(name).color };
        }),
      })),
    })) });
    // Keep measure rows 16 units apart and add 12 between dimensions.
    d3.tree().nodeSize([16, 1]).separation((a, b) =>
      a.parent === b.parent ? 1 : a.depth === 3 ? 1.75 : 1.15)(root);
    const [first, last] = d3.extent(root.leaves(), d => d.x);
    const columns = [38, 178, 386, 640];
    root.each(node => {
      node.y = columns[node.depth];
      node.x += 57 - first;
    });
    const svg = d3.create('svg').attr('class', 'level-tree')
      .attr('viewBox', `0 0 940 ${last - first + 78}`).attr('aria-label', 'SPES domains, dimensions and measures');
    svg.selectAll('.level-heading').data(['4x Domains', '9x Dimensions', '27x Measures'])
      .join('text').attr('class', 'level-heading').attr('y', 28)
      .attr('x', (_, i) => columns[i + 1] + (i === 2 ? 11 : 0)).text(label => label);
    const translate = d => `translate(${d.y},${d.x})`;
    container.replaceChildren(svg.node());
    const categories = svg.selectAll('.category').data(root.descendants().filter(d => d.children))
      .join('a').attr('class','category').attr('transform', translate)
      .attr('href', d => measureUrl(indices.get(d.data.label).id))
      .style('color', d => indices.get(d.data.label).color);
    categories.append('text').attr('class','level-category')
      .attr('dy','.35em').attr('text-anchor','start').text(d => d.data.label);
    categories.each(function(d) {
      const row = indices.get(d.data.label);
      const link = d3.select(this);
      d.labelWidth = link.select('text').node().getComputedTextLength();
      const x = row.type === 'total' ? -19 : -16;
      const domain = row.type === 'domain';
      const size = row.type === 'total' ? 28 : domain ? 16 : 20;
      link.append('circle').attr('cx', x).attr('r', 11)
        .attr('fill', domain ? 'currentColor' : 'var(--canvas)');
      link.append('use').attr('href', row.icon).attr('aria-hidden', 'true')
        .attr('x', x - size/2).attr('y', -size/2).attr('width', size).attr('height', size)
        .attr('stroke', domain ? '#10171d' : 'currentColor').attr('stroke-width', 2);
    });
    // Place each level's shared spine between its widest label and the next column.
    const startX = d => d.y + d.labelWidth + 6;
    const endX = d => d.y - (d.children ? 30 : 5);
    const spine = d3.rollup(categories.data(), nodes =>
      (d3.max(nodes, startX) + endX(nodes[0].children[0])) / 2, d => d.depth);
    const connector = ({source, target}) =>
      `M${startX(source)},${source.x}H${spine.get(source.depth)}V${target.x}H${endX(target)}`;
    svg.insert('g', ':first-child').selectAll('path').data(root.links()).join('path')
      .attr('class', 'tree-connector')
      .attr('d', connector);
    const sums = categories.append('g').attr('class', 'level-sum')
      .attr('transform', d => `translate(${spine.get(d.depth) - d.y},0)`);
    sums.append('title').text(d => `Combines ${d.children.length} ${['domains', 'dimensions', 'measures'][d.depth]} into ${d.data.label}`);
    sums.append('circle').attr('r', 9);
    sums.append('text').attr('text-anchor', 'middle').attr('dy', '.34em').text('∑');
    const links = svg.selectAll('a.leaf').data(root.leaves()).join('a').attr('class','leaf')
      .attr('transform', translate).attr('href', d => d.data.href)
      .attr('data-name', d => d.data.name).style('color', d => d.data.color);
    links.append('title').text(d => d.data.name);
    links.append('circle').attr('r', 5).attr('fill', d => d.data.color);
    links.append('text').attr('x', 11).attr('dy', '.35em').text(d => d.data.label);
  }

  renderLevels(trees[0]);
  const search = panel.querySelector('#measure-search');
  const results = panel.querySelector('.tree-search output');
  const normalize = value => value.toLowerCase().replace(/[\s_-]+/g, '');
  const measures = [...chart.querySelectorAll('a.leaf')].map(link => ({
    link,
    name: normalize(link.dataset.name || '') + ' ' + normalize(link.querySelector('text')?.textContent || link.textContent),
  }));

  function highlightMeasures() {
    const query = normalize(search.value);
    const matches = new Set();
    chart.classList.toggle('searching', Boolean(query));
    for (const { link, name } of measures) {
      const match = Boolean(query) && name.includes(query);
      link.classList.toggle('match', match);
      if (match && !link.closest('[data-tree]').hidden) matches.add(link.getAttribute('href'));
    }
    results.textContent = query ? `${matches.size} ${matches.size === 1 ? 'match' : 'matches'}` : '';
  }

  search.addEventListener('input', highlightMeasures);
  highlightMeasures();
})().catch(error => {
  document.querySelector('.spes-scroll').textContent = 'Could not load classifications.';
  console.error(error);
});
