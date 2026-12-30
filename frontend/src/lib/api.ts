import type {
  ReplayResponse,
  ScheduleResponse,
  TelemetryComparisonResponse,
  TrackLayoutResponse,
} from "./types";

const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8000";

export async function checkHealth(): Promise<boolean> {
  try {
    const res = await fetch(`${API_BASE}/api/health`, { cache: "no-store" });
    return res.ok;
  } catch {
    return false;
  }
}

export async function fetchYears(): Promise<number[]> {
  const res = await fetch(`${API_BASE}/api/years`, { cache: "no-store" });
  if (!res.ok) {
    throw new Error(`Failed to fetch years (${res.status})`);
  }
  const data = (await res.json()) as { years: number[] };
  return data.years;
}

export async function fetchSchedule(year: number): Promise<ScheduleResponse> {
  const res = await fetch(`${API_BASE}/api/schedule/${year}`, {
    cache: "no-store",
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(
      err.detail || `Failed to load ${year} schedule (${res.status})`
    );
  }
  return (await res.json()) as ScheduleResponse;
}

export async function fetchTrackLayout(
  year: number,
  roundNumber: number,
  session: string = "Race"
): Promise<TrackLayoutResponse> {
  const params = new URLSearchParams({ session });
  const res = await fetch(
    `${API_BASE}/api/track/${year}/${roundNumber}?${params.toString()}`,
    { cache: "no-store" }
  );
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(
      err.detail ||
        `Failed to load track layout for ${year} Round ${roundNumber} (${res.status})`
    );
  }
  return (await res.json()) as TrackLayoutResponse;
}

export async function fetchReplayData(
  year: number,
  roundNumber: number,
  session: string = "Race"
): Promise<ReplayResponse> {
  const params = new URLSearchParams({ session });
  const res = await fetch(
    `${API_BASE}/api/replay/${year}/${roundNumber}?${params.toString()}`,
    { cache: "no-store" }
  );
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(
      err.detail ||
        `Failed to load replay data for ${year} Round ${roundNumber} (${res.status})`
    );
  }
  return (await res.json()) as ReplayResponse;
}

export async function fetchTelemetryComparison(
  year: number,
  roundNumber: number,
  options: {
    session?: string;
    driver1?: string;
    driver2?: string;
    lap1?: number;
    lap2?: number;
  } = {}
): Promise<TelemetryComparisonResponse> {
  const params = new URLSearchParams({
    session: options.session ?? "Race",
  });
  if (options.driver1) params.set("driver1", options.driver1);
  if (options.driver2) params.set("driver2", options.driver2);
  if (options.lap1 !== undefined) params.set("lap1", String(options.lap1));
  if (options.lap2 !== undefined) params.set("lap2", String(options.lap2));

  const res = await fetch(
    `${API_BASE}/api/telemetry/${year}/${roundNumber}?${params.toString()}`,
    { cache: "no-store" }
  );
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(
      err.detail ||
        `Failed to load telemetry for ${year} Round ${roundNumber} (${res.status})`
    );
  }
  return (await res.json()) as TelemetryComparisonResponse;
}

export async function preloadSession(
  year: number,
  roundNumber: number,
  session: string = "Race"
): Promise<void> {
  const params = new URLSearchParams({ session });
  await fetch(
    `${API_BASE}/api/preload/${year}/${roundNumber}?${params.toString()}`,
    { method: "POST" }
  ).catch(() => {});
}
