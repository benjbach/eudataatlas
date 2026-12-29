"""Calculate regional SPES indicators, dimension scores, domain scores and SDHD.

Run from the repository root with python3 aux/generate_spes_regions.py.
The input directory is data/csv/nuts2regions.csv. Rebuild it first with
aux/generate_nuts2regions.py only when regional coverage or names change.

Inputs and coverage
    Process every region in the directory. The 27 measures tagged in
    data/meta/classification.csv must match SPECS, which defines the source
    column, score direction and log transform for each measure. Read each
    measure from data/csv/measures/ or, if absent, data/csv/nuts/.

    Take the latest usable observation independently for each geography and
    measure. A profile can therefore combine several years. For series marked
    country-only in data/meta/measures.csv, use the national observation for
    every region of that country (EL for historical GR codes). A missing
    regional observation stays missing even when a national value exists.

Scoring and interpretation
    Convert employment, recorded crimes and domestic material consumption
    using population for the same geography and year. Exclude infant mortality
    after 2018 because those observations appear to be counts rather than rates.
    The atlas adapts the paper's indicator set. Selected series use natural
    logs, with ln(1+x) for homicide to accommodate zero observations.

    Normalize each indicator to 0–1 using common bounds across all observed
    regions. Reverse adverse indicators so higher scores always mean better
    performance. Average available indicators within each of nine dimensions.
    The MSI function in spes_sdhd.py combines available dimensions into four
    domains and available domains into SDHD. Empty groups stay blank, so
    regions with partial scores can differ in their contributing measures.

Outputs
    data/csv/nuts2regions.csv retains region identifiers and names and replaces
    the calculated columns. spes-raw-* stores original observations before
    conversion. spes-measure-* stores normalized scores. These scores,
    spes-dimension-*, spes-domain-* and sdhd each have a matching -rank column.
    Rank 1 is best. Ties share a rank (1, 2, 2, 4). Missing scores are unranked.

    data/csv/regions/<NUTS_ID>.csv records all 27 measures, including source
    level, source ID, year, raw value, converted input, scores and coverage.
    data/meta/spes_scores.csv summarizes coverage and aggregate scores by region.
"""
import csv
import math
from collections import defaultdict, Counter
from pathlib import Path


DATA = Path(__file__).resolve().parents[1] / 'data'
CSV = DATA / 'csv'
META = DATA / 'meta'
# Source column, polarity (+1 is desirable), log transform.
SPECS = {
    'GDP': ('GDPc', 1, True),
    'Employment_20_64': ('Emp_2064_T', 1, False),
    'HHIncome': ('HHIncPc', 1, True),
    'GERD': ('GERD_c', 1, True),
    'Patent': ('Patent', 1, False),
    'EmpTech': ('EmpTech', 1, False),
    'LifeExp': ('LifeExpT', 1, False),
    'InfMort': ('InfMort', -1, False),
    'UnmetHealth': ('UnmetHealth', -1, False),
    'AROP': ('AROP', -1, False),
    'MatDepr': ('MatDepr', -1, False),
    'LTUnemp': ('LTUnemp_T', -1, False),
    'Education': ('TertT', 1, False),
    'EarlyLeave': ('EarlyLeave_T', -1, False),
    'AdultLearn': ('AdultLearn_T', 1, False),
    'AirPollution': ('AirPollutionB', -1, True),
    'Emissions': ('Emissions', -1, True),
    'ResourceProductivity': ('DMC', -1, False),
    'Renewable': ('Renewable_Total', 1, False),
    'Recycling': ('Recycling', 1, False),
    'EnergyProductivity': ('EnergyProductivity', 1, False),
    'QualityGov': ('EQI_Qual', 1, False),
    'Participation': ('Participation', 1, False),
    'Dim4': ('EQI_Impart', 1, False),
    'Crimes': ('Crimes', -1, False),
    'Corruption': ('CPI', 1, False),
    'OECD_Regional': ('HOMIC_RA', -1, True),
}
# Numerator scale, denominator and unit for size-dependent observations.
RATES = {
    'Employment_20_64': (1000 * 100, 'working', '% aged 20-64'),
    'Crimes': (100000, 'total', 'per 100,000 residents'),
    'ResourceProductivity': (1000, 'total', 'tonnes per resident'),
}


def records(path, skip=0):
    with path.open(encoding='utf-8-sig', newline='') as stream:
        for _ in range(skip):
            next(stream)
        yield from csv.DictReader(stream)


def source(name):
    for folder in ('measures', 'nuts'):
        path = CSV / folder / (name + '.csv')
        if path.exists():
            return records(path)
    raise FileNotFoundError(name)


def populations():
    result = {}
    for row in source('Pop'):
        if not row['Year']:
            continue
        key = (row['NUTS_ID'], int(float(row['Year'])))
        ages = [row[f'Pop_T{i}_{i+4}'] for i in range(20, 65, 5)]
        result[key] = dict(total=float(row['Pop_TTot'] or 0),
                           working=sum(map(float, ages)) if all(ages) else 0)
    return result


def latest(name, population):
    field, _, use_log = SPECS[name]
    values = {}
    for row in source(name):
        code = row['NUTS_ID']
        if not row[field] or not row['Year']:
            continue
        year, raw = int(float(row['Year'])), float(row[field])
        # Starting in 2019 every regional value is integral and some exceed
        # 1,000 per 1,000 births. Do not mix apparent counts with earlier rates.
        if name == 'InfMort' and year > 2018:
            continue
        if not math.isfinite(raw) or year <= values.get(code, (-1,))[0]:
            continue
        value = raw
        if name in RATES:
            scale, age, _ = RATES[name]
            denominator = population.get((code, year), {}).get(age, 0)
            if denominator <= 0:
                continue
            value = raw * scale / denominator
        if name in ('Participation', 'Employment_20_64') and not 0 <= value <= 100:
            continue
        if use_log and (value < 0 or (value == 0 and name != 'OECD_Regional')):
            continue
        values[code] = (year, raw, value)
    return values


def scores(observations, tags, calculate_sdhd):
    # The supplied calculator expects complete records. Group by identical
    # coverage, always passing the same cross-region bounds for each indicator.
    batches = defaultdict(list)
    bounds = {}
    for name in SPECS:
        values = [obs[name][-1] for obs in observations.values() if name in obs]
        if len(set(values)) < 2:
            raise ValueError(f'Cannot normalize {name}: insufficient variation')
        bounds[name] = min(values), max(values)
    for code, obs in observations.items():
        if obs:
            batches[tuple(obs)].append(dict(region=code, measures={k: v[-1] for k, v in obs.items()}))
    results = {}
    for keys, batch in batches.items():
        framework = {}
        for key in keys:
            domain, dimension = tags[key]
            group = framework.setdefault(domain, {}).setdefault(dimension, [])
            group.append((key, *SPECS[key][1:]))
        values, _ = calculate_sdhd(batch, framework, bounds, {'OECD_Regional': 1})
        results.update((r['region'], r) for r in values)
    return results


def write_csv(path, rows):
    with path.open('w', encoding='utf-8', newline='') as stream:
        writer = csv.DictWriter(stream, fieldnames=list(rows[0]), lineterminator='\n')
        writer.writeheader()
        writer.writerows(rows)


def load_inputs():
    tags = {r['measure']: (r['SPES-Domain'], r['SPES-Dimension'])
            for r in records(META / 'classification.csv', 1) if r['SPES-Dimension']}
    if tags.keys() != SPECS.keys():
        raise ValueError(f'Check indicator mappings: {tags.keys() ^ SPECS.keys()}')
    national = {r['measure'] for r in records(META / 'measures.csv')
                if r['measure'] in tags and not r['region'].strip() and r['country'].strip()}
    regions = list(records(CSV / 'nuts2regions.csv'))
    pop = populations()
    series = {k: latest(k, pop) for k in SPECS}
    observations = {}
    for region in regions:
        code = region['NUTS_ID']
        country = 'EL' if code.startswith('GR') else code[:2]
        obs = observations[code] = {}
        for k, data in series.items():
            src = country if k in national else code
            if src in data:
                obs[k] = (src, *data[src])
    return regions, observations, tags, national


def add_ranks(regions, column):
    """Competition ranks (1, 2, 2, 4) using the higher-is-better SPES scores."""
    counts = Counter(row[column] for row in regions if row[column] is not None)
    rank = 1
    ranks = {}
    for score in sorted(counts, reverse=True):
        ranks[score] = rank
        rank += counts[score]
    for row in regions:
        row[column + "-rank"] = ranks.get(row[column])


def write_region_directory(regions, observations, tags, results):
    """Write all scores and their ranks together so the two cannot get out of sync."""
    dimensions = list(dict.fromkeys(tags[key] for key in SPECS))
    domains = list(dict.fromkeys(domain for domain, _ in dimensions))
    for region in regions:
        result = results.get(region["NUTS_ID"], {})
        # Keep a stable order even if the input CSV already contains scores.
        for key in list(region):
            if key in ("sdhd", "sdhd-rank") or key.startswith(("spes-domain-", "spes-dimension-", "spes-measure-", "spes-raw-")):
                del region[key]
        region["sdhd"] = result.get("SDHD")
        for domain in domains:
            region["spes-domain-" + domain.lower()] = result.get("domains", {}).get(domain)
        for domain, dimension in dimensions:
            label = "Economic opportunity" if dimension == "Economic opportunities" else dimension
            column = "spes-dimension-" + label.lower().replace(" ", "")
            region[column] = result.get("dimensions", {}).get(domain, {}).get(dimension)

        for name in SPECS:
            region["spes-measure-" + name] = result.get("normalized_indicators", {}).get(name)

        # Observations store (source ID, year, raw value, converted input).
        inputs = observations[region["NUTS_ID"]]
        for name in SPECS:
            region["spes-raw-" + name] = inputs[name][2] if name in inputs else None

    for column in list(regions[0]):
        if column == "sdhd" or column.startswith(("spes-domain-", "spes-dimension-", "spes-measure-")):
            add_ranks(regions, column)

    path = CSV / "nuts2regions.csv"
    temporary = path.with_suffix(".csv.tmp")
    write_csv(temporary, regions)
    temporary.replace(path)
    print(f"Updated {len(regions)} regions in {path}")


def main():
    if __package__:
        from .spes_sdhd import calculate_sdhd
    else:
        from spes_sdhd import calculate_sdhd
    regions, observations, tags, national = load_inputs()
    results = scores(observations, tags, calculate_sdhd)
    write_region_directory(regions, observations, tags, results)
    output = CSV / 'regions'
    output.mkdir(exist_ok=True)
    summary = []
    for region in regions:
        region = {key: region[key] for key in ('NUTS_ID', 'NUTS_NAME', 'country')}
        code = region['NUTS_ID']
        obs = observations[code]
        result = results.get(code, {})
        domains = result.get('domains', {})
        dimensions = {d: v for group in result.get('dimensions', {}).values() for d, v in group.items()}
        coverage = {'Inputs used': len(obs), 'Regional inputs': len(obs.keys() - national),
                    'Country inputs': len(obs.keys() & national),
                    'Dimensions used': len(dimensions), 'Domains used': len(domains)}
        total = result.get('SDHD')
        rows = []
        summary_row = {**region, **coverage, 'SPES SDHD': total}
        for k in SPECS:
            domain, dimension = tags[k]
            src, year, raw, value = obs.get(k, (None,) * 4)
            rows.append({**region, 'measure': k, 'column': SPECS[k][0],
                         'Source level': ('country' if k in national else 'region') if src else 'missing',
                         'Source ID': src, 'Year': year, 'Raw value': raw, 'Input': value,
                         'Conversion': RATES[k][2] if k in RATES else '',
                         'Normalized': result.get('normalized_indicators', {}).get(k),
                         'Domain': domain, 'Dimension': dimension,
                         'SPES Domain': domains.get(domain), 'SPES Dimension': dimensions.get(dimension),
                         'SPES SDHD': total, **coverage})
            summary_row['SPES Domain: ' + domain] = domains.get(domain)
            summary_row['SPES Dimension: ' + dimension] = dimensions.get(dimension)
        write_csv(output / (code + '.csv'), rows)
        summary.append(summary_row)
    write_csv(META / 'spes_scores.csv', summary)
    print('Country-only:', sorted(national))
    print('Regions by domains used:', Counter(r['Domains used'] for r in summary))
    print('Input coverage:', {k: sum(k in obs for obs in observations.values()) for k in SPECS})


if __name__ == '__main__':
    main()
