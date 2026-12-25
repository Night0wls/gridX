"""Request and response types for planning canvas snapshots."""

import re
from datetime import datetime
from typing import Any

from pydantic import BaseModel, ConfigDict, Field, field_validator

CODE_PATTERN = re.compile(r"^[A-Z0-9][A-Z0-9_-]{0,39}$")


class BrowserDraftUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    items: list[dict[str, Any]] = Field(max_length=2000)
    wires: list[dict[str, Any]] = Field(max_length=4000)


class BrowserDraftCreate(BrowserDraftUpdate):
    draftCode: str
    title: str | None = Field(default=None, max_length=150)

    @field_validator("draftCode")
    @classmethod
    def normalize_code(cls, value: str) -> str:
        code = value.strip().upper()
        if not CODE_PATTERN.fullmatch(code):
            raise ValueError("Use 1–40 letters, digits, underscores or hyphens.")
        return code


class BrowserDraftRecord(BaseModel):
    author_id: str | None = None
    draftCode: str
    title: str
    updatedAt: datetime
    items: list[dict[str, Any]]
    wires: list[dict[str, Any]]
