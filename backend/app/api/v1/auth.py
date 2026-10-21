from fastapi import APIRouter, HTTPException, status
from pydantic import BaseModel
from typing import Optional
import datetime

router = APIRouter(prefix="/auth", tags=["Authentication & RBAC"])


class LoginRequest(BaseModel):
    email: str
    password: str


class LoginResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    role: str
    username: str
    user_id: str
    expires_at: str


MOCK_USERS = {
    "admin@gridx.ceb.lk": {
        "id": "u0000000-0000-0000-0000-000000000001",
        "username": "hasindu_admin",
        "password": "password123",
        "role": "SUPER_ADMIN"
    },
    "engineer@gridx.ceb.lk": {
        "id": "u0000000-0000-0000-0000-000000000002",
        "username": "kavindu_engineer",
        "password": "password123",
        "role": "AREA_ENGINEER"
    },
    "surveyor@gridx.ceb.lk": {
        "id": "u0000000-0000-0000-0000-000000000003",
        "username": "gimhana_surveyor",
        "password": "password123",
        "role": "FIELD_SURVEYOR"
    }
}


@router.post("/login", response_model=LoginResponse)
def login(payload: LoginRequest):
    user = MOCK_USERS.get(payload.email.lower().strip())
    # Allow demo login if email matches or with default password
    if not user:
        # Fallback demo login
        role = "AREA_ENGINEER"
        if "admin" in payload.email.lower():
            role = "SUPER_ADMIN"
        elif "survey" in payload.email.lower():
            role = "FIELD_SURVEYOR"
        return LoginResponse(
            access_token=f"mock-jwt-token-{payload.email.split('@')[0]}",
            role=role,
            username=payload.email.split("@")[0],
            user_id="u0000000-demo-user-000000000001",
            expires_at=(datetime.datetime.utcnow() + datetime.timedelta(hours=24)).isoformat() + "Z"
        )
    
    return LoginResponse(
        access_token=f"mock-jwt-token-{user['username']}",
        role=user["role"],
        username=user["username"],
        user_id=user["id"],
        expires_at=(datetime.datetime.utcnow() + datetime.timedelta(hours=24)).isoformat() + "Z"
    )


@router.get("/users")
def list_users():
    return [
        {
            "id": u["id"],
            "username": u["username"],
            "email": email,
            "role": u["role"],
            "is_active": True,
            "last_login": "2026-10-21T16:45:00Z"
        }
        for email, u in MOCK_USERS.items()
    ]
