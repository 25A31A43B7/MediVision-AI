#!/usr/bin/env python3
"""Build a separate, read-only CDCI search index from an authorized flat-file ZIP.

Usage: python scripts/import-cdci.py path/to/CommonDrugCodesForIndia_FlatFilePackage.zip
Never changes data/medivision.sqlite or publishes any data.
"""
import argparse
import csv
import io
import os
import pathlib
import re
import sqlite3
import tempfile
import zipfile

SOURCE = "https://www.nrces.in/services/national-releases"
REQUIRED = {
    "BrandMaster.txt": {"Identifier", "Brand Name", "Product Identifier", "Supplier Identifier", "Generic Identifier", "last_updated_on"},
    "ProductMaster.txt": {"Identifier", "Product Name"},
    "SupplierMaster.txt": {"Identifier", "Supplier Name", "Country"},
    "GenericMaster.txt": {"Identifier", "Generic Name", "Substance Identifier", "Route of Administration", "Dose Form", "last_updated_on"},
    "SubstanceMaster.txt": {"Identifier", "Substance Name"},
    "DrugFormMaster.txt": {"Identifier", "Dose Form"},
    "RouteOfAdministrationMaster.txt": {"Identifier", "RouteOfAdministration"},
}

def normalize(s):
    return " ".join(s.lower().split())

def read_table(z, name):
    files = [f for f in z.infolist() if pathlib.PurePosixPath(f.filename).name == name]
    if len(files) != 1 or files[0].file_size > 100_000_000:
        raise ValueError(f"Missing, duplicate or oversized {name}")
    with z.open(files[0]) as raw, io.TextIOWrapper(raw, encoding="utf-8-sig", newline="") as text:
        reader = csv.reader(text, delimiter="\t", quoting=csv.QUOTE_NONE)
        headers = next(reader, [])
        while headers and not headers[-1]:
            headers.pop()
        if not REQUIRED[name].issubset(headers):
            raise ValueError(f"Unrecognized columns in {name}")
        out = {}
        for fields in reader:
            # The official release has optional trailing empty TSV columns.
            if any(fields[len(headers):]):
                raise ValueError(f"Unexpected nonempty columns in {name}")
            r = dict(zip(headers, fields + [""] * max(0,len(headers)-len(fields))))
            key = r["Identifier"].strip()
            if not key or not re.fullmatch(r"\d+", key) or key in out:
                raise ValueError(f"Invalid or duplicate identifier in {name}: {key}")
            out[key] = {k: str(v or "").strip() for k, v in r.items()}
        if not out:
            raise ValueError(f"Empty {name}")
        return out

def linked_names(refs, records, label):
    return "; ".join(dict.fromkeys(records[k][label] for k in re.split(r"\s*\+\s*", refs) if k in records and records[k][label]))

def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("zip", type=pathlib.Path)
    p.add_argument("--output", type=pathlib.Path, default=pathlib.Path("data/cdci.sqlite"))
    p.add_argument("--release", required=True, help="Release date printed by NRCeS, YYYY-MM-DD")
    args = p.parse_args()
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", args.release):
        p.error("Release must be YYYY-MM-DD")
    output = args.output.resolve()
    if output.name == "medivision.sqlite":
        p.error("Refusing to overwrite the application's user database")
    output.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(args.zip) as z:
        tables = {name: read_table(z, name) for name in REQUIRED}
        licenses = [f for f in z.namelist() if pathlib.PurePosixPath(f).name == "License.txt"]
        if len(licenses) != 1:
            raise ValueError("Missing package license")
    brands = tables["BrandMaster.txt"]
    products = tables["ProductMaster.txt"]
    suppliers = tables["SupplierMaster.txt"]
    generics = tables["GenericMaster.txt"]
    substances = tables["SubstanceMaster.txt"]
    forms = tables["DrugFormMaster.txt"]
    routes = tables["RouteOfAdministrationMaster.txt"]
    rows = []
    for bid, b in brands.items():
        g = generics.get(b["Generic Identifier"], {})
        supplier = suppliers.get(b["Supplier Identifier"], {})
        product = products.get(b["Product Identifier"], {}).get("Product Name", "")
        brand = b["Brand Name"]
        generic = g.get("Generic Name", "")
        if not brand:
            continue
        rows.append((bid, "brand", brand, product, generic, linked_names(g.get("Substance Identifier",""),substances,"Substance Name"),
            supplier.get("Supplier Name",""), supplier.get("Country",""),
            linked_names(g.get("Dose Form",""),forms,"Dose Form"),linked_names(g.get("Route of Administration",""),routes,"RouteOfAdministration"),
            b.get("License Number",""), b.get("License Status",""), b["last_updated_on"],
            normalize(brand), normalize(product), normalize(generic)))
    for gid,g in generics.items():
        generic = g["Generic Name"]
        if not generic:
            continue
        rows.append((gid,"generic", "", "", generic, linked_names(g["Substance Identifier"], substances,"Substance Name"), "", "",
            linked_names(g["Dose Form"], forms,"Dose Form"),linked_names(g["Route of Administration"],routes,"RouteOfAdministration"),
            "", "", g["last_updated_on"], "", "", normalize(generic)))
    tmp_fd,tmp = tempfile.mkstemp(prefix=".cdci-",suffix=".sqlite",dir=output.parent)
    os.close(tmp_fd)
    try:
        con = sqlite3.connect(tmp)
        with con:
            con.executescript("""
            CREATE TABLE metadata (key TEXT PRIMARY KEY, value TEXT NOT NULL);
            CREATE TABLE catalog (id TEXT NOT NULL, kind TEXT NOT NULL, brand TEXT NOT NULL,
              product TEXT NOT NULL, generic TEXT NOT NULL, substances TEXT NOT NULL, supplier TEXT NOT NULL,
              country TEXT NOT NULL, dose_form TEXT NOT NULL, route TEXT NOT NULL, license_number TEXT NOT NULL,
              license_status TEXT NOT NULL, updated_on TEXT NOT NULL, brand_norm TEXT NOT NULL,
              product_norm TEXT NOT NULL, generic_norm TEXT NOT NULL, PRIMARY KEY(kind,id));
            """)
            con.executemany("INSERT INTO catalog VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",rows)
            con.executemany("INSERT INTO metadata VALUES (?,?)", [("release",args.release),("source",SOURCE),("brand_count",str(len(brands))),("generic_count",str(len(generics)))])
            con.executescript("""
            CREATE INDEX catalog_brand_idx ON catalog (brand_norm COLLATE NOCASE);
            CREATE INDEX catalog_product_idx ON catalog (product_norm COLLATE NOCASE);
            CREATE INDEX catalog_generic_idx ON catalog (generic_norm COLLATE NOCASE);
            """)
        result = con.execute("PRAGMA integrity_check").fetchone()[0]
        if result != "ok":
            raise ValueError(result)
        con.close()
        os.replace(tmp, output)
        print(f"Imported {len(brands):,} brand source records and {len(generics):,} generic source records into {output.name} ({len(rows):,} searchable rows).")
    finally:
        if os.path.exists(tmp):
            os.unlink(tmp)

if __name__ == "__main__":
    main()
