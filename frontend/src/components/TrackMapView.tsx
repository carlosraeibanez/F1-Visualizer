"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Loader2, MapPin } from "lucide-react";
import ReplaySidebar from "@/components/ReplaySidebar";
import { useReplayPlayback } from "@/components/ReplayPlaybackProvider";
import { fetchTrackLayout } from "@/lib/api";
import type {
  PitPoint,
  TrackLayoutResponse,
  TrackPoint,
} from "@/lib/types";

interface TrackMapViewProps {
  year: number;
  roundNumber: number;
  initialSession: string;
}

const SECTOR_COLORS: Record<
  number,
  { stroke: string; badgeBg: string; text: string }
> = {
  1: { stroke: "#E10600", badgeBg: "#2B0C0E", text: "#FCA5A5" },
  2: { stroke: "#38BDF8", badgeBg: "#0B2436", text: "#7DD3FC" },
  3: { stroke: "#FACC15", badgeBg: "#2D2508", text: "#FDE047" },
};

const SPEED_OPTIONS = [1, 2, 5, 10, 20];

function formatClock(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, "0")}:${String(secs).padStart(
      2,
      "0"
    )}`;
  }
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function buildSectorSegments(
  points: TrackPoint[]
): Array<{ sector: number; d: string }> {
  if (points.length < 2) return [];

  const segments: Array<{ sector: number; pts: TrackPoint[] }> = [];
  let currentSector = points[0].sector;
  let currentPts: TrackPoint[] = [points[0]];

  for (let i = 1; i < points.length; i++) {
    const pt = points[i];
    if (pt.sector !== currentSector) {
      currentPts.push(pt);
      segments.push({ sector: currentSector, pts: currentPts });
      currentSector = pt.sector;
      currentPts = [pt];
    } else {
      currentPts.push(pt);
    }
  }

  currentPts.push(points[0]);
  segments.push({ sector: currentSector, pts: currentPts });

  return segments.map((seg) => ({
    sector: seg.sector,
    d: seg.pts
      .map((p, idx) => `${idx === 0 ? "M" : "L"} ${p.x} ${p.y}`)
      .join(" "),
  }));
}

function buildTrackOutlinePath(points: TrackPoint[]): string {
  if (points.length < 2) return "";
  return (
    points.map((p, idx) => `${idx === 0 ? "M" : "L"} ${p.x} ${p.y}`).join(" ") +
    " Z"
  );
}

function buildPitLanePath(points: PitPoint[]): string {
  if (points.length < 2) return "";
  return points
    .map((p, idx) => `${idx === 0 ? "M" : "L"} ${p.x} ${p.y}`)
    .join(" ");
}

export default function TrackMapView({
  year,
  roundNumber,
  initialSession,
}: TrackMapViewProps) {
  const [sessionName] = useState<string>(initialSession);
  const [track, setTrack] = useState<TrackLayoutResponse | null>(null);
  const [loadingTrack, setLoadingTrack] = useState<boolean>(true);
  const [trackError, setTrackError] = useState<string | null>(null);

  const { replay, currentTime, ensureSessionLoaded } = useReplayPlayback();

  useEffect(() => {
    ensureSessionLoaded(year, roundNumber, sessionName);
  }, [year, roundNumber, sessionName, ensureSessionLoaded]);

  useEffect(() => {
    let active = true;

    async function loadTrack() {
      setLoadingTrack(true);
      setTrackError(null);

      try {
        const trackData = await fetchTrackLayout(year, roundNumber, sessionName);
        if (!active) return;
        setTrack(trackData);
      } catch (err) {
        if (!active) return;
        setTrack(null);
        setTrackError(
          err instanceof Error
            ? err.message
            : "Failed to load track layout from FastF1."
        );
      } finally {
        if (active) setLoadingTrack(false);
      }
    }

    loadTrack();
    return () => {
      active = false;
    };
  }, [year, roundNumber, sessionName]);

  const fullOutlinePath = useMemo(
    () => (track ? buildTrackOutlinePath(track.points) : ""),
    [track]
  );

  const sectorSegments = useMemo(
    () => (track ? buildSectorSegments(track.points) : []),
    [track]
  );

  const pitLanePath = useMemo(
    () => (track ? buildPitLanePath(track.pitLanePoints) : ""),
    [track]
  );

  // Interpolated [x, y] for all drivers at currentTime
  const driverPositions = useMemo(() => {
    if (!replay || replay.frameCount === 0) return [];
    const exactFrame = currentTime / replay.stepSeconds;
    const idx0 = Math.min(
      Math.max(0, Math.floor(exactFrame)),
      replay.frameCount - 1
    );
    const idx1 = Math.min(idx0 + 1, replay.frameCount - 1);
    const alpha = exactFrame - idx0;

    const frame0 = replay.positions[idx0];
    const frame1 = replay.positions[idx1];

    return replay.drivers.map((driver, dIdx) => {
      const p0 = frame0?.[dIdx] ?? null;
      const p1 = frame1?.[dIdx] ?? null;
      if (!p0) return { driver, pos: null as [number, number] | null };
      if (!p1 || idx0 === idx1) {
        return { driver, pos: p0 };
      }
      const x = p0[0] + (p1[0] - p0[0]) * alpha;
      const y = p0[1] + (p1[1] - p0[1]) * alpha;
      return { driver, pos: [x, y] as [number, number] };
    });
  }, [replay, currentTime]);

  return (
    <div className="min-h-screen bg-pit-bg text-slate-100">
      {/* Top Bar */}
      <header className="sticky top-0 z-20 border-b border-pit-border bg-pit-surface/90 backdrop-blur">
        <div className="flex w-full flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 rounded-lg border border-pit-border bg-pit-elevated px-3 py-1.5 text-xs font-semibold text-slate-200 transition hover:border-slate-500 hover:text-white"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Hub
            </Link>
            <div>
              <div className="flex items-center gap-2">
                <span className="rounded bg-pit-red/15 px-2 py-0.5 font-mono text-xs font-bold text-pit-red">
                  {year} · R{String(roundNumber).padStart(2, "0")}
                </span>
                <h1 className="text-sm font-bold text-white sm:text-base">
                  {track?.eventName ?? `Round ${roundNumber}`} — Live Track Replay
                </h1>
              </div>
              {track && (
                <p className="mt-0.5 flex items-center gap-1.5 text-xs text-pit-muted">
                  <MapPin className="h-3 w-3" />
                  {track.location}, {track.country} · {track.sessionName}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <span className="rounded-md bg-pit-red px-3 py-1.5 text-xs font-semibold text-white">
              Live Replay
            </span>
            <Link
              href={`/telemetry?year=${year}&round=${roundNumber}&session=${encodeURIComponent(sessionName)}`}
              className="rounded-md bg-pit-elevated px-3 py-1.5 text-xs font-semibold text-slate-300 transition hover:bg-pit-border hover:text-white"
            >
              Telemetry
            </Link>
          </div>
        </div>
      </header>

      {/* Split Layout: Left 2/3 = Track Map, Right 1/3 = Replay Controls & Drivers */}
      <main className="w-full px-4 py-4 sm:px-6">
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Left 2/3: Top-Down Track Layout + 20 Driver Circles */}
          <section className="flex flex-col lg:col-span-8">
            <div className="mb-2 flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold uppercase tracking-wider text-white">
                  Circuit Layout &amp; Sectors
                </h2>
                <p className="text-xs text-pit-muted">
                  Top-down FastF1 map with Sector 1–3, Start/Finish, Pit Entrance &amp; Exit
                </p>
              </div>
              {track && (
                <span className="rounded border border-pit-border bg-pit-elevated px-2 py-0.5 font-mono text-[11px] text-pit-muted">
                  Rot {track.rotation}°
                </span>
              )}
            </div>

            {loadingTrack ? (
              <div className="flex h-[calc(100vh-175px)] min-h-[540px] flex-col items-center justify-center gap-3 text-sm text-pit-muted">
                <Loader2 className="h-6 w-6 animate-spin text-pit-red" />
                <span>
                  Loading {year} Round {roundNumber} ({sessionName}) telemetry from FastF1...
                </span>
              </div>
            ) : trackError ? (
              <div className="flex h-[calc(100vh-175px)] min-h-[540px] flex-col items-center justify-center rounded-xl border border-rose-500/40 bg-rose-950/20 p-6 text-center">
                <p className="text-sm font-semibold text-rose-200">
                  Track layout unavailable for {sessionName}
                </p>
                <p className="mt-1.5 max-w-md text-xs text-rose-300/90">
                  {trackError}
                </p>
                <p className="mt-3 text-xs text-pit-muted">
                  Try switching the session above (e.g. Qualifying or Practice 1) if the Race has not occurred yet.
                </p>
              </div>
            ) : track ? (
              <>
                <svg
                  viewBox={`0 0 ${track.viewBoxWidth} ${track.viewBoxHeight}`}
                  className="h-[calc(100vh-175px)] min-h-[540px] w-full select-none"
                  role="img"
                  aria-label={`${track.eventName} top-down track map`}
                >
                  {/* Subtle track asphalt casing */}
                  <path
                    d={fullOutlinePath}
                    fill="none"
                    stroke="#1F2737"
                    strokeWidth={16}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />

                  {/* Pit lane path (when available) */}
                  {pitLanePath && (
                    <path
                      d={pitLanePath}
                      fill="none"
                      stroke="#94A3B8"
                      strokeWidth={4}
                      strokeDasharray="8 6"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      opacity={0.85}
                    />
                  )}

                  {/* Sector 1, 2, 3 colored segments */}
                  {sectorSegments.map((seg, i) => {
                    const style = SECTOR_COLORS[seg.sector] ?? SECTOR_COLORS[1];
                    return (
                      <path
                        key={`${seg.sector}-${i}`}
                        d={seg.d}
                        fill="none"
                        stroke={style.stroke}
                        strokeWidth={7}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    );
                  })}

                  {/* Start / Finish Line */}
                  <g>
                    <line
                      x1={track.startFinish.x - track.startFinish.nx * 20}
                      y1={track.startFinish.y - track.startFinish.ny * 20}
                      x2={track.startFinish.x + track.startFinish.nx * 20}
                      y2={track.startFinish.y + track.startFinish.ny * 20}
                      stroke="#FFFFFF"
                      strokeWidth={5}
                      strokeLinecap="round"
                    />
                    <line
                      x1={track.startFinish.x - track.startFinish.nx * 20}
                      y1={track.startFinish.y - track.startFinish.ny * 20}
                      x2={track.startFinish.x + track.startFinish.nx * 20}
                      y2={track.startFinish.y + track.startFinish.ny * 20}
                      stroke="#090B10"
                      strokeWidth={2}
                      strokeDasharray="4 4"
                    />
                    <line
                      x1={track.startFinish.x}
                      y1={track.startFinish.y}
                      x2={track.startFinish.labelX ?? track.startFinish.x}
                      y2={track.startFinish.labelY ?? track.startFinish.y - 36}
                      stroke="#94A3B8"
                      strokeWidth={1}
                      strokeDasharray="3 3"
                      opacity={0.75}
                    />
                    <g
                      transform={`translate(${
                        track.startFinish.labelX ?? track.startFinish.x
                      }, ${
                        track.startFinish.labelY ?? track.startFinish.y - 36
                      })`}
                    >
                      <rect
                        x={-48}
                        y={-11}
                        width={96}
                        height={22}
                        rx={5}
                        fill="#11151E"
                        stroke="#FFFFFF"
                        strokeWidth={1.2}
                      />
                      <text
                        textAnchor="middle"
                        y={3.5}
                        fill="#FFFFFF"
                        fontSize={11}
                        fontWeight={700}
                      >
                        Start / Finish
                      </text>
                    </g>
                  </g>

                  {/* Pit Entrance Marker */}
                  {track.pitEntrance && (
                    <g>
                      <line
                        x1={track.pitEntrance.x}
                        y1={track.pitEntrance.y}
                        x2={track.pitEntrance.labelX ?? track.pitEntrance.x}
                        y2={track.pitEntrance.labelY ?? track.pitEntrance.y + 34}
                        stroke="#10B981"
                        strokeWidth={1}
                        strokeDasharray="3 3"
                        opacity={0.75}
                      />
                      <circle
                        cx={track.pitEntrance.x}
                        cy={track.pitEntrance.y}
                        r={7}
                        fill="#10B981"
                        stroke="#07090D"
                        strokeWidth={2}
                      />
                      <g
                        transform={`translate(${
                          track.pitEntrance.labelX ?? track.pitEntrance.x
                        }, ${
                          track.pitEntrance.labelY ?? track.pitEntrance.y + 34
                        })`}
                      >
                        <rect
                          x={-44}
                          y={-10}
                          width={88}
                          height={20}
                          rx={4}
                          fill="#06281E"
                          stroke="#10B981"
                          strokeWidth={1}
                        />
                        <text
                          textAnchor="middle"
                          y={3.5}
                          fill="#6EE7B7"
                          fontSize={10.5}
                          fontWeight={700}
                        >
                          Pit Entrance
                        </text>
                      </g>
                    </g>
                  )}

                  {/* Pit Exit Marker */}
                  {track.pitExit && (
                    <g>
                      <line
                        x1={track.pitExit.x}
                        y1={track.pitExit.y}
                        x2={track.pitExit.labelX ?? track.pitExit.x}
                        y2={track.pitExit.labelY ?? track.pitExit.y - 34}
                        stroke="#F97316"
                        strokeWidth={1}
                        strokeDasharray="3 3"
                        opacity={0.75}
                      />
                      <circle
                        cx={track.pitExit.x}
                        cy={track.pitExit.y}
                        r={7}
                        fill="#F97316"
                        stroke="#07090D"
                        strokeWidth={2}
                      />
                      <g
                        transform={`translate(${
                          track.pitExit.labelX ?? track.pitExit.x
                        }, ${
                          track.pitExit.labelY ?? track.pitExit.y - 34
                        })`}
                      >
                        <rect
                          x={-34}
                          y={-10}
                          width={68}
                          height={20}
                          rx={4}
                          fill="#2C1306"
                          stroke="#F97316"
                          strokeWidth={1}
                        />
                        <text
                          textAnchor="middle"
                          y={3.5}
                          fill="#FDBA74"
                          fontSize={10.5}
                          fontWeight={700}
                        >
                          Pit Exit
                        </text>
                      </g>
                    </g>
                  )}

                  {/* Sector 1, 2, 3 Labels */}
                  {track.sectorLabels.map((lbl) => {
                    const style = SECTOR_COLORS[lbl.sector] ?? SECTOR_COLORS[1];
                    return (
                      <g
                        key={lbl.sector}
                        transform={`translate(${lbl.x}, ${lbl.y})`}
                      >
                        <rect
                          x={-34}
                          y={-11}
                          width={68}
                          height={22}
                          rx={6}
                          fill={style.badgeBg}
                          stroke={style.stroke}
                          strokeWidth={1.3}
                        />
                        <text
                          textAnchor="middle"
                          y={3.5}
                          fill={style.text}
                          fontSize={11.5}
                          fontWeight={700}
                        >
                          {lbl.label}
                        </text>
                      </g>
                    );
                  })}

                  {/* Driver Circles */}
                  {driverPositions.map(({ driver, pos }) => {
                    if (!pos) return null;
                    return (
                      <g
                        key={driver.driverNumber}
                        transform={`translate(${pos[0]}, ${pos[1]})`}
                      >
                        <circle
                          r={8}
                          fill={driver.teamColor}
                          stroke="#090B10"
                          strokeWidth={2}
                        />
                        <text
                          x={11}
                          y={3.5}
                          fill="#F8FAFC"
                          fontSize={10}
                          fontWeight={700}
                          stroke="#090B10"
                          strokeWidth={2.5}
                          paintOrder="stroke"
                        >
                          {driver.abbreviation}
                        </text>
                      </g>
                    );
                  })}
                </svg>

                {/* Map Legend */}
                <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-pit-border bg-pit-elevated/50 px-3 py-2 text-xs">
                  <span className="inline-flex items-center gap-1.5 text-slate-200">
                    <span className="h-2.5 w-4 rounded-sm bg-[#E10600]" />
                    Sector 1
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-slate-200">
                    <span className="h-2.5 w-4 rounded-sm bg-[#38BDF8]" />
                    Sector 2
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-slate-200">
                    <span className="h-2.5 w-4 rounded-sm bg-[#FACC15]" />
                    Sector 3
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-slate-200">
                    <span className="h-3 w-1 rounded-sm bg-white" />
                    Start / Finish
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-slate-200">
                    <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
                    Pit Entrance
                    {!track.pitEntrance && (
                      <span className="text-[10px] text-pit-muted">(N/A)</span>
                    )}
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-slate-200">
                    <span className="h-2.5 w-2.5 rounded-full bg-orange-500" />
                    Pit Exit
                    {!track.pitExit && (
                      <span className="text-[10px] text-pit-muted">(N/A)</span>
                    )}
                  </span>
                </div>
              </>
            ) : null}
          </section>

          {/* Right 1/3: Persistent Replay Controls & Gap Timing Sheet */}
          <ReplaySidebar
            year={year}
            roundNumber={roundNumber}
            sessionName={sessionName}
          />
        </div>
      </main>
    </div>
  );
}
