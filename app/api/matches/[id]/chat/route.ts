import { readJson } from "@/lib/server/read-json";
import { requireUser } from "@/lib/server/auth";
import { generateText } from "@/lib/server/ai";
import { publishAuxiliary } from "@/lib/server/auxiliary";
import { readChat, setReaction, submitChat } from "@/lib/server/chat";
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

export async function GET(request: Request, context: Context) {
  const { id } = await context.params;
  try {
    const personalized = new URL(request.url).searchParams.get("viewer") === "1";
    const user = personalized ? await requireUser(request) : null;
    const userId = user instanceof Response ? undefined : user?.id;
    const messages = await readChat(getDb(), id, userId);
    if (!messages) return failure(404, "Match not found.");
    if (!personalized) return Response.json({ messages }, { headers });
    return Response.json({ messages, signedIn: !!userId }, {
      headers: { "Cache-Control": "private, no-store", Vary: "Cookie, Authorization" },
    });
  } catch {
    return failure(503, "Chat history unavailable.", 5);
  }
}

export function POST(request: Request, context: Context) {
  return write(request, context, "send");
}

export function PUT(request: Request, context: Context) {
  return write(request, context, "react");
}

async function write(request: Request, context: Context, action: "send" | "react") {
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
    const body = await readJson(request);
    if (body instanceof Response) return body;
    const { value } = body;
    if (action === "react") {
      if (!value || typeof value !== "object" || !("messageId" in value) || !("choice" in value)) {
        return failure(400, "Expected a message and reaction.");
      }
      const result = await setReaction(getDb(), id, user.id, value.messageId, value.choice, publishAuxiliary);
      if ("message" in result) return Response.json(result, { headers: { "Cache-Control": "private, no-store" } });
      return failure(result.status, result.status === 404 ? "Message not found." : "Invalid reaction.");
    }
    const replyTo = value && typeof value === "object" && "replyTo" in value ? value.replyTo : undefined;
    const input = value && typeof value === "object" && "text" in value ? value.text : undefined;
    const result = await submitChat(getDb(), id, user, input, {
      generate: generateText, publish: publishAuxiliary,
    }, replyTo);
    if ("message" in result) return Response.json(result, { status: 201, headers });
    if (result.status === 404) return failure(404, "Match or message not found.");
    if (result.status === 400) return failure(400, "Enter a message of 1 to 280 characters.");
    if (result.status === 422) return failure(422, "Please keep chat respectful and on topic.");
    return failure(503, "Moderation unavailable. Try again later.", 5);
  } catch {
    return failure(503, "Chat unavailable. Try again later.", 5);
  }
}
