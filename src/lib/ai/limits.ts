import type { KvStore } from "@/lib/kv";

export type LimitConfig = {
  sessionHourlyLimit: number;
  dailyLimit: number;
};

export type Reservation =
  | { ok: true; release: () => Promise<void> }
  | { ok: false; reason: "duplicate" | "inFlight" | "session" | "ip" | "daily" };

const IN_FLIGHT_TTL = 40;
const REQUEST_TTL = 600;

function hourBucket(now: Date): string {
  return now.toISOString().slice(0, 13);
}

/** 일일 한도는 한국 날짜 기준으로 센다. */
function kstDay(now: Date): string {
  return new Date(now.getTime() + 9 * 3600 * 1000).toISOString().slice(0, 10);
}

/**
 * 한도 예약과 세션별 in-flight 잠금(명세 16.8).
 * 같은 requestId는 한 번만 처리하고, 세션당 동시에 한 요청만 모델로 보낸다.
 * 쿠키 재발급 우회에 대비해 IP 해시 한도(세션 한도의 3배)와 전역 일일 한도를 함께 건다.
 */
export async function reserve(
  kv: KvStore,
  ids: { sessionId: string; ipHash: string; requestId: string },
  config: LimitConfig,
  now: Date,
): Promise<Reservation> {
  if (!(await kv.setIfAbsent(`ai:req:${ids.sessionId}:${ids.requestId}`, "1", REQUEST_TTL))) {
    return { ok: false, reason: "duplicate" };
  }
  const lockKey = `ai:inflight:${ids.sessionId}`;
  if (!(await kv.setIfAbsent(lockKey, ids.requestId, IN_FLIGHT_TTL))) {
    return { ok: false, reason: "inFlight" };
  }
  const release = async () => {
    if ((await kv.get(lockKey)) === ids.requestId) await kv.del(lockKey);
  };
  try {
    const hour = hourBucket(now);
    if ((await kv.incrBy(`ai:s:${ids.sessionId}:${hour}`, 1, 3600)) > config.sessionHourlyLimit) {
      await release();
      return { ok: false, reason: "session" };
    }
    if ((await kv.incrBy(`ai:ip:${ids.ipHash}:${hour}`, 1, 3600)) > config.sessionHourlyLimit * 3) {
      await release();
      return { ok: false, reason: "ip" };
    }
    if ((await kv.incrBy(`ai:day:${kstDay(now)}`, 1, 2 * 86400)) > config.dailyLimit) {
      await release();
      return { ok: false, reason: "daily" };
    }
  } catch (error) {
    await release().catch(() => {});
    throw error;
  }
  return { ok: true, release };
}

/** 실제 SDK 사용량 메타데이터로 일별 토큰 합계를 집계한다. 단가는 코드에 고정하지 않는다. */
export async function recordUsage(kv: KvStore, totalTokens: number | undefined, now: Date): Promise<void> {
  if (!totalTokens || totalTokens <= 0) return;
  await kv.incrBy(`ai:tokens:${kstDay(now)}`, totalTokens, 35 * 86400);
}
