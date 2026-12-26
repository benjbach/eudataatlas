(() => {
  const panel = document.querySelector('.spes');
  const chart = panel.querySelector('.spes-scroll');
  const trees = [...chart.querySelectorAll('[data-tree]')];
  // The nested HTML remains usable when D3 is unavailable.
  function renderLevels(source) {
    const root = d3.hierarchy(source, el => el.querySelectorAll(':scope > [data-label]'));
    d3.tree().size([456, 1]).separation((a, b) => a.parent === b.parent ? 1 : 1.15)(root);
    const columns = [35, 182, 420, 625];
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
    svg.selectAll('.level-category').data(root.descendants().filter(d => d.children))
      .join('text').attr('class', 'level-category').attr('transform', translate)
      .attr('dy', '.35em').attr('text-anchor', 'middle')
      .attr('fill', d => d.depth === 1 ? `var(--pillar-${root.children.indexOf(d) + 1})` : 'var(--text)')
      .text(d => d.data.dataset.label);
    const links = svg.selectAll('a').data(root.leaves()).join('a')
      .attr('transform', translate).attr('href', d => d.data.getAttribute('href'))
      .attr('data-name', d => d.data.dataset.name);
    links.append('title').text(d => d.data.dataset.name);
    links.append('circle').attr('r', 5).attr('fill', d => d.data.dataset.color);
    links.append('text').attr('x', 11).attr('dy', '.35em').text(d => d.data.dataset.label);
    source.replaceWith(svg.node());
  }

  if (window.d3) renderLevels(chart.querySelector('.spes-levels'));
  const search = panel.querySelector('#measure-search');
  const results = panel.querySelector('.tree-search output');
  const normalize = value => value.toLowerCase().replace(/[\s_-]+/g, '');
  const measures = [...chart.querySelectorAll('a')].map(link => ({
    link,
    name: normalize(link.dataset.name || '') + ' ' + normalize(link.querySelector('text')?.textContent || link.textContent),
  }));

  function fitLabels() {
    const labels = chart.querySelectorAll('[data-tree]:not([hidden]) .radial-tree a.match text:not([textLength])');
    const wide = [...labels].filter(label => label.getComputedTextLength() > 222);
    for (const label of wide) {
      label.setAttribute('lengthAdjust', 'spacingAndGlyphs');
      label.setAttribute('textLength', '222');
      label.dataset.fitted = 'true';
    }
  }

  function highlightMeasures() {
    for (const label of chart.querySelectorAll('text[data-fitted]')) {
      label.removeAttribute('textLength');
      label.removeAttribute('lengthAdjust');
      delete label.dataset.fitted;
    }
    const query = normalize(search.value);
    const matches = new Set();
    chart.classList.toggle('searching', Boolean(query));
    for (const { link, name } of measures) {
      const match = Boolean(query) && name.includes(query);
      link.classList.toggle('match', match);
      if (match && !link.closest('[data-tree]').hidden) matches.add(link.getAttribute('href'));
    }
    fitLabels();
    results.textContent = query ? `${matches.size} ${matches.size === 1 ? 'match' : 'matches'}` : '';
  }

  search.addEventListener('input', highlightMeasures);
  const radios = [...panel.querySelectorAll('input[name="classification"]')];
  const button = panel.querySelector('.tree-auto');
  const progress = button.querySelector('span');
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let playing = false;
  let countdown;
  let fade;

  function schedule() {
    countdown?.cancel();
    if (!playing) return;
    countdown = progress.animate(
      [{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }],
      { duration: 10000 }
    );
    countdown.onfinish = () => {
      const current = radios.findIndex(radio => radio.checked);
      select(radios[(current + 1) % radios.length]);
    };
  }

  function select(radio) {
    radio.checked = true;
    countdown?.cancel();
    fade?.cancel();
    const swap = () => {
      for (const tree of trees) tree.hidden = tree.dataset.tree !== radio.value;
      highlightMeasures();
    };
    if (reducedMotion.matches) {
      swap();
      schedule();
      return;
    }
    fade = chart.animate([{ opacity: 1 }, { opacity: 0 }], 500);
    fade.onfinish = () => {
      swap();
      fade = chart.animate([{ opacity: 0 }, { opacity: 1 }], 500);
      fade.onfinish = schedule;
    };
  }

  function setPlaying(active) {
    playing = active;
    button.setAttribute('aria-pressed', String(active));
    button.title = active ? 'Stop automatic switching' : 'Switch classifications every 10 seconds';
    schedule();
  }

  radios.forEach(radio => radio.addEventListener('change', () => select(radio)));
  button.addEventListener('click', () => setPlaying(!playing));
  window.addEventListener('pagehide', () => setPlaying(false));
  radios.forEach((radio, i) => { trees[i].hidden = !radio.checked; });
  highlightMeasures();
  setPlaying(false);
})();
