"""Generate presentation metadata from the manual hierarchy and its icon URLs.
Keep the four existing domain hues. Offset children within each family, reserve
gray for unclassified measures and use a theme-specific beige for total SDHD.
"""
from aux.utils import DATA, classification, slug, pd

HUES = {'Productivity':207, 'Equity':278, 'Sustainability':151, 'Empowerment':34}


def main():
    tags = classification()
    rows = []

    def add(kind, name, hue, icon='', parent=''):
        key = name if kind == 'measure' else f'spes_{kind}_{slug(name)}'
        # D3's RGB interpolator requires comma-separated HSL, unlike browser CSS.
        color = '#bfc3c7' if hue is None else f'hsl({hue}, 72%, 62%)'
        rows.append(dict(id=key, type=kind, name=name, hue=hue, color=color, icon=icon, parent=parent))

    for domain, hue in HUES.items():
        subset = tags[tags['SPES-Domain']==domain]
        add('domain',domain,hue, next(filter(bool, subset['SPES-Domain-Icon']), ''))
        dims = subset.groupby('SPES-Dimension',sort=False)
        for i,(dim,group) in enumerate(dims):
            base = hue + ([-9,9] if len(dims)==2 else [-13,4,17])[i]
            add('dimension',dim,base,next(filter(bool,group['SPES-Dimension-Icon']),''),domain)
            for j,name in enumerate(group.index):
                add('measure',name,base+[-4,1,5][j],parent=dim)
    for name in tags.index[tags['SPES-Dimension']=='']:
        add('measure',name,None)
    add('total','SDHD',43,'static/graphics/spes-icons.svg#sdhd')
    (DATA/'aux').mkdir(exist_ok=True)
    pd.DataFrame(rows).to_csv(DATA/'aux/colors.csv',index=False,float_format='%g')


if __name__ == '__main__':
    main()
