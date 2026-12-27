from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    database_url: str = "sqlite:///./medivision.db"
    jwt_secret: str = ""
    gemini_api_key: str = ""
    abdm_client_id: str = ""
    abdm_client_secret: str = ""
    abdm_drug_registry_base_url: str = "https://drugregistrysbx.abdm.gov.in/dr/v3"
    tata1mg_api_key: str = ""
    apollo_pharmacy_api_key: str = ""
    pharmeasy_api_key: str = ""
    netmeds_api_key: str = ""
    allowed_origins: str = "http://localhost:3000"

    class Config:
        env_file = ".env"
        extra = "ignore"


settings = Settings()
