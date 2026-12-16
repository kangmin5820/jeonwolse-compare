/** 모델 공급자 추상화. 테스트는 모의 구현으로, 운영은 Gemini 어댑터로 돌린다. */
export type ProviderRequest = {
  system: string;
  contents: { role: "user" | "model"; text: string }[];
  jsonSchema: unknown;
  maxOutputTokens: number;
  signal: AbortSignal;
  /** 이번 시도에 쓸 수 있는 시간(ms) */
  timeoutMs: number;
};

export type ProviderUsage = { promptTokens?: number; outputTokens?: number; totalTokens?: number };

export type ProviderResponse =
  | { status: "ok"; text: string; usage: ProviderUsage }
  /** 안전 정책으로 막힌 경우. 재시도하지 않는다 */
  | { status: "blocked"; usage: ProviderUsage }
  /** 빈 응답·잘린 응답 */
  | { status: "empty"; usage: ProviderUsage }
  /** 일시적 오류(429·5xx·네트워크). 한 번 재시도할 수 있다 */
  | { status: "transient"; httpStatus?: number; rateLimited: boolean }
  /** 인증·요청 형식 오류. 재시도하지 않는다 */
  | { status: "fatal"; httpStatus?: number }
  | { status: "aborted" };

export interface AiProvider {
  readonly model: string;
  generate(request: ProviderRequest): Promise<ProviderResponse>;
}
