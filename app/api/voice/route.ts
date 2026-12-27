import { requireUser } from "@/lib/server/auth";
import { getDb } from "@/lib/server/db/client";
import { readConfig } from "@/lib/server/config";

export async function POST(request: Request) {
  const user = await requireUser(request);
  if (user instanceof Response) return user;
  const fail = (status: number) => new Response(null, { status });
  if (request.headers.get("content-type") !== "audio/pcm") return fail(415);
  // Mono, signed 16-bit PCM at 16 kHz. Build the header here to bound audio duration.
  const length = Number(request.headers.get("content-length"));
  if (!Number.isInteger(length) || length < 8000 || length > 384000 || length % 2) return fail(413);
  const { CLOUDFLARE_ACCOUNT_ID: account, CLOUDFLARE_API_TOKEN: token } = readConfig(process.env);
  if (!account || !token) return fail(503);
  try {
    const pcm = await request.arrayBuffer();
    if (pcm.byteLength !== length) return fail(400);
    const day = new Date().toISOString().slice(0, 10);
    // Reserve at most 100 short clips per UTC day across all instances.
    const result = await getDb().$runCommandRaw({
      update: "AiUsage",
      updates: [{ q: { _id: day + "/voice", requests: { $lt: 100 } },
        u: { $inc: { requests: 1, reserved: 10 } }, upsert: true }],
    });
    if (result.n !== 1 || result.writeErrors || result.ok !== 1) return fail(429);
    const wav = Buffer.alloc(44 + length);
    wav.write("RIFF");
    wav.writeUInt32LE(36 + length, 4);
    wav.write("WAVEfmt ", 8);
    wav.writeUInt32LE(16, 16);
    wav.writeUInt16LE(1, 20);
    wav.writeUInt16LE(1, 22);
    wav.writeUInt32LE(16000, 24);
    wav.writeUInt32LE(32000, 28);
    wav.writeUInt16LE(2, 32);
    wav.writeUInt16LE(16, 34);
    wav.write("data", 36);
    wav.writeUInt32LE(length, 40);
    wav.set(new Uint8Array(pcm), 44);
    const response = await fetch("https://api.cloudflare.com/client/v4/accounts/" + encodeURIComponent(account) + "/ai/run/@cf/openai/whisper", {
      method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/octet-stream" },
      body: wav, redirect: "error", signal: AbortSignal.timeout(20000),
    });
    if (!response.ok) return fail(503);
    const text = (await response.json()).result?.text;
    if (typeof text !== "string" || !text.trim()) return fail(422);
    return Response.json({ text: text.trim().slice(0, 280) }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return fail(503);
  }
}
