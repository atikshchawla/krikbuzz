// Public JSON only. IDs and timestamps travel as strings, never database objects.
export type Innings = 1 | 2;
export type PredictionBucket = "0-5" | "6-10" | "11+";
export type HealthResponse = { status: "ok" };
export type MatchParams = { id: string };
export type BallsQuery = { since: number };
export type LiveQuery = BallsQuery & { matchId: string };

export type LoginRequest = { email: string; password: string };
export type SignupRequest = LoginRequest & { name: string };
export type AuthResponse = {
  token: string;
  user: { id: string; email: string; name: string; role: "fan" | "admin" };
};

export type OverPredictionRequest = {
  innings: Innings;
  over: number;
  bucket: PredictionBucket;
};
export type PredictionTarget = Omit<OverPredictionRequest, "bucket"> & {
  gameId: string;
};
export type ChatRequest = { text: string; replyTo?: string };
export type AskRequest = { question: string };
export type AskResponse = { answer: string; sourceSeq?: number; aiUnavailable?: boolean };

export type Score = {
  runs: number;
  wickets: number;
  legalBalls: number;
  target: number | null;
};

export type MatchSnapshot = {
  matchId: string;
  gameId: string;
  seq: number;
  battingTeam: string;
  bowlingTeam: string;
  innings: Innings;
  score: Score;
  predictionTarget: PredictionTarget | null;
};
export type MatchesResponse = { matches: MatchSnapshot[] };

export type BallEvent = {
  teamChange?: Pick<MatchSnapshot, "battingTeam" | "bowlingTeam">;
  type: "ball";
  matchId: string;
  gameId: string;
  seq: number;
  innings: Innings;
  over: number;
  attempt: number;
  striker: string;
  nonStriker: string;
  bowler: string;
  batRuns: number;
  extras: { wides: number; noBalls: number; byes: number; legByes: number };
  wicket: { player: string; kind: string } | null;
  timestamp: string;
  score: Score;
};

export type BallsResponse = { balls: BallEvent[] };

export const reactionLabels = { clap: "👏", heart: "❤️", fire: "🔥" } as const;
export type Reaction = keyof typeof reactionLabels;
export type ChatMessage = {
  reactions?: Record<Reaction, number> & { version: number };
  quote?: { id: string; name: string; text: string };
  id: string;
  author: { id: string; name: string };
  text: string;
  timestamp: string;
};
export type ViewerMessage = ChatMessage & { mine?: Reaction | null };
export type LeaderboardResponse = {
  gameId: string;
  standings: { userId: string; name: string; points: number; rank: number }[];
};

// Only a committed ball advances the per-match replay cursor.
export type LiveEvent =
  | BallEvent
  | ({ matchId: string } & (
      | { type: "commentary"; ballSeq: number; text: string }
      | { type: "chat"; message: ChatMessage }
      | ({ type: "leaderboard" } & LeaderboardResponse)
      | {
          type: "summary";
          gameId: string;
          innings: Innings;
          highlights: [string, string, string];
        }
    ));

export type SummaryEvent = Extract<LiveEvent, { type: "summary" }>;
export type SummariesResponse = { gameId: string; previousGameId?: string; enabled: boolean; summaries: SummaryEvent[] };
