// SPES display names and source columns shared by the homepage and measure classification trees.
export const indicators = {
  GDP: ["GDP per capita", "GDPc"],
  Employment_20_64: ["Employment (ages 20–64)", "Emp_2064_T"],
  HHIncome: ["Disposable income", "HHIncPc"],
  GERD: ["R&D expenditure", "GERD_c"],
  Patent: ["Patent applications", "Patent"],
  EmpTech: ["Knowledge-intensive employment", "EmpTech"],
  LifeExp: ["Life expectancy", "LifeExpT"],
  InfMort: ["Infant mortality", "InfMort"],
  UnmetHealth: ["Access to healthcare", "UnmetHealth"],
  AROP: ["Poverty risk", "AROP"],
  MatDepr: ["Material deprivation", "MatDepr"],
  LTUnemp: ["Long-term unemployment", "LTUnemp_T"],
  Education: ["Tertiary education", "TertT"],
  EarlyLeave: ["Early school leaving", "EarlyLeave_T"],
  AdultLearn: ["Lifelong learning", "AdultLearn_T"],
  AirPollution: ["PM2.5 concentration", "AirPollutionB"],
  Emissions: ["Greenhouse gas emissions", "Emissions"],
  ResourceProductivity: ["Resource consumption", "DMC"],
  Renewable: ["Renewable energy", "Renewable_Total"],
  Recycling: ["Recycling", "Recycling"],
  EnergyProductivity: ["Energy efficiency", "EnergyProductivity"],
  QualityGov: ["Government quality", "EQI_Qual"],
  Participation: ["Electoral participation", "Participation"],
  Dim4: ["Institutional impartiality", "EQI_Impart"],
  Crimes: ["Recorded crimes", "Crimes"],
  Corruption: ["Perceived corruption", "CPI"],
  OECD_Regional: ["Personal safety (homicide rate)", "HOMIC_RA"],
};

// Domain and dimension icons are external sprite references. The SDHD logo
// is an ordinary monochrome SVG export, refreshed once per page load.
export async function loadSpesColors() {
  const root = new URL('../../', import.meta.url);
  const rows = await d3.csv(new URL('data/aux/colors.csv', root), {cache: 'no-cache'});
  const total = rows.find(row => row.type === 'total');
  if (!total?.icon) return rows;
  try {
    const response = await fetch(new URL(total.icon, root), {cache: 'no-store'});
    if (!response.ok) throw new Error(response.statusText);
    const svg = new DOMParser().parseFromString(await response.text(), 'image/svg+xml').documentElement;
    if (svg.localName !== 'svg') throw new Error('Invalid SVG');
    const defs = d3.select(document.body).append('svg').attr('width', 0).attr('height', 0)
      .attr('aria-hidden', 'true').style('position', 'absolute').append('defs');
    const symbol = defs.append('symbol').attr('id', 'atlas-sdhd-logo')
      .attr('viewBox', svg.getAttribute('viewBox') || `0 0 ${svg.getAttribute('width')} ${svg.getAttribute('height')}`)
      .attr('fill', svg.getAttribute('fill') === 'none' ? 'none' : 'currentColor').attr('stroke', 'none');
    // Keep the exported geometry, omit the white artboard and tint the ink.
    const background = svg.firstElementChild;
    if (background?.localName === 'rect' && /^(white|#fff|#ffffff)$/i.test(background.getAttribute('fill'))) {
      background.remove();
    }
    for (const shape of svg.querySelectorAll('[fill], [stroke]')) {
      for (const attr of ['fill', 'stroke']) {
        if (shape.hasAttribute(attr) && shape.getAttribute(attr) !== 'none') shape.setAttribute(attr, 'currentColor');
      }
    }
    for (const child of svg.children) symbol.node().append(document.importNode(child, true));
    total.icon = '#atlas-sdhd-logo';
  } catch (error) {
    console.warn('Could not load SDHD logo', error);
  }
  return rows;
}
