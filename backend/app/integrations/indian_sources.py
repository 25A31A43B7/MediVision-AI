from datetime import datetime, timezone

SOURCES = {
    "cdsco": {"name": "CDSCO", "url": "https://cdsco.gov.in/", "mode": "official_portal_only"},
    "nppa": {
        "name": "NPPA Pharma Sahi Daam",
        "url": "https://nppaipdms.gov.in/NPPA/PharmaSahiDaam/searchMedicine",
        "mode": "official_portal_only",
    },
    "pvpi": {"name": "IPC / PvPI ADR Portal", "url": "https://www.ipc.gov.in/PvPI/adr.html", "mode": "official_portal_only"},
    "janaushadhi": {
        "name": "PMBI Jan Aushadhi Portfolio",
        "url": "https://janaushadhi.gov.in/product-portfolio/product-view-list",
        "mode": "official_portal_only",
    },
    "tata1mg": {"name": "Tata 1mg", "url": "https://www.1mg.com/", "mode": "credentials_required", "env": "TATA1MG_API_KEY"},
    "apollo": {"name": "Apollo Pharmacy", "url": "https://www.apollopharmacy.in/", "mode": "credentials_required", "env": "APOLLO_PHARMACY_API_KEY"},
    "pharmeasy": {"name": "PharmEasy", "url": "https://pharmeasy.in/", "mode": "credentials_required", "env": "PHARMEASY_API_KEY"},
    "netmeds": {"name": "Netmeds", "url": "https://www.netmeds.com/", "mode": "credentials_required", "env": "NETMEDS_API_KEY"},
}

MANUFACTURERS = [
    {"name": "Sun Pharmaceutical Industries", "url": "https://sunpharma.com/"},
    {"name": "Cipla", "url": "https://www.cipla.com/"},
    {"name": "Dr. Reddy's Laboratories", "url": "https://www.drreddys.com/"},
    {"name": "Lupin", "url": "https://www.lupin.com/"},
    {"name": "Zydus Lifesciences", "url": "https://www.zyduslife.com/"},
    {"name": "Torrent Pharmaceuticals", "url": "https://www.torrentpharma.com/"},
]


def list_official_references() -> dict:
    return {
        "indian_sources": SOURCES,
        "manufacturers": MANUFACTURERS,
        "checked_at": datetime.now(timezone.utc).isoformat(),
        "policy": "No unauthorized scraping, no invented prices, and no fabricated product URLs.",
    }
