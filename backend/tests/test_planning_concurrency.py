"""Exercise concurrent review requests with real PostgreSQL commits."""

from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from uuid import uuid4

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
from sqlalchemy.orm import Session
from sqlalchemy.schema import CreateSchema, DropSchema

from app.api.v1.planning import router
from app.core.deps import CurrentUser, get_current_user, get_db
from app.core.errors import register_error_handlers
from app.models.planning import PlanningDraft

WAIT_SECONDS = 15
APPROVAL_COUNT = 4


@pytest.fixture
def review_db(db_engine):
    # Real commits must be visible across sessions. Isolate the append-only audit
    # log and test rows in a private schema, leaving the seed data untouched.
    schema = "review_" + uuid4().hex
    with db_engine.begin() as conn:
        conn.execute(CreateSchema(schema))
    engine = create_engine(db_engine.url, connect_args={
        "options": f"-c search_path={schema},public -c statement_timeout={WAIT_SECONDS}s",
    })
    try:
        with engine.begin() as conn:
            conn.execute(text("CREATE TABLE planning_drafts (LIKE public.planning_drafts INCLUDING ALL)"))
            conn.execute(text("CREATE TABLE poles (LIKE public.poles INCLUDING ALL)"))
            conn.execute(text("CREATE TABLE conductors (LIKE public.conductors INCLUDING ALL)"))
            conn.execute(text("CREATE TABLE audit_logs (LIKE public.audit_logs INCLUDING ALL)"))
            admin = CurrentUser(**conn.execute(text("""
                SELECT id, username, email, role, assigned_area, is_active,
                       created_at, last_login, last_seen
                FROM users WHERE role = 'SUPER_ADMIN' AND is_active LIMIT 1
            """)).mappings().one())
            draft_id = conn.scalar(text("""
                INSERT INTO planning_drafts (draft_code, draft_name, status, author_id)
                VALUES ('REVIEW', 'Concurrent review', 'PENDING_APPROVAL', :author)
                RETURNING id
            """), {"author": admin.id})
            # Both concurrent reviewers must start with a valid, connected plan.
            conn.execute(text("INSERT INTO poles SELECT * FROM public.poles WHERE code='P-103'"))
            conn.execute(text("""
                INSERT INTO poles (code, feeder_id, geom, is_draft, draft_id)
                SELECT 'REVIEW-POLE', feeder_id, ST_Translate(geom, -0.0002, 0), TRUE, :draft
                FROM poles WHERE code='P-103'
            """), {"draft": draft_id})
            conn.execute(text("""
                INSERT INTO conductors (code, feeder_id, start_pole_id, end_pole_id,
                                        geom, length_meters, is_draft, draft_id)
                SELECT 'REVIEW-SPAN', a.feeder_id, a.id, b.id, ST_MakeLine(a.geom, b.geom),
                       ST_Distance(a.geom::geography, b.geom::geography), TRUE, :draft
                FROM poles a, poles b WHERE a.code='P-103' AND b.code='REVIEW-POLE'
            """), {"draft": draft_id})
        yield engine, admin, draft_id
    finally:
        engine.dispose()
        with db_engine.begin() as conn:
            conn.execute(DropSchema(schema, cascade=True))


@pytest.mark.parametrize("actions", [("promote", "reject"), ("promote",) * APPROVAL_COUNT])
def test_only_one_review_commits(review_db, actions):
    engine, admin, draft_id = review_db
    ready = Barrier(len(actions), timeout=WAIT_SECONDS)
    app = FastAPI()
    app.include_router(router)
    register_error_handlers(app)

    def session():
        with Session(engine) as db:
            # Keep the same pending version in every identity map before racing.
            cached = db.get(PlanningDraft, draft_id)
            assert cached.status == "PENDING_APPROVAL"
            ready.wait()
            yield db

    app.dependency_overrides[get_db] = session
    app.dependency_overrides[get_current_user] = lambda: admin

    def review(action):
        with TestClient(app) as client:
            body = {"review_notes": "Revise route"} if action == "reject" else None
            return client.post(f"/planning/drafts/{draft_id}/{action}", json=body)

    with ThreadPoolExecutor(max_workers=len(actions)) as pool:
        responses = list(pool.map(review, actions))
    assert [r.status_code for r in responses].count(200) == 1
    for response in responses:
        if response.status_code != 200:
            assert response.status_code == 409, response.text
            assert response.json()["error_code"] == "INVALID_STATE_TRANSITION"

    winner = actions[next(i for i, r in enumerate(responses) if r.status_code == 200)]
    promoted = winner == "promote"
    with Session(engine) as db:
        assert db.get(PlanningDraft, draft_id).status == (
            "PROMOTED_LIVE" if promoted else "STAGED_DRAFT"
        )
        for table in ("poles", "conductors"):
            assert db.scalar(text(f"SELECT is_draft FROM {table} WHERE draft_id=:id"),
                             {"id": draft_id}) == (not promoted)
        audits = db.scalars(text("SELECT action FROM audit_logs WHERE entity_id = :id"),
                            {"id": draft_id}).all()
        assert audits == ["PROMOTE_PLAN" if promoted else "REJECT_PLAN"]
