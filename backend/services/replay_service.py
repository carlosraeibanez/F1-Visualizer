from __future__ import annotations

import fastf1
from fastf1.exceptions import DataNotLoadedError
import numpy as np
import pandas as pd
from pydantic import BaseModel

from services.session_buffer import get_or_load_session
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
    order: list[list[int]]
    intervals: list[list[float | None]]
    fractions: list[list[float | None]]
    currentLaps: list[list[int]]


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


def _compute_track_arc_fractions(norm_track: np.ndarray) -> np.ndarray:
    """Return normalized cumulative arc-length s in [0, 1) for each point of norm_track."""
    diffs = np.diff(norm_track, axis=0)
    seg_lens = np.hypot(diffs[:, 0], diffs[:, 1])
    closing = float(np.hypot(*(norm_track[0] - norm_track[-1])))
    total_len = float(seg_lens.sum()) + closing
    if total_len <= 0.0:
        return np.linspace(0.0, 1.0, len(norm_track), endpoint=False)
    cum = np.concatenate([[0.0], np.cumsum(seg_lens)])
    return cum / total_len


def _compute_driver_progress(
    x_arr: np.ndarray,
    y_arr: np.ndarray,
    grid: np.ndarray,
    norm_track: np.ndarray,
    track_s: np.ndarray,
    crossings: list[tuple[int, float]],
    d_start: float,
    d_end: float,
    lap1_start: float,
) -> np.ndarray:
    """Compute monotonic continuous race progress (completed_laps + track_fraction) at each grid timestamp."""
    n_frames = len(grid)
    progress = np.full(n_frames, np.nan, dtype=float)
    if len(x_arr) == 0:
        return progress

    active_mask = (grid >= d_start) & (grid <= d_end + 5.0)
    if not np.any(active_mask):
        return progress

    pts = np.column_stack([x_arr[active_mask], y_arr[active_mask]])
    # Vectorized nearest-track-point lookup
    dx = pts[:, 0:1] - norm_track[:, 0][None, :]
    dy = pts[:, 1:2] - norm_track[:, 1][None, :]
    nearest_idx = np.argmin(dx * dx + dy * dy, axis=1)
    frac = track_s[nearest_idx]

    active_t = grid[active_mask]
    lap_base = np.zeros(len(active_t), dtype=float)
    if crossings:
        cross_laps = np.array([c[0] for c in crossings], dtype=float)
        cross_times = np.array([c[1] for c in crossings], dtype=float)
        # Number of completed laps at each timestamp
        idx = np.searchsorted(cross_times, active_t, side="right")
        lap_base = np.where(idx > 0, cross_laps[np.maximum(idx - 1, 0)], 0.0)

        # Smooth wrap-around near the Start/Finish line so progress stays monotonic
        for k in range(len(active_t)):
            t_k = active_t[k]
            f_k = frac[k]
            c_idx = idx[k]
            # Just before crossing finish line but fraction already wrapped past 0
            if c_idx < len(cross_times) and (cross_times[c_idx] - t_k) <= 4.0 and f_k < 0.2:
                lap_base[k] = cross_laps[c_idx]
            # Just after crossing finish line but fraction hasn't wrapped yet
            elif c_idx > 0 and (t_k - cross_times[c_idx - 1]) <= 4.0 and f_k > 0.8:
                lap_base[k] = max(0.0, cross_laps[c_idx - 1] - 1.0)

    raw_prog = lap_base + frac
    # Cars sitting on the standing grid behind the Start/Finish line have frac ~ 0.95-0.99;
    # clamp those to 0.0 until they cross Start/Finish so the initial order matches GridPosition.
    on_grid_mask = (lap_base == 0.0) & (frac > 0.75) & (active_t <= lap1_start + 5.0)
    raw_prog = np.where(on_grid_mask, 0.0, raw_prog)
    # Enforce non-decreasing progress along active frames (handles pit/GPS jitter)
    raw_prog = np.maximum.accumulate(raw_prog)
    progress[active_mask] = raw_prog
    return progress


def get_replay_data(
    year: int, round_number: int, session_name: str = "Race"
) -> ReplayResponse:
    entry = get_or_load_session(year, round_number, session_name)
    if entry.replay_data is not None:
        return entry.replay_data

    session = entry.session

    tf, norm_track, _, _, _, _ = build_track_context(
        session, year, round_number, session_name
    )
    track_s = _compute_track_arc_fractions(norm_track)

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

    # Determine replay start/end in SessionTime seconds.
    # Use Lap 1 (Time - LapTime) for exact Lights Out so we skip the formation lap.
    t_starts: list[float] = []
    t_ends: list[float] = []

    if laps is not None and not laps.empty:
        lap1 = laps[laps["LapNumber"] == 1]
        if not lap1.empty:
            valid_lap1 = lap1.dropna(subset=["Time", "LapTime"])
            if not valid_lap1.empty:
                lights_out = (valid_lap1["Time"] - valid_lap1["LapTime"]).dt.total_seconds()
                t_starts.append(float(lights_out.median()))
            else:
                valid_l1_starts = lap1["LapStartTime"].dropna()
                if not valid_l1_starts.empty:
                    t_starts.append(float(valid_l1_starts.median().total_seconds()))

        if not t_starts:
            valid_starts = laps["LapStartTime"].dropna()
            if not valid_starts.empty:
                t_starts.append(float(valid_starts.min().total_seconds()))

        valid_ends = laps["Time"].dropna()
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

        order_idx = np.argsort(t_vals)
        t_vals = t_vals[order_idx]
        norm_xy = norm_xy[order_idx]

        x_interp = np.interp(grid, t_vals, norm_xy[:, 0])
        y_interp = np.interp(grid, t_vals, norm_xy[:, 1])
        driver_tracks.append((x_interp, y_interp, float(t_vals[0]), float(t_vals[-1])))

    # Precompute each driver's lap crossings, grid position, and continuous 1s progress
    driver_grid_pos: list[int] = []
    driver_progress: list[np.ndarray] = []
    driver_valid_prog_curves: list[tuple[np.ndarray, np.ndarray]] = []

    for drv_idx, drv_obj in enumerate(drivers):
        drv_str = drv_obj.driverNumber
        grid_p = len(drivers) + drv_idx + 1
        try:
            drv_info = session.get_driver(drv_str)
            gp_val = drv_info.get("GridPosition")
            if gp_val is not None and not pd.isna(gp_val):
                gp_int = int(gp_val)
                if gp_int > 0:
                    grid_p = gp_int
        except Exception:
            pass
        driver_grid_pos.append(grid_p)

        crossings: list[tuple[int, float]] = []
        if laps is not None and not laps.empty:
            drv_laps = laps[laps["DriverNumber"].astype(str) == drv_str]
            for _, lrow in drv_laps.iterrows():
                lnum = lrow.get("LapNumber")
                ltime = lrow.get("Time")
                if (
                    lnum is not None
                    and ltime is not None
                    and not pd.isna(lnum)
                    and not pd.isna(ltime)
                ):
                    crossings.append((int(lnum), float(ltime.total_seconds())))
        crossings.sort(key=lambda item: item[0])

        x_arr, y_arr, d_start, d_end = driver_tracks[drv_idx]
        prog = _compute_driver_progress(
            x_arr, y_arr, grid, norm_track, track_s, crossings, d_start, d_end, t_start
        )
        driver_progress.append(prog)

        valid_mask = ~np.isnan(prog)
        if np.any(valid_mask):
            driver_valid_prog_curves.append((prog[valid_mask], grid[valid_mask]))
        else:
            driver_valid_prog_curves.append((np.array([]), np.array([])))

    positions: list[list[list[float] | None]] = []
    order: list[list[int]] = []
    intervals: list[list[float | None]] = []
    fractions: list[list[float | None]] = []
    current_laps: list[list[int]] = []

    for f_idx in range(frame_count):
        t_val = float(grid[f_idx])
        frame_row: list[list[float] | None] = []
        frame_fracs: list[float | None] = []
        frame_laps: list[int] = []
        standings_keys: list[tuple[int, float, int, int]] = []

        for d_idx, (x_arr, y_arr, d_start, d_end) in enumerate(driver_tracks):
            if len(x_arr) == 0 or t_val < d_start or t_val > d_end + 5.0:
                frame_row.append(None)
                frame_fracs.append(None)
                p_val = driver_progress[d_idx][f_idx]
                frame_laps.append(max(1, int(p_val) + 1) if not np.isnan(p_val) else 1)
                standings_keys.append((1, 0.0, driver_grid_pos[d_idx], d_idx))
            else:
                frame_row.append(
                    [round(float(x_arr[f_idx]), 1), round(float(y_arr[f_idx]), 1)]
                )
                p_val = driver_progress[d_idx][f_idx]
                prog_val = float(p_val) if not np.isnan(p_val) else 0.0
                frame_fracs.append(round(prog_val % 1.0, 4))
                frame_laps.append(max(1, int(prog_val) + 1))
                standings_keys.append((0, -prog_val, driver_grid_pos[d_idx], d_idx))

        positions.append(frame_row)
        fractions.append(frame_fracs)
        current_laps.append(frame_laps)
        standings_keys.sort()
        frame_order = [item[3] for item in standings_keys]
        frame_intervals: list[float | None] = []

        for pos_idx, d_idx in enumerate(frame_order):
            if pos_idx == 0 or frame_row[d_idx] is None:
                frame_intervals.append(None)
                continue

            ahead_idx = frame_order[pos_idx - 1]
            cur_prog = driver_progress[d_idx][f_idx]
            ahead_prog = driver_progress[ahead_idx][f_idx]

            if np.isnan(cur_prog) or np.isnan(ahead_prog):
                frame_intervals.append(None)
                continue

            prog_diff = float(ahead_prog - cur_prog)
            if prog_diff >= 1.0:
                frame_intervals.append(float(-int(prog_diff)))
                continue

            ahead_p_curve, ahead_t_curve = driver_valid_prog_curves[ahead_idx]
            if len(ahead_p_curve) < 2 or cur_prog < ahead_p_curve[0]:
                frame_intervals.append(0.0)
                continue

            # Exact time when the car ahead passed the trailing car's current track position
            t_ahead_at_cur = float(np.interp(cur_prog, ahead_p_curve, ahead_t_curve))
            gap_sec = max(0.0, t_val - t_ahead_at_cur)
            frame_intervals.append(round(gap_sec, 3))

        order.append(frame_order)
        intervals.append(frame_intervals)

    result = ReplayResponse(
        year=year,
        roundNumber=round_number,
        sessionName=_safe_str(session.name, session_name),
        stepSeconds=step_seconds,
        durationSeconds=round(duration, 1),
        frameCount=frame_count,
        drivers=drivers,
        positions=positions,
        order=order,
        intervals=intervals,
        fractions=fractions,
        currentLaps=current_laps,
    )
    entry.replay_data = result
    return result
