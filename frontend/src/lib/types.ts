export interface SessionSummary {
  name: string;
  date: string | null;
}

export interface RaceRound {
  roundNumber: number;
  eventName: string;
  officialEventName: string;
  country: string;
  location: string;
  eventDate: string | null;
  eventFormat: string;
  sessions: SessionSummary[];
}

export interface ScheduleResponse {
  year: number;
  rounds: RaceRound[];
}

export interface TrackPoint {
  x: number;
  y: number;
  sector: number;
}

export interface PitPoint {
  x: number;
  y: number;
  labelX?: number | null;
  labelY?: number | null;
}

export interface StartFinishMarker {
  x: number;
  y: number;
  nx: number;
  ny: number;
  labelX?: number | null;
  labelY?: number | null;
}

export interface SectorLabel {
  sector: number;
  label: string;
  x: number;
  y: number;
}

export interface TrackLayoutResponse {
  year: number;
  roundNumber: number;
  sessionName: string;
  eventName: string;
  circuitName: string;
  country: string;
  location: string;
  rotation: number;
  viewBoxWidth: number;
  viewBoxHeight: number;
  points: TrackPoint[];
  pitLanePoints: PitPoint[];
  startFinish: StartFinishMarker;
  pitEntrance: PitPoint | null;
  pitExit: PitPoint | null;
  sectorLabels: SectorLabel[];
}

export interface ReplayDriver {
  driverNumber: string;
  abbreviation: string;
  fullName: string;
  teamName: string;
  teamColor: string;
}

export interface ReplayResponse {
  year: number;
  roundNumber: number;
  sessionName: string;
  stepSeconds: number;
  durationSeconds: number;
  frameCount: number;
  drivers: ReplayDriver[];
  positions: Array<Array<[number, number] | null>>;
  order?: number[][];
  intervals?: Array<Array<number | null>>;
  fractions?: Array<Array<number | null>>;
  currentLaps?: number[][];
}

export interface LapOption {
  lapNumber: number;
  lapTime: string | null;
  compound: string | null;
}

export interface TelemetryDriverInfo {
  driverNumber: string;
  abbreviation: string;
  fullName: string;
  teamName: string;
  teamColor: string;
  fastestLapNumber: number | null;
  fastestLapTime: string | null;
  availableLaps: LapOption[];
}

export interface SelectedLapSummary {
  driverNumber: string;
  abbreviation: string;
  teamColor: string;
  lapNumber: number;
  lapTime: string | null;
  sector1Time: string | null;
  sector2Time: string | null;
  sector3Time: string | null;
  compound: string | null;
  tyreLife: number | null;
}

export interface TelemetryPoint {
  distance: number;
  speed1: number;
  speed2: number;
  throttle1: number;
  throttle2: number;
  brake1: number;
  brake2: number;
  gear1: number;
  gear2: number;
  rpm1: number;
  rpm2: number;
  drs1: number;
  drs2: number;
  delta: number;
}

export interface TelemetryComparisonResponse {
  year: number;
  roundNumber: number;
  sessionName: string;
  eventName: string;
  country: string;
  location: string;
  sector1EndDistance: number;
  sector2EndDistance: number;
  drivers: TelemetryDriverInfo[];
  driver1: SelectedLapSummary;
  driver2: SelectedLapSummary;
  points: TelemetryPoint[];
}
