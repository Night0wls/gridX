"""Concurrent administrator role-change integration test."""

import os
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier

import pytest
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url
from sqlalchemy.orm import sessionmaker

from app.core.config import Settings
from app.core.deps import CurrentUser
from app.core.errors import ApiError
from app.db.session import sqlalchemy_database_url
from app.schemas.auth import UpdateUserRoleRequest
from app.services.auth_service import update_user_role


@pytest.mark.skipif(
    os.environ.get("RUN_AUTH_CONCURRENCY") != "1",
    reason="Requires a fresh disposable concurrency database",
)
def test_concurrent_admin_demotions():
    settings = Settings()

    assert settings.TEST_DATABASE_URL

    test_url = make_url(
        sqlalchemy_database_url(
            settings.TEST_DATABASE_URL
        )
    )

    dev_url = make_url(
        sqlalchemy_database_url(
            settings.DATABASE_URL
        )
    )

    assert test_url.host in {
        "localhost",
        "127.0.0.1",
        "db",
    }

    assert test_url.database == "gridx_test"

    concurrency_url = test_url.set(
        database="gridx_concurrency_test"
    )

    assert concurrency_url.database != dev_url.database
    assert concurrency_url.database != test_url.database

    engine = create_engine(
        concurrency_url,
        pool_pre_ping=True,
        connect_args={
            "connect_timeout": 5,
            "options": (
                "-c statement_timeout=15000 "
                "-c lock_timeout=10000"
            ),
        },
    )

    Session = sessionmaker(
        bind=engine,
        autoflush=False,
    )

    barrier = Barrier(2, timeout=10)

    try:
        # Verify database isolation and initial state.
        with engine.begin() as connection:
            database = connection.execute(
                text("SELECT current_database()")
            ).scalar_one()

            assert database == "gridx_concurrency_test"

            total_users = connection.execute(
                text("SELECT COUNT(*) FROM users")
            ).scalar_one()

            assert total_users == 3

            existing_audits = connection.execute(
                text("""
                    SELECT COUNT(*)
                    FROM audit_logs
                    WHERE action = 'UPDATE_USER_ROLE'
                """)
            ).scalar_one()

            assert existing_audits == 0, (
                "Concurrency database must be fresh"
            )

            roles = dict(
                connection.execute(
                    text("""
                        SELECT username, CAST(role AS text)
                        FROM users
                    """)
                ).all()
            )

            assert roles == {
                "hasindu_admin": "SUPER_ADMIN",
                "kavindu_engineer": "AREA_ENGINEER",
                "gimhana_surveyor": "FIELD_SURVEYOR",
            }

            active_users = connection.execute(
                text("""
                    SELECT COUNT(*)
                    FROM users
                    WHERE is_active = TRUE
                """)
            ).scalar_one()

            assert active_users == 3

            # Prepare two active administrators.
            connection.execute(
                text("""
                    UPDATE users
                    SET role = 'SUPER_ADMIN'
                    WHERE username = 'kavindu_engineer'
                """)
            )

        # The setup transaction has now committed.

        def attempt_demotion(
            actor_username,
            target_username,
        ):
            with Session() as db:
                actor_row = db.execute(
                    text("""
                        SELECT
                            id,
                            username,
                            email,
                            CAST(role AS text) AS role,
                            assigned_area,
                            is_active,
                            created_at,
                            last_login,
                            last_seen
                        FROM users
                        WHERE username = :username
                    """),
                    {"username": actor_username},
                ).mappings().one()

                actor = CurrentUser(**actor_row)

                assert actor.role == "SUPER_ADMIN"
                assert actor.is_active is True

                # Both administrators must load their
                # original roles before either proceeds.
                barrier.wait()

                try:
                    result = update_user_role(
                        db=db,
                        user_id=target_username,
                        payload=UpdateUserRoleRequest(
                            role="AREA_ENGINEER"
                        ),
                        actor=actor,
                    )

                    return {
                        "actor": actor_username,
                        "target": target_username,
                        "status": 200,
                        "role": result.role,
                    }

                except ApiError as exc:
                    return {
                        "actor": actor_username,
                        "target": target_username,
                        "status": exc.status,
                        "error_code": exc.error_code,
                    }

        # Execute both operations on independent sessions.
        with ThreadPoolExecutor(max_workers=2) as executor:
            first = executor.submit(
                attempt_demotion,
                "hasindu_admin",
                "kavindu_engineer",
            )

            second = executor.submit(
                attempt_demotion,
                "kavindu_engineer",
                "hasindu_admin",
            )

            results = [
                first.result(timeout=30),
                second.result(timeout=30),
            ]

        print("\nConcurrent operation results:")

        for result in results:
            print(result)

        statuses = sorted(
            result["status"]
            for result in results
        )

        assert statuses == [200, 403]

        successful = next(
            result for result in results
            if result["status"] == 200
        )

        rejected = next(
            result for result in results
            if result["status"] == 403
        )

        assert successful["role"] == "AREA_ENGINEER"

        assert rejected["error_code"] == (
            "RBAC_PERMISSION_DENIED"
        )

        # Inspect the final committed database state.
        with engine.connect() as connection:
            remaining_admins = connection.execute(
                text("""
                    SELECT username
                    FROM users
                    WHERE role = 'SUPER_ADMIN'
                    AND is_active = TRUE
                """)
            ).scalars().all()

            assert len(remaining_admins) == 1

            assert remaining_admins[0] == (
                successful["actor"]
            )

            final_roles = dict(
                connection.execute(
                    text("""
                        SELECT
                            username,
                            CAST(role AS text)
                        FROM users
                    """)
                ).all()
            )

            assert final_roles[
                successful["target"]
            ] == "AREA_ENGINEER"

            assert final_roles[
                "gimhana_surveyor"
            ] == "FIELD_SURVEYOR"

            audit = connection.execute(
                text("""
                    SELECT
                        actor.username AS actor_username,
                        target.username AS target_username,
                        a.details
                    FROM audit_logs AS a
                    JOIN users AS actor
                        ON actor.id = a.user_id
                    JOIN users AS target
                        ON target.id = a.entity_id
                    WHERE a.action = 'UPDATE_USER_ROLE'
                """)
            ).mappings().one()

            assert audit["actor_username"] == (
                successful["actor"]
            )

            assert audit["target_username"] == (
                successful["target"]
            )

            assert audit["details"]["old_role"] == (
                "SUPER_ADMIN"
            )

            assert audit["details"]["new_role"] == (
                "AREA_ENGINEER"
            )

            print(
                "PASS: Exactly one active administrator remains"
            )

            print(
                "PASS: Rejected operation did not change roles"
            )

            print(
                "PASS: Exactly one correct role-change audit record"
            )

    finally:
        engine.dispose()
