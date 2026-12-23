// Keep writes closed until the shared requireAdmin guard is available.
export async function POST() {
  return Response.json({ error: "Unauthorized" }, {
    status: 401, headers: { "Cache-Control": "no-store" },
  });
}
