import "server-only";
import { ApiError, GoogleGenAI, ThinkingLevel } from "@google/genai";
import type { AiProvider, ProviderRequest, ProviderResponse, ProviderUsage } from "./provider";

/**
 * Google 공식 @google/genai SDK 어댑터(명세 16.7). 서버에서만 불러온다.
 * - 키는 서버 환경변수 GEMINI_API_KEY를 생성자에 명시적으로 전달한다.
 * - 구조화 출력은 responseMimeType + responseJsonSchema로 요청한다(설치 버전 3.9.0 타입 기준).
 * - SDK 기본 자동 재시도(기본 5회)를 끄고, 재시도는 service.ts에서 최대 1회만 한다.
 * - abortSignal은 클라이언트 쪽 중단일 뿐이라 이미 발생한 사용량은 취소되지 않는다.
 */
const thinkingLevels: Record<string, ThinkingLevel> = {
  MINIMAL: ThinkingLevel.MINIMAL,
  LOW: ThinkingLevel.LOW,
  MEDIUM: ThinkingLevel.MEDIUM,
  HIGH: ThinkingLevel.HIGH,
};

/**
 * thinkingLevel: 사고 토큰도 maxOutputTokens와 제한 시간을 쓰므로, 사고형 모델은 낮은 수준을 지정해야
 * 25초 안에 답이 온다. 비우면 모델 기본값을 쓴다(사고 기능이 없는 모델은 비워 둔다).
 */
export function createGeminiProvider(apiKey: string, model: string, thinkingLevel?: string): AiProvider {
  const level = thinkingLevel ? thinkingLevels[thinkingLevel.toUpperCase()] : undefined;
  const client = new GoogleGenAI({ apiKey });
  return {
    model,
    async generate(request: ProviderRequest): Promise<ProviderResponse> {
      try {
        const response = await client.models.generateContent({
          model,
          contents: request.contents.map((c) => ({ role: c.role, parts: [{ text: c.text }] })),
          config: {
            systemInstruction: request.system,
            responseMimeType: "application/json",
            responseJsonSchema: request.jsonSchema,
            maxOutputTokens: request.maxOutputTokens,
            temperature: 0.2,
            ...(level ? { thinkingConfig: { thinkingLevel: level } } : {}),
            abortSignal: request.signal,
            httpOptions: { timeout: request.timeoutMs, retryOptions: { attempts: 1 } },
          },
        });
        const usage: ProviderUsage = {
          promptTokens: response.usageMetadata?.promptTokenCount,
          outputTokens: response.usageMetadata?.candidatesTokenCount,
          totalTokens: response.usageMetadata?.totalTokenCount,
        };
        if (response.promptFeedback?.blockReason) return { status: "blocked", usage };
        const finish = response.candidates?.[0]?.finishReason;
        if (finish && ["SAFETY", "PROHIBITED_CONTENT", "BLOCKLIST", "SPII", "RECITATION"].includes(String(finish))) {
          return { status: "blocked", usage };
        }
        const text = response.text;
        if (!text || text.trim() === "") return { status: "empty", usage };
        return { status: "ok", text, usage };
      } catch (error) {
        if (request.signal.aborted) return { status: "aborted" };
        if (error instanceof ApiError) {
          const status = error.status;
          if (status === 429) return { status: "transient", httpStatus: status, rateLimited: true };
          if (status === 408 || status >= 500) return { status: "transient", httpStatus: status, rateLimited: false };
          return { status: "fatal", httpStatus: status };
        }
        // 네트워크 오류·시간 초과. 오류 원문에는 요청 내용이 섞일 수 있어 남기지 않는다.
        return { status: "transient", rateLimited: false };
      }
    },
  };
}
