import { Suspense } from "react";
import TrackMapView from "@/components/TrackMapView";

interface ReplayPageProps {
  searchParams: Promise<{
    year?: string;
    round?: string;
    session?: string;
  }>;
}

export default async function ReplayPage({ searchParams }: ReplayPageProps) {
  const params = await searchParams;
  const year = Number(params.year) || 2025;
  const roundNumber = Number(params.round) || 1;
  const session = params.session || "Race";

  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-pit-bg text-sm text-pit-muted">
          Loading track view...
        </div>
      }
    >
      <TrackMapView
        year={year}
        roundNumber={roundNumber}
        initialSession={session}
      />
    </Suspense>
  );
}
