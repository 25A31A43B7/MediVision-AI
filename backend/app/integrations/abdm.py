from datetime import datetime, timezone
from app.config.settings import settings

OFFICIAL_URL = "https://drugregistry.abdm.gov.in/"
SANDBOX_BASE = "https://drugregistrysbx.abdm.gov.in/dr/v3"


async def check_abdm_status() -> dict:
    configured = bool(settings.abdm_client_id and settings.abdm_client_secret)
    return {
        "source": "ABDM Drug Registry",
        "official_url": OFFICIAL_URL,
        "sandbox_url": settings.abdm_drug_registry_base_url or SANDBOX_BASE,
        "status": "credentials_detected" if configured else "credentials_required",
        "required_env": ["ABDM_CLIENT_ID", "ABDM_CLIENT_SECRET"],
        "retrieved_at": datetime.now(timezone.utc).isoformat(),
        "note": "No simulated ABDM records are returned. Supply official onboarding credentials to query the sandbox or production registry.",
    }
