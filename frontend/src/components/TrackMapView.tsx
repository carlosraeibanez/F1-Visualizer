"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Flag, Loader2, MapPin, Timer } from "lucide-react";
import { fetchTrackLayout } from "@/lib/api";
import type { PitPoint, TrackLayoutResponse, TrackPoint } from "@/lib/types";

interface TrackMapViewProps {
  year: number;
  roundNumber: number;
  initialSession: string;
}

const SECTOR_COLORS: Record<number, { stroke: string; badgeBg: string; text: string }> = {
  1: { stroke: "#E10600", badgeBg: "#2B0C0E", text: "#FCA5A5" },
  2: { stroke: "#38BDF8", badgeBg: "#0B2436", text: "#7DD3FC" },
  3: { stroke: "#FACC15", badgeBg: "#2D2508", text: "#FDE047" },
};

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
      // Connect seamlessly across sector boundary
      currentPts.push(pt);
      segments.push({ sector: currentSector, pts: currentPts });
      currentSector = pt.sector;
      currentPts = [pt];
    } else {
      currentPts.push(pt);
    }
  }

  // Close the circuit back to the start/finish point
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
  const [sessionName, setSessionName] = useState<string>(initialSession);
  const [track, setTrack] = useState<TrackLayoutResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const data = await fetchTrackLayout(year, roundNumber, sessionName);
        if (!active) return;
        setTrack(data);
      } catch (err) {
        if (!active) return;
        setTrack(null);
        setError(
          err instanceof Error
            ? err.message
            : "Failed to load track layout from FastF1."
        );
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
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

  const sessionOptions = ["Race", "Qualifying", "Sprint", "Practice 1"];

  return (
    <div className="min-h-screen bg-pit-bg text-slate-100">
      {/* Top Bar */}
      <header className="sticky top-0 z-20 border-b border-pit-border bg-pit-surface/90 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-6 lg:px-8">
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
                  {track?.eventName ?? `Round ${roundNumber}`} — Top-Down Track Map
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
            {sessionOptions.map((opt) => (
              <button
                key={opt}
                type="button"
                onClick={() => setSessionName(opt)}
                className={`rounded-md px-2.5 py-1.5 text-xs font-semibold transition ${
                  sessionName === opt
                    ? "bg-pit-red text-white"
                    : "bg-pit-elevated text-slate-300 hover:bg-pit-border hover:text-white"
                }`}
              >
                {opt}
              </button>
            ))}
          </div>
        </div>
      </header>

      {/* Split Layout: Left Half = Track Map, Right Half = Replay Placeholder */}
      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Left Half: Top-Down Track Layout */}
          <section className="rounded-xl border border-pit-border bg-pit-surface p-4 sm:p-5 lg:col-span-6">
            <div className="mb-3 flex items-center justify-between">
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

            {loading ? (
              <div className="flex h-[480px] flex-col items-center justify-center gap-3 rounded-xl border border-pit-border bg-pit-bg/60 text-sm text-pit-muted">
                <Loader2 className="h-6 w-6 animate-spin text-pit-red" />
                <span>
                  Loading {year} Round {roundNumber} ({sessionName}) telemetry from FastF1...
                </span>
              </div>
            ) : error ? (
              <div className="flex h-[480px] flex-col items-center justify-center rounded-xl border border-rose-500/40 bg-rose-950/20 p-6 text-center">
                <p className="text-sm font-semibold text-rose-200">
                  Track layout unavailable for {sessionName}
                </p>
                <p className="mt-1.5 max-w-md text-xs text-rose-300/90">{error}</p>
                <p className="mt-3 text-xs text-pit-muted">
                  Try switching the session above (e.g. Qualifying or Practice 1) if the Race has not occurred yet.
                </p>
              </div>
            ) : track ? (
              <>
                <div className="overflow-hidden rounded-xl border border-pit-border bg-[#07090D] p-2">
                  <svg
                    viewBox={`0 0 ${track.viewBoxWidth} ${track.viewBoxHeight}`}
                    className="h-[460px] w-full select-none"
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
                      <g
                        transform={`translate(${track.startFinish.x}, ${
                          track.startFinish.y - 26
                        })`}
                      >
                        <rect
                          x={-48}
                          y={-12}
                          width={96}
                          height={22}
                          rx={5}
                          fill="#11151E"
                          stroke="#FFFFFF"
                          strokeWidth={1.2}
                        />
                        <text
                          textAnchor="middle"
                          y={3}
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
                      <g
                        transform={`translate(${track.pitEntrance.x}, ${track.pitEntrance.y})`}
                      >
                        <circle
                          r={7}
                          fill="#10B981"
                          stroke="#07090D"
                          strokeWidth={2}
                        />
                        <g transform="translate(0, 22)">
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
                            y={3}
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
                      <g
                        transform={`translate(${track.pitExit.x}, ${track.pitExit.y})`}
                      >
                        <circle
                          r={7}
                          fill="#F97316"
                          stroke="#07090D"
                          strokeWidth={2}
                        />
                        <g transform="translate(0, -22)">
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
                            y={3}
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
                  </svg>
                </div>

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

          {/* Right Half: Future Active Replay Panel */}
          <section className="flex flex-col justify-between rounded-xl border border-pit-border bg-pit-surface p-5 lg:col-span-6">
            <div>
              <div className="flex items-center justify-between border-b border-pit-border pb-4">
                <div className="flex items-center gap-2">
                  <Timer className="h-4 w-4 text-pit-red" />
                  <h2 className="text-sm font-semibold uppercase tracking-wider text-white">
                    Race Replay &amp; Telemetry
                  </h2>
                </div>
                <span className="rounded-full border border-pit-border bg-pit-elevated px-2.5 py-0.5 text-[11px] font-medium text-pit-muted">
                  Standby
                </span>
              </div>

              <div className="mt-10 flex flex-col items-center justify-center rounded-xl border border-dashed border-pit-border bg-pit-bg/40 px-6 py-16 text-center">
                <Flag className="h-8 w-8 text-pit-red/80" />
                <h3 className="mt-3 text-base font-semibold text-white">
                  No Active Replay Yet
                </h3>
                <p className="mt-1.5 max-w-md text-xs leading-relaxed text-pit-muted">
                  This view currently renders the top-down FastF1 circuit layout
                  divided into Sector 1, Sector 2, and Sector 3 with the
                  Start/Finish line, Pit Entrance, and Pit Exit. Live car
                  positions, playback scrubbing, and timing gaps will be added
                  next.
                </p>
              </div>
            </div>

            <div className="mt-6 rounded-lg border border-pit-border bg-pit-elevated/40 p-3 text-xs text-pit-muted">
              Selected session:{" "}
              <span className="font-semibold text-slate-200">
                {year} · Round {roundNumber} · {sessionName}
              </span>
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}
