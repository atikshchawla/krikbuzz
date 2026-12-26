import type { ScoreImage } from "@/lib/score-image";

export async function scorePng({ first, second, context }: ScoreImage) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1080;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas unavailable");

  const night = "#102343";
  const mint = "#79f5d5";
  const sky = ctx.createRadialGradient(930, 300, 0, 930, 300, 820);
  sky.addColorStop(0, "#285bc0");
  sky.addColorStop(1, night);
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, 1080, 1080);

  // Boundary and infield behind the wicket.
  ctx.lineWidth = 4;
  ctx.strokeStyle = "#ffffff22";
  for (const radius of [215, 330, 450]) {
    ctx.beginPath();
    ctx.arc(929, 520, radius, 0, 2 * Math.PI);
    ctx.stroke();
  }
  ctx.fillStyle = "#ffffff70";
  for (const x of [858, 910, 962]) ctx.fillRect(x, 346, 16, 376);
  for (const x of [854, 912]) ctx.fillRect(x, 328, 66, 12);
  ctx.beginPath();
  ctx.arc(833, 614, 76, 0, 2 * Math.PI);
  ctx.fillStyle = "#e33857";
  ctx.fill();
  ctx.strokeStyle = "white";
  ctx.setLineDash([9, 6]);
  for (const x of [824, 837]) {
    ctx.beginPath();
    ctx.moveTo(x - 32, 548);
    ctx.quadraticCurveTo(x + 53, 578, x + 36, 676);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  function label(value: string, x: number, y: number, size: number, color = "white", width = 920) {
    if (!ctx) return;
    ctx.fillStyle = color;
    ctx.font = `bold ${size}px Arial, sans-serif`;
    ctx.fillText(value, x, y, width);
  }
  label("Krikbuzz", 72, 112, 62, mint);
  label("T20  /  SCORECARD", 603, 106, 40, "white", 405);
  ctx.fillStyle = "#ffffff44";
  ctx.fillRect(72, 165, 936, 3);
  [first, second].forEach(({ team, total, overs }, i) => {
    const y = 280 + i * 327;
    const accent = team === "Summit Foxes" ? "#ffab62" : "#74e9ed";
    label(team, 72, y, 60, accent, 650);
    label(total, 66, y + 163, overs ? 150 : 85, "white", 465);
    label(overs, 554, y + 158, 45, "#d3e4ff", 175);
  });
  ctx.fillStyle = mint;
  ctx.fillRect(0, 888, 1080, 192);
  label(context, 72, 1004, 59, night);

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("PNG unavailable");
  return new File([blob], "krikbuzz-scorecard.png", { type: "image/png" });
}
