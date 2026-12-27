import { adminResources } from "./snapshot";

export async function GET(request: Request) {
  const result = await adminResources(request);
  return result instanceof Response ? result : Response.json(result, { headers: { "Cache-Control": "no-store" } });
}
