(() => {
  const panel = document.querySelector('.spes');
  const chart = panel.querySelector('.spes-scroll');
  const trees = [...chart.querySelectorAll('[data-tree]')];
  const search = panel.querySelector('#measure-search');
  const results = panel.querySelector('.tree-search output');
  const normalize = value => value.toLowerCase().replace(/[\s_-]+/g, '');
  const measures = [...chart.querySelectorAll('a')].map(link => ({
    link,
    name: normalize(link.querySelector('text').textContent),
  }));

  function fitLabels() {
    const labels = chart.querySelectorAll('[data-tree]:not([hidden]) a.match text:not([textLength])');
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
      if (match) matches.add(link.getAttribute('href'));
    }
    fitLabels();
    results.textContent = query ? `${matches.size} ${matches.size === 1 ? 'match' : 'matches'}` : '';
  }

  search.addEventListener('input', highlightMeasures);
  highlightMeasures();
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
      fitLabels();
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
  setPlaying(false);
})();
