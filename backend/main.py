from datetime import datetime
from pathlib import Path
from typing import Any

from dotenv import load_dotenv
import fastf1
import pandas as pd
from fastapi import BackgroundTasks, FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from services.replay_service import ReplayResponse, get_replay_data
from services.session_buffer import clear_session_buffer, get_buffered_entry
from services.telemetry_service import (
    TelemetryComparisonResponse,
    get_telemetry_comparison,
)
from services.track_service import TrackLayoutResponse, get_track_layout

_BACKEND_DIR = Path(__file__).resolve().parent
load_dotenv(_BACKEND_DIR.parent / ".env")
load_dotenv(_BACKEND_DIR / ".env")

CACHE_DIR = _BACKEND_DIR / "fastf1_cache"
CACHE_DIR.mkdir(parents=True, exist_ok=True)
fastf1.Cache.enable_cache(str(CACHE_DIR))

MIN_TELEMETRY_YEAR = 2018

app = FastAPI(
    title="F1 Telemetry & Strategy API",
    version="0.1.0",
    description="FastF1-powered backend for F1 telemetry visualization and race strategy analysis.",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:3000",
        "http://127.0.0.1:3000",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class SessionSummary(BaseModel):
    name: str
    date: str | None = None


class RaceRound(BaseModel):
    roundNumber: int
    eventName: str
    officialEventName: str
    country: str
    location: str
    eventDate: str | None = None
    eventFormat: str
    sessions: list[SessionSummary]


class ScheduleResponse(BaseModel):
    year: int
    rounds: list[RaceRound]


def _safe_str(value: Any, default: str = "") -> str:
    if value is None or pd.isna(value):
        return default
    return str(value)


def _safe_iso_date(value: Any) -> str | None:
    if value is None or pd.isna(value):
        return None
    if hasattr(value, "isoformat"):
        return value.isoformat()
    return str(value)


@app.get("/api/health")
def health_check() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/api/years")
def get_available_years() -> dict[str, list[int]]:
    current_year = datetime.now().year
    years = list(range(current_year, MIN_TELEMETRY_YEAR - 1, -1))
    return {"years": years}


@app.get("/api/schedule/{year}", response_model=ScheduleResponse)
def get_schedule(year: int) -> ScheduleResponse:
    current_year = datetime.now().year
    if year < MIN_TELEMETRY_YEAR or year > current_year + 1:
        raise HTTPException(
            status_code=400,
            detail=f"Year must be between {MIN_TELEMETRY_YEAR} and {current_year + 1}.",
        )

    try:
        schedule = fastf1.get_event_schedule(year, include_testing=False)
    except Exception as exc:
        raise HTTPException(
            status_code=502,
            detail=f"Failed to load FastF1 schedule for {year}: {exc}",
        ) from exc

    rounds: list[RaceRound] = []
    for _, row in schedule.iterrows():
        round_num = int(row.get("RoundNumber", 0) or 0)
        if round_num <= 0:
            continue

        sessions: list[SessionSummary] = []
        for idx in range(1, 6):
            session_name = _safe_str(row.get(f"Session{idx}"))
            if not session_name:
                continue
            session_date = _safe_iso_date(
                row.get(f"Session{idx}DateUtc") or row.get(f"Session{idx}Date")
            )
            sessions.append(SessionSummary(name=session_name, date=session_date))

        rounds.append(
            RaceRound(
                roundNumber=round_num,
                eventName=_safe_str(row.get("EventName"), f"Round {round_num}"),
                officialEventName=_safe_str(
                    row.get("OfficialEventName"), _safe_str(row.get("EventName"))
                ),
                country=_safe_str(row.get("Country")),
                location=_safe_str(row.get("Location")),
                eventDate=_safe_iso_date(row.get("EventDate")),
                eventFormat=_safe_str(row.get("EventFormat"), "conventional"),
                sessions=sessions,
            )
        )

    return ScheduleResponse(year=year, rounds=rounds)


@app.get("/api/track/{year}/{round_number}", response_model=TrackLayoutResponse)
def get_track(
    year: int,
    round_number: int,
    session: str = Query(default="Race", description="Session name, e.g. Race, Qualifying, FP1"),
) -> TrackLayoutResponse:
    current_year = datetime.now().year
    if year < MIN_TELEMETRY_YEAR or year > current_year + 1:
        raise HTTPException(
            status_code=400,
            detail=f"Year must be between {MIN_TELEMETRY_YEAR} and {current_year + 1}.",
        )
    if round_number < 1:
        raise HTTPException(status_code=400, detail="Round number must be >= 1.")

    try:
        return get_track_layout(year=year, round_number=round_number, session_name=session)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=502,
            detail=f"Failed to load track layout for {year} Round {round_number}: {exc}",
        ) from exc


@app.get("/api/replay/{year}/{round_number}", response_model=ReplayResponse)
def get_replay(
    year: int,
    round_number: int,
    session: str = Query(default="Race", description="Session name, e.g. Race, Qualifying, Sprint"),
) -> ReplayResponse:
    current_year = datetime.now().year
    if year < MIN_TELEMETRY_YEAR or year > current_year + 1:
        raise HTTPException(
            status_code=400,
            detail=f"Year must be between {MIN_TELEMETRY_YEAR} and {current_year + 1}.",
        )
    if round_number < 1:
        raise HTTPException(status_code=400, detail="Round number must be >= 1.")

    try:
        return get_replay_data(year=year, round_number=round_number, session_name=session)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=502,
            detail=f"Failed to load replay data for {year} Round {round_number}: {exc}",
        ) from exc


@app.get("/api/telemetry/{year}/{round_number}", response_model=TelemetryComparisonResponse)
def get_telemetry(
    year: int,
    round_number: int,
    session: str = Query(default="Race", description="Session name, e.g. Race, Qualifying, Sprint"),
    driver1: str | None = Query(default=None, description="Driver 1 abbreviation, e.g. VER"),
    driver2: str | None = Query(default=None, description="Driver 2 abbreviation, e.g. LEC"),
    lap1: int | None = Query(default=None, description="Lap number for Driver 1 (defaults to fastest)"),
    lap2: int | None = Query(default=None, description="Lap number for Driver 2 (defaults to fastest)"),
) -> TelemetryComparisonResponse:
    current_year = datetime.now().year
    if year < MIN_TELEMETRY_YEAR or year > current_year + 1:
        raise HTTPException(
            status_code=400,
            detail=f"Year must be between {MIN_TELEMETRY_YEAR} and {current_year + 1}.",
        )
    if round_number < 1:
        raise HTTPException(status_code=400, detail="Round number must be >= 1.")

    try:
        return get_telemetry_comparison(
            year=year,
            round_number=round_number,
            session_name=session,
            driver1_abbr=driver1,
            driver2_abbr=driver2,
            lap1_num=lap1,
            lap2_num=lap2,
        )
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=502,
            detail=f"Failed to load telemetry for {year} Round {round_number}: {exc}",
        ) from exc


def _warm_session_buffer(year: int, round_number: int, session_name: str) -> None:
    try:
        get_track_layout(year=year, round_number=round_number, session_name=session_name)
        get_replay_data(year=year, round_number=round_number, session_name=session_name)
    except Exception:
        # Preload is best-effort; foreground requests surface detailed errors if needed
        pass


@app.post("/api/preload/{year}/{round_number}")
def preload_session(
    year: int,
    round_number: int,
    background_tasks: BackgroundTasks,
    session: str = Query(default="Race", description="Session name, e.g. Race, Qualifying, Sprint"),
) -> dict[str, str]:
    current_year = datetime.now().year
    if year < MIN_TELEMETRY_YEAR or year > current_year + 1:
        raise HTTPException(
            status_code=400,
            detail=f"Year must be between {MIN_TELEMETRY_YEAR} and {current_year + 1}.",
        )
    if round_number < 1:
        raise HTTPException(status_code=400, detail="Round number must be >= 1.")

    existing = get_buffered_entry(year, round_number, session)
    if existing is not None and existing.track_layout is not None and existing.replay_data is not None:
        return {"status": "ready"}

    background_tasks.add_task(_warm_session_buffer, year, round_number, session)
    return {"status": "loading"}


@app.post("/api/buffer/clear")
def clear_buffer() -> dict[str, str]:
    clear_session_buffer()
    return {"status": "cleared"}
