"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Gauge, Loader2, MapPin } from "lucide-react";
import ReplaySidebar from "@/components/ReplaySidebar";
import { useReplayPlayback } from "@/components/ReplayPlaybackProvider";
import { fetchTelemetryComparison } from "@/lib/api";
import type {
  SelectedLapSummary,
  TelemetryComparisonResponse,
  TelemetryPoint,
} from "@/lib/types";

interface TelemetryViewProps {
  year: number;
  roundNumber: number;
  initialSession: string;
}

const CHART_W = 1000;
const PAD_L = 52;
const PAD_R = 16;
const PAD_T = 24;
const PAD_B = 20;

function buildPolyline(
  points: TelemetryPoint[],
  getValue: (p: TelemetryPoint) => number,
  minDist: number,
  maxDist: number,
  minY: number,
  maxY: number,
  height: number
): string {
  if (points.length === 0) return "";
  const innerW = CHART_W - PAD_L - PAD_R;
  const innerH = height - PAD_T - PAD_B;
  const spanDist = Math.max(maxDist - minDist, 1);
  const spanY = Math.max(maxY - minY, 1e-6);

  return points
    .map((pt, idx) => {
      const x = PAD_L + ((pt.distance - minDist) / spanDist) * innerW;
      const clamped = Math.min(Math.max(getValue(pt), minY), maxY);
      const y = PAD_T + (1 - (clamped - minY) / spanY) * innerH;
      return `${idx === 0 ? "M" : "L"} ${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(" ");
}

function SummaryCard({
  label,
  summary,
}: {
  label: string;
  summary: SelectedLapSummary;
}) {
  return (
    <div className="rounded-xl border border-pit-border bg-pit-surface p-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span
            className="h-3.5 w-3.5 rounded-full border border-black/40"
            style={{ backgroundColor: summary.teamColor }}
          />
          <span className="text-xs font-semibold uppercase tracking-wider text-pit-muted">
            {label}
          </span>
          <span className="font-mono text-sm font-bold text-white">
            {summary.abbreviation}
          </span>
          <span className="text-xs text-pit-muted">
            Lap {summary.lapNumber}
          </span>
        </div>
        <div className="flex items-center gap-2 text-xs">
          {summary.compound && (
            <span className="rounded border border-pit-border bg-pit-elevated px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-200">
              {summary.compound}
              {summary.tyreLife ? ` · ${summary.tyreLife}L` : ""}
            </span>
          )}
          <span className="font-mono text-sm font-bold text-white">
            {summary.lapTime ?? "—"}
          </span>
        </div>
      </div>

      <div className="mt-3 grid grid-cols-3 gap-2 text-center font-mono text-xs">
        <div className="rounded-lg bg-pit-elevated/50 px-2 py-1.5">
          <div className="text-[10px] text-pit-muted">S1</div>
          <div className="mt-0.5 font-semibold text-slate-200">
            {summary.sector1Time ?? "—"}
          </div>
        </div>
        <div className="rounded-lg bg-pit-elevated/50 px-2 py-1.5">
          <div className="text-[10px] text-pit-muted">S2</div>
          <div className="mt-0.5 font-semibold text-slate-200">
            {summary.sector2Time ?? "—"}
          </div>
        </div>
        <div className="rounded-lg bg-pit-elevated/50 px-2 py-1.5">
          <div className="text-[10px] text-pit-muted">S3</div>
          <div className="mt-0.5 font-semibold text-slate-200">
            {summary.sector3Time ?? "—"}
          </div>
        </div>
      </div>
    </div>
  );
}

interface ChartPanelProps {
  title: string;
  unit: string;
  height: number;
  points: TelemetryPoint[];
  minDist: number;
  maxDist: number;
  s1EndDist: number;
  s2EndDist: number;
  replayDistance: number | null;
  minY: number;
  maxY: number;
  ticks: number[];
  color1: string;
  color2: string;
  getVal1: (p: TelemetryPoint) => number;
  getVal2: (p: TelemetryPoint) => number;
  hoverIndex: number | null;
  onHoverIndex: (idx: number | null) => void;
  readoutText: string | null;
  zeroLine?: boolean;
}

function TelemetryChartPanel({
  title,
  unit,
  height,
  points,
  minDist,
  maxDist,
  s1EndDist,
  s2EndDist,
  replayDistance,
  minY,
  maxY,
  ticks,
  color1,
  color2,
  getVal1,
  getVal2,
  hoverIndex,
  onHoverIndex,
  readoutText,
  zeroLine = false,
}: ChartPanelProps) {
  const path1 = useMemo(
    () => buildPolyline(points, getVal1, minDist, maxDist, minY, maxY, height),
    [points, getVal1, minDist, maxDist, minY, maxY, height]
  );
  const path2 = useMemo(
    () => buildPolyline(points, getVal2, minDist, maxDist, minY, maxY, height),
    [points, getVal2, minDist, maxDist, minY, maxY, height]
  );

  const innerW = CHART_W - PAD_L - PAD_R;
  const innerH = height - PAD_T - PAD_B;
  const spanDist = Math.max(maxDist - minDist, 1);
  const spanY = Math.max(maxY - minY, 1e-6);

  const distToX = (d: number) =>
    PAD_L + (Math.min(Math.max(d - minDist, 0), spanDist) / spanDist) * innerW;

  const s1X = distToX(s1EndDist);
  const s2X = distToX(s2EndDist);
  const endX = CHART_W - PAD_R;

  const replayX = replayDistance !== null ? distToX(replayDistance) : null;

  const hoverX =
    hoverIndex !== null && points[hoverIndex]
      ? distToX(points[hoverIndex].distance)
      : null;

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (points.length === 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / rect.width) * CHART_W;
    const frac = Math.min(Math.max((relX - PAD_L) / innerW, 0), 1);
    const idx = Math.round(frac * (points.length - 1));
    onHoverIndex(idx);
  };

  return (
    <div className="rounded-xl border border-pit-border bg-pit-surface p-3.5">
      <div className="mb-1.5 flex items-center justify-between text-xs">
        <span className="font-semibold uppercase tracking-wider text-slate-200">
          {title}{" "}
          <span className="font-normal text-pit-muted">({unit})</span>
        </span>
        {readoutText && (
          <span className="font-mono text-xs text-slate-200">
            {readoutText}
          </span>
        )}
      </div>
      <svg
        viewBox={`0 0 ${CHART_W} ${height}`}
        className="w-full cursor-crosshair select-none"
        onMouseMove={handleMouseMove}
        onMouseLeave={() => onHoverIndex(null)}
      >
        {/* Sector 1, 2, 3 background zones */}
        <rect
          x={PAD_L}
          y={PAD_T}
          width={Math.max(s1X - PAD_L, 0)}
          height={innerH}
          fill="#E10600"
          fillOpacity={0.04}
        />
        <rect
          x={s1X}
          y={PAD_T}
          width={Math.max(s2X - s1X, 0)}
          height={innerH}
          fill="#38BDF8"
          fillOpacity={0.04}
        />
        <rect
          x={s2X}
          y={PAD_T}
          width={Math.max(endX - s2X, 0)}
          height={innerH}
          fill="#FACC15"
          fillOpacity={0.04}
        />

        {/* Sector Labels */}
        <text
          x={(PAD_L + s1X) / 2}
          y={15}
          textAnchor="middle"
          fill="#FCA5A5"
          fontSize={10}
          fontWeight={700}
        >
          Sector 1
        </text>
        <text
          x={(s1X + s2X) / 2}
          y={15}
          textAnchor="middle"
          fill="#7DD3FC"
          fontSize={10}
          fontWeight={700}
        >
          Sector 2
        </text>
        <text
          x={(s2X + endX) / 2}
          y={15}
          textAnchor="middle"
          fill="#FDE047"
          fontSize={10}
          fontWeight={700}
        >
          Sector 3
        </text>

        {/* Sector divider lines */}
        <line
          x1={s1X}
          y1={PAD_T}
          x2={s1X}
          y2={height - PAD_B}
          stroke="#475569"
          strokeWidth={1.2}
          strokeDasharray="4 4"
        />
        <line
          x1={s2X}
          y1={PAD_T}
          x2={s2X}
          y2={height - PAD_B}
          stroke="#475569"
          strokeWidth={1.2}
          strokeDasharray="4 4"
        />

        {/* Y-axis ticks */}
        {ticks.map((t) => {
          const y = PAD_T + (1 - (t - minY) / spanY) * innerH;
          return (
            <g key={t}>
              <line
                x1={PAD_L}
                y1={y}
                x2={endX}
                y2={y}
                stroke="#1F2737"
                strokeWidth={1}
              />
              <text
                x={PAD_L - 8}
                y={y + 3.5}
                textAnchor="end"
                fill="#8B95A7"
                fontSize={10}
                fontFamily="monospace"
              >
                {t}
              </text>
            </g>
          );
        })}

        {zeroLine && minY < 0 && maxY > 0 && (
          <line
            x1={PAD_L}
            y1={PAD_T + (1 - (0 - minY) / spanY) * innerH}
            x2={endX}
            y2={PAD_T + (1 - (0 - minY) / spanY) * innerH}
            stroke="#475569"
            strokeWidth={1.2}
            strokeDasharray="4 4"
          />
        )}

        <path
          d={path2}
          fill="none"
          stroke={color2}
          strokeWidth={2}
          strokeOpacity={0.85}
          strokeDasharray="5 3"
        />
        <path d={path1} fill="none" stroke={color1} strokeWidth={2.2} />

        {/* Live Replay vertical white line */}
        {replayX !== null && (
          <line
            x1={replayX}
            y1={PAD_T}
            x2={replayX}
            y2={height - PAD_B}
            stroke="#FFFFFF"
            strokeWidth={2}
            opacity={0.95}
          />
        )}

        {/* Hover crosshair */}
        {hoverX !== null && (
          <line
            x1={hoverX}
            y1={PAD_T}
            x2={hoverX}
            y2={height - PAD_B}
            stroke="#94A3B8"
            strokeWidth={1}
            strokeDasharray="3 3"
            opacity={0.8}
          />
        )}
      </svg>
    </div>
  );
}

export default function TelemetryView({
  year,
  roundNumber,
  initialSession,
}: TelemetryViewProps) {
  const [sessionName] = useState<string>(initialSession);
  const [driver1, setDriver1] = useState<string | undefined>(undefined);
  const [driver2, setDriver2] = useState<string | undefined>(undefined);
  const [lap1, setLap1] = useState<number | undefined>(undefined);
  const [lap2, setLap2] = useState<number | undefined>(undefined);

  const [data, setData] = useState<TelemetryComparisonResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);

  const { replay, currentTime, ensureSessionLoaded } = useReplayPlayback();

  useEffect(() => {
    ensureSessionLoaded(year, roundNumber, sessionName);
  }, [year, roundNumber, sessionName, ensureSessionLoaded]);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const res = await fetchTelemetryComparison(year, roundNumber, {
          session: sessionName,
          driver1,
          driver2,
          lap1,
          lap2,
        });
        if (!active) return;
        setData(res);
        if (!driver1) setDriver1(res.driver1.abbreviation);
        if (!driver2) setDriver2(res.driver2.abbreviation);
      } catch (err) {
        if (!active) return;
        setError(
          err instanceof Error
            ? err.message
            : "Failed to load telemetry comparison."
        );
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [year, roundNumber, sessionName, driver1, driver2, lap1, lap2]);

  const points = data?.points ?? [];
  const minDist = points.length > 0 ? points[0].distance : 0;
  const maxDist = points.length > 0 ? points[points.length - 1].distance : 5000;
  const hoverPt = hoverIndex !== null ? points[hoverIndex] ?? null : null;

  // Map live replay currentTime -> Driver 1's track fraction -> distance along telemetry chart
  const replayDistance = useMemo(() => {
    if (!replay || !replay.fractions || replay.frameCount === 0 || !data) {
      return null;
    }
    const targetAbbr = driver1 ?? data.driver1.abbreviation;
    const dIdx = replay.drivers.findIndex((d) => d.abbreviation === targetAbbr);
    if (dIdx < 0) return null;

    const exactFrame = currentTime / replay.stepSeconds;
    const idx0 = Math.min(
      Math.max(0, Math.floor(exactFrame)),
      replay.frameCount - 1
    );
    const idx1 = Math.min(idx0 + 1, replay.frameCount - 1);
    const alpha = exactFrame - idx0;

    const f0 = replay.fractions[idx0]?.[dIdx] ?? null;
    const f1 = replay.fractions[idx1]?.[dIdx] ?? null;
    if (f0 === null) return null;

    let frac = f0;
    if (f1 !== null && idx0 !== idx1) {
      // Handle wrap-around across Start/Finish line smoothly
      if (f1 < f0 - 0.5) {
        frac = (f0 + (f1 + 1 - f0) * alpha) % 1.0;
      } else {
        frac = f0 + (f1 - f0) * alpha;
      }
    }

    return minDist + frac * (maxDist - minDist);
  }, [replay, currentTime, data, driver1, minDist, maxDist]);

  const { minDelta, maxDelta } = useMemo(() => {
    if (points.length === 0) return { minDelta: -1, maxDelta: 1 };
    let lo = 0;
    let hi = 0;
    for (const p of points) {
      if (p.delta < lo) lo = p.delta;
      if (p.delta > hi) hi = p.delta;
    }
    const pad = Math.max((hi - lo) * 0.15, 0.2);
    return {
      minDelta: Number((lo - pad).toFixed(2)),
      maxDelta: Number((hi + pad).toFixed(2)),
    };
  }, [points]);

  const d1Info = data?.drivers.find((d) => d.abbreviation === driver1);
  const d2Info = data?.drivers.find((d) => d.abbreviation === driver2);

  const color1 = data?.driver1.teamColor ?? "#E10600";
  const color2 =
    data && data.driver2.teamColor === data.driver1.teamColor
      ? "#F8FAFC"
      : data?.driver2.teamColor ?? "#38BDF8";

  const s1EndDist =
    data?.sector1EndDistance ?? minDist + (maxDist - minDist) / 3;
  const s2EndDist =
    data?.sector2EndDistance ?? minDist + (2 * (maxDist - minDist)) / 3;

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
                  {data?.eventName ?? `Round ${roundNumber}`} — Telemetry Comparison
                </h1>
              </div>
              {data && (
                <p className="mt-0.5 flex items-center gap-1.5 text-xs text-pit-muted">
                  <MapPin className="h-3 w-3" />
                  {data.location}, {data.country} · {data.sessionName}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <Link
              href={`/replay?year=${year}&round=${roundNumber}&session=${encodeURIComponent(sessionName)}`}
              className="rounded-md bg-pit-elevated px-3 py-1.5 text-xs font-semibold text-slate-300 transition hover:bg-pit-border hover:text-white"
            >
              Live Replay
            </Link>
            <span className="rounded-md bg-pit-red px-3 py-1.5 text-xs font-semibold text-white">
              Telemetry
            </span>
          </div>
        </div>
      </header>

      {/* Split Layout: Left 2/3 = Telemetry Charts, Right 1/3 = Persistent Replay & Interval */}
      <main className="w-full px-4 py-4 sm:px-6">
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="lg:col-span-8">
            {/* Driver & Lap Selectors */}
            {data && (
              <section className="mb-4 grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="flex flex-wrap items-center gap-3 rounded-xl border border-pit-border bg-pit-surface p-3.5">
                  <div className="flex items-center gap-2">
                    <span
                      className="h-3 w-3 rounded-full"
                      style={{ backgroundColor: color1 }}
                    />
                    <span className="text-xs font-semibold uppercase tracking-wider text-pit-muted">
                      Driver 1
                    </span>
                  </div>
                  <select
                    value={driver1 ?? data.driver1.abbreviation}
                    onChange={(e) => {
                      setDriver1(e.target.value);
                      setLap1(undefined);
                    }}
                    className="rounded-lg border border-pit-border bg-pit-elevated px-3 py-1.5 text-xs font-semibold text-white outline-none focus:border-pit-red"
                  >
                    {data.drivers.map((d) => (
                      <option key={d.driverNumber} value={d.abbreviation}>
                        {d.abbreviation} — {d.fullName}
                      </option>
                    ))}
                  </select>
                  <select
                    value={lap1 ?? data.driver1.lapNumber}
                    onChange={(e) => setLap1(Number(e.target.value))}
                    className="rounded-lg border border-pit-border bg-pit-elevated px-3 py-1.5 font-mono text-xs text-white outline-none focus:border-pit-red"
                  >
                    {(d1Info?.availableLaps ?? []).map((l) => (
                      <option key={l.lapNumber} value={l.lapNumber}>
                        Lap {l.lapNumber}
                        {l.lapTime ? ` (${l.lapTime})` : ""}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-wrap items-center gap-3 rounded-xl border border-pit-border bg-pit-surface p-3.5">
                  <div className="flex items-center gap-2">
                    <span
                      className="h-3 w-3 rounded-full"
                      style={{ backgroundColor: color2 }}
                    />
                    <span className="text-xs font-semibold uppercase tracking-wider text-pit-muted">
                      Driver 2
                    </span>
                  </div>
                  <select
                    value={driver2 ?? data.driver2.abbreviation}
                    onChange={(e) => {
                      setDriver2(e.target.value);
                      setLap2(undefined);
                    }}
                    className="rounded-lg border border-pit-border bg-pit-elevated px-3 py-1.5 text-xs font-semibold text-white outline-none focus:border-pit-red"
                  >
                    {data.drivers.map((d) => (
                      <option key={d.driverNumber} value={d.abbreviation}>
                        {d.abbreviation} — {d.fullName}
                      </option>
                    ))}
                  </select>
                  <select
                    value={lap2 ?? data.driver2.lapNumber}
                    onChange={(e) => setLap2(Number(e.target.value))}
                    className="rounded-lg border border-pit-border bg-pit-elevated px-3 py-1.5 font-mono text-xs text-white outline-none focus:border-pit-red"
                  >
                    {(d2Info?.availableLaps ?? []).map((l) => (
                      <option key={l.lapNumber} value={l.lapNumber}>
                        Lap {l.lapNumber}
                        {l.lapTime ? ` (${l.lapTime})` : ""}
                      </option>
                    ))}
                  </select>
                </div>
              </section>
            )}

            {loading && !data ? (
              <div className="flex h-96 flex-col items-center justify-center gap-3 rounded-xl border border-pit-border bg-pit-surface text-sm text-pit-muted">
                <Loader2 className="h-6 w-6 animate-spin text-pit-red" />
                <span>
                  Loading {year} Round {roundNumber} ({sessionName}) car telemetry from FastF1...
                </span>
              </div>
            ) : error ? (
              <div className="flex h-72 flex-col items-center justify-center rounded-xl border border-rose-500/40 bg-rose-950/20 p-6 text-center">
                <Gauge className="h-7 w-7 text-rose-400" />
                <p className="mt-2 text-sm font-semibold text-rose-200">
                  Telemetry unavailable
                </p>
                <p className="mt-1 max-w-md text-xs text-rose-300/90">
                  {error}
                </p>
              </div>
            ) : data ? (
              <>
                <div className="mb-4 grid grid-cols-1 gap-4 md:grid-cols-2">
                  <SummaryCard label="Driver 1" summary={data.driver1} />
                  <SummaryCard label="Driver 2" summary={data.driver2} />
                </div>

                <div className="space-y-3.5">
                  <TelemetryChartPanel
                    title="Speed"
                    unit="km/h"
                    height={195}
                    points={points}
                    minDist={minDist}
                    maxDist={maxDist}
                    s1EndDist={s1EndDist}
                    s2EndDist={s2EndDist}
                    replayDistance={replayDistance}
                    minY={0}
                    maxY={360}
                    ticks={[0, 100, 200, 300, 360]}
                    color1={color1}
                    color2={color2}
                    getVal1={(p) => p.speed1}
                    getVal2={(p) => p.speed2}
                    hoverIndex={hoverIndex}
                    onHoverIndex={setHoverIndex}
                    readoutText={
                      hoverPt
                        ? `${Math.round(hoverPt.distance)}m · ${data.driver1.abbreviation} ${hoverPt.speed1} km/h | ${data.driver2.abbreviation} ${hoverPt.speed2} km/h`
                        : null
                    }
                  />

                  <TelemetryChartPanel
                    title="Time Delta"
                    unit={`s · ${data.driver1.abbreviation} vs ${data.driver2.abbreviation}`}
                    height={145}
                    points={points}
                    minDist={minDist}
                    maxDist={maxDist}
                    s1EndDist={s1EndDist}
                    s2EndDist={s2EndDist}
                    replayDistance={replayDistance}
                    minY={minDelta}
                    maxY={maxDelta}
                    ticks={[
                      Number(minDelta.toFixed(1)),
                      0,
                      Number(maxDelta.toFixed(1)),
                    ]}
                    color1={color1}
                    color2={color1}
                    getVal1={(p) => p.delta}
                    getVal2={(p) => p.delta}
                    hoverIndex={hoverIndex}
                    onHoverIndex={setHoverIndex}
                    zeroLine
                    readoutText={
                      hoverPt
                        ? `${Math.round(hoverPt.distance)}m · Δt ${hoverPt.delta >= 0 ? "+" : ""}${hoverPt.delta.toFixed(3)}s`
                        : null
                    }
                  />

                  <TelemetryChartPanel
                    title="Throttle"
                    unit="%"
                    height={140}
                    points={points}
                    minDist={minDist}
                    maxDist={maxDist}
                    s1EndDist={s1EndDist}
                    s2EndDist={s2EndDist}
                    replayDistance={replayDistance}
                    minY={0}
                    maxY={100}
                    ticks={[0, 50, 100]}
                    color1={color1}
                    color2={color2}
                    getVal1={(p) => p.throttle1}
                    getVal2={(p) => p.throttle2}
                    hoverIndex={hoverIndex}
                    onHoverIndex={setHoverIndex}
                    readoutText={
                      hoverPt
                        ? `${Math.round(hoverPt.distance)}m · ${data.driver1.abbreviation} ${Math.round(hoverPt.throttle1)}% (Brake ${hoverPt.brake1 ? "ON" : "OFF"}) | ${data.driver2.abbreviation} ${Math.round(hoverPt.throttle2)}% (Brake ${hoverPt.brake2 ? "ON" : "OFF"})`
                        : null
                    }
                  />

                  <TelemetryChartPanel
                    title="Gear"
                    unit="1–8"
                    height={130}
                    points={points}
                    minDist={minDist}
                    maxDist={maxDist}
                    s1EndDist={s1EndDist}
                    s2EndDist={s2EndDist}
                    replayDistance={replayDistance}
                    minY={0}
                    maxY={8}
                    ticks={[1, 4, 8]}
                    color1={color1}
                    color2={color2}
                    getVal1={(p) => p.gear1}
                    getVal2={(p) => p.gear2}
                    hoverIndex={hoverIndex}
                    onHoverIndex={setHoverIndex}
                    readoutText={
                      hoverPt
                        ? `${Math.round(hoverPt.distance)}m · ${data.driver1.abbreviation} G${hoverPt.gear1} (DRS ${hoverPt.drs1 ? "OPEN" : "OFF"}) | ${data.driver2.abbreviation} G${hoverPt.gear2} (DRS ${hoverPt.drs2 ? "OPEN" : "OFF"})`
                        : null
                    }
                  />

                  <TelemetryChartPanel
                    title="Engine RPM"
                    unit="rpm"
                    height={140}
                    points={points}
                    minDist={minDist}
                    maxDist={maxDist}
                    s1EndDist={s1EndDist}
                    s2EndDist={s2EndDist}
                    replayDistance={replayDistance}
                    minY={4000}
                    maxY={14000}
                    ticks={[5000, 9000, 13000]}
                    color1={color1}
                    color2={color2}
                    getVal1={(p) => p.rpm1}
                    getVal2={(p) => p.rpm2}
                    hoverIndex={hoverIndex}
                    onHoverIndex={setHoverIndex}
                    readoutText={
                      hoverPt
                        ? `${Math.round(hoverPt.distance)}m · ${data.driver1.abbreviation} ${Math.round(hoverPt.rpm1)} | ${data.driver2.abbreviation} ${Math.round(hoverPt.rpm2)}`
                        : null
                    }
                  />
                </div>
              </>
            ) : null}
          </div>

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
