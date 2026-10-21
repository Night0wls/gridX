from typing import List

try:
    from pydantic_settings import BaseSettings
except ImportError:
    try:
        from pydantic import BaseSettings
    except ImportError:
        from pydantic import BaseModel as BaseSettings

try:
    from pydantic import ConfigDict
    has_config_dict = True
except ImportError:
    has_config_dict = False


class Settings(BaseSettings):
    PROJECT_NAME: str = "GridX Smart Electrical Distribution Management Platform"
    API_V1_STR: str = "/api/v1"
    SECRET_KEY: str = "gridx-nightowls-secret-key-change-in-production-2026"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60 * 24  # 24 hours
    
    # PostgreSQL / PostGIS Database URL
    DATABASE_URL: str = "postgresql://gridx_user:gridx_password@localhost:5432/gridx_db"

    # CORS origins
    BACKEND_CORS_ORIGINS: List[str] = ["*"]

    if has_config_dict:
        model_config = ConfigDict(case_sensitive=True, env_file=".env", extra="ignore")
    else:
        class Config:
            case_sensitive = True
            env_file = ".env"


settings = Settings()
