import { expectTypeOf } from "bun:test";
import type {
  BallsResponse,
  LiveEvent,
  OverPredictionRequest,
  SignupRequest,
  AuthResponse,
  HealthResponse,
  MatchSnapshot,
  LiveQuery,
  AskResponse,
} from "@/lib/contracts";

// The same delivery must be usable for history and live replay.
type Delivery = Extract<LiveEvent, { type: "ball" }>;
expectTypeOf<Delivery>().toMatchTypeOf<{ seq: number; matchId: string }>();
expectTypeOf<BallsResponse["balls"][number]>().toEqualTypeOf<Delivery>();

expectTypeOf<OverPredictionRequest>().toEqualTypeOf<{
  innings: 1 | 2;
  over: number;
  bucket: "0-5" | "6-10" | "11+";
}>();
expectTypeOf<SignupRequest>().not.toHaveProperty("role");
expectTypeOf<AuthResponse["user"]>().not.toHaveProperty("passwordHash");

expectTypeOf<HealthResponse>().toEqualTypeOf<{ status: "ok" }>();
expectTypeOf<AskResponse>().toMatchTypeOf<{ answer: string }>();
expectTypeOf<LiveQuery>().toMatchTypeOf<{ matchId: string; since: number }>();
expectTypeOf<MatchSnapshot>().toMatchTypeOf<{ seq: number; gameId: string }>();

// Auxiliary events can reference a ball without advancing the replay cursor.
type Auxiliary = Exclude<LiveEvent, Delivery>;
expectTypeOf<Auxiliary["type"]>().toEqualTypeOf<
  "commentary" | "chat" | "leaderboard" | "summary"
>();
expectTypeOf<Extract<Auxiliary, { seq: number }>>().toBeNever();
expectTypeOf<Extract<Auxiliary, { type: "summary" }>["highlights"]>()
  .toEqualTypeOf<[string, string, string]>();
