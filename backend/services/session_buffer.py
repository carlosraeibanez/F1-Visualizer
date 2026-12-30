from __future__ import annotations

from dataclasses import dataclass, field
import threading
from typing import Any

import fastf1

SessionKey = tuple[int, int, str]


@dataclass
class BufferedSession:
    key: SessionKey
    session: fastf1.core.Session
    track_layout: Any = None
    replay_data: Any = None
    telemetry_cache: dict[tuple[str | None, str | None, int | None, int | None], Any] = (
        field(default_factory=dict)
    )


_state_lock = threading.Lock()
_load_lock = threading.Lock()
_active_buffer: BufferedSession | None = None


def _normalize_key(year: int, round_number: int, session_name: str) -> SessionKey:
    return (year, round_number, session_name.strip())


def get_buffered_entry(
    year: int, round_number: int, session_name: str
) -> BufferedSession | None:
    key = _normalize_key(year, round_number, session_name)
    with _state_lock:
        if _active_buffer is not None and _active_buffer.key == key:
            return _active_buffer
        return None


def get_or_load_session(
    year: int, round_number: int, session_name: str
) -> BufferedSession:
    """Return the active round's buffered FastF1 session, loading it once if needed."""
    global _active_buffer
    key = _normalize_key(year, round_number, session_name)

    with _state_lock:
        if _active_buffer is not None and _active_buffer.key == key:
            return _active_buffer

    # Serialize session.load() so concurrent /track, /replay, /telemetry share one load
    with _load_lock:
        with _state_lock:
            if _active_buffer is not None and _active_buffer.key == key:
                return _active_buffer

        session = fastf1.get_session(year, round_number, session_name)
        session.load(laps=True, telemetry=True, weather=False, messages=False)
        entry = BufferedSession(key=key, session=session)

        with _state_lock:
            _active_buffer = entry
        return entry


def clear_session_buffer() -> None:
    global _active_buffer
    with _state_lock:
        _active_buffer = None
