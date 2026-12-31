(() => {
  const root = document.documentElement;
  const settings = [
    { name: 'theme', off: 'dark', on: 'bright', labels: ['☀ Bright', '☾ Dark'], titles: ['Bright theme', 'Dark theme'] },
    { name: 'palette', off: 'color', on: 'mono', labels: ['B&W', 'Color'], titles: ['Black and white', 'Color'] },
  ];
  for (const { name, on } of settings) {
    try {
      if (localStorage.getItem('atlas-' + name) === on) root.dataset[name] = on;
    } catch { /* Storage may be disabled. */ }
  }

  function mount() {
    const controls = document.createElement('div');
    controls.className = 'theme-controls';
    for (const { name, off, on, labels, titles } of settings) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'theme-toggle';
      function update() {
        const index = root.dataset[name] === on ? 1 : 0;
        button.textContent = labels[index];
        button.title = 'Switch to ' + titles[index];
        button.setAttribute('aria-label', button.title);
      }
      button.addEventListener('click', () => {
        root.dataset[name] = root.dataset[name] === on ? off : on;
        try { localStorage.setItem('atlas-' + name, root.dataset[name]); } catch { /* Session only. */ }
        update();
        window.dispatchEvent(new Event('themechange'));
      });
      update();
      controls.append(button);
    }
    (document.querySelector('.info-display-controls') || document.body).prepend(controls);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount);
  else mount();
})();
