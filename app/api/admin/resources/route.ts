import { requireAdmin } from "@/lib/server/auth";
import { dailyUsage } from "@/lib/server/ai";
import { chatUsage } from "@/lib/server/chat-limit";
import { readFanout } from "@/lib/server/resource-ipc";

export async function GET(request: Request) {
  const admin = await requireAdmin(request);
  if (admin instanceof Response) return admin;
  const [ai, fanout] = await Promise.all([dailyUsage(), readFanout()]);
  return Response.json({
    ai, providerBilling: null, redis: { chat: chatUsage(), fanout },
  }, { headers: { "Cache-Control": "no-store" } });
}
