# GridX Database Migrations (PostgreSQL 16 + PostGIS 3.4+)

These forward-only SQL migrations are the **executable schema** for GridX. `docs/Database_Design_Document_GRIDX.md` (GRIDX-DBD-001 v3.0) explains them; `docs/agent.md` §2 lists the 6 domain rules they enforce. The local database runs in Docker (`docker compose up -d db` from the repository root).

## Files
1. `001_initial_postgis_schema.sql` — runs `CREATE EXTENSION IF NOT EXISTS` for `uuid-ossp`, `pgcrypto` and `postgis` (in Docker this works as is; on a native install, create PostGIS beforehand as the superuser), then creates all enum types, the spatial tables with `EPSG:4326` GiST indexes and the draft `CHECK`s, `sync_batches` / `survey_submissions`, the append-only trigger on `audit_logs`, `fn_transformer_loading(draft_id)` with the live `v_transformer_admd_loading` view, and the `fn_trace_downstream` traversal function.
2. `002_seed_katubedda_grid.sql` — idempotent development seed (`ON CONFLICT DO NOTHING`): 3 users (password `password123`, development only), 6 electrical rules, the Katubedda `11kV-F04` network and sample conflict `CONF-001`. Conductor lengths and the conflict distance are computed from geometry. This seed is the reference dataset for every example in the docs.

The change list of the database document §8 (formerly "migration 003") and the seed fixes of `docs/agent.md` §13.2 are folded into `001` and `002` (14 Dec 2026, before anyone applied them). From now on `001` and `002` are frozen: every schema change is a new `003_*.sql` or later.

## Rules
* Apply migrations only with the runner below, so `schema_migrations` knows what has run. That is also why `docker-compose.yml` does not mount this folder into `/docker-entrypoint-initdb.d`.
* Never edit a file that has been applied anywhere; add the next number (`NNN_description.sql`) and claim it in your pull request.
* Files whose name contains `seed` are skipped by `--schema-only`.
* Each file runs in one transaction; there are no down-migrations.

---

## Option 1 (recommended): PostGIS in Docker
1. In the repository root: `Copy-Item .env.example .env`, then set `POSTGRES_PASSWORD` and `SECRET_KEY`.
2. `docker compose up -d db` (PostgreSQL 16 + PostGIS 3.4 on `127.0.0.1:5432`; the container creates an empty `gridx_db`).
3. Only for the optional virtual environment: set `DATABASE_URL=postgresql://gridx_user:<POSTGRES_PASSWORD>@localhost:5432/gridx_db` in `backend/.env` (never commit `.env`).
4. Run the migration runner (below). For tests, create `gridx_test` once: `docker compose exec db createdb -U gridx_user gridx_test`.

Running the whole stack with `docker compose up -d` (the backend image CI publishes from `backend-dev`) applies the migrations automatically: the backend container runs `python -m app.db.migrate` before uvicorn.

## Option 2: Supabase (shared demo database)
1. In the Supabase project open **Database → Extensions** and enable **`postgis`**.
2. Copy the **Session Pooler (port 5432)** connection string from **Project Settings → Database**, append `?sslmode=require`, and set it as `DATABASE_URL` in `backend/.env`.
3. Run the migration runner (below). Do **not** paste the files into the SQL Editor: the runner would not know they were applied and would try to run them again.

## Option 3 (fallback): native PostgreSQL on your machine
Install PostgreSQL 16 and PostGIS (EDB installer + Stack Builder), then create `gridx_user`, `gridx_db` and the extensions as the `postgres` superuser — steps in `docs/agent.md` §9.1, option C.

## Running the migrations
The backend container runs the runner on every start. By hand, from the repository root (no Python install needed); in the optional virtual environment, run the same `python -m ...` commands from `backend/` without the `docker compose exec backend` prefix:
```powershell
# Show APPLIED / PENDING files
docker compose exec backend python -m app.db.migrate --status

# Apply schema + seed data
docker compose exec backend python -m app.db.migrate

# Apply schema only (skip seed files)
docker compose exec backend python -m app.db.migrate --schema-only
```

## Resetting the Docker database
`docker compose down -v` deletes the database volume. `docker compose up -d db` then starts an empty database; run the migration runner again.
