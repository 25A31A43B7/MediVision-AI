# MediVision AI — Smarter Medicine. Better Understanding.

## Architecture Overview

MediVision AI runs as a full-stack **React + TypeScript + Vite + Tailwind CSS + Framer Motion + Three.js** frontend paired with a persistent backend:

1. **Active Preview / Production Server (`/server.ts` + `/server/*`)**:
   - Powered by Express + Node's built-in `node:sqlite` (`data/medivision.sqlite`) so the entire application runs cleanly on **port 3000** with zero external database setup.
   - Implements live public API calls to **OpenFDA Drug Label API** and **NLM RxNorm API**.
   - Implements server-side **Gemini Interactions API** (`@google/genai`, model `gemini-helium`) for the RAG Medical AI Assistant (with URL-allowlisted citations) and multimodal AI Medicine Packaging OCR Scanner.
   - Implements the **Source Verification Engine**, **Duplicate Medicine Detection System**, **Automatic Discovery Scheduler**, **Admin Verification Dashboard**, and **Audit Log**.

2. **Companion Python FastAPI Service (`/backend`)**:
   - Provided for standalone PostgreSQL (or SQLite fallback) deployments using FastAPI, SQLAlchemy, Pydantic, Alembic, and APScheduler.
   - Run locally:
     ```bash
     cd backend
     python -m venv .venv && source .venv/bin/activate
     pip install -r requirements.txt
     uvicorn app.main:app --reload --port 8000
     ```

## Strict Real-Data Policy

MediVision AI prohibits fake medicine prices, fake discounts, fake stock availability, fake pharmacy product URLs, and fabricated clinical claims:

- **Live Public APIs (Active, no key required)**: OpenFDA Drug Label API, NLM RxNorm API, DailyMed SPL links.
- **Official Indian Portals (Reference Linked)**: CDSCO, NPPA Pharma Sahi Daam, IPC / PvPI ADR Reporting, PMBI Jan Aushadhi Portfolio.
- **Credential-Required APIs (Configure in server environment variables)**:
  - `ABDM_CLIENT_ID`, `ABDM_CLIENT_SECRET`, `ABDM_DRUG_REGISTRY_BASE_URL`
  - `TATA1MG_API_KEY`, `APOLLO_PHARMACY_API_KEY`, `PHARMEASY_API_KEY`, `NETMEDS_API_KEY`
  - `GEMINI_API_KEY` (automatically injected in AI Studio Secrets)
  - `ADMIN_PASSCODE` (optional; if empty, claim the first admin password directly in the Admin page)

## Local Running Commands (Active Full-Stack App)

```bash
npm install
npm run dev      # Starts Express + Vite + SQLite server on http://localhost:3000
npm run build    # Builds client bundle and compiles server.js
npm start        # Runs production server
```

## Indian medicine identity catalog (CDCI)
The optional catalog is separate from the application's main database and does not replace
clinical references, user records, price information, or the existing international lookup.

1. Obtain the authorized **Common Drug Codes for India (Flat Files Package)** at
   https://www.nrces.in/services/national-releases and read its included license.
2. In a private, authorized India-based environment, run:
   `python scripts/import-cdci.py /path/to/CommonDrugCodesForIndia_FlatFilePackage.zip --release 2026-12-15`
   (Use the actual release date if updating later.) The importer builds a separate
   `data/cdci.sqlite` atomically; it never changes `data/medivision.sqlite`.
3. Point `CDCI_DB_PATH` to that database if not using the default path.
4. Set `CDCI_INDIA_ACCESS_CONFIRMED=true` **only** for an authorized deployment with
   India-limited access and any applicable SNOMED CT license conditions satisfied.
   The package's license limits its redistribution and derived implementation
   products/services to India. Do not commit or publish the source ZIP or the generated
   database in a worldwide public GitHub repository. Provision the catalog privately
   to the authorized server; contact the rights holder for broader distribution.
5. Start the app and search. Full and partial name matches are listed separately from
   the reviewed clinical catalog, with source IDs and the dataset date. An absent
   record never proves a medicine does not exist. This catalog does not verify clinical
   use, dosage, Indian approval, side effects, current MRP or stock.

CDCI is produced by NRCeS at C-DAC, Pune (source: https://www.nrces.in/services/national-releases).
Original package is CC BY 4.0 with additional India-specific and SNOMED CT terms
in its License.txt. Attribution is required. This app's generated search index maps
and normalizes identity fields; it does not alter medicinal names or create clinical claims.
