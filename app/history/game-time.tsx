const date = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium", timeStyle: "medium", timeZone: "UTC",
});

export function GameTime({ start }: { start: Date }) {
  return (
    <time className="text-sm tabular-nums text-muted" dateTime={start.toISOString()}>
      {date.format(start)} UTC
    </time>
  );
}
