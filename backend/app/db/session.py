"""SQLAlchemy 2.x engine and session factory for PostgreSQL + PostGIS."""

from typing import Generator
from sqlalchemy import create_engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.core.config import settings


def normalize_database_url(raw_url: str) -> str:
    """Plain libpq URL for psycopg2.connect(): postgres:// (common on cloud hosts) -> postgresql://."""
    url = raw_url.strip()
    if url.startswith("postgres://"):
        return "postgresql://" + url[len("postgres://") :]
    if url.startswith("postgresql+psycopg2://"):
        return "postgresql://" + url[len("postgresql+psycopg2://") :]
    return url


def sqlalchemy_database_url(raw_url: str) -> str:
    """SQLAlchemy URL that always uses the psycopg2 driver.

    SQLAlchemy 2.1 maps a bare postgresql:// URL to psycopg 3, which GridX does not install.
    """
    url = normalize_database_url(raw_url)
    if url.startswith("postgresql://"):
        return "postgresql+psycopg2://" + url[len("postgresql://") :]
    return url


class Base(DeclarativeBase):
    """Declarative base class for GridX SQLAlchemy ORM models."""


engine = create_engine(
    sqlalchemy_database_url(settings.DATABASE_URL),
    pool_pre_ping=True,
    # Fail fast instead of hanging when the database host is unreachable.
    connect_args={"connect_timeout": 5},
)

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


def get_db() -> Generator[Session, None, None]:
    """FastAPI dependency yielding a transactional database session."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
