"""Shared local atlas conventions. Run the pipeline as modules from the project root."""
from functools import lru_cache
from pathlib import Path
import csv
import json
import re
import pandas as pd
import numpy as np

DATA = Path(__file__).resolve().parents[2] / 'data'
META = set('nuts_id year nuts_level nuts_label nuts nuts_name country country_code cntr_code time_period nuts1_id'.split())


@lru_cache(maxsize=1)
def region_ids():
    return set(json.loads((DATA / 'geo/region_codes.json').read_text()))


def classification():
    return pd.read_csv(DATA / 'manual/measure_classification.csv', skiprows=1,
                       keep_default_na=False).set_index('measure', verify_integrity=True)


def catalog():
    return pd.read_csv(DATA / 'meta/measure_catalog.csv', keep_default_na=False)


def slug(name):
    return re.sub('[^a-z0-9]', '', name.replace('Economic opportunities','Economic opportunity').lower())


def measure(name):
    return DATA / 'measures' / f'measure_{name.lower()}.csv'


def fields(frame):
    """Keep numeric observations in source order. Never treat ranks as variables."""
    return [k for k in frame if k.lower() not in META and not k.endswith('_rank')
            and pd.api.types.is_numeric_dtype(frame[k]) and frame[k].notna().any()]


def levels(code):
    # NA is a repeated placeholder for unidentified constituencies in three
    # local sources, not an atlas country. Keep these rows without ranks.
    return code.str.len().where(code.str.fullmatch('[A-Z]{2}[A-Z0-9]{0,3}', na=False)
                                & ~code.str.startswith(('EU','EA')) & code.ne('NA'))


def ranks(values, codes, years, direction='higher'):
    """Rank unique geographies per year and level. Resolve duplicate keys by the
    same minimum-value rule as the map. Neutral ranks are descriptive (largest
    first). Missing observations or years are unranked. Ties skip positions."""
    unique = values.groupby([years, codes]).min()
    ids = unique.index.get_level_values(1)
    result = unique.groupby([unique.index.get_level_values(0), levels(ids.to_series()).values]).rank(
        method='min', ascending=direction == 'lower')
    result = result.reindex(pd.MultiIndex.from_arrays([years, codes]))
    result.index = values.index
    return result.where(values.notna()).astype('Int32')


def observations(name, columns):
    frame = pd.read_csv(measure(name), usecols=['Year','NUTS_ID',*columns], keep_default_na=False, na_values=[''])
    frame = frame[frame.NUTS_ID.isin(region_ids()) | levels(frame.NUTS_ID).eq(2)]
    return frame.groupby(['Year','NUTS_ID'])[columns].min().replace([np.inf,-np.inf], np.nan)


def country(code):
    return 'EL' if code.startswith('GR') else code[:2]


def fallback(series, index):
    explicit = series.reindex(index)
    national = series.reindex([(year,country(code)) for year,code in index])
    national.index = index
    return explicit.fillna(national), explicit.isna() & national.notna()


def geography():
    """Use union of observed atlas IDs including retired codes, like the profile."""
    ids, years = set(), set()
    for file in catalog().csv:
        frame = pd.read_csv(DATA.parent / file, usecols=['Year','NUTS_ID'])
        ids.update(frame.NUTS_ID.dropna())
        years.update(frame.Year.dropna().astype(int))
    regions = sorted(ids & region_ids())
    countries = sorted({c for c in ids if re.fullmatch('[A-Z]{2}',c) and c not in ('EU','EA','NA')})
    names = {}
    for path in sorted((DATA/'geo/geo-temporal').glob('ref-*/NUTS_AT_*.csv'), key=lambda p:p.stem):
        with path.open(encoding='utf-8-sig') as source:
            for row in csv.DictReader(source):
                names[row['NUTS_ID']] = (row.get('NAME_LATN') or '').strip() or row['NUTS_NAME']
    return sorted(years), regions, countries, names
