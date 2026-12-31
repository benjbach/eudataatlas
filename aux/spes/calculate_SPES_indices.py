"""Annual SPES estimates for the union of historical NUTS2 regions and countries.
Read data/measures, population and manual tags. Use fixed cross-year and
cross-geography bounds per indicator after rate conversion and log transform.
Prefer explicit observations, then same-year country values only. Retained
historical IDs can therefore have entirely national estimates. Never carry
values across years. Average available indicators within dimensions, then
aggregate available dimensions and domains using the original MSI formula.
Blank means no valid contributors. Counts refer to underlying indicators.
Source ranks in measure files are for observed values. Component ranks here
use the effective, oriented SPES score, including national substitutes.
"""
from aux.utils import DATA, classification, observations, ranks, fallback, geography, slug, pd, np

# Source column and log transform. Direction comes from the manual CSV.
SPECS = {
    'GDP': ('GDPc', True),
    'Employment_20_64': ('Emp_2064_T', False),
    'HHIncome': ('HHIncPc', True),
    'GERD': ('GERD_c', True),
    'Patent': ('Patent', False),
    'EmpTech': ('EmpTech', False),
    'LifeExp': ('LifeExpT', False),
    'InfMort': ('InfMort', False),
    'UnmetHealth': ('UnmetHealth', False),
    'AROP': ('AROP', False),
    'MatDepr': ('MatDepr', False),
    'LTUnemp': ('LTUnemp_T', False),
    'Education': ('TertT', False),
    'EarlyLeave': ('EarlyLeave_T', False),
    'AdultLearn': ('AdultLearn_T', False),
    'AirPollution': ('AirPollutionB', True),
    'Emissions': ('Emissions', True),
    'ResourceProductivity': ('DMC', False),
    'Renewable': ('Renewable_Total', False),
    'Recycling': ('Recycling', False),
    'EnergyProductivity': ('EnergyProductivity', False),
    'QualityGov': ('EQI_Qual', False),
    'Participation': ('Participation', False),
    'Dim4': ('EQI_Impart', False),
    'Crimes': ('Crimes', False),
    'Corruption': ('CPI', False),
    'OECD_Regional': ('HOMIC_RA', True),
}
# Numerator scale, denominator and unit for size-dependent observations.
RATES = {
    'Employment_20_64': (1000 * 100, 'working', '% aged 20-64'),
    'Crimes': (100000, 'total', 'per 100,000 residents'),
    'ResourceProductivity': (1000, 'total', 'tonnes per resident'),
}


def msi(frame):
    # g = 1 / arithmetic mean. A zero mean yields exactly zero.
    mu = frame.mean(axis=1)
    mean_gap = (1-frame).pow(1/mu.where(mu>0),axis=0).mean(axis=1)
    return (1-mean_gap**mu).mask(mu==0,0).clip(0,1)


def component(name, index, population, direction):
    field, log = SPECS[name]
    raw = observations(name,[field])[field]
    value = raw.copy()
    if name in RATES:
        scale, age, _ = RATES[name]
        denom = population[age].reindex(raw.index)
        value = raw * scale / denom.where(denom>0)
    if name in ('Participation','Employment_20_64'):
        value = value.where(value.between(0,100))
    if name == 'InfMort':
        # The post-2018 observations appear to be counts rather than rates.
        value = value.where(value.index.get_level_values(0) <= 2018)
    if log:
        value = np.log1p(value.where(value>=0)) if name=='OECD_Regional' else np.log(value.where(value>0))
    score = (value-value.min())/(value.max()-value.min())
    effective, substituted = fallback(1-score if direction=='lower' else score, index)
    return raw.reindex(index), effective, substituted


def main():
    tags = classification()
    tags = tags.loc[tags['SPES-Dimension']!='']
    if set(tags.index)!=set(SPECS):
        raise ValueError('Check SPES source fields against manual tags')
    years, regions, countries, names = geography()
    index = pd.MultiIndex.from_product([years, countries+regions],names=['Year','NUTS_ID'])
    base = index.to_frame(index=False)
    codes = base.NUTS_ID
    ages = [f'Pop_T{i}_{i+4}' for i in range(20,65,5)]
    pop = observations('Pop',['Pop_TTot', *ages])
    pop['working'] = pop[ages].sum(axis=1,skipna=False)
    pop['total'] = pop.Pop_TTot
    output = DATA/'spes'
    output.mkdir(exist_ok=True)

    def rank(series):
        return ranks(series.reset_index(drop=True), codes, base.Year).array

    def write(kind, name, score, contributors, substitutes, extra):
        frame = base.copy()
        frame['value'] = score.values
        frame['rank'] = rank(score)
        frame['contributors'] = contributors.values
        frame['substitutions'] = substitutes.values
        for field,values in extra.items():
            frame[field] = values
        frame.to_csv(output/f'spes_{kind}_{slug(name)}.csv',index=False,float_format='%.12g')

    domains, counts, subs = {}, {}, {}
    for domain, group in tags.groupby('SPES-Domain'):
        dims, n, s = {}, {}, {}
        for dim, rows in group.groupby('SPES-Dimension'):
            scores, flags, extra = {}, {}, {}
            for name in rows.index:
                direction = tags.at[name,'direction']
                if SPECS[name][0] in tags.at[name,'opposite_columns'].split():
                    direction = 'higher' if direction=='lower' else 'lower'
                raw, score, flag = component(name,index,pop,direction)
                scores[name], flags[name] = score, flag
                extra[name+'_score'] = score.values
                extra[name+'_source'] = np.select([score.isna(),flag,codes.str.len()==2],
                    ['missing','national_fallback','country'],default='region')
                extra[name+'_rank'] = rank(score)
                extra[name+'_raw'] = raw.values
            values = pd.DataFrame(scores)
            dims[dim] = values.mean(axis=1)
            n[dim] = values.count(axis=1)
            s[dim] = pd.DataFrame(flags).sum(axis=1)
            write('dimension',dim,dims[dim],n[dim],s[dim],extra)
        domains[domain] = msi(pd.DataFrame(dims))
        counts[domain], subs[domain] = sum(n.values()), sum(s.values())
        write('domain',domain,domains[domain],counts[domain],subs[domain],{})
    write('total','sdhd',msi(pd.DataFrame(domains)),sum(counts.values()),sum(subs.values()),
          {'NUTS_NAME':codes.map(names),'country':codes.str[:2].replace('GR','EL').map(names)})
    print(len(regions),'regions',len(countries),'countries',len(years),'years')


if __name__ == '__main__':
    main()
