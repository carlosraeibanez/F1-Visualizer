from __future__ import annotations

from dataclasses import dataclass
from typing import Any

import fastf1
from fastf1.exceptions import DataNotLoadedError
import numpy as np
import pandas as pd
from pydantic import BaseModel

from services.session_buffer import get_or_load_session


class TrackPoint(BaseModel):
    x: float
    y: float
    sector: int


class PitPoint(BaseModel):
    x: float
    y: float
    labelX: float | None = None
    labelY: float | None = None


class StartFinishMarker(BaseModel):
    x: float
    y: float
    nx: float
    ny: float
    labelX: float | None = None
    labelY: float | None = None


class SectorLabel(BaseModel):
    sector: int
    label: str
    x: float
    y: float


@dataclass
class TrackTransform:
    rotation_deg: float
    min_x: float
    min_y: float
    scale: float
    offset_x: float
    offset_y: float
    view_width: float
    view_height: float


def apply_track_transform(raw_xy: np.ndarray, tf: TrackTransform) -> np.ndarray:
    rot = _rotate_xy(raw_xy, tf.rotation_deg)
    rot[:, 1] = -rot[:, 1]
    out = np.empty_like(rot)
    out[:, 0] = (rot[:, 0] - tf.min_x) * tf.scale + tf.offset_x
    out[:, 1] = (rot[:, 1] - tf.min_y) * tf.scale + tf.offset_y
    return out


class TrackLayoutResponse(BaseModel):
    year: int
    roundNumber: int
    sessionName: str
    eventName: str
    circuitName: str
    country: str
    location: str
    rotation: float
    viewBoxWidth: float
    viewBoxHeight: float
    points: list[TrackPoint]
    pitLanePoints: list[PitPoint]
    startFinish: StartFinishMarker
    pitEntrance: PitPoint | None = None
    pitExit: PitPoint | None = None
    sectorLabels: list[SectorLabel]


def _rotate_xy(xy: np.ndarray, rotation_deg: float) -> np.ndarray:
    angle = np.deg2rad(rotation_deg)
    rot_mat = np.array(
        [
            [np.cos(angle), np.sin(angle)],
            [-np.sin(angle), np.cos(angle)],
        ]
    )
    return xy @ rot_mat


def _safe_str(value: Any, default: str = "") -> str:
    if value is None or pd.isna(value):
        return default
    return str(value)


def _find_closest_xy(pos_df: pd.DataFrame, target_time: pd.Timestamp | pd.Timedelta) -> np.ndarray | None:
    if pos_df.empty or pd.isna(target_time):
        return None
    time_col = "SessionTime" if "SessionTime" in pos_df.columns else "Time"
    diffs = (pos_df[time_col] - target_time).abs()
    idx = diffs.idxmin()
    row = pos_df.loc[idx]
    x_val, y_val = row.get("X"), row.get("Y")
    if pd.isna(x_val) or pd.isna(y_val):
        return None
    return np.array([[float(x_val), float(y_val)]], dtype=float)


def _extract_pit_data(
    session: fastf1.core.Session,
) -> tuple[np.ndarray | None, np.ndarray | None, np.ndarray | None]:
    """Return (pit_entrance_xy, pit_exit_xy, pit_lane_xy) in raw FastF1 coordinates."""
    laps = session.laps
    if laps is None or laps.empty:
        return None, None, None

    pos_data_map = getattr(session, "pos_data", None)
    if not pos_data_map:
        return None, None, None

    # Prefer a clean pit-in followed by pit-out for the same driver
    in_laps = laps[laps["PitInTime"].notna()]
    for _, in_lap in in_laps.iterrows():
        driver_num = str(in_lap.get("DriverNumber", ""))
        if driver_num not in pos_data_map:
            continue
        driver_pos = pos_data_map[driver_num].dropna(subset=["X", "Y"])
        if driver_pos.empty:
            continue

        pit_in_time = in_lap["PitInTime"]
        next_lap_num = in_lap["LapNumber"] + 1
        matching_out = laps[
            (laps["DriverNumber"] == in_lap["DriverNumber"])
            & (laps["LapNumber"] == next_lap_num)
            & (laps["PitOutTime"].notna())
        ]
        if matching_out.empty:
            continue

        pit_out_time = matching_out.iloc[0]["PitOutTime"]
        if pd.isna(pit_out_time) or pit_out_time <= pit_in_time:
            continue

        entrance_xy = _find_closest_xy(driver_pos, pit_in_time)
        exit_xy = _find_closest_xy(driver_pos, pit_out_time)

        time_col = "SessionTime" if "SessionTime" in driver_pos.columns else "Time"
        pit_segment = driver_pos[
            (driver_pos[time_col] >= pit_in_time)
            & (driver_pos[time_col] <= pit_out_time)
        ]
        pit_lane_xy = (
            pit_segment[["X", "Y"]].to_numpy(dtype=float)
            if len(pit_segment) >= 2
            else None
        )
        if entrance_xy is not None and exit_xy is not None:
            return entrance_xy, exit_xy, pit_lane_xy

    # Fallback: independent pit-in and pit-out markers if no paired stop was found
    entrance_xy = None
    exit_xy = None
    for _, in_lap in in_laps.iterrows():
        driver_num = str(in_lap.get("DriverNumber", ""))
        if driver_num in pos_data_map:
            driver_pos = pos_data_map[driver_num].dropna(subset=["X", "Y"])
            entrance_xy = _find_closest_xy(driver_pos, in_lap["PitInTime"])
            if entrance_xy is not None:
                break

    out_laps = laps[laps["PitOutTime"].notna()]
    for _, out_lap in out_laps.iterrows():
        driver_num = str(out_lap.get("DriverNumber", ""))
        if driver_num in pos_data_map:
            driver_pos = pos_data_map[driver_num].dropna(subset=["X", "Y"])
            exit_xy = _find_closest_xy(driver_pos, out_lap["PitOutTime"])
            if exit_xy is not None:
                break

    return entrance_xy, exit_xy, None


def build_track_context(
    session: fastf1.core.Session, year: int, round_number: int, session_name: str
) -> tuple[
    TrackTransform,
    np.ndarray,
    np.ndarray,
    np.ndarray | None,
    np.ndarray | None,
    np.ndarray | None,
]:
    try:
        laps = session.laps
    except DataNotLoadedError as exc:
        raise ValueError(
            f"Session telemetry is not available yet for {year} Round {round_number} ({session_name})."
        ) from exc

    if laps is None or laps.empty:
        raise ValueError(
            f"No lap data available for {year} Round {round_number} ({session_name})."
        )

    # Pick fastest lap first, or fall back to any lap with valid position telemetry
    candidate_laps = []
    fastest = laps.pick_fastest()
    if fastest is not None:
        candidate_laps.append(fastest)

    valid_laps = laps.dropna(subset=["LapTime"])
    for _, row in valid_laps.head(10).iterrows():
        candidate_laps.append(row)

    pos_df = pd.DataFrame()
    chosen_lap = None
    for cand in candidate_laps:
        try:
            df = cand.get_pos_data().dropna(subset=["X", "Y"])
        except Exception:
            continue
        if len(df) >= 30:
            pos_df = df
            chosen_lap = cand
            break

    if pos_df.empty or chosen_lap is None:
        raise ValueError(
            f"No position telemetry available for {year} Round {round_number} ({session_name})."
        )

    rotation_deg = 0.0
    try:
        circuit_info = session.get_circuit_info()
        if circuit_info is not None and circuit_info.rotation is not None:
            rotation_deg = float(circuit_info.rotation)
    except Exception:
        rotation_deg = 0.0

    # Determine sector index for every sample in pos_df
    s1_time = chosen_lap.get("Sector1Time")
    s2_time = chosen_lap.get("Sector2Time")
    sectors = np.ones(len(pos_df), dtype=int)

    if (
        s1_time is not None
        and s2_time is not None
        and pd.notna(s1_time)
        and pd.notna(s2_time)
        and "Time" in pos_df.columns
    ):
        s1_end = s1_time
        s2_end = s1_time + s2_time
        times = pos_df["Time"].to_numpy()
        sectors = np.where(
            times <= s1_end,
            1,
            np.where(times <= s2_end, 2, 3),
        )
    else:
        n = len(pos_df)
        sectors[n // 3 : (2 * n) // 3] = 2
        sectors[(2 * n) // 3 :] = 3

    raw_xy = pos_df[["X", "Y"]].to_numpy(dtype=float)

    # Downsample to ~360 points while preserving start, end, and sector boundaries
    total = len(raw_xy)
    if total > 360:
        step = max(1, total // 360)
        indices = list(range(0, total, step))
        if indices[-1] != total - 1:
            indices.append(total - 1)
        raw_xy = raw_xy[indices]
        sectors = sectors[indices]

    rot_xy = _rotate_xy(raw_xy, rotation_deg)
    # Flip Y so top-down SVG coordinates match map orientation
    rot_xy[:, 1] = -rot_xy[:, 1]

    # Extract pit entrance, pit exit, and pit lane path
    raw_entrance, raw_exit, raw_pit_lane = _extract_pit_data(session)

    def transform_optional(arr: np.ndarray | None) -> np.ndarray | None:
        if arr is None or len(arr) == 0:
            return None
        r = _rotate_xy(arr, rotation_deg)
        r[:, 1] = -r[:, 1]
        return r

    rot_entrance = transform_optional(raw_entrance)
    rot_exit = transform_optional(raw_exit)
    rot_pit_lane = transform_optional(raw_pit_lane)

    if rot_pit_lane is not None and len(rot_pit_lane) > 120:
        step = max(1, len(rot_pit_lane) // 120)
        idx = list(range(0, len(rot_pit_lane), step))
        if idx[-1] != len(rot_pit_lane) - 1:
            idx.append(len(rot_pit_lane) - 1)
        rot_pit_lane = rot_pit_lane[idx]

    # Compute bounding box across track + pit lane
    all_arrays = [rot_xy]
    if rot_pit_lane is not None:
        all_arrays.append(rot_pit_lane)
    if rot_entrance is not None:
        all_arrays.append(rot_entrance)
    if rot_exit is not None:
        all_arrays.append(rot_exit)
    combined = np.vstack(all_arrays)

    min_x, min_y = combined.min(axis=0)
    max_x, max_y = combined.max(axis=0)
    span_x = max(float(max_x - min_x), 1.0)
    span_y = max(float(max_y - min_y), 1.0)

    view_width = 1000.0
    padding = 95.0
    inner_w = view_width - 2 * padding
    scale = inner_w / span_x
    view_height = span_y * scale + 2 * padding

    # If track is very tall, cap aspect ratio nicely by scaling to max height 760
    if view_height > 760.0:
        view_height = 760.0
        inner_h = view_height - 2 * padding
        scale = min(inner_w / span_x, inner_h / span_y)

    actual_w = span_x * scale
    actual_h = span_y * scale
    offset_x = (view_width - actual_w) / 2.0
    offset_y = (view_height - actual_h) / 2.0

    tf = TrackTransform(
        rotation_deg=rotation_deg,
        min_x=float(min_x),
        min_y=float(min_y),
        scale=float(scale),
        offset_x=float(offset_x),
        offset_y=float(offset_y),
        view_width=float(view_width),
        view_height=float(view_height),
    )

    def norm_xy(arr: np.ndarray) -> np.ndarray:
        out = np.empty_like(arr)
        out[:, 0] = (arr[:, 0] - min_x) * scale + offset_x
        out[:, 1] = (arr[:, 1] - min_y) * scale + offset_y
        return out

    norm_track = norm_xy(rot_xy)
    norm_pit_lane = norm_xy(rot_pit_lane) if rot_pit_lane is not None else None
    norm_entrance = norm_xy(rot_entrance) if rot_entrance is not None else None
    norm_exit = norm_xy(rot_exit) if rot_exit is not None else None

    return tf, norm_track, sectors, norm_pit_lane, norm_entrance, norm_exit


def get_track_layout(
    year: int, round_number: int, session_name: str = "Race"
) -> TrackLayoutResponse:
    entry = get_or_load_session(year, round_number, session_name)
    if entry.track_layout is not None:
        return entry.track_layout

    session = entry.session

    tf, norm_track, sectors, norm_pit_lane, norm_entrance, norm_exit = (
        build_track_context(session, year, round_number, session_name)
    )
    view_width = tf.view_width
    view_height = tf.view_height
    rotation_deg = tf.rotation_deg

    points = [
        TrackPoint(x=round(float(p[0]), 2), y=round(float(p[1]), 2), sector=int(s))
        for p, s in zip(norm_track, sectors)
    ]

    pit_lane_points = (
        [PitPoint(x=round(float(p[0]), 2), y=round(float(p[1]), 2)) for p in norm_pit_lane]
        if norm_pit_lane is not None
        else []
    )

    # Collect all obstacle points (track + pit lane) for collision-free label placement
    obstacle_pts = (
        np.vstack([norm_track, norm_pit_lane])
        if norm_pit_lane is not None and len(norm_pit_lane) > 0
        else norm_track
    )
    placed_boxes: list[tuple[float, float, float, float]] = []

    def find_clear_label_pos(
        anchor: np.ndarray,
        half_w: float,
        half_h: float,
        preferred_dirs: list[np.ndarray] | None = None,
    ) -> tuple[float, float]:
        dirs: list[np.ndarray] = list(preferred_dirs or [])
        for deg in range(0, 360, 20):
            rad = np.deg2rad(deg)
            dirs.append(np.array([np.cos(rad), np.sin(rad)], dtype=float))

        min_clearance = 22.0
        best_clear: tuple[float, float, float] | None = None  # (dist_from_anchor, cx, cy)
        best_fallback_score = -1e9
        best_x = float(np.clip(anchor[0], half_w + 10.0, view_width - half_w - 10.0))
        best_y = float(np.clip(anchor[1], half_h + 10.0, view_height - half_h - 10.0))

        for radius in (55.0, 75.0, 98.0, 125.0, 155.0):
            for d in dirs:
                d_norm = float(np.linalg.norm(d))
                if d_norm == 0:
                    continue
                u = d / d_norm
                cx = float(np.clip(anchor[0] + u[0] * radius, half_w + 10.0, view_width - half_w - 10.0))
                cy = float(np.clip(anchor[1] + u[1] * radius, half_h + 10.0, view_height - half_h - 10.0))

                dx = np.maximum(np.abs(obstacle_pts[:, 0] - cx) - half_w, 0.0)
                dy = np.maximum(np.abs(obstacle_pts[:, 1] - cy) - half_h, 0.0)
                min_track_dist = float(np.min(np.sqrt(dx * dx + dy * dy)))

                overlaps_label = False
                for bx, by, bhw, bhh in placed_boxes:
                    if abs(cx - bx) < (half_w + bhw + 10.0) and abs(cy - by) < (half_h + bhh + 10.0):
                        overlaps_label = True
                        break

                dist_from_anchor = float(np.hypot(cx - anchor[0], cy - anchor[1]))

                if min_track_dist >= min_clearance and not overlaps_label:
                    if best_clear is None or dist_from_anchor < best_clear[0]:
                        best_clear = (dist_from_anchor, cx, cy)
                else:
                    fallback_score = min_track_dist - (300.0 if overlaps_label else 0.0) - 0.05 * dist_from_anchor
                    if fallback_score > best_fallback_score:
                        best_fallback_score = fallback_score
                        best_x, best_y = cx, cy

        if best_clear is not None:
            best_x, best_y = best_clear[1], best_clear[2]

        placed_boxes.append((best_x, best_y, half_w, half_h))
        return round(best_x, 2), round(best_y, 2)

    # Start/finish line normal vector at index 0
    p0 = norm_track[0]
    p1 = norm_track[min(3, len(norm_track) - 1)]
    tangent = p1 - p0
    t_len = float(np.linalg.norm(tangent)) or 1.0
    tx, ty = tangent[0] / t_len, tangent[1] / t_len
    # Perpendicular unit vector
    nx, ny = -ty, tx
    sf_lx, sf_ly = find_clear_label_pos(
        p0,
        half_w=48.0,
        half_h=11.0,
        preferred_dirs=[np.array([nx, ny]), np.array([-nx, -ny])],
    )

    start_finish = StartFinishMarker(
        x=round(float(p0[0]), 2),
        y=round(float(p0[1]), 2),
        nx=round(float(nx), 4),
        ny=round(float(ny), 4),
        labelX=sf_lx,
        labelY=sf_ly,
    )

    pit_entrance = None
    if norm_entrance is not None:
        pe_anchor = norm_entrance[0]
        pe_lx, pe_ly = find_clear_label_pos(pe_anchor, half_w=44.0, half_h=10.0)
        pit_entrance = PitPoint(
            x=round(float(pe_anchor[0]), 2),
            y=round(float(pe_anchor[1]), 2),
            labelX=pe_lx,
            labelY=pe_ly,
        )

    pit_exit = None
    if norm_exit is not None:
        px_anchor = norm_exit[0]
        px_lx, px_ly = find_clear_label_pos(px_anchor, half_w=34.0, half_h=10.0)
        pit_exit = PitPoint(
            x=round(float(px_anchor[0]), 2),
            y=round(float(px_anchor[1]), 2),
            labelX=px_lx,
            labelY=px_ly,
        )

    # Place Sector 1, 2, 3 labels clearly outside the track near each sector's midpoint
    centroid = norm_track.mean(axis=0)
    sector_labels: list[SectorLabel] = []
    for sec in (1, 2, 3):
        sec_pts = norm_track[sectors == sec]
        if len(sec_pts) == 0:
            continue
        mid = sec_pts[len(sec_pts) // 2]
        outward = mid - centroid
        sl_x, sl_y = find_clear_label_pos(
            mid,
            half_w=34.0,
            half_h=11.0,
            preferred_dirs=[outward, -outward],
        )
        sector_labels.append(
            SectorLabel(
                sector=sec,
                label=f"Sector {sec}",
                x=sl_x,
                y=sl_y,
            )
        )

    event = session.event
    result = TrackLayoutResponse(
        year=year,
        roundNumber=round_number,
        sessionName=_safe_str(session.name, session_name),
        eventName=_safe_str(event.get("EventName"), f"Round {round_number}"),
        circuitName=_safe_str(event.get("Location"), _safe_str(event.get("EventName"))),
        country=_safe_str(event.get("Country")),
        location=_safe_str(event.get("Location")),
        rotation=round(rotation_deg, 2),
        viewBoxWidth=round(view_width, 2),
        viewBoxHeight=round(view_height, 2),
        points=points,
        pitLanePoints=pit_lane_points,
        startFinish=start_finish,
        pitEntrance=pit_entrance,
        pitExit=pit_exit,
        sectorLabels=sector_labels,
    )
    entry.track_layout = result
    return result
