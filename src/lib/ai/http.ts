import "server-only";
import { MAX_REQUEST_BYTES } from "@/domain/ai/input";
import { getKv } from "@/lib/kv";
import { createGeminiProvider } from "./gemini";
import type { AiProvider } from "./provider";
import { runChat, runExplain, type AiConfig, type AiDeps } from "./service";
import { getOrCreateSession, getSessionSecret, hashIp } from "./session";

function intEnv(name: string, fallback: number): number {
  const value = Number(process.env[name]);
  return Number.isInteger(value) && value > 0 ? value : fallback;
}

export function readAiConfig(): AiConfig {
  return {
    enabled: process.env.AI_ENABLED === "true",
    dailyLimit: intEnv("AI_DAILY_REQUEST_LIMIT", 500),
    sessionHourlyLimit: intEnv("AI_SESSION_HOURLY_LIMIT", 20),
    maxOutputTokens: intEnv("AI_MAX_OUTPUT_TOKENS", 1200),
    totalTimeoutMs: 25_000,
  };
}

let cachedProvider: { key: string; provider: AiProvider } | null = null;

function getProvider(): AiProvider | null {
  const apiKey = process.env.GEMINI_API_KEY;
  const model = process.env.GEMINI_MODEL;
  if (!apiKey || !model) return null;
  const thinking = process.env.GEMINI_THINKING_LEVEL || undefined;
  const key = `${model}:${thinking ?? ""}:${apiKey.length}:${apiKey.slice(-4)}`;
  if (cachedProvider?.key !== key) cachedProvider = { key, provider: createGeminiProvider(apiKey, model, thinking) };
  return cachedProvider.provider;
}

let cachedFallback: { key: string; provider: AiProvider } | null = null;

/** 주 모델이 느리거나 일시 오류일 때 쓸 예비 모델. GEMINI_FALLBACK_MODEL로 바꾸거나 "none"으로 끌 수 있다. */
function getFallbackProvider(): AiProvider | null {
  const apiKey = process.env.GEMINI_API_KEY;
  const model = process.env.GEMINI_FALLBACK_MODEL || "gemini-3.1-flash-lite";
  if (!apiKey || model === "none" || model === process.env.GEMINI_MODEL) return null;
  const key = `${model}:${apiKey.length}:${apiKey.slice(-4)}`;
  if (cachedFallback?.key !== key) cachedFallback = { key, provider: createGeminiProvider(apiKey, model) };
  return cachedFallback.provider;
}

/** AI_ENABLED=true이고 키·모델이 모두 설정돼야 켜진다. */
export function isAiConfigured(): boolean {
  return readAiConfig().enabled && getProvider() !== null;
}

function getDeps(): AiDeps {
  return {
    provider: getProvider(),
    fallbackProvider: getFallbackProvider(),
    kv: getKv(),
    config: readAiConfig(),
    now: () => new Date(),
    // 상태·지연·토큰 수·버전·모델만 남긴다. 질문·답변·금액·주소·키는 로그에 넣지 않는다.
    log: (entry) => console.info("[ai]", JSON.stringify(entry)),
  };
}

function json(body: unknown, status: number, setCookie: string | null): Response {
  const headers = new Headers({ "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  if (setCookie) headers.append("Set-Cookie", setCookie);
  return new Response(JSON.stringify(body), { status, headers });
}

export async function handleAiRequest(request: Request, mode: "explain" | "chat"): Promise<Response> {
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > MAX_REQUEST_BYTES) {
    return json({ status: "invalidRequest", message: "요청이 너무 커요." }, 413, null);
  }
  const text = await request.text();
  if (new TextEncoder().encode(text).length > MAX_REQUEST_BYTES) {
    return json({ status: "invalidRequest", message: "요청이 너무 커요." }, 413, null);
  }
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return json({ status: "invalidRequest", message: "요청 형식이 올바르지 않아요." }, 400, null);
  }

  const secret = getSessionSecret();
  const secure = new URL(request.url).protocol === "https:";
  const session = getOrCreateSession(request.headers.get("cookie"), secret, secure);
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const meta = { sessionId: session.sessionId, ipHash: hashIp(ip, secret), signal: request.signal };

  const result = mode === "explain" ? await runExplain(body, meta, getDeps()) : await runChat(body, meta, getDeps());
  return json(result.body, result.http, session.setCookie);
}
