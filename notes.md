
# Questions
- which NUTS level to use? Are all of them of importance? 
  - 2, or all in the files (including NUTS-3)
- which data files to start with?
- descriptions 
    - what measures mean
    - where data came from 
    - why this is interesting...
   
    - what descriptions are of importance?\
- what's a good project title
  - EU (Regional) Indicators Atlas 
- Grouping measures? 
  - there are 173 files / measures
  - grouped by something
  - which measures do strongly belong together and should be shown in the same page? 
  - how to deal with multi-dimensional measures, e.g., Male/Female
    - [ ] show these in the same map and allow for switch? 
    - very high-dimensional
      - data_circular
      - EcologicalFootprint
- Many files do not contain regional data but rather country level data. 
- what about UK? Sometimes there is UK data (and also US data)
- formatting measures and displaying units
- comparative projects
  - better life index
click
- Questions for landing page
  - How are we doing? 
  - What  

# Data 

## NUTS Data
- NUTS 1: 92 regions (3 digits)
  - including Laender, French regions.
- NUTS 2: 242 (4 digits)
  - including more, e.g., Departements, Austrian Laender, German Kreis?
- NUTS 3: 1166 (5 digits or more..)

## NUTS geo polygons
- NUTS SVG and other geo files here: https://gisco-services.ec.europa.eu/distribution/v2/nuts/nuts-2024-files.html
- interpretation of these files
  - BN, RG and LB
    - BN: Boundaries.  Lines separating administrative regions
    - RG: Regions. Filled regional polygons
    - LB: Labels. Geographic labels and names
 - 01M, 03M, 10M, 20M, 60M 
  - Geographical detail
  - 01M highest detail
  - 60M lowest detail
- 3035, 3857, 4326 – Coordinate reference systems
    - 3035, Designed for European maps; preserves area
    - 3857, Web Mercator, Common web mapping projection
    - 4326, WGS84, Standard longitude/latitude coordinates
  - LEVL_0, LEVL_1, LEVL_2, LEVL_3 – Administrative level
    - LEVL_0: Countries, Italy
    - LEVL_1: Large regions, Italian macro-regions
    - LEVL_2: Basic regions, Piemonte, Lombardia
    - LEVL_3: Small regions, Italian provinces
  - file to use for Nuts2 regions (measures page) 
      -  NUTS_RG_03M_2024_3035_LEVL_2.svg.zip
  - file for countried
    - NUTS_RG_03M_2024_3035_LEVL_0.svg.zip