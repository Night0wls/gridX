
import re
from typing import Any, Iterable, Optional

from app.schemas.planning import (
    StagedElement,
    ELEMENT_REQUIRED_PROPERTIES,
)


_DRAFT_CODE_PATTERN = re.compile(r"^DRF-(\d+)$")


INSERTION_ORDER: tuple[str, ...] = (
    "POLE",
    "TRANSFORMER",
    "SWITCH",
    "CONDUCTOR",
    "METER",
)


def format_draft_code(seq_number: int) -> str:
    if seq_number < 1:
        raise ValueError("Draft sequence number must be at least 1.")

    return f"DRF-{seq_number:04d}"


def generate_next_draft_code(
    existing_codes: Iterable[Optional[str]],
) -> str:
    max_num = 0

    for code in existing_codes:
        if not code:
            continue

        match = _DRAFT_CODE_PATTERN.match(code.strip().upper())

        if match:
            num = int(match.group(1))
            max_num = max(max_num, num)

    return format_draft_code(max_num + 1)


def validate_element_required_properties(
    element: StagedElement,
) -> dict[str, Any]:
    required_keys = ELEMENT_REQUIRED_PROPERTIES[element.element_type]
    props = element.properties or {}

    missing = [
        key
        for key in required_keys
        if (
            key not in props
            or props[key] is None
            or (
                isinstance(props[key], str)
                and not props[key].strip()
            )
        )
    ]

    if missing:
        raise ValueError(
            f"Element '{element.code}' ({element.element_type}) "
            f"missing required properties: {', '.join(missing)}."
        )

    return props


def order_staged_elements(
    elements: Iterable[StagedElement],
) -> list[StagedElement]:
    rank = {
        kind: idx
        for idx, kind in enumerate(INSERTION_ORDER)
    }

    return sorted(
        elements,
        key=lambda element: rank.get(
            element.element_type,
            len(INSERTION_ORDER),
        ),
    )
