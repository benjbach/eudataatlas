"""Offline smoke checks for the annual build. Run with python -m aux.codex.validate_atlas."""
import json
import re
from aux.utils import DATA, catalog, classification, np, pd, ranks, levels


def validate_pages():
    """Follow local script tags and JS imports, including lazy profile modules."""
    root = DATA.parent
    pending = [root/'index.html', *root.glob('static/pages/*.html'), *root.glob('docs/data-*.html')]
    seen = set()
    legacy = re.compile(r'data/(?:csv/|mds/|analysis/heatmap\.json|meta/(?:measures\.csv|measure-catalog\.json|spes_scores\.csv))')
    scripts = re.compile(r"""(?:<script\b[^>]*?\bsrc=|\bfrom\s+|\bimport\s*\(?\s*)["']([^"']+\.js)(?:[?#][^"']*)?["']""")
    retired = {'classification.js', 'heatmap.js', 'heatmap-mds.js', 'heatmap-order.js',
               'measure-comparison.js', 'region-similarity.js'}
    while pending:
        path = pending.pop()
        if path in seen:
            continue
        assert path.name not in retired, path
        seen.add(path)
        source = path.read_text()
        match = legacy.search(source)
        assert not match, (path, match.group())
        for ref in scripts.findall(source):
            if not ref.startswith(('https://', 'http://', '//')):
                pending.append((path.parent / ref).resolve())
    print('Checked', len(seen), 'live pages and scripts')


def validate():
    validate_pages()
    base = catalog()
    tags = classification()
    assert set(base.measure_id)==set(tags.index)
    assert set(tags.direction)<= {'neutral','higher','lower'}
    for row in base.itertuples():
        stem = 'data/measures/measure_' + row.measure_id.lower()
        assert (row.csv, row.txt) == (stem+'.csv', stem+'.txt'), row.measure_id
        for path in [row.csv,row.txt]:
            assert path == path.lower() and (DATA.parent/path).is_file()
        frame = pd.read_csv(DATA.parent/row.csv,low_memory=False)
        rank_keys = [key for key in frame if key.endswith('_rank')]
        assert rank_keys
        values = frame[[key[:-5] for key in rank_keys]]
        observed = values.notna().mul(frame.Year.notna() & levels(frame.NUTS_ID).notna(),axis=0)
        assert np.array_equal(observed,frame[rank_keys].notna()), row.measure_id
    colors = pd.read_csv(DATA/'aux/colors.csv')
    descriptions = pd.read_csv(DATA/'manual/classification-description.csv').set_index('id')
    assert descriptions.index.is_unique
    indices = colors[colors.type != 'measure'].set_index('id')
    assert descriptions.name.sort_index().equals(indices.name.sort_index())
    assert descriptions.description.fillna('').str.strip().ne('').all()
    assert colors.id.is_unique
    assert set(colors.id) == {row['name'] for row in json.loads((DATA/'analysis/data_coverage.json').read_text())}
    # Ties, year resets, levels and missing values.
    actual = ranks(pd.Series([7,5,5,1,1,3,None,7]), pd.Series(
        ['AT11','AT12','AT13','AT14','AT','DE','FR','AT14']),pd.Series([2000]*7+[2001]))
    assert list(actual.fillna(0)) == [1,2,2,4,2,1,0,1]
    for key in colors.loc[colors.type!='measure','id']:
        frame = pd.read_csv(DATA/f'spes/{key}.csv')
        assert not frame.duplicated(['Year','NUTS_ID']).any()
        assert frame.value.dropna().between(0,1).all()
        assert frame.value.isna().equals(frame['rank'].isna())
        assert (frame.contributors>=frame.substitutions).all()
        assert frame.value.isna().equals(frame.contributors.eq(0))
        for _,group in frame.groupby([frame.Year,frame.NUTS_ID.str.len()]):
            assert group.loc[group.value.notna(),'rank'].min() == 1 or group.value.isna().all()
        if key.startswith('spes_dimension'):
            values = frame.filter(regex='_score$')
            flags = frame.filter(regex='_source$')
            assert np.allclose(values.mean(axis=1),frame.value,equal_nan=True)
            assert values.count(axis=1).equals(frame.contributors)
            assert flags.eq('national_fallback').sum(axis=1).equals(frame.substitutions)
            for field in values:
                name = field.removesuffix('_score')
                national = frame.set_index(['Year','NUTS_ID'])[field]
                fallback = frame[frame[name+'_source']=='national_fallback']
                expected = national.reindex(list(zip(fallback.Year, fallback.NUTS_ID.str[:2].replace('GR','EL'))))
                assert np.allclose(expected,fallback[field])
    report = json.loads((DATA/'analysis/distances_and_mds.json').read_text())
    assert set(report['metadata']['groups']['all']) == set(tags.index)
    assert set(report['metadata']['groups']['spes']) == set(tags.index[tags['SPES-Dimension']!=''])
    for year,record in report['years'].items():
        assert int(year)>=1999
        for scope in ['all','spes']:
            for kind in ['countries','regions','measures']:
                result = record[kind+'_'+scope]
                n = len(set(result['ids']))
                assert n == len(result['coordinates']) == len(result['distances']) == len(result['observations'])
                for xy in result['coordinates']:
                    assert xy is None or (len(xy)==2 and np.isfinite(xy).all())
                for i,(ds,counts) in enumerate(zip(result['distances'],result['observations'])):
                    assert len(ds)==len(counts)==i+1
                    assert ds[-1] == (0 if counts[-1] else None)
                    assert all((d is None and c==0) or (c>0 and d is not None and 0<=d<=1)
                               for d,c in zip(ds,counts))
    print(len(base),'measures,',len(colors)-len(base),'indices and',len(report['years'])*6,'layouts verified')


if __name__ == '__main__':
    validate()
