"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Activity,
  Calendar,
  ChevronDown,
  Flag,
  Gauge,
  Layers,
  Loader2,
  MapPin,
  Search,
  Timer,
  Zap,
} from "lucide-react";
import { checkHealth, fetchSchedule, fetchYears } from "@/lib/api";
import type { RaceRound } from "@/lib/types";

const FALLBACK_YEARS = [2026, 2025, 2024, 2023, 2022, 2021, 2020, 2019, 2018];

function formatEventDate(iso: string | null): string {
  if (!iso) return "TBD";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function formatSessionTime(iso: string | null): string {
  if (!iso) return "TBD";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function isSprintFormat(eventFormat: string): boolean {
  return eventFormat.toLowerCase().includes("sprint");
}

export default function WeekendHub() {
  const [backendOnline, setBackendOnline] = useState<boolean | null>(null);
  const [years, setYears] = useState<number[]>(FALLBACK_YEARS);
  const [selectedYear, setSelectedYear] = useState<number>(2025);
  const [rounds, setRounds] = useState<RaceRound[]>([]);
  const [selectedRoundNumber, setSelectedRoundNumber] = useState<number | null>(
    null
  );
  const [selectedSessionName, setSelectedSessionName] = useState<string>("Race");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [loadingSchedule, setLoadingSchedule] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function init() {
      const healthy = await checkHealth();
      if (!active) return;
      setBackendOnline(healthy);
      if (!healthy) return;

      try {
        const availableYears = await fetchYears();
        if (!active || availableYears.length === 0) return;
        setYears(availableYears);
        // Prefer 2025 by default if available, otherwise latest year
        setSelectedYear(
          availableYears.includes(2025) ? 2025 : availableYears[0]
        );
      } catch {
        // Keep fallback years
      }
    }
    init();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    async function loadSchedule() {
      setLoadingSchedule(true);
      setError(null);
      try {
        const data = await fetchSchedule(selectedYear);
        if (!active) return;
        setBackendOnline(true);
        setRounds(data.rounds);
        if (data.rounds.length > 0) {
          setSelectedRoundNumber(data.rounds[0].roundNumber);
          const hasRace = data.rounds[0].sessions.some(
            (s) => s.name.toLowerCase() === "race"
          );
          setSelectedSessionName(
            hasRace ? "Race" : data.rounds[0].sessions[0]?.name ?? "Race"
          );
        } else {
          setSelectedRoundNumber(null);
        }
      } catch (err) {
        if (!active) return;
        setRounds([]);
        setSelectedRoundNumber(null);
        setError(
          err instanceof Error
            ? err.message
            : "Could not load schedule from FastF1 backend."
        );
      } finally {
        if (active) setLoadingSchedule(false);
      }
    }
    loadSchedule();
    return () => {
      active = false;
    };
  }, [selectedYear]);

  const filteredRounds = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return rounds;
    return rounds.filter(
      (r) =>
        r.eventName.toLowerCase().includes(q) ||
        r.country.toLowerCase().includes(q) ||
        r.location.toLowerCase().includes(q) ||
        `round ${r.roundNumber}`.includes(q) ||
        `r${r.roundNumber}`.includes(q)
    );
  }, [rounds, searchQuery]);

  const selectedRound = useMemo(
    () =>
      rounds.find((r) => r.roundNumber === selectedRoundNumber) ??
      rounds[0] ??
      null,
    [rounds, selectedRoundNumber]
  );

  const handleSelectRound = (round: RaceRound) => {
    setSelectedRoundNumber(round.roundNumber);
    const hasCurrent = round.sessions.some(
      (s) => s.name === selectedSessionName
    );
    if (!hasCurrent) {
      const raceSession = round.sessions.find(
        (s) => s.name.toLowerCase() === "race"
      );
      setSelectedSessionName(
        raceSession?.name ?? round.sessions[0]?.name ?? "Race"
      );
    }
  };

  return (
    <div className="min-h-screen bg-pit-bg text-slate-100">
      {/* Top Pit-Wall Header */}
      <header className="border-b border-pit-border bg-pit-surface/90 backdrop-blur sticky top-0 z-20">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-pit-red font-black tracking-tighter text-white shadow-lg shadow-pit-red/20">
              F1
            </div>
            <div>
              <h1 className="text-base font-semibold tracking-tight text-white sm:text-lg">
                Pit-Wall Telemetry &amp; Strategy Hub
              </h1>
              <p className="text-xs text-pit-muted">
                Powered by FastF1 · Select a season and Grand Prix round
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 rounded-full border border-pit-border bg-pit-elevated px-3 py-1.5 text-xs">
            <span
              className={`h-2 w-2 rounded-full ${
                backendOnline === true
                  ? "bg-emerald-400 shadow-[0_0_8px_#34d399]"
                  : backendOnline === false
                  ? "bg-rose-500"
                  : "bg-amber-400 animate-pulse"
              }`}
            />
            <span className="text-slate-300">
              {backendOnline === true
                ? "FastF1 API Connected"
                : backendOnline === false
                ? "Backend Offline"
                : "Connecting..."}
            </span>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
        {/* Primary Year & Round Control Bar */}
        <section className="rounded-xl border border-pit-border bg-pit-surface p-4 sm:p-5">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
            {/* Year Selector */}
            <div className="md:col-span-3">
              <label
                htmlFor="year-select"
                className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-pit-muted"
              >
                Season (Year)
              </label>
              <div className="relative">
                <select
                  id="year-select"
                  value={selectedYear}
                  onChange={(e) => setSelectedYear(Number(e.target.value))}
                  className="w-full appearance-none rounded-lg border border-pit-border bg-pit-elevated px-3.5 py-2.5 pr-10 text-sm font-semibold text-white outline-none transition focus:border-pit-red"
                >
                  {years.map((yr) => (
                    <option key={yr} value={yr}>
                      {yr} FIA Formula 1 Season
                    </option>
                  ))}
                </select>
                <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-pit-muted" />
              </div>
            </div>

            {/* Round Dropdown */}
            <div className="md:col-span-5">
              <label
                htmlFor="round-select"
                className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-pit-muted"
              >
                Grand Prix (Round)
              </label>
              <div className="relative">
                <select
                  id="round-select"
                  disabled={loadingSchedule || rounds.length === 0}
                  value={selectedRound?.roundNumber ?? ""}
                  onChange={(e) => {
                    const num = Number(e.target.value);
                    const found = rounds.find((r) => r.roundNumber === num);
                    if (found) handleSelectRound(found);
                  }}
                  className="w-full appearance-none rounded-lg border border-pit-border bg-pit-elevated px-3.5 py-2.5 pr-10 text-sm font-semibold text-white outline-none transition focus:border-pit-red disabled:opacity-50"
                >
                  {rounds.length === 0 ? (
                    <option value="">
                      {loadingSchedule ? "Loading rounds..." : "No rounds"}
                    </option>
                  ) : (
                    rounds.map((r) => (
                      <option key={r.roundNumber} value={r.roundNumber}>
                        Round {String(r.roundNumber).padStart(2, "0")} —{" "}
                        {r.eventName} ({r.location})
                      </option>
                    ))
                  )}
                </select>
                <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-pit-muted" />
              </div>
            </div>

            {/* Search Filter */}
            <div className="md:col-span-4">
              <label
                htmlFor="round-search"
                className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-pit-muted"
              >
                Filter Calendar
              </label>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-pit-muted" />
                <input
                  id="round-search"
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search circuit, country, or round..."
                  className="w-full rounded-lg border border-pit-border bg-pit-elevated py-2.5 pl-9 pr-3.5 text-sm text-white placeholder:text-pit-muted outline-none transition focus:border-pit-red"
                />
              </div>
            </div>
          </div>

          {/* Quick Year Pills */}
          <div className="mt-4 flex flex-wrap items-center gap-1.5 border-t border-pit-border/70 pt-3">
            <span className="mr-2 text-xs text-pit-muted">Quick Year:</span>
            {years.map((yr) => (
              <button
                key={yr}
                type="button"
                onClick={() => setSelectedYear(yr)}
                className={`rounded-md px-2.5 py-1 text-xs font-semibold transition ${
                  selectedYear === yr
                    ? "bg-pit-red text-white shadow-sm shadow-pit-red/30"
                    : "bg-pit-elevated text-slate-300 hover:bg-pit-border hover:text-white"
                }`}
              >
                {yr}
              </button>
            ))}
          </div>
        </section>

        {/* Error State */}
        {error && (
          <div className="mt-6 rounded-xl border border-rose-500/40 bg-rose-950/30 p-4 text-sm text-rose-200">
            <p className="font-semibold">Unable to load {selectedYear} schedule</p>
            <p className="mt-1 text-xs text-rose-300/90">{error}</p>
            <p className="mt-2 text-xs text-pit-muted">
              Make sure the FastAPI server is running on{" "}
              <code className="rounded bg-black/40 px-1.5 py-0.5 text-slate-200">
                http://localhost:8000
              </code>
              .
            </p>
          </div>
        )}

        {/* Main Content Split: Calendar Grid + Selected Weekend Hub */}
        <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Left: Rounds Calendar */}
          <section className="lg:col-span-7">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-300">
                {selectedYear} Race Calendar
              </h2>
              <span className="text-xs text-pit-muted">
                {filteredRounds.length} of {rounds.length} rounds
              </span>
            </div>

            {loadingSchedule ? (
              <div className="flex h-72 items-center justify-center rounded-xl border border-pit-border bg-pit-surface">
                <div className="flex items-center gap-2.5 text-sm text-pit-muted">
                  <Loader2 className="h-5 w-5 animate-spin text-pit-red" />
                  Fetching {selectedYear} FastF1 schedule...
                </div>
              </div>
            ) : filteredRounds.length === 0 ? (
              <div className="flex h-48 items-center justify-center rounded-xl border border-pit-border bg-pit-surface text-sm text-pit-muted">
                No rounds match &ldquo;{searchQuery}&rdquo;.
              </div>
            ) : (
              <div className="grid max-h-[620px] grid-cols-1 gap-2.5 overflow-y-auto pr-1 sm:grid-cols-2">
                {filteredRounds.map((round) => {
                  const active = selectedRound?.roundNumber === round.roundNumber;
                  const sprint = isSprintFormat(round.eventFormat);
                  return (
                    <button
                      key={round.roundNumber}
                      type="button"
                      onClick={() => handleSelectRound(round)}
                      className={`group rounded-xl border p-3.5 text-left transition ${
                        active
                          ? "border-pit-red bg-pit-elevated shadow-lg shadow-pit-red/10"
                          : "border-pit-border bg-pit-surface hover:border-slate-600 hover:bg-pit-elevated/60"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`rounded px-2 py-0.5 font-mono text-xs font-bold ${
                            active
                              ? "bg-pit-red text-white"
                              : "bg-pit-elevated text-slate-300"
                          }`}
                        >
                          R{String(round.roundNumber).padStart(2, "0")}
                        </span>
                        <div className="flex items-center gap-1.5">
                          {sprint && (
                            <span className="inline-flex items-center gap-1 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-300">
                              <Zap className="h-3 w-3" />
                              Sprint
                            </span>
                          )}
                          <span className="text-[11px] text-pit-muted">
                            {formatEventDate(round.eventDate)}
                          </span>
                        </div>
                      </div>

                      <h3 className="mt-2.5 text-sm font-semibold text-white group-hover:text-white">
                        {round.eventName}
                      </h3>

                      <div className="mt-1 flex items-center gap-1.5 text-xs text-pit-muted">
                        <MapPin className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">
                          {round.location}, {round.country}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {/* Right: Selected Weekend Summary & Launchpad */}
          <aside className="lg:col-span-5">
            <div className="sticky top-24 rounded-xl border border-pit-border bg-pit-surface p-5">
              {selectedRound ? (
                <>
                  <div className="flex items-start justify-between gap-3 border-b border-pit-border pb-4">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="rounded bg-pit-red/15 px-2 py-0.5 font-mono text-xs font-bold text-pit-red">
                          {selectedYear} · ROUND{" "}
                          {String(selectedRound.roundNumber).padStart(2, "0")}
                        </span>
                        {isSprintFormat(selectedRound.eventFormat) && (
                          <span className="rounded bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-300">
                            Sprint Weekend
                          </span>
                        )}
                      </div>
                      <h2 className="mt-2 text-xl font-bold tracking-tight text-white">
                        {selectedRound.eventName}
                      </h2>
                      <p className="mt-0.5 text-xs text-pit-muted">
                        {selectedRound.officialEventName}
                      </p>
                    </div>
                    <Flag className="h-5 w-5 shrink-0 text-pit-red" />
                  </div>

                  <div className="mt-4 grid grid-cols-2 gap-3 text-xs">
                    <div className="rounded-lg border border-pit-border bg-pit-elevated/60 p-3">
                      <div className="flex items-center gap-1.5 text-pit-muted">
                        <MapPin className="h-3.5 w-3.5" />
                        Circuit / Country
                      </div>
                      <div className="mt-1 font-semibold text-white">
                        {selectedRound.location}, {selectedRound.country}
                      </div>
                    </div>
                    <div className="rounded-lg border border-pit-border bg-pit-elevated/60 p-3">
                      <div className="flex items-center gap-1.5 text-pit-muted">
                        <Calendar className="h-3.5 w-3.5" />
                        Race Date
                      </div>
                      <div className="mt-1 font-semibold text-white">
                        {formatEventDate(selectedRound.eventDate)}
                      </div>
                    </div>
                  </div>

                  {/* Session Selector */}
                  <div className="mt-5">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-pit-muted">
                      Weekend Sessions
                    </h3>
                    <div className="mt-2 space-y-1.5">
                      {selectedRound.sessions.map((session) => {
                        const isSelected = selectedSessionName === session.name;
                        return (
                          <button
                            key={session.name}
                            type="button"
                            onClick={() => setSelectedSessionName(session.name)}
                            className={`flex w-full items-center justify-between rounded-lg border px-3 py-2 text-xs transition ${
                              isSelected
                                ? "border-pit-red bg-pit-red/10 text-white"
                                : "border-pit-border bg-pit-elevated/40 text-slate-300 hover:border-slate-600"
                            }`}
                          >
                            <span className="font-semibold">{session.name}</span>
                            <span className="text-pit-muted">
                              {formatSessionTime(session.date)}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Upcoming Analysis Modules */}
                  <div className="mt-5 border-t border-pit-border pt-4">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-pit-muted">
                      Analysis Modules (Ready to Build Next)
                    </h3>
                    <div className="mt-2.5 grid grid-cols-2 gap-2">
                      <div className="rounded-lg border border-pit-border bg-pit-elevated/40 p-2.5">
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
                          <Gauge className="h-3.5 w-3.5 text-pit-red" />
                          Lap Telemetry
                        </div>
                        <p className="mt-1 text-[11px] text-pit-muted">
                          Speed, throttle, brake, gear &amp; delta
                        </p>
                      </div>
                      <div className="rounded-lg border border-pit-border bg-pit-elevated/40 p-2.5">
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
                          <Layers className="h-3.5 w-3.5 text-amber-400" />
                          Race Strategy
                        </div>
                        <p className="mt-1 text-[11px] text-pit-muted">
                          Stints, compounds &amp; tire deg
                        </p>
                      </div>
                      <div className="rounded-lg border border-pit-border bg-pit-elevated/40 p-2.5">
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
                          <Activity className="h-3.5 w-3.5 text-emerald-400" />
                          Track Map
                        </div>
                        <p className="mt-1 text-[11px] text-pit-muted">
                          Speed heatmap &amp; corner markers
                        </p>
                      </div>
                      <div className="rounded-lg border border-pit-border bg-pit-elevated/40 p-2.5">
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
                          <Timer className="h-3.5 w-3.5 text-sky-400" />
                          Race Replay
                        </div>
                        <p className="mt-1 text-[11px] text-pit-muted">
                          Lap-by-lap gaps &amp; position battle
                        </p>
                      </div>
                    </div>
                    <p className="mt-3 text-[11px] text-pit-muted">
                      Active selection:{" "}
                      <span className="font-semibold text-slate-200">
                        {selectedYear} {selectedRound.eventName} ·{" "}
                        {selectedSessionName}
                      </span>
                    </p>
                  </div>
                </>
              ) : (
                <div className="py-12 text-center text-sm text-pit-muted">
                  Select a season and round to view weekend details.
                </div>
              )}
            </div>
          </aside>
        </div>
      </main>
    </div>
  );
}
