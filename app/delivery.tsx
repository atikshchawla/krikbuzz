import type { BallEvent } from "@/lib/contracts";

export function outcome({ batRuns, extras, wicket }: BallEvent) {
  const { wides, noBalls, byes, legByes } = extras;
  const runs = batRuns + wides + noBalls + byes + legByes;
  const special = wicket || batRuns === 4 || batRuns === 6;
  const label = wicket ? "W" : wides ? "Wd" : noBalls ? "Nb" : byes ? "B" : legByes ? "Lb" : runs;
  const color = wicket ? "bg-wicket text-white"
    : batRuns === 6 ? "bg-six text-white"
    : batRuns === 4 ? "bg-field text-white"
    : runs ? "bg-mint text-field" : "bg-canvas text-muted";
  const extra = wides ? "Wide" : noBalls ? "No-ball" : byes ? "Bye" : legByes ? "Leg bye" : null;
  const text = wicket ? "Out, " + wicket.kind
    : extra ? extra + " · " + runs + (runs === 1 ? " run" : " runs")
    : batRuns === 6 ? "Six!" : batRuns === 4 ? "Four!"
    : runs === 0 ? "Dot ball" : runs === 1 ? "1 run" : runs + " runs";
  return { color, text, label, runs, special };
}

export function Marker({ ball }: { ball: BallEvent }) {
  const { color, text, label } = outcome(ball);
  return (
    <span aria-label={text} role="img" className={`grid size-8 shrink-0 place-items-center rounded-full text-sm font-bold sm:size-9 ${color}`}>
      {label}
    </span>
  );
}
