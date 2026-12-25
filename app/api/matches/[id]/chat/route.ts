import { requireUser } from "@/lib/server/auth";
import { generateText } from "@/lib/server/ai";
import { publishAuxiliary } from "@/lib/server/auxiliary";
import { readChat, submitChat } from "@/lib/server/chat";
import { createChatLimiter } from "@/lib/server/chat-limit";
import { readConfig } from "@/lib/server/config";
import { getDb } from "@/lib/server/db/client";

type Context = RouteContext<"/api/matches/[id]/chat">;
const headers = { "Cache-Control": "no-store" };
let limiter: ReturnType<typeof createChatLimiter> | undefined;

function failure(status: number, error: string, retry = 0) {
  return Response.json({ error }, {
    status, headers: retry ? { ...headers, "Retry-After": String(retry) } : headers,
  });
}

export async function GET(_request: Request, context: Context) {
  const { id } = await context.params;
  try {
    const messages = await readChat(getDb(), id);
    return messages ? Response.json({ messages }, { headers }) : failure(404, "Match not found.");
  } catch {
    return failure(503, "Chat history unavailable.", 5);
  }
}

async function readText(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) return;
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let size = 0;
  let json = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 8192) {
      await reader.cancel();
      return;
    }
    json += decoder.decode(value, { stream: true });
  }
  return JSON.parse(json + decoder.decode())?.text;
}

export async function POST(request: Request, context: Context) {
  const user = await requireUser(request);
  if (user instanceof Response) return user;
  const { id } = await context.params;
  try {
    const { REDIS_URL } = readConfig(process.env);
    if (!REDIS_URL) return failure(503, "Chat unavailable. Try again later.", 5);
    limiter ??= createChatLimiter(REDIS_URL);
    const delay = await limiter.attempt(user.id);
    if (delay) return failure(429, "Too many messages. Wait a moment.", Math.ceil(delay / 1000));
    if (request.headers.get("content-type")?.split(";")[0].trim() !== "application/json") {
      return failure(415, "Expected JSON.");
    }
    const input = await readText(request).catch(() => undefined);
    const result = await submitChat(getDb(), id, user, input, {
      generate: generateText, publish: publishAuxiliary,
    });
    if ("message" in result) return Response.json(result, { status: 201, headers });
    if (result.status === 404) return failure(404, "Match not found.");
    if (result.status === 400) return failure(400, "Enter a message of 1 to 280 characters.");
    if (result.status === 422) return failure(422, "Please keep chat respectful and on topic.");
    return failure(503, "Moderation unavailable. Try again later.", 5);
  } catch {
    return failure(503, "Chat unavailable. Try again later.", 5);
  }
}
