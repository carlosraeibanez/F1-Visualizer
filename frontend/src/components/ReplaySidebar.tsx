"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Loader2, Pause, Play, RotateCcw, Timer } from "lucide-react";
import { useReplayPlayback } from "@/components/ReplayPlaybackProvider";

interface ReplaySidebarProps {
  year: number;
  roundNumber: number;
  sessionName: string;
}

const SPEED_OPTIONS = [1, 2, 5, 10, 20];
const ROW_HEIGHT = 38;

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

export default function ReplaySidebar({
  year,
  roundNumber,
  sessionName,
}: ReplaySidebarProps) {
  const {
    replay,
    loadingReplay,
    replayError,
    isPlaying,
    playbackSpeed,
    currentTime,
    setPlaybackSpeed,
    setCurrentTime,
    togglePlay,
    reset,
    ensureSessionLoaded,
  } = useReplayPlayback();

  const [positionFlash, setPositionFlash] = useState<
    Record<string, "up" | "down">
  >({});

  const prevRankRef = useRef<Record<string, number>>({});
  const flashTimersRef = useRef<Record<string, number>>({});

  useEffect(() => {
    const timers = flashTimersRef.current;
    return () => {
      for (const id of Object.values(timers)) {
        window.clearTimeout(id);
      }
    };
  }, []);

  useEffect(() => {
    ensureSessionLoaded(year, roundNumber, sessionName);
  }, [year, roundNumber, sessionName, ensureSessionLoaded]);

  const standingsByDriver = useMemo(() => {
    if (!replay || replay.frameCount === 0) return [];
    const idx0 = Math.min(
      Math.max(0, Math.floor(currentTime / replay.stepSeconds)),
      replay.frameCount - 1
    );
    const frameOrder =
      replay.order?.[idx0] ?? replay.drivers.map((_, i) => i);
    const frameIntervals = replay.intervals?.[idx0] ?? [];
    const framePositions = replay.positions[idx0] ?? [];

    const byDriver = new Array<{
      posIdx: number;
      position: number;
      driver: (typeof replay.drivers)[number];
      isOut: boolean;
      gapText: string;
    }>(replay.drivers.length);

    frameOrder.forEach((dIdx, posIdx) => {
      const driver = replay.drivers[dIdx];
      const isOut = framePositions[dIdx] === null;
      const interval = frameIntervals[posIdx] ?? null;

      let gapText = "—";
      if (isOut) {
        gapText = "OUT";
      } else if (posIdx === 0) {
        gapText = "LEADER";
      } else if (interval !== null) {
        if (interval < 0) {
          const lapsBehind = Math.abs(Math.round(interval));
          gapText = `+${lapsBehind} LAP${lapsBehind > 1 ? "S" : ""}`;
        } else {
          gapText = `+${interval.toFixed(3)}`;
        }
      }

      byDriver[dIdx] = {
        posIdx,
        position: posIdx + 1,
        driver,
        isOut,
        gapText,
      };
    });

    return byDriver;
  }, [replay, currentTime]);

  useEffect(() => {
    if (standingsByDriver.length === 0) {
      prevRankRef.current = {};
      return;
    }

    const nextRanks: Record<string, number> = {};
    const changed: Record<string, "up" | "down"> = {};

    for (const row of standingsByDriver) {
      if (!row) continue;
      const key = row.driver.driverNumber;
      nextRanks[key] = row.position;
      const prev = prevRankRef.current[key];
      if (prev !== undefined && prev !== row.position) {
        changed[key] = row.position < prev ? "up" : "down";
      }
    }

    prevRankRef.current = nextRanks;
    if (Object.keys(changed).length === 0) return;

    setPositionFlash((cur) => ({ ...cur, ...changed }));
    for (const key of Object.keys(changed)) {
      const existing = flashTimersRef.current[key];
      if (existing !== undefined) {
        window.clearTimeout(existing);
      }
      flashTimersRef.current[key] = window.setTimeout(() => {
        delete flashTimersRef.current[key];
        setPositionFlash((cur) => {
          if (!(key in cur)) return cur;
          const copy = { ...cur };
          delete copy[key];
          return copy;
        });
      }, 3000);
    }
  }, [standingsByDriver]);

  return (
    <section className="flex flex-col justify-between rounded-xl border border-pit-border bg-pit-surface p-5 lg:col-span-4">
      <div>
        <div className="flex items-center justify-between border-b border-pit-border pb-4">
          <div className="flex items-center gap-2">
            <Timer className="h-4 w-4 text-pit-red" />
            <h2 className="text-sm font-semibold uppercase tracking-wider text-white">
              Race Replay Controls
            </h2>
          </div>
          <span className="rounded-full border border-pit-border bg-pit-elevated px-2.5 py-0.5 font-mono text-[11px] font-medium text-slate-200">
            {isPlaying ? "Playing" : replay ? "Ready" : "Loading"}
          </span>
        </div>

        {/* Playback Controls */}
        <div className="mt-4 space-y-4">
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={!replay || loadingReplay}
              onClick={togglePlay}
              className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-pit-red px-4 py-2.5 text-sm font-bold text-white shadow-lg shadow-pit-red/20 transition hover:bg-pit-redHover disabled:cursor-not-allowed disabled:opacity-50"
            >
              {loadingReplay ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Loading Drivers...
                </>
              ) : isPlaying ? (
                <>
                  <Pause className="h-4 w-4 fill-white" />
                  Pause
                </>
              ) : (
                <>
                  <Play className="h-4 w-4 fill-white" />
                  Play
                </>
              )}
            </button>

            <button
              type="button"
              disabled={!replay}
              onClick={reset}
              title="Reset to start"
              className="inline-flex items-center justify-center rounded-lg border border-pit-border bg-pit-elevated p-2.5 text-slate-200 transition hover:border-slate-500 hover:text-white disabled:opacity-40"
            >
              <RotateCcw className="h-4 w-4" />
            </button>
          </div>

          {/* Timeline Scrubber */}
          {replay && (
            <div>
              <div className="mb-1.5 flex items-center justify-between font-mono text-xs text-pit-muted">
                <span>{formatClock(currentTime)}</span>
                <span>{formatClock(replay.durationSeconds)}</span>
              </div>
              <input
                type="range"
                min={0}
                max={replay.durationSeconds}
                step={replay.stepSeconds}
                value={currentTime}
                onChange={(e) => setCurrentTime(Number(e.target.value))}
                className="h-2 w-full cursor-pointer accent-pit-red"
              />
            </div>
          )}

          {/* Speed Selector */}
          <div className="flex items-center justify-between gap-2 border-t border-pit-border pt-3">
            <span className="text-xs font-medium text-pit-muted">Speed</span>
            <div className="flex items-center gap-1">
              {SPEED_OPTIONS.map((spd) => (
                <button
                  key={spd}
                  type="button"
                  onClick={() => setPlaybackSpeed(spd)}
                  className={`rounded px-2 py-1 font-mono text-xs font-semibold transition ${
                    playbackSpeed === spd
                      ? "bg-pit-red text-white"
                      : "bg-pit-elevated text-slate-300 hover:bg-pit-border hover:text-white"
                  }`}
                >
                  {spd}x
                </button>
              ))}
            </div>
          </div>

          {replayError && (
            <div className="rounded-lg border border-rose-500/40 bg-rose-950/20 p-3 text-xs text-rose-200">
              {replayError}
            </div>
          )}
        </div>

        {/* Gap to Driver Ahead (Single Column, Animated on Overtake) */}
        {replay && (
          <div className="mt-5 border-t border-pit-border pt-4">
            <div className="mb-2.5 flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-pit-muted">
                Interval ({replay.drivers.length})
              </h3>
              <span className="text-[11px] text-pit-muted">Gap to Ahead</span>
            </div>
            <div className="max-h-[360px] overflow-y-auto pr-1">
              <div
                className="relative w-full"
                style={{
                  height: `${replay.drivers.length * ROW_HEIGHT}px`,
                }}
              >
                {standingsByDriver.map((row) => {
                  if (!row) return null;
                  const { posIdx, position, driver, isOut, gapText } = row;
                  const flash = positionFlash[driver.driverNumber];
                  return (
                    <div
                      key={driver.driverNumber}
                      style={{
                        transform: `translateY(${posIdx * ROW_HEIGHT}px)`,
                        height: "34px",
                      }}
                      className={`absolute left-0 right-0 top-0 flex w-full items-center justify-between rounded-md border px-3 text-xs transition-[transform,border-color,background-color] duration-300 ease-out ${
                        flash === "up"
                          ? "z-10 border-emerald-400/80 bg-emerald-950/50"
                          : flash === "down"
                          ? "z-10 border-rose-400/80 bg-rose-950/40"
                          : isOut
                          ? "border-pit-border bg-pit-bg/40 opacity-50"
                          : "border-pit-border bg-pit-elevated/40"
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span className="w-5 text-right font-mono text-[11px] font-semibold text-pit-muted">
                          {position}
                        </span>
                        <span
                          className="h-3 w-3 shrink-0 rounded-full border border-black/40"
                          style={{ backgroundColor: driver.teamColor }}
                        />
                        <span className="font-mono font-bold text-white">
                          {driver.abbreviation}
                        </span>
                        <span className="truncate text-[11px] text-pit-muted">
                          #{driver.driverNumber}
                        </span>
                        {flash === "up" && (
                          <span className="text-[10px] font-bold text-emerald-400">
                            ▲
                          </span>
                        )}
                        {flash === "down" && (
                          <span className="text-[10px] font-bold text-rose-400">
                            ▼
                          </span>
                        )}
                      </div>
                      <span
                        className={`font-mono text-xs font-semibold tabular-nums ${
                          isOut
                            ? "text-pit-muted"
                            : position === 1
                            ? "text-emerald-400"
                            : "text-slate-200"
                        }`}
                      >
                        {gapText}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>

      <div className="mt-5 rounded-lg border border-pit-border bg-pit-elevated/40 p-3 text-xs text-pit-muted">
        Selected session:{" "}
        <span className="font-semibold text-slate-200">
          {year} · Round {roundNumber} · {sessionName}
        </span>
      </div>
    </section>
  );
}
