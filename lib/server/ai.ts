import type { PrismaClient } from "@prisma/client";
import { getDb } from "./db/client";
import { readConfig } from "./config";

export const model = "@cf/ibm-granite/granite-4.0-h-micro";
type Request = {
  purpose: "chat" | "ask" | "summary" | "commentary";
  system: string;
  prompt: string;
  maxTokens: number;
};

type Transport = (url: string, options: RequestInit) => Promise<Response>;

const daily = { commentary: 1200, chat: 2500, ask: 2500, summary: 1800 };

export async function dailyUsage() {
  const utcDay = new Date().toISOString().slice(0, 10);
  const ids = Object.keys(daily).map(purpose => utcDay + "/" + purpose);
  const rows = await getDb().aiUsage.findMany({
    where: { id: { in: ids } },
    select: { id: true, requests: true, reserved: true },
  }).catch(() => null);
  const purposes = Object.fromEntries(Object.entries(daily).map(([purpose, cap]) => {
    const row = rows?.find(entry => entry.id === utcDay + "/" + purpose);
    return [purpose, {
      cap, requests: rows ? row?.requests ?? 0 : null, reserved: rows ? row?.reserved ?? 0 : null,
    }];
  }));
  return {
    utcDay, scope: "database", status: rows ? "available" : "unavailable",
    unit: "estimated-neurons", purposes,
  };
}

async function reserve(db: PrismaClient, { system, prompt, purpose, maxTokens }: Request, now: number) {
  const bytes = Buffer.byteLength(system) + Buffer.byteLength(prompt);
  if (bytes > 8192 || !Number.isInteger(maxTokens) || maxTokens < 1 || maxTokens > 512) {
    throw new Error("Invalid AI request");
  }
  // Upper estimate for Granite. Count each UTF-8 byte as a token, allow
  // framing overhead, round rates up and never refund an uncertain request.
  const cost = Math.ceil((bytes + 512) * 0.0016 + maxTokens * 0.011);
  const id = new Date(now).toISOString().slice(0, 10) + "/" + purpose;
  // Conditional upsert on _id. Exceeding the cap causes a duplicate key,
  // even when different processes race for the last reservation.
  const result = await db.$runCommandRaw({
    update: "AiUsage",
    updates: [{
      q: { _id: id, reserved: { $lte: daily[purpose] - cost } },
      u: { $inc: { reserved: cost, requests: 1 } }, upsert: true,
    }],
  });
  if (result.n !== 1 || result.ok !== 1 || result.writeErrors || result.writeConcernError) {
    throw new Error("AI budget unavailable");
  }
}

export function createGenerator(
  db: PrismaClient, { account, token }: { account: string; token: string },
  send: Transport = fetch, now = Date.now,
) {
  let failures = 0;
  let retryAt = 0;
  async function complete({ system, prompt, maxTokens }: Request) {
    const url = "https://api.cloudflare.com/client/v4/accounts/" + encodeURIComponent(account) + "/ai/run/" + model;
    const response = await send(url, {
      method: "POST", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(5000),
      headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: JSON.stringify({
        messages: [{ role: "system", content: system }, { role: "user", content: prompt }],
        max_tokens: maxTokens, temperature: 0.1,
      }),
    });
    if (response.status === 429) retryAt = now() + 60_000;
    if (!response.ok) throw new Error("AI unavailable");
    const body = await response.json();
    if (body?.success !== true) throw new Error("AI unavailable");
    const result = body.result;
    let text = result?.response;
    if (result?.choices !== undefined) {
      const choice = Array.isArray(result.choices) && result.choices[0];
      if (choice?.finish_reason !== "stop" || choice.message?.role !== "assistant" ||
          choice.message.refusal) throw new Error("AI unavailable");
      text = choice.message.content;
    }
    if (typeof text !== "string" || !text.trim()) throw new Error("AI unavailable");
    return text;
  }

  return async (request: Request): Promise<string> => {
    if (retryAt > now()) throw new Error("AI unavailable");
    await reserve(db, request, now());
    try {
      const text = await complete(request);
      failures = 0;
      return text;
    } catch {
      if (++failures >= 3) retryAt = now() + 60_000;
      throw new Error("AI unavailable");
    }
  };
}

let generate: ReturnType<typeof createGenerator> | undefined;
export async function generateText(request: Request) {
  if (!generate) {
    const { CLOUDFLARE_ACCOUNT_ID: account, CLOUDFLARE_API_TOKEN: token } = readConfig(process.env);
    if (!account || !token) throw new Error("AI unavailable");
    generate = createGenerator(getDb(), { account, token });
  }
  return generate(request);
}
