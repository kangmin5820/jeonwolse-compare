"use client";

import { PROMPT_VERSION } from "@/domain/ai/input";
import { failureMessages, type AiFailure, type AiResult } from "@/domain/ai/result";

function localFailure(status: "unavailable" | "cancelled", requestId: string, message?: string, retryable?: boolean): AiFailure {
  return {
    status,
    requestId,
    contextFingerprint: "",
    calculationVersion: "",
    promptVersion: PROMPT_VERSION,
    generatedAt: new Date().toISOString(),
    ...failureMessages[status],
    ...(message ? { message } : {}),
    ...(retryable === undefined ? {} : { retryable }),
  };
}

/** AI 경로 호출. 어떤 실패도 복구 안내가 있는 AiResult로 바꿔 돌려준다. */
export async function postAi(path: string, body: { requestId: string }, signal: AbortSignal): Promise<AiResult> {
  try {
    const response = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal,
      cache: "no-store",
    });
    const data = (await response.json()) as AiResult | { status: "invalidRequest"; message: string };
    if (data.status === "invalidRequest") {
      return localFailure("unavailable", body.requestId, "요청을 보낼 수 없었어요. 입력 오류를 고치거나 질문을 줄여서 다시 시도해 주세요.", false);
    }
    return data;
  } catch {
    if (signal.aborted) return localFailure("cancelled", body.requestId);
    return localFailure("unavailable", body.requestId, "네트워크 문제로 AI 응답을 받지 못했어요. 연결을 확인하고 다시 시도해 주세요.");
  }
}

/** 지연 시간 측정용. 반환된 함수를 부르면 지난 시간을 ms로 준다. */
export function startTimer(): () => number {
  const started = performance.now();
  return () => Math.round(performance.now() - started);
}
