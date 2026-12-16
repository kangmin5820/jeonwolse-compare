/**
 * 개인정보 없는 측정 이벤트 인터페이스(명세 9장·16.10).
 * 분석 도구가 없어도 앱은 동작한다. 도구를 도입할 때 setAnalyticsSink로 연결하고
 * 동의·개인정보 처리를 함께 설정한다. 주소·금액·메모·질문 원문은 props 타입상 넣을 수 없다.
 */
export type AnalyticsEvent =
  | { name: "comparison_started" }
  | { name: "comparison_completed"; candidateCount: number }
  | { name: "checklist_opened" }
  | { name: "checklist_item_updated"; status: string }
  | { name: "report_printed" }
  | { name: "saved_comparison_reopened" }
  | { name: "ai_explanation_requested"; priority: string }
  | { name: "ai_explanation_completed"; status: string; latencyMs: number; promptVersion?: string; model?: string; tokens?: number }
  | { name: "ai_chat_sent" }
  | { name: "ai_response_failed"; mode: "explain" | "chat"; status: string; latencyMs: number };

type Sink = (event: AnalyticsEvent) => void;

let sink: Sink = () => {};

export function setAnalyticsSink(next: Sink): void {
  sink = next;
}

export function track(event: AnalyticsEvent): void {
  try {
    sink(event);
  } catch {
    // 측정 실패가 기능을 막지 않게 한다.
  }
}
