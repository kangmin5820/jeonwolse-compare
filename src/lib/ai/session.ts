import { createHmac, createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";

export const SESSION_COOKIE = "jw_sid";
const MAX_AGE_SECONDS = 60 * 60 * 24;

/**
 * 세션 서명 키. 운영에서는 SESSION_SECRET을 반드시 설정한다.
 * 없으면 프로세스마다 임의 키를 만들어 쓰므로 재시작·다중 인스턴스에서 세션이 이어지지 않는다(개발용).
 */
let fallbackSecret: string | null = null;
export function getSessionSecret(): string {
  const configured = process.env.SESSION_SECRET;
  if (configured && configured.length >= 16) return configured;
  fallbackSecret ??= randomBytes(32).toString("hex");
  return fallbackSecret;
}

function sign(id: string, secret: string): string {
  return createHmac("sha256", secret).update(id).digest("base64url");
}

export function verifySessionCookie(value: string | undefined, secret: string): string | null {
  if (!value) return null;
  const [id, signature] = value.split(".");
  if (!id || !signature || !/^[0-9a-f-]{36}$/.test(id)) return null;
  const expected = Buffer.from(sign(id, secret));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  return id;
}

export function readCookie(header: string | null, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return rest.join("=");
  }
  return undefined;
}

/** 서버 발급 서명 쿠키로 세션을 식별한다. 새로 만들었으면 setCookie를 돌려준다. */
export function getOrCreateSession(cookieHeader: string | null, secret: string, secure: boolean) {
  const existing = verifySessionCookie(readCookie(cookieHeader, SESSION_COOKIE), secret);
  if (existing) return { sessionId: existing, setCookie: null as string | null };
  const sessionId = randomUUID();
  const cookie = `${SESSION_COOKIE}=${sessionId}.${sign(sessionId, secret)}; Path=/api; Max-Age=${MAX_AGE_SECONDS}; HttpOnly; SameSite=Strict${secure ? "; Secure" : ""}`;
  return { sessionId, setCookie: cookie };
}

/** IP 원문은 저장하지 않고 키와 섞은 해시만 한도 키로 쓴다. */
export function hashIp(ip: string, secret: string): string {
  return createHash("sha256").update(`${secret}:${ip}`).digest("hex").slice(0, 24);
}
