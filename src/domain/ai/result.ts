import type { AiBlock } from "./output";

export type AiStatus =
  | "success"
  | "notConfigured"
  | "rateLimited"
  | "unavailable"
  | "blocked"
  | "invalidResponse"
  | "cancelled";

/** status·fingerprint·버전·시각은 서버가 넣는다(명세 16.6). */
export type AiResultBase = {
  requestId: string;
  contextFingerprint: string;
  calculationVersion: string;
  promptVersion: string;
  generatedAt: string;
};

export type AiSuccess = AiResultBase & {
  status: "success";
  model: string;
  blocks: AiBlock[];
  followUpQuestions: string[];
  /** 서버가 계산해 발급한 금액·기간·비율. 렌더러가 토큰 자리에 치환한다. */
  facts: { id: string; display: string }[];
  /** 익명 후보 토큰 → 브라우저의 후보 ID. 이름은 브라우저에서만 붙인다. */
  aliases: { alias: string; candidateId: string }[];
  /** source ID는 서버의 검토된 콘텐츠에서 공식 URL로 변환한다. */
  sources: { id: string; name: string; url: string }[];
};

export type AiFailure = AiResultBase & {
  status: Exclude<AiStatus, "success">;
  /** 사용자에게 보여 줄 복구 안내 */
  message: string;
  /** 같은 요청을 다시 보내 볼 만한지 */
  retryable: boolean;
};

export type AiResult = AiSuccess | AiFailure;

export const failureMessages: Record<Exclude<AiStatus, "success">, { message: string; retryable: boolean }> = {
  notConfigured: {
    message: "AI 기능이 아직 설정되지 않았어요. 비용 비교와 체크리스트는 그대로 쓸 수 있어요.",
    retryable: false,
  },
  rateLimited: {
    message: "요청 한도에 도달했어요. 잠시 뒤에 다시 시도해 주세요. 비용 비교와 체크리스트는 계속 쓸 수 있어요.",
    retryable: true,
  },
  unavailable: {
    message: "AI 응답을 받지 못했어요. 잠시 뒤에 다시 시도해 주세요.",
    retryable: true,
  },
  blocked: {
    message: "이 질문에는 AI가 답하지 않았어요. 질문을 바꿔서 다시 물어봐 주세요.",
    retryable: false,
  },
  invalidResponse: {
    message: "AI 답변이 검증을 통과하지 못해 표시하지 않았어요. 아래 계산 기반 요약을 참고하거나 질문을 바꿔 다시 물어봐 주세요.",
    retryable: true,
  },
  cancelled: {
    message: "요청을 중단했어요. 이미 처리된 사용량은 취소되지 않을 수 있어요.",
    retryable: true,
  },
};
