"""Portable SQL migration runner for GridX PostgreSQL + PostGIS databases.

Usage (from backend/):
    python -m app.db.migrate               # Apply schema + seed migrations
    python -m app.db.migrate --schema-only # Apply only 001 schema migration
    python -m app.db.migrate --status      # List applied migrations
"""

from __future__ import annotations

import argparse
from pathlib import Path
import sys

import psycopg2

from app.core.config import settings
from app.db.session import normalize_database_url

MIGRATIONS_DIR = Path(__file__).resolve().parents[2] / "migrations"


def ensure_tracking_table(cursor) -> None:
    cursor.execute(
        """
        CREATE TABLE IF NOT EXISTS schema_migrations (
            version VARCHAR(120) PRIMARY KEY,
            applied_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
        );
        """
    )


def get_applied_versions(cursor) -> set[str]:
    cursor.execute("SELECT version FROM schema_migrations ORDER BY version;")
    return {row[0] for row in cursor.fetchall()}


def discover_sql_files(schema_only: bool = False) -> list[Path]:
    if not MIGRATIONS_DIR.exists():
        raise FileNotFoundError(f"Migrations directory not found: {MIGRATIONS_DIR}")

    sql_files = sorted(MIGRATIONS_DIR.glob("*.sql"))
    if schema_only:
        sql_files = [f for f in sql_files if "seed" not in f.name.lower()]
    return sql_files


def run_migrations(
    schema_only: bool = False,
    status_only: bool = False,
    database_url: str | None = None,
) -> int:
    db_url = normalize_database_url(database_url or settings.DATABASE_URL)
    sql_files = discover_sql_files(schema_only=schema_only)

    conn = psycopg2.connect(db_url)
    try:
        conn.autocommit = False
        with conn.cursor() as cur:
            ensure_tracking_table(cur)
            conn.commit()

            applied = get_applied_versions(cur)

            if status_only:
                print("GridX Database Migration Status:")
                for sql_file in sql_files:
                    state = "APPLIED" if sql_file.name in applied else "PENDING"
                    print(f"  [{state}] {sql_file.name}")
                return 0

            applied_now = 0
            for sql_file in sql_files:
                if sql_file.name in applied:
                    print(f"[SKIP] {sql_file.name} (already applied)")
                    continue

                print(f"[APPLY] {sql_file.name} ...")
                sql_text = sql_file.read_text(encoding="utf-8")
                cur.execute(sql_text)
                cur.execute(
                    "INSERT INTO schema_migrations (version) VALUES (%s);",
                    (sql_file.name,),
                )
                conn.commit()
                applied_now += 1
                print(f"[OK] {sql_file.name} applied successfully.")

            print(
                f"Done. {applied_now} new migration(s) applied "
                f"({len(sql_files)} total tracked)."
            )
            return 0
    except Exception as exc:
        conn.rollback()
        print(f"[ERROR] Migration failed: {exc}", file=sys.stderr)
        return 1
    finally:
        conn.close()


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Apply GridX PostgreSQL/PostGIS SQL migrations."
    )
    parser.add_argument(
        "--schema-only",
        action="store_true",
        help="Skip seed SQL files and apply only schema migrations.",
    )
    parser.add_argument(
        "--status",
        action="store_true",
        help="Show applied vs pending migrations without executing changes.",
    )
    args = parser.parse_args()
    return run_migrations(schema_only=args.schema_only, status_only=args.status)


if __name__ == "__main__":
    raise SystemExit(main())
