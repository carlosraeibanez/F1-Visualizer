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
