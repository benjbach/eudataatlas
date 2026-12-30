"""SPES regional SDHD calculation template.
Method: Biggeri et al. (2025), Table 2 and section 3.2.
https://doi.org/10.1080/21681376.2025.2456489

Run python3 aux/spes_sdhd.py to refresh the atlas scores in nuts2regions.csv.
"""

import math

# Each indicator: (key, polarity, logarithmic transformation).
# +1 = higher is better; -1 = lower is better.
# Keys below are editable identifiers, not official dataset codes.
FRAMEWORK = {
    "productivity": {
        "economic_opportunity": [
            ("gva_per_capita", +1, True),
            ("unemployment_rate", -1, False),
            ("income_inequality_s80_s20", -1, False),
        ],
        "innovation": [
            ("rd_expenditure_ppp_per_capita_2005", +1, True),
            ("rd_personnel_pct_employment", +1, False),
            ("technology_knowledge_employment_pct", +1, False),
        ],
    },
    "equity": {
        "social_wellbeing": [
            ("at_risk_of_poverty_rate", -1, False),
            ("severe_material_deprivation_rate", -1, False),
            ("life_expectancy", +1, False),
        ],
        "social_inclusion": [
            ("neet_rate_15_29", -1, False),
            ("gender_employment_gap_pp", -1, False),
            ("early_school_leaving_rate", -1, False),
        ],
        "human_capital": [
            ("tertiary_education_attainment_pct", +1, False),
            ("households_with_computer_pct", +1, False),
            ("doctors_per_100k", +1, False),
        ],
    },
    "environmental_sustainability": {
        "environmental_impact": [
            ("pm25_grid_emissions_per_1000", -1, True),
            ("methane_grid_emissions_per_1000", -1, True),
            ("high_impact_land_use_pct", -1, False),
        ],
        "green_economy": [
            ("circular_tech_turnover_million_eur_per_1000", +1, True),
            ("waste_recovery_capacity_tonnes_per_1000", +1, True),
            ("natura_2000_land_pct", +1, True),
        ],
    },
    "empowerment": {
        "quality_of_government": [
            ("qog_quality_pillar", +1, False),
            ("qog_impartiality_pillar", +1, False),
            ("electoral_turnout_pct", +1, False),
        ],
        "crime_and_security": [
            ("homicide_rate_per_100k", -1, True),
            ("qog_corruption_pillar", +1, False),
            ("internet_use_public_consultation_pct", +1, False),
        ],
    },
}

# Populate later with actual observations. Each item must have the form:
# {"region": region_code, "year": year,
#  "measures": {indicator_key: raw_numeric_value, ...}}
REGIONS = []

# Optional fixed RAW reference bounds: {indicator_key: (minimum, maximum)}.
# Leave empty to derive bounds across all supplied region-year observations.
REFERENCE_BOUNDS = {}

# Optional offsets before taking natural logs, for zero-valued indicators.
# The paper does not specify how its zero values were handled.
# Set a documented offset explicitly if needed; default is strictly ln(x).
LOG_OFFSETS = {}


def mean(values):
    return sum(values) / len(values)


def msi(values):
    """SPES MSI with g = 1 / arithmetic mean."""
    x = list(values)
    if not x or any(not math.isfinite(v) or not 0 <= v <= 1 for v in x):
        raise ValueError("MSI requires nonempty scores in [0, 1].")
    mu = mean(x)
    if mu == 0:
        return 0.0
    return 1 - mean([(1 - v) ** (1 / mu) for v in x]) ** mu


def transform(value, key, use_log, offsets):
    value = float(value)
    if not math.isfinite(value):
        raise ValueError(f"{key}: missing or non-finite value.")
    if use_log:
        value += offsets.get(key, 0)
        if value <= 0:
            raise ValueError(f"{key}: logarithm requires positive values; "
                             "review the data or explicitly configure an offset.")
        value = math.log(value)
    return value


def calculate_sdhd(regions, framework=FRAMEWORK, reference_bounds=None,
                   log_offsets=None):
    """Return one result per region-year, plus the raw reference bounds.

    Each result includes normalized indicators, dimension scores,
    domain scores and the final SDHD score (all on a 0–1 scale).
    No imputation or automatic clipping is performed.
    """
    if not regions:
        return [], {}

    reference_bounds = reference_bounds or {}
    log_offsets = log_offsets or {}

    # Flatten indicator definitions; disallow accidental duplicate keys.
    indicators = {}
    for dimensions in framework.values():
        for measures in dimensions.values():
            for key, polarity, use_log in measures:
                if key in indicators:
                    raise ValueError(f"Duplicate indicator: {key}")
                if polarity not in (-1, 1):
                    raise ValueError(f"Invalid polarity: {key}")
                indicators[key] = (polarity, use_log)

    # Determine normalization bounds from raw data or supplied benchmarks.
    bounds = {}
    raw_bounds = {}
    for key, (_, use_log) in indicators.items():
        raw = [float(row["measures"][key]) for row in regions]
        for value in raw:
            transform(value, key, use_log, log_offsets)

        lo, hi = reference_bounds.get(key, (min(raw), max(raw)))
        raw_bounds[key] = (lo, hi)
        lo = transform(lo, key, use_log, log_offsets)
        hi = transform(hi, key, use_log, log_offsets)

        if hi <= lo:
            raise ValueError(f"{key}: reference bounds must have min < max.")
        bounds[key] = (lo, hi)

    results = []
    for row in regions:
        normalized = {}
        for key, (polarity, use_log) in indicators.items():
            value = transform(row["measures"][key], key, use_log, log_offsets)
            lo, hi = bounds[key]
            if not lo <= value <= hi:
                raise ValueError(f"{row['region']}: {key} outside reference bounds.")
            score = (value - lo) / (hi - lo)
            normalized[key] = score if polarity == 1 else 1 - score

        dimensions = {}
        domains = {}
        for domain, dimension_definitions in framework.items():
            dimensions[domain] = {
                name: mean([normalized[key] for key, _, _ in measures])
                for name, measures in dimension_definitions.items()
            }
            domains[domain] = msi(dimensions[domain].values())

        results.append({
            "region": row["region"],
            "year": row.get("year"),
            "normalized_indicators": normalized,
            "dimensions": dimensions,
            "domains": domains,
            "SDHD": msi(domains.values()),
        })

    return results, raw_bounds


def main():
    """Update the region directory from the latest tagged atlas observations."""
    if __package__:
        from .spes_calculation import calculate_SPES_indices as atlas
    else:
        from spes_calculation import calculate_SPES_indices as atlas

    regions, observations, tags, _ = atlas.load_inputs()
    results = atlas.scores(observations, tags, calculate_sdhd)
    atlas.write_region_directory(regions, observations, tags, results)


if __name__ == "__main__":
    main()
