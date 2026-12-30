from __future__ import annotations

import fastf1
from fastf1.exceptions import DataNotLoadedError
import numpy as np
import pandas as pd
from pydantic import BaseModel

from services.track_service import apply_track_transform, build_track_context

TEAM_COLOR_FALLBACKS: dict[str, str] = {
    "ferrari": "#E8002D",
    "mercedes": "#27F4D2",
    "red bull": "#3671C6",
    "mclaren": "#FF8000",
    "aston martin": "#229971",
    "alpine": "#FF87BC",
    "williams": "#64C4FF",
    "rb": "#6692FF",
    "racing bulls": "#6692FF",
    "alphatauri": "#5E8FAA",
    "kick sauber": "#52E252",
    "sauber": "#52E252",
    "alfa romeo": "#C92D4B",
    "haas": "#B6BABD",
    "cadillac": "#D4AF37",
    "audi": "#F50537",
}


class ReplayDriver(BaseModel):
    driverNumber: str
    abbreviation: str
    fullName: str
    teamName: str
    teamColor: str


class ReplayResponse(BaseModel):
    year: int
    roundNumber: int
    sessionName: str
    stepSeconds: float
    durationSeconds: float
    frameCount: int
    drivers: list[ReplayDriver]
    positions: list[list[list[float] | None]]


def _resolve_team_color(raw_color: object, team_name: str) -> str:
    if raw_color is not None and not pd.isna(raw_color):
        cleaned = str(raw_color).strip().lstrip("#")
        if len(cleaned) == 6 and all(c in "0123456789abcdefABCDEF" for c in cleaned):
            return f"#{cleaned.upper()}"

    lowered = team_name.lower()
    for key, hex_color in TEAM_COLOR_FALLBACKS.items():
        if key in lowered:
            return hex_color
    return "#94A3B8"


def _safe_str(value: object, default: str = "") -> str:
    if value is None or pd.isna(value):
        return default
    return str(value)


def get_replay_data(
    year: int, round_number: int, session_name: str = "Race"
) -> ReplayResponse:
    session = fastf1.get_session(year, round_number, session_name)
    session.load(laps=True, telemetry=True, weather=False, messages=False)

    tf, _, _, _, _, _ = build_track_context(session, year, round_number, session_name)

    try:
        pos_data_map = session.pos_data
        laps = session.laps
    except DataNotLoadedError as exc:
        raise ValueError(
            f"Session position data is not available yet for {year} Round {round_number} ({session_name})."
        ) from exc

    if not pos_data_map:
        raise ValueError(
            f"No position telemetry available for {year} Round {round_number} ({session_name})."
        )

    # Determine replay start/end in SessionTime seconds (start from Lap 1 start when available)
    t_starts: list[float] = []
    t_ends: list[float] = []

    if laps is not None and not laps.empty:
        valid_starts = laps["LapStartTime"].dropna()
        valid_ends = laps["Time"].dropna()
        if not valid_starts.empty:
            t_starts.append(float(valid_starts.min().total_seconds()))
        if not valid_ends.empty:
            t_ends.append(float(valid_ends.max().total_seconds()))

    if not t_starts or not t_ends:
        for df in pos_data_map.values():
            valid = df.dropna(subset=["X", "Y", "SessionTime"])
            if valid.empty:
                continue
            t_starts.append(float(valid["SessionTime"].iloc[0].total_seconds()))
            t_ends.append(float(valid["SessionTime"].iloc[-1].total_seconds()))

    if not t_starts or not t_ends:
        raise ValueError(
            f"No valid timing window found for {year} Round {round_number} ({session_name})."
        )

    t_start = min(t_starts)
    t_end = max(t_ends)
    duration = max(t_end - t_start, 1.0)

    # Keep <= 7200 frames (~1s resolution for a standard 2h race)
    step_seconds = max(1.0, round(duration / 7200.0, 2))
    grid = np.arange(t_start, t_end + step_seconds * 0.5, step_seconds, dtype=float)
    frame_count = len(grid)

    drivers: list[ReplayDriver] = []
    driver_tracks: list[tuple[np.ndarray, np.ndarray, float, float]] = []

    for drv_num in session.drivers:
        drv_str = str(drv_num)
        try:
            info = session.get_driver(drv_str)
        except Exception:
            info = {}

        team_name = _safe_str(info.get("TeamName"), "Unknown Team")
        abbr = _safe_str(info.get("Abbreviation"), drv_str)
        full_name = _safe_str(info.get("FullName"), abbr)
        team_color = _resolve_team_color(info.get("TeamColor"), team_name)

        drivers.append(
            ReplayDriver(
                driverNumber=drv_str,
                abbreviation=abbr,
                fullName=full_name,
                teamName=team_name,
                teamColor=team_color,
            )
        )

        df = pos_data_map.get(drv_str)
        if df is None or df.empty:
            driver_tracks.append((np.array([]), np.array([]), 0.0, -1.0))
            continue

        valid = df.dropna(subset=["X", "Y", "SessionTime"])
        if len(valid) < 2:
            driver_tracks.append((np.array([]), np.array([]), 0.0, -1.0))
            continue

        t_vals = valid["SessionTime"].dt.total_seconds().to_numpy(dtype=float)
        raw_xy = valid[["X", "Y"]].to_numpy(dtype=float)
        norm_xy = apply_track_transform(raw_xy, tf)

        # Ensure strictly increasing timestamps for np.interp
        order = np.argsort(t_vals)
        t_vals = t_vals[order]
        norm_xy = norm_xy[order]

        x_interp = np.interp(grid, t_vals, norm_xy[:, 0])
        y_interp = np.interp(grid, t_vals, norm_xy[:, 1])
        driver_tracks.append((x_interp, y_interp, float(t_vals[0]), float(t_vals[-1])))

    positions: list[list[list[float] | None]] = []
    for f_idx in range(frame_count):
        t_val = float(grid[f_idx])
        frame_row: list[list[float] | None] = []
        for x_arr, y_arr, d_start, d_end in driver_tracks:
            if len(x_arr) == 0 or t_val < d_start or t_val > d_end + 5.0:
                frame_row.append(None)
            else:
                frame_row.append(
                    [round(float(x_arr[f_idx]), 1), round(float(y_arr[f_idx]), 1)]
                )
        positions.append(frame_row)

    return ReplayResponse(
        year=year,
        roundNumber=round_number,
        sessionName=_safe_str(session.name, session_name),
        stepSeconds=step_seconds,
        durationSeconds=round(duration, 1),
        frameCount=frame_count,
        drivers=drivers,
        positions=positions,
    )
