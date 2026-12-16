import { z } from "zod";
import { getOrCreateSession, getSessionSecret, hashIp } from "@/lib/ai/session";
import { getKv } from "@/lib/kv";
import { lookupAptRent } from "@/lib/providers/aptRent";

const bodySchema = z.strictObject({
  lawdCd: z.string().regex(/^\d{5}$/),
  months: z.union([z.literal(6), z.literal(12)]),
});

const HOURLY_LIMIT = 30;

/**
 * 아파트 전월세 실거래 조회. 클라이언트는 지역코드와 기간만 보낼 수 있고,
 * 외부 호스트와 경로는 서버에 고정돼 있다. 인증키는 서버 환경변수에서만 읽는다.
 */
export async function POST(request: Request) {
  const headers = { "Cache-Control": "no-store" };
  const text = await request.text();
  if (text.length > 1024) return Response.json({ status: "invalidRequest" }, { status: 413, headers });
  let parsed;
  try {
    parsed = bodySchema.safeParse(JSON.parse(text));
  } catch {
    return Response.json({ status: "invalidRequest" }, { status: 400, headers });
  }
  if (!parsed.success) return Response.json({ status: "invalidRequest" }, { status: 400, headers });

  const kv = getKv();
  const secret = getSessionSecret();
  const session = getOrCreateSession(request.headers.get("cookie"), secret, new URL(request.url).protocol === "https:");
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const hour = new Date().toISOString().slice(0, 13);
  const responseHeaders = new Headers(headers);
  if (session.setCookie) responseHeaders.append("Set-Cookie", session.setCookie);
  try {
    const count = await kv.incrBy(`pd:rl:${hashIp(ip, secret)}:${hour}`, 1, 3600);
    if (count > HOURLY_LIMIT) {
      return Response.json(
        { status: "unavailable", message: "조회 요청이 많아요. 잠시 뒤 다시 시도해 주세요. 비교는 직접 입력으로 계속할 수 있어요.", months: [] },
        { status: 429, headers: responseHeaders },
      );
    }
  } catch {
    return Response.json(
      { status: "unavailable", message: "지금은 조회할 수 없어요. 비교는 직접 입력으로 계속할 수 있어요.", months: [] },
      { status: 503, headers: responseHeaders },
    );
  }

  const result = await lookupAptRent(parsed.data.lawdCd, parsed.data.months, {
    serviceKey: process.env.DATA_GO_KR_SERVICE_KEY || null,
    mode: process.env.PUBLIC_DATA_MODE === "live" ? "live" : "disabled",
    kv,
    fetch: (url, init) => fetch(url, { ...init, cache: "no-store" }),
    now: () => new Date(),
  });
  // 지역코드·건수·상태만 남긴다. 인증키가 든 URL은 로그에 넣지 않는다.
  console.info("[public-data]", JSON.stringify({ provider: "aptRent", status: result.status, months: result.months.length }));
  return Response.json(result, { headers: responseHeaders });
}
