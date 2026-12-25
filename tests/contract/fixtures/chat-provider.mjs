// Only loaded by the disposable runtime via NODE_OPTIONS.
const original = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = new URL(input.url ?? input);
  if (url.hostname !== "api.cloudflare.com") return original(input, init);
  const body = JSON.parse(init?.body ?? await input.text());
  const { text } = JSON.parse(body.messages[1].content);
  if (text === "timeout") return new Response(null, { status: 503 });
  const response = text === "flagged" ? "BLOCK" : "ALLOW";
  return Response.json({ success: true, result: { response } });
};
