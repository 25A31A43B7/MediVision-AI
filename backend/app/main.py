from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
import httpx

from app.config.settings import settings
from app.integrations.abdm import check_abdm_status
from app.integrations.indian_sources import list_official_references

app = FastAPI(
    title="MediVision AI Companion FastAPI Service",
    description="Official Indian medical registry adapters, PostgreSQL/SQLite SQLAlchemy integration layer, and live public OpenFDA/RxNorm proxy.",
    version="1.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip() for o in settings.allowed_origins.split(",") if o.strip()],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/health")
def health():
    return {"status": "ok", "service": "medivision-fastapi"}


@app.get("/integrations/status")
async def integration_status():
    return {
        "abdm": await check_abdm_status(),
        "official_references": list_official_references(),
    }


@app.get("/live/openfda")
async def openfda_search(q: str, limit: int = 5):
    safe_limit = max(1, min(limit, 10))
    url = f'https://api.fda.gov/drug/label.json?search=openfda.generic_name:"{q}"&limit={safe_limit}'
    async with httpx.AsyncClient(timeout=10.0) as client:
        resp = await client.get(url)
        resp.raise_for_status()
        return resp.json()
