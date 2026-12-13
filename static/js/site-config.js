window.ATLAS_NAME = 'EU Data Atlas';

document.querySelectorAll('[data-atlas-name]').forEach(element => {
  element.textContent = window.ATLAS_NAME;
});
