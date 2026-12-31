"""Six annual comparisons in one JSON file (1999 onwards).
Select the first observed numeric variable per source, excluding administrative
fields and ranks. SPES subsets use the same variables, never aggregate indices.
Scale each variable to [0,1] across all years and geographies, constant = .5.
Use explicit countries and substitute national values for missing regions only
in analysis. Keep raw country observations for JS heatmaps. Regional substitution
flags are listed by measure. All matrices share ID order within each comparison.

RMS over shared finite features ignores missing observations. Store null when
there is no overlap, including on an empty diagonal. Classical MDS uses a unit
distance for unsupported pairs only during fitting, omitting isolated IDs.
Use orthogonal Procrustes (including reflection, without scaling) on common IDs
to align each layout with its previous usable year. This reduces arbitrary
motion but coordinates and distances are not interchangeable. Store lower
triangles including diagonal to avoid duplicating symmetric results.
"""
import json
from aux.utils import (DATA, catalog, classification, fallback, fields, geography,
                       measure, observations, np, pd)


def layout(distance, ids, previous):
    valid = np.isfinite(distance).sum(1)>1
    labels = np.asarray(ids)[valid].tolist()
    if not labels:
        return {}, 0
    squared = np.nan_to_num(distance[np.ix_(valid,valid)], nan=1.)**2
    means = squared.mean(0)
    gram = -.5*(squared-means-means[:,None]+means.mean())
    vals, vecs = np.linalg.eigh(gram)
    vals = np.maximum(vals,0)
    coords = vecs[:,-2:]*np.sqrt(vals[-2:])
    common = [i for i,k in enumerate(labels) if k in previous]
    if len(common)>=2:
        a = coords[common]
        b = np.array([previous[labels[i]] for i in common])
        u, _, vt = np.linalg.svd((a-a.mean(0)).T @ (b-b.mean(0)))
        coords = (coords-a.mean(0)) @ (u@vt)+b.mean(0)
    return dict(zip(labels,coords.round(7).tolist())), float(vals[-2:].sum()/vals.sum()) if vals.sum() else 0


def compare(frame, previous):
    ids = list(frame.index)
    a = frame.to_numpy(dtype=float)
    mask = np.isfinite(a).astype(float)
    shared = mask @ mask.T
    x = np.nan_to_num(a)
    squares = (x*x) @ mask.T
    total = squares+squares.T-2*(x@x.T)
    distance = np.sqrt(np.maximum(0,total)/np.where(shared,shared,np.nan))
    distance[distance<1e-7] = 0
    aligned, fit = layout(distance,ids,previous)
    if aligned:
        previous.clear()
        previous.update(aligned)
    return dict(ids=ids,coordinates=[aligned.get(k) for k in ids],fit=fit,
                observations=[row[:i+1].astype(int).tolist() for i,row in enumerate(shared)],
                distances=[row[:i+1].tolist() for i,row in enumerate(
                    np.where(np.isfinite(distance), distance.round(6).astype(object), None))])


def main():
    tags = classification()
    years, regions, countries, names = geography()
    years = [y for y in years if y>=1999]
    index = pd.MultiIndex.from_product([years,regions+countries],names=['Year','NUTS_ID'])
    sources, columns, scales = {}, {}, {}
    for key in catalog().measure_id:
        frame = pd.read_csv(measure(key),low_memory=False)
        candidates = fields(frame)
        if not candidates:
            print('No numeric field:',key)
            continue
        field = candidates[0]
        series = observations(key,[field])[field]
        series = series[series.index.get_level_values(0)>=1999]
        columns[key] = field
        scales[key] = (series.min(),series.max()) if series.notna().any() else (0.,0.)
        sources[key] = series.reindex(index)
    raw = pd.DataFrame(sources)
    lo, hi = pd.DataFrame(scales).values
    scaled = (raw-lo)/np.where(hi>lo,hi-lo,1)
    scaled.loc[:,hi==lo] = raw.loc[:,hi==lo]*0+.5
    regional_index = pd.MultiIndex.from_product([years,regions],names=index.names)
    values, flags = {}, {}
    for key in columns:
        values[key],flags[key] = fallback(scaled[key],regional_index)
    regional = pd.DataFrame(values)
    substituted = pd.DataFrame(flags)
    groups = {'all':list(columns),'spes':list(tags.index[tags['SPES-Dimension']!=''])}
    previous = {}
    out = dict(metadata=dict(columns=columns,names={k:names.get(k,k) for k in countries+regions},
               storage='Lower triangles including diagonal. Null means no overlap. Coordinates follow ids.',
               groups=groups),years={})
    for year in years:
        national = raw.loc[year].loc[countries]
        record = dict(countryValues={k:s.dropna().to_dict() for k,s in national.items()},
                      nationalFallback={k:list(s.index[s]) for k,s in substituted.loc[year].items() if s.any()})
        for group,keys in groups.items():
            reg = regional.loc[year,keys]
            for label,frame in [('regions',reg),('countries',scaled.loc[year,keys].loc[countries]),('measures',reg.T)]:
                key = label+'_'+group
                record[key] = compare(frame,previous.setdefault(key,{}))
        out['years'][year] = record
    (DATA/'analysis').mkdir(exist_ok=True)
    file = DATA/'analysis/distances_and_mds.json'
    file.write_text(json.dumps(out,allow_nan=False,separators=(',',':')))
    print(len(columns),'measures',len(years),'years',file.stat().st_size,'bytes')


if __name__ == '__main__':
    main()
