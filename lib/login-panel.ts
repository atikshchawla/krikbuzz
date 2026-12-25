export function loginPanel(value: unknown) {
  return value === "feed" || value === "scorecard" || value === "leaderboard" ||
    value === "predictions" || value === "chat" || value === "ask" ? value : "";
}
