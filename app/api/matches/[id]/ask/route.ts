import { generateText } from "@/lib/server/ai";
import { handleAsk } from "@/lib/server/ask-handler";

export async function POST(request: Request, context: RouteContext<"/api/matches/[id]/ask">) {
  const { id } = await context.params;
  return handleAsk(request, id, generateText);
}
