import { expect, test } from "bun:test";
import { createGenerator } from "@/lib/server/ai";
import { testDatabase } from "./database";

const db = testDatabase();
const config = { account: "fixture", token: "dummy" };
const input = { purpose: "chat", system: "Moderate", prompt: "Great shot", maxTokens: 12 } as const;

test("Granite REST returns the completed assistant message from the observed envelope", async () => {
  const generate = createGenerator(db, config, async () => Response.json({
    success: true,
    result: {
      choices: [{ message: { role: "assistant", content: "A fine boundary." }, finish_reason: "stop" }],
      usage: { neurons: 0.0924 },
    },
  }));
  expect(await generate(input)).toBe("A fine boundary.");
});

test("truncated, refused or empty Granite choices cannot fall back to legacy text", async () => {
  const message = { role: "assistant", content: "partial text" };
  for (const choices of [
    [{ message, finish_reason: "length" }],
    [{ message, finish_reason: "content_filter" }],
    [{ message: { ...message, refusal: "declined" }, finish_reason: "stop" }],
    [{ message: { ...message, content: "  " }, finish_reason: "stop" }],
    [{ message: { ...message, content: null }, finish_reason: "stop" }],
    [{ message: { ...message, role: "user" }, finish_reason: "stop" }],
    [{ message }], [], null,
  ]) {
    const generate = createGenerator(db, config, async () => Response.json({
      success: true, result: { choices, response: "unsafe fallback" },
    }));
    await expect(generate(input)).rejects.toThrow("AI unavailable");
  }
});

test("Workers AI uses bounded, separate messages and returns the provider's text", async () => {
  const generate = createGenerator(db, config, async (url, options) => {
    expect(url).toBe("https://api.cloudflare.com/client/v4/accounts/fixture/ai/run/@cf/ibm-granite/granite-4.0-h-micro");
    expect(options.headers).toMatchObject({ Authorization: "Bearer dummy" });
    expect(options.signal).toBeInstanceOf(AbortSignal);
    expect(JSON.parse(String(options.body))).toMatchObject({
      messages: [{ role: "system", content: "Moderate" }, { role: "user", content: "Great shot" }],
      max_tokens: 12,
    });
    return Response.json({ success: true, result: { response: "allow" } });
  });
  expect(await generate(input)).toBe("allow");
});

test("concurrent commentary reservations survive restarts and leave interactive capacity", async () => {
  let now = Date.parse("2030-02-01T23:59:59Z");
  let calls = 0;
  const send = async () => {
    calls++;
    return Response.json({ success: true, result: { response: "ok" } });
  };
  const request = { ...input, purpose: "commentary" as const, prompt: "x".repeat(8100), maxTokens: 512 };
  // 20 neurons reserved per call. The last 20 must go to just one worker.
  const start = () => createGenerator(db, config, send, () => now);
  for (let i = 0; i < 59; i++) await start()(request);
  const results = await Promise.allSettled([1, 2].map(() => start()(request)));
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  expect(calls).toBe(60);
  expect(await start()(input)).toBe("ok");
  now += 1000;
  expect(await start()(request)).toBe("ok");
});

test("rate limits open the circuit, reject locally and allow a later probe", async () => {
  let calls = 0;
  let now = Date.now();
  const generate = createGenerator(db, config, async () => ++calls === 1
    ? new Response("sensitive provider error", { status: 429 })
    : Response.json({ success: true, result: { response: "ok" } }), () => now);
  await expect(generate(input)).rejects.toThrow("AI unavailable");
  await expect(generate(input)).rejects.toThrow("AI unavailable");
  expect(calls).toBe(1);
  now += 61_000;
  expect(await generate(input)).toBe("ok");
});
