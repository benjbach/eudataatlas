(async () => {
  const panel = document.querySelector('.spes');
  const chart = panel.querySelector('.spes-scroll');
  const trees = [...chart.querySelectorAll('[data-tree]')];
  const { indicators } = await import('./spes-indicators.js');
  const [catalog, csv] = await Promise.all([
    d3.csv('data/aux/colors.csv', {cache: 'no-cache'}),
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
    d3.tree().size([456, 1]).separation((a, b) => a.parent === b.parent ? 1 : 1.15)(root);
    const columns = [57, 210, 448, 625];
    root.each(node => {
      node.y = columns[node.depth];
      node.x += 12;
    });
    const svg = d3.create('svg').attr('class', 'level-tree')
      .attr('viewBox', '0 0 940 480').attr('aria-label', 'SPES domains, dimensions and measures');
    svg.selectAll('path').data(root.links()).join('path')
      .attr('class', edge => edge.target.depth === 3 ? 'spes-link' : 'spes-stem')
      .attr('d', d3.linkHorizontal().x(d => d.y).y(d => d.x));
    const translate = d => `translate(${d.y},${d.x})`;
    container.replaceChildren(svg.node());
    const categories = svg.selectAll('.category').data(root.descendants().filter(d => d.children))
      .join('a').attr('class','category').attr('transform', translate)
      .attr('href', d => measureUrl(indices.get(d.data.label).id))
      .style('color', d => indices.get(d.data.label).color);
    categories.append('text').attr('class','level-category')
      .attr('dy','.35em').attr('text-anchor','middle').text(d => d.data.label);
    categories.each(function(d) {
      const row = indices.get(d.data.label);
      const link = d3.select(this);
      const x = -link.select('text').node().getComputedTextLength()/2 - (row.type === 'total' ? 19 : 15);
      const domain = row.type === 'domain';
      const size = row.type === 'total' ? 28 : domain ? 16 : 20;
      link.append('circle').attr('cx', x).attr('r', 11)
        .attr('fill', domain ? 'currentColor' : 'var(--canvas)');
      link.append('use').attr('href', row.icon).attr('aria-hidden', 'true')
        .attr('x', x - size/2).attr('y', -size/2).attr('width', size).attr('height', size)
        .attr('stroke', domain ? '#10171d' : 'currentColor').attr('stroke-width', 2);
    });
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
