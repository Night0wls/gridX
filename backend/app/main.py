from typing import Optional

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.system import router as system_router
from app.core.config import Settings, settings as default_settings
from app.core.errors import register_error_handlers


def create_app(app_settings: Optional[Settings] = None) -> FastAPI:
    """Build the API. MOCK_MODE picks the in-memory fixtures or the real database routers."""
    s = app_settings or default_settings
    s.check_ready_to_serve()

    app = FastAPI(
        title=s.PROJECT_NAME,
        openapi_url=f"{s.API_V1_STR}/openapi.json",
        version=s.VERSION,
    )
    app.state.settings = s
    register_error_handlers(app)

    if s.BACKEND_CORS_ORIGINS:
        origins = [str(origin) for origin in s.BACKEND_CORS_ORIGINS]
        app.add_middleware(
            CORSMiddleware,
            allow_origins=origins,
            # Credentials are never combined with a wildcard origin.
            allow_credentials="*" not in origins,
            allow_methods=["*"],
            allow_headers=["*"],
        )

    app.include_router(system_router, prefix=s.API_V1_STR)
    if s.MOCK_MODE:
        from app.mock.router import mock_router

        app.include_router(mock_router, prefix=s.API_V1_STR)
    else:
        from app.api.v1.router import api_router
        from app.planning_session_bridge import BrowserSessionBridge

        app.add_middleware(BrowserSessionBridge)
        app.include_router(api_router, prefix=s.API_V1_STR)

    @app.get("/health", tags=["Health"])
    def health_check():
        return {
            "status": "healthy",
            "service": "GridX Backend API Engine",
            "version": s.VERSION,
        }

    return app


app = create_app()
