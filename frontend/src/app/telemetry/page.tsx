import { Suspense } from "react";
import TelemetryView from "@/components/TelemetryView";

interface TelemetryPageProps {
  searchParams: Promise<{
    year?: string;
    round?: string;
    session?: string;
  }>;
}

export default async function TelemetryPage({
  searchParams,
}: TelemetryPageProps) {
  const params = await searchParams;
  const year = Number(params.year) || 2025;
  const roundNumber = Number(params.round) || 1;
  const session = params.session || "Race";

  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-pit-bg text-sm text-pit-muted">
          Loading telemetry...
        </div>
      }
    >
      <TelemetryView
        year={year}
        roundNumber={roundNumber}
        initialSession={session}
      />
    </Suspense>
  );
}
