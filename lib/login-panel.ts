export function loginPanel(value: unknown) {
  return value === "predictions" || value === "chat" || value === "ask" || value === "leaderboard"
    ? value : "";
}
