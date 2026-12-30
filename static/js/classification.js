(async () => {
  const panel = document.querySelector('.spes');
  const chart = panel.querySelector('.spes-scroll');
  const trees = [...chart.querySelectorAll('[data-tree]')];
  const indicators = {
    GDP: ["GDP per capita", "GDPc"],
    Employment_20_64: ["Employment (ages 20–64)", "Emp_2064_T"],
    HHIncome: ["Disposable income", "HHIncPc"],
    GERD: ["R&D expenditure", null],
    Patent: ["Patent applications", null],
    EmpTech: ["Knowledge-intensive employment", null],
    LifeExp: ["Life expectancy", null],
    InfMort: ["Infant mortality", null],
    UnmetHealth: ["Access to healthcare", null],
    AROP: ["Poverty risk", null],
    MatDepr: ["Material deprivation", null],
    LTUnemp: ["Long-term unemployment", null],
    Education: ["Tertiary education", "TertT"],
    EarlyLeave: ["Early school leaving", null],
    AdultLearn: ["Lifelong learning", null],
    AirPollution: ["PM2.5 concentration", "AirPollutionB"],
    Emissions: ["Greenhouse gas emissions", null],
    ResourceProductivity: ["Resource consumption", "DMC"],
    Renewable: ["Renewable energy", null],
    Recycling: ["Recycling", null],
    EnergyProductivity: ["Energy efficiency", null],
    QualityGov: ["Government quality", null],
    Participation: ["Electoral participation", "Participation"],
    Dim4: ["Institutional impartiality", "EQI_Impart"],
    Crimes: ["Recorded crimes", null],
    Corruption: ["Perceived corruption", null],
    OECD_Regional: ["Personal safety (homicide rate)", "HOMIC_RA"],
  };
  const [catalog, csv] = await Promise.all([
    d3.json('data/meta/measure-catalog.json'),
    d3.text('data/manual/classification.csv'),
  ]);
  const colors = new Map(catalog.map(item => [item.name, item.colorHigh]));
  // The first line contains group headings, followed by the field names.
  const rows = d3.csvParse(csv.slice(csv.indexOf('\n') + 1)).filter(row => colors.has(row.measure));

  function measureUrl(name, column) {
    const params = new URLSearchParams({ measure: name });
    if (column) params.set('column', column);
    return 'static/pages/measures.html?' + params;
  }

  function renderRadial(container) {
    const scheme = container.dataset.tree;
    const groups = d3.groups(rows, row => row[scheme].trim()).sort(([a], [b]) => d3.ascending(a, b));
    const gap = groups.length <= 5 ? 2 : 5;
    const step = 360 / (rows.length + gap * groups.length);
    let slot = gap / 2;
    const svg = d3.select(container).append('svg').attr('class', 'radial-tree')
      .attr('viewBox', '-730 -730 1460 1460').attr('aria-label', 'Measures by ' + scheme);
    const label = row => row.measure.replaceAll('_', ' ').replace(/([a-z])([A-Z])/g, '$1 $2');
    groups.forEach(([pillar, leaves], i) => {
      const angle = (slot + (leaves.length - 1) / 2) * step - 90;
      const branch = svg.append('g').attr('class', 'spes-branch')
        .style('--branch', `var(--pillar-${i+1}, hsl(${(i+1)*137%360} 65% var(--tree-lightness)))`);
      const stem = branch.append('g').attr('transform', `rotate(${angle})`);
      stem.append('path').attr('class', 'spes-stem').attr('d', 'M0,0 H215');
      leaves.sort((a, b) => d3.ascending(label(a).toLowerCase(), label(b).toLowerCase()));
      for (const row of leaves) {
        const a = slot++ * step - 90;
        const delta = (a - angle) * Math.PI / 180;
        const x = Math.cos(delta), y = Math.sin(delta);
        stem.append('path').attr('class', 'spes-link')
          .attr('d', `M215,0 C352,0 ${352*x},${352*y} ${490*x},${490*y}`);
        const link = branch.append('a').attr('href', measureUrl(row.measure)).attr('data-name', row.measure)
          .attr('transform', `rotate(${a}) translate(490)${a > 90 ? ' rotate(180)' : ''}`);
        link.append('title').text([row.measure, row['description (from meta data)']].filter(Boolean).join(' — '));
        link.append('circle').attr('r', 4.55).attr('fill', colors.get(row.measure));
        const text = link.append('text').attr('x', a > 90 ? -9 : 9).attr('dy', '.33em')
          .attr('text-anchor', a > 90 ? 'end' : 'start').text(label(row));
        if (label(row).length > 27) text.attr('textLength', 215).attr('lengthAdjust', 'spacingAndGlyphs');
      }
      stem.append('circle').attr('cx', 215).attr('r', 6);
      const turn = scheme === 'SPES' ? -angle : angle > 90 ? 180 : 0;
      const caption = branch.append('g').attr('class', 'spes-caption')
        .attr('transform', `rotate(${angle}) translate(215) rotate(${turn})`);
      const words = scheme === 'SPES' ? pillar.split(/ (.*)/, 2) : [pillar];
      words.forEach((word, j) => caption.append('text').attr('y', j ? 13 : -8).text(word));
      caption.append('text').attr('class', 'spes-count').attr('y', words.length > 1 ? 35 : 14)
        .text(leaves.length + ' measures');
      slot += gap;
    });
    svg.append('circle').attr('r', 57).attr('fill', 'var(--canvas)').attr('stroke', 'var(--border)');
    svg.append('text').attr('class', 'spes-root').attr('dy', '.35em').text(scheme);
  }

  function renderLevels(container) {
    const groups = d3.group(rows.filter(r => r['SPES-Dimension']), r => r['SPES-Domain'], r => r['SPES-Dimension']);
    const domains = ['Productivity', 'Equity', 'Sustainability', 'Empowerment'];
    const root = d3.hierarchy({ label: 'SPES', children: domains.map(label => ({
      label, children: Array.from(groups.get(label), ([dimension, measures]) => ({
        label: dimension, children: measures.map(({measure: name}) => {
          const [title, column] = indicators[name] || [name];
          return { name, label: title, href: measureUrl(name, column), color: colors.get(name) };
        }),
      })),
    })) });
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
      .text(d => d.data.label);
    const links = svg.selectAll('a').data(root.leaves()).join('a')
      .attr('transform', translate).attr('href', d => d.data.href)
      .attr('data-name', d => d.data.name);
    links.append('title').text(d => d.data.name);
    links.append('circle').attr('r', 5).attr('fill', d => d.data.color);
    links.append('text').attr('x', 11).attr('dy', '.35em').text(d => d.data.label);
    container.replaceChildren(svg.node());
  }

  for (const tree of trees) {
    if (tree.dataset.tree === 'SPES2') renderLevels(tree);
    else renderRadial(tree);
  }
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
})().catch(error => {
  document.querySelector('.spes-scroll').textContent = 'Could not load classifications.';
  console.error(error);
});
