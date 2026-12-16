import { connection } from "next/server";
import { isAiConfigured } from "@/lib/ai/http";

/** AI 사용 가능 여부만 알려 준다. 키·모델 이름은 내보내지 않는다. */
export async function GET() {
  await connection();
  return Response.json({ configured: isAiConfigured() }, { headers: { "Cache-Control": "no-store" } });
}
