"""Application settings, read from environment variables and backend/.env."""

from typing import List, Optional

from pydantic_settings import BaseSettings, SettingsConfigDict

# Placeholder values from the .env.example files and older defaults: never valid secrets.
_PLACEHOLDER_SECRET_KEYS = {
    "replace-with-a-generated-secret",
    "change-this-secret-key-in-production",
    "gridx-nightowls-secret-key-change-in-production-2026",
}
_MIN_SECRET_KEY_LENGTH = 32


class Settings(BaseSettings):
    model_config = SettingsConfigDict(case_sensitive=True, env_file=".env", extra="ignore")

    PROJECT_NAME: str = "GridX Smart Electrical Distribution Management Platform"
    API_V1_STR: str = "/api/v1"
    VERSION: str = "1.0.0"

    # true: mount the in-memory fixtures in app/mock/ (no database needed).
    # false: mount the real routers in app/api/v1/.
    MOCK_MODE: bool = False

    # Required when MOCK_MODE is false (checked in check_ready_to_serve). No default on purpose.
    SECRET_KEY: Optional[str] = None
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60 * 24  # 24 hours

    # PostgreSQL / PostGIS
    DATABASE_URL: str = "postgresql://gridx_user:gridx_dev_password@localhost:5432/gridx_db"
    # pytest database (never a shared or demo database)
    TEST_DATABASE_URL: Optional[str] = None

    # Allowed frontend origins (JSON list in .env)
    BACKEND_CORS_ORIGINS: List[str] = ["http://localhost:3000"]

    def check_ready_to_serve(self) -> None:
        """Fail fast if the API would serve real data without a usable signing key."""
        if self.MOCK_MODE:
            return
        key = (self.SECRET_KEY or "").strip()
        if not key or key in _PLACEHOLDER_SECRET_KEYS:
            raise RuntimeError(
                "SECRET_KEY is not set. Generate one with "
                "`python -c \"import secrets; print(secrets.token_urlsafe(48))\"` and put it in "
                "backend/.env (or the root .env for Docker), or set MOCK_MODE=true."
            )
        if len(key) < _MIN_SECRET_KEY_LENGTH:
            raise RuntimeError(
                f"SECRET_KEY is too short ({len(key)} characters); use at least "
                f"{_MIN_SECRET_KEY_LENGTH}, e.g. secrets.token_urlsafe(48)."
            )


settings = Settings()
