"""Export local Stata measures, labels and a classification-free catalog.
Preserve source values and IDs. Directions in the manual CSV are editorial
estimates, seeded from SPES where possible. Apply each direction to all numeric
subcolumns except space-separated opposite_columns in that row. Neutral means largest first without a welfare judgment.
No country substitution in observations or their annual ranks.
"""
import re
from aux.utils import DATA, classification, fields, measure, ranks
from pathlib import Path

import pandas as pd


def write_metadata(stata_file: Path, metadata_file: Path) -> None:
    with pd.io.stata.StataReader(stata_file) as reader:
        dataset_label = reader.data_label
        variable_labels = reader.variable_labels()

    lines = [f"Source: {stata_file.name}"]
    if dataset_label:
        lines.extend(["", f"Dataset description: {dataset_label}"])
    lines.extend(["", "Header descriptions:"])
    for column, description in variable_labels.items():
        description = description.strip()
        if description:
            lines.append(f"- {column}: {description}")
        else:
            lines.append(f"- {column}: No description recorded in the Stata file.")

    metadata_file.write_text("\n".join(lines) + "\n", encoding="utf-8")


def main():
    tags = classification()
    entries = []
    for path in sorted((DATA / 'raw/measures').glob('*.dta'), key=lambda p:p.stem.lower()):
        name = path.stem
        dest = measure(name)
        dest.parent.mkdir(exist_ok=True)
        frame = pd.read_stata(path, convert_categoricals=False)
        cols = fields(frame)
        direction = tags.direction.get(name, 'neutral')
        opposite = tags.opposite_columns.get(name,'').split()
        if direction not in ('lower','higher','neutral') or set(opposite)-set(cols):
            raise ValueError(f'Check classification directions for {name}')
        ranked = ranks(frame[cols], frame.NUTS_ID, frame.Year, direction)
        if opposite:
            ranked[opposite] = ranks(frame[opposite],frame.NUTS_ID,frame.Year,
                                     'higher' if direction == 'lower' else 'lower')
        pd.concat([frame, ranked.add_suffix('_rank')], axis=1).to_csv(dest, index=False)
        txt = dest.with_suffix('.txt')
        write_metadata(path, txt)
        labels = dict(re.findall(r'^- (.*?): (.*)$', txt.read_text(), re.M))
        desc = labels.get(cols[0], '') if cols else ''
        entries.append(dict(measure_id=name, name=re.sub(r'(?<=[a-z])(?=[A-Z])',' ',name.replace('_',' ')),
                            description='' if desc.startswith('No description recorded') else desc,
                            csv=str(dest.relative_to(DATA.parent)), txt=str(txt.relative_to(DATA.parent))))
    assert entries and len({r['csv'] for r in entries}) == len(entries)
    (DATA / 'meta').mkdir(exist_ok=True)
    pd.DataFrame(entries).to_csv(DATA / 'meta/measure_catalog.csv', index=False)
    print(len(entries), 'measures')


if __name__ == '__main__':
    main()
