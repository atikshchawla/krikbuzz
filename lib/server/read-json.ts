function tooLarge() {
  return Response.json({ error: "Request body too large." }, {
    status: 413, headers: { "Cache-Control": "no-store" },
  });
}

export async function readJson(request: Request, limit = 8192): Promise<{ value: unknown } | Response> {
  if (Number(request.headers.get("content-length")) > limit) return tooLarge();
  const reader = request.body?.getReader();
  if (!reader) return { value: null };

  const bytes = new Uint8Array(limit);
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (size + value.byteLength > limit) {
        // Cancellation may wait for the sender or a second stream consumer.
        void reader.cancel().catch(() => {});
        return tooLarge();
      }
      bytes.set(value, size);
      size += value.byteLength;
    }
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, size));
    return { value: JSON.parse(text) };
  } catch {
    // Let each route retain its existing invalid-input response.
    return { value: null };
  } finally {
    reader.releaseLock();
  }
}
