import { handleAiRequest } from "@/lib/ai/http";

export async function POST(request: Request) {
  return handleAiRequest(request, "explain");
}
