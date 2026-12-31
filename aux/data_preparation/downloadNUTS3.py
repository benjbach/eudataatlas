import os
import time
import requests
import pandas as pd

from tqdm import tqdm
from pyjstat import pyjstat
import xml.etree.ElementTree as ET

# --------------------------------------------------
# CONFIGURATION
# --------------------------------------------------

BASE_URL = (
    "https://ec.europa.eu/eurostat/api/"
    "dissemination"
)

DATAFLOW_URL = (
    BASE_URL +
    "/sdmx/2.1/dataflow/ESTAT/all/1.0?detail=allstubs"
)

DATA_URL = BASE_URL + "/statistics/1.0/data/"

OUTPUT_DIR = os.environ.get("OUTPUT_DIR", "EUROSTAT_NUTS3")

os.makedirs(OUTPUT_DIR, exist_ok=True)

session = requests.Session()
session.headers.update({
    "User-Agent": "Eurostat-NUTS3-Downloader/1.0"
})

# --------------------------------------------------
# 1. DISCOVER ALL EUROSTAT DATASETS
# --------------------------------------------------

def get_datasets():

    print("Retrieving Eurostat dataset inventory...")

    response = session.get(DATAFLOW_URL, timeout=120)
    response.raise_for_status()

    root = ET.fromstring(response.content)

    datasets = []

    for element in root.iter():

        if element.tag.endswith("Dataflow"):

            code = element.attrib.get("id")

            if code:
                datasets.append(code)

    datasets = sorted(set(datasets))

    print(f"Found {len(datasets)} datasets.")

    return datasets


# --------------------------------------------------
# 2. DOWNLOAD A DATASET AT NUTS 3 LEVEL
# --------------------------------------------------

def download_dataset(code):

    url = DATA_URL + code

    params = {
        "geoLevel": "nuts3",
        "lang": "EN"
    }

    try:

        response = session.get(
            url,
            params=params,
            timeout=180
        )

        # Skip datasets without compatible NUTS 3 data
        if response.status_code != 200:
            return False

        data = response.json()

        # Eurostat returns HTTP 200 for many datasets that have no matching
        # NUTS 3 observations, with the reason in an `error` JSON member.
        if not isinstance(data, dict) or "error" in data or "value" not in data:
            return False

        # Convert JSON-stat into a pandas dataframe
        dataset = pyjstat.Dataset.read(response.text)

        df = dataset.write("dataframe")

        if df.empty:
            return False

        # Save as CSV
        filename = os.path.join(
            OUTPUT_DIR,
            f"{code}.csv"
        )

        df.to_csv(
            filename,
            index=False,
            encoding="utf-8-sig"
        )

        return True

    except Exception as e:

        print(f"Error downloading {code}: {e}")

        return False


# --------------------------------------------------
# 3. MAIN DOWNLOAD PROCESS
# --------------------------------------------------

def main():

    datasets = get_datasets()

    successful = []
    failed = []

    print("\nStarting NUTS 3 downloads...\n")

    for code in tqdm(datasets):

        result = download_dataset(code)

        if result:
            successful.append(code)
        else:
            failed.append(code)

        # Avoid excessive API requests
        time.sleep(0.15)

    # --------------------------------------------------
    # 4. SAVE DOWNLOAD INVENTORY
    # --------------------------------------------------

    inventory = pd.DataFrame({
        "dataset_code": successful,
        "downloaded": True
    })

    inventory.to_csv(
        os.path.join(OUTPUT_DIR, "inventory.csv"),
        index=False
    )

    pd.DataFrame({
        "dataset_code": failed
    }).to_csv(
        os.path.join(OUTPUT_DIR, "failed.csv"),
        index=False
    )

    print("\nDOWNLOAD COMPLETED")
    print("-------------------------")
    print(f"Total datasets: {len(datasets)}")
    print(f"Successful: {len(successful)}")
    print(f"Failed/skipped: {len(failed)}")
    print(f"Output directory: {OUTPUT_DIR}")


if __name__ == "__main__":
    main()
