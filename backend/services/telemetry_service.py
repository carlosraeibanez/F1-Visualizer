from __future__ import annotations

from typing import Any

import fastf1
from fastf1.exceptions import DataNotLoadedError
import numpy as np
import pandas as pd
from pydantic import BaseModel

from services.replay_service import _resolve_team_color, _safe_str
from services.session_buffer import get_or_load_session


class LapOption(BaseModel):
    lapNumber: int
    lapTime: str | None = None
    compound: str | None = None


class TelemetryDriverInfo(BaseModel):
    driverNumber: str
    abbreviation: str
    fullName: str
    teamName: str
    teamColor: str
    fastestLapNumber: int | None = None
    fastestLapTime: str | None = None
    availableLaps: list[LapOption]


class SelectedLapSummary(BaseModel):
    driverNumber: str
    abbreviation: str
    teamColor: str
    lapNumber: int
    lapTime: str | None = None
    sector1Time: str | None = None
    sector2Time: str | None = None
    sector3Time: str | None = None
    compound: str | None = None
    tyreLife: int | None = None


class TelemetryPoint(BaseModel):
    distance: float
    speed1: float
    speed2: float
    throttle1: float
    throttle2: float
    brake1: int
    brake2: int
    gear1: int
    gear2: int
    rpm1: float
    rpm2: float
    drs1: int
    drs2: int
    delta: float


class TelemetryComparisonResponse(BaseModel):
    year: int
    roundNumber: int
    sessionName: str
    eventName: str
    country: str
    location: str
    sector1EndDistance: float
    sector2EndDistance: float
    drivers: list[TelemetryDriverInfo]
    driver1: SelectedLapSummary
    driver2: SelectedLapSummary
    points: list[TelemetryPoint]


def _format_lap_time(td: Any) -> str | None:
    if td is None or pd.isna(td):
        return None
    total_sec = float(td.total_seconds())
    if total_sec <= 0:
        return None
    mins = int(total_sec // 60)
    rem = total_sec - mins * 60
    if mins > 0:
        return f"{mins}:{rem:06.3f}"
    return f"{rem:.3f}"


def _pick_driver_lap(
    session_laps: pd.DataFrame, abbr: str, requested_lap: int | None
) -> pd.Series:
    drv_laps = session_laps.pick_drivers(abbr)
    if drv_laps.empty:
        raise ValueError(f"No laps found for driver {abbr}.")

    if requested_lap is not None:
        matched = drv_laps[drv_laps["LapNumber"] == requested_lap]
        if not matched.empty:
            return matched.iloc[0]

    fastest = drv_laps.pick_fastest()
    if fastest is not None:
        return fastest

    valid = drv_laps.dropna(subset=["LapTime"])
    if not valid.empty:
        return valid.iloc[0]
    return drv_laps.iloc[0]


def _extract_lap_channels(lap: pd.Series) -> dict[str, np.ndarray]:
    tel = lap.get_car_data().add_distance()
    tel = tel.dropna(subset=["Distance", "Speed", "Time"])
    if len(tel) < 10:
        raise ValueError(
            f"Insufficient car telemetry for {lap.get('Driver', '')} lap {lap.get('LapNumber', '')}."
        )

    dist = tel["Distance"].to_numpy(dtype=float)
    time_s = tel["Time"].dt.total_seconds().to_numpy(dtype=float)
    speed = tel["Speed"].to_numpy(dtype=float)
    throttle = (
        tel["Throttle"].fillna(0).to_numpy(dtype=float)
        if "Throttle" in tel.columns
        else np.zeros_like(dist)
    )
    brake = (
        tel["Brake"].fillna(False).astype(int).to_numpy(dtype=int)
        if "Brake" in tel.columns
        else np.zeros_like(dist, dtype=int)
    )
    gear = (
        tel["nGear"].fillna(0).to_numpy(dtype=float)
        if "nGear" in tel.columns
        else np.zeros_like(dist)
    )
    rpm = (
        tel["RPM"].fillna(0).to_numpy(dtype=float)
        if "RPM" in tel.columns
        else np.zeros_like(dist)
    )
    drs = (
        tel["DRS"].fillna(0).to_numpy(dtype=float)
        if "DRS" in tel.columns
        else np.zeros_like(dist)
    )

    order = np.argsort(dist)
    return {
        "dist": dist[order],
        "time": time_s[order],
        "speed": speed[order],
        "throttle": throttle[order],
        "brake": brake[order],
        "gear": gear[order],
        "rpm": rpm[order],
        "drs": drs[order],
    }


def get_telemetry_comparison(
    year: int,
    round_number: int,
    session_name: str = "Race",
    driver1_abbr: str | None = None,
    driver2_abbr: str | None = None,
    lap1_num: int | None = None,
    lap2_num: int | None = None,
) -> TelemetryComparisonResponse:
    entry = get_or_load_session(year, round_number, session_name)
    cache_key = (driver1_abbr, driver2_abbr, lap1_num, lap2_num)
    if cache_key in entry.telemetry_cache:
        return entry.telemetry_cache[cache_key]

    session = entry.session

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

    drivers: list[TelemetryDriverInfo] = []
    fastest_order: list[tuple[float, str]] = []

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

        drv_laps = laps[laps["DriverNumber"].astype(str) == drv_str].sort_values("LapNumber")
        available_laps: list[LapOption] = []
        for _, lrow in drv_laps.iterrows():
            lnum = lrow.get("LapNumber")
            if lnum is None or pd.isna(lnum):
                continue
            comp = lrow.get("Compound")
            available_laps.append(
                LapOption(
                    lapNumber=int(lnum),
                    lapTime=_format_lap_time(lrow.get("LapTime")),
                    compound=_safe_str(comp) if comp is not None and not pd.isna(comp) else None,
                )
            )

        fastest_lap_num: int | None = None
        fastest_lap_str: str | None = None
        valid_timed = drv_laps.dropna(subset=["LapTime"])
        if not valid_timed.empty:
            best_row = valid_timed.loc[valid_timed["LapTime"].idxmin()]
            fastest_lap_num = int(best_row["LapNumber"])
            fastest_lap_str = _format_lap_time(best_row["LapTime"])
            fastest_order.append((float(best_row["LapTime"].total_seconds()), abbr))

        drivers.append(
            TelemetryDriverInfo(
                driverNumber=drv_str,
                abbreviation=abbr,
                fullName=full_name,
                teamName=team_name,
                teamColor=team_color,
                fastestLapNumber=fastest_lap_num,
                fastestLapTime=fastest_lap_str,
                availableLaps=available_laps,
            )
        )

    if len(drivers) < 2:
        raise ValueError("Need at least two drivers with lap data for telemetry comparison.")

    fastest_order.sort(key=lambda item: item[0])
    default_d1 = fastest_order[0][1] if len(fastest_order) >= 1 else drivers[0].abbreviation
    default_d2 = fastest_order[1][1] if len(fastest_order) >= 2 else drivers[1].abbreviation

    d1_abbr = driver1_abbr or default_d1
    d2_abbr = driver2_abbr or (default_d2 if default_d2 != d1_abbr else drivers[1].abbreviation)

    lap1 = _pick_driver_lap(laps, d1_abbr, lap1_num)
    lap2 = _pick_driver_lap(laps, d2_abbr, lap2_num)

    ch1 = _extract_lap_channels(lap1)
    ch2 = _extract_lap_channels(lap2)

    max_dist = min(float(ch1["dist"][-1]), float(ch2["dist"][-1]))
    min_dist = max(float(ch1["dist"][0]), float(ch2["dist"][0]))
    if max_dist <= min_dist:
        raise ValueError("Selected laps do not have overlapping distance telemetry.")

    grid = np.linspace(min_dist, max_dist, 280)

    # Compute sector distance boundaries from Driver 1's sector times
    s1_td = lap1.get("Sector1Time")
    s2_td = lap1.get("Sector2Time")
    if (
        s1_td is not None
        and s2_td is not None
        and not pd.isna(s1_td)
        and not pd.isna(s2_td)
    ):
        s1_sec = float(s1_td.total_seconds())
        s2_end_sec = s1_sec + float(s2_td.total_seconds())
        t1_sorted_idx = np.argsort(ch1["time"])
        t1_s = ch1["time"][t1_sorted_idx]
        d1_s = ch1["dist"][t1_sorted_idx]
        s1_end_dist = float(np.interp(s1_sec, t1_s, d1_s))
        s2_end_dist = float(np.interp(s2_end_sec, t1_s, d1_s))
    else:
        span_d = max_dist - min_dist
        s1_end_dist = min_dist + span_d / 3.0
        s2_end_dist = min_dist + (2.0 * span_d) / 3.0

    t1 = np.interp(grid, ch1["dist"], ch1["time"])
    t2 = np.interp(grid, ch2["dist"], ch2["time"])
    delta = t1 - t2

    s1 = np.interp(grid, ch1["dist"], ch1["speed"])
    s2 = np.interp(grid, ch2["dist"], ch2["speed"])
    th1 = np.interp(grid, ch1["dist"], ch1["throttle"])
    th2 = np.interp(grid, ch2["dist"], ch2["throttle"])
    b1 = np.interp(grid, ch1["dist"], ch1["brake"])
    b2 = np.interp(grid, ch2["dist"], ch2["brake"])
    g1 = np.interp(grid, ch1["dist"], ch1["gear"])
    g2 = np.interp(grid, ch2["dist"], ch2["gear"])
    r1 = np.interp(grid, ch1["dist"], ch1["rpm"])
    r2 = np.interp(grid, ch2["dist"], ch2["rpm"])
    d1_drs = np.interp(grid, ch1["dist"], ch1["drs"])
    d2_drs = np.interp(grid, ch2["dist"], ch2["drs"])

    points = [
        TelemetryPoint(
            distance=round(float(grid[i]), 1),
            speed1=round(float(s1[i]), 1),
            speed2=round(float(s2[i]), 1),
            throttle1=round(float(th1[i]), 1),
            throttle2=round(float(th2[i]), 1),
            brake1=int(round(float(b1[i]))),
            brake2=int(round(float(b2[i]))),
            gear1=int(round(float(g1[i]))),
            gear2=int(round(float(g2[i]))),
            rpm1=round(float(r1[i]), 0),
            rpm2=round(float(r2[i]), 0),
            drs1=1 if d1_drs[i] >= 10 else 0,
            drs2=1 if d2_drs[i] >= 10 else 0,
            delta=round(float(delta[i]), 3),
        )
        for i in range(len(grid))
    ]

    drv_map = {d.abbreviation: d for d in drivers}

    def build_summary(lap_row: pd.Series, abbr: str) -> SelectedLapSummary:
        d_info = drv_map.get(abbr)
        tyre_life = lap_row.get("TyreLife")
        comp = lap_row.get("Compound")
        return SelectedLapSummary(
            driverNumber=d_info.driverNumber if d_info else _safe_str(lap_row.get("DriverNumber")),
            abbreviation=abbr,
            teamColor=d_info.teamColor if d_info else "#E10600",
            lapNumber=int(lap_row["LapNumber"]),
            lapTime=_format_lap_time(lap_row.get("LapTime")),
            sector1Time=_format_lap_time(lap_row.get("Sector1Time")),
            sector2Time=_format_lap_time(lap_row.get("Sector2Time")),
            sector3Time=_format_lap_time(lap_row.get("Sector3Time")),
            compound=_safe_str(comp) if comp is not None and not pd.isna(comp) else None,
            tyreLife=int(tyre_life) if tyre_life is not None and not pd.isna(tyre_life) else None,
        )

    event = session.event
    result = TelemetryComparisonResponse(
        year=year,
        roundNumber=round_number,
        sessionName=_safe_str(session.name, session_name),
        eventName=_safe_str(event.get("EventName"), f"Round {round_number}"),
        country=_safe_str(event.get("Country")),
        location=_safe_str(event.get("Location")),
        sector1EndDistance=round(s1_end_dist, 1),
        sector2EndDistance=round(s2_end_dist, 1),
        drivers=drivers,
        driver1=build_summary(lap1, d1_abbr),
        driver2=build_summary(lap2, d2_abbr),
        points=points,
    )
    entry.telemetry_cache[cache_key] = result
    return result
