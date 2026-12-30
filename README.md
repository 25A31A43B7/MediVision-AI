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
