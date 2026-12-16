"use client";

import { useMemo, useRef, useState } from "react";
import { buildContext, priorityLabels } from "@/domain/ai/context";
import { PROMPT_VERSION, contextFingerprint, toAiInput } from "@/domain/ai/input";
import type { AiFailure } from "@/domain/ai/result";
import { buildCodeSummary } from "@/domain/ai/summary";
import { metricLabels, totalCostMetric, type CandidateResult } from "@/domain/cost/calc";
import { priorities, type Comparison, type Priority } from "@/domain/cost/schema";
import { track } from "@/lib/analytics";
import { getAppState, updateComparison } from "@/lib/storage/store";
import { formatKst } from "@/lib/time";
import { WonInput } from "../fields";
import { postAi } from "./aiClient";
import { ConsentGate } from "./ConsentGate";
import { ExplanationBlocks } from "./ExplanationBlocks";
import { useAiConfigured, useAiConsent, useAiData } from "./useAiStore";

type Props = { comparison: Comparison; results: CandidateResult[] };

function fingerprintOf(c: Comparison, priority: Priority): string {
  return contextFingerprint(toAiInput(c), {
    priority,
    initialCashBudgetWon: c.initialCashBudgetWon ?? null,
    monthlyBudgetWon: c.monthlyBudgetWon ?? null,
  });
}

export function AiSection({ comparison, results }: Props) {
  const priority: Priority = comparison.priority ?? "totalCost";
  const configured = useAiConfigured();
  const [consented, setConsented] = useAiConsent();
  const { explanation, setExplanation } = useAiData(comparison.id);
  const [loading, setLoading] = useState(false);
  const [failure, setFailure] = useState<AiFailure | null>(null);
  const [askConsent, setAskConsent] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const inFlight = useRef(false);

  const hasOk = results.some((r) => r.status === "ok");
  const blocked = results.some((r) => r.status === "error" && r.issues.some((i) => i.code === "loanExceedsDeposit" || i.code === "outOfRange"));
  const currentFingerprint = useMemo(() => fingerprintOf(comparison, priority), [comparison, priority]);

  const summary = useMemo(() => {
    const ctx = buildContext(toAiInput(comparison), {
      priority,
      initialCashBudgetWon: comparison.initialCashBudgetWon ?? null,
      monthlyBudgetWon: comparison.monthlyBudgetWon ?? null,
    });
    return buildCodeSummary(ctx, (id) => comparison.candidates.find((c) => c.id === id)?.label ?? "후보");
  }, [comparison, priority]);

  const stale = explanation ? explanation.result.contextFingerprint !== currentFingerprint : false;

  const request = async (force: boolean) => {
    if (inFlight.current) return; // 중복 클릭은 한 번만 보낸다.
    setNotice(null);
    if (!consented) {
      setAskConsent(true);
      return;
    }
    if (
      !force &&
      explanation &&
      explanation.result.contextFingerprint === currentFingerprint &&
      explanation.result.promptVersion === PROMPT_VERSION
    ) {
      setFailure(null);
      setNotice(`같은 조건으로 ${formatKst(explanation.result.generatedAt)}에 받은 설명을 다시 보여 드려요. 새로 요청하지 않았어요.`);
      return;
    }
    inFlight.current = true;
    setLoading(true);
    setFailure(null);
    const controller = new AbortController();
    abortRef.current = controller;
    const started = performance.now();
    const sentId = comparison.id;
    track({ name: "ai_explanation_requested", priority });
    const result = await postAi(
      "/api/ai/explain",
      {
        requestId: crypto.randomUUID(),
        adultConfirmed: true,
        comparison: toAiInput(comparison),
        priority,
        initialCashBudgetWon: comparison.initialCashBudgetWon ?? null,
        monthlyBudgetWon: comparison.monthlyBudgetWon ?? null,
      } as { requestId: string },
      controller.signal,
    );
    inFlight.current = false;
    abortRef.current = null;
    setLoading(false);
    const latencyMs = Math.round(performance.now() - started);
    // 응답을 기다리는 동안 다른 비교로 바뀌었으면 이 화면에 표시하지 않는다.
    if (getAppState().comparison?.id !== sentId) return;
    if (result.status === "success") {
      // 입력이 그사이 바뀌었으면 지문이 달라 '이전 입력 기준'으로 표시된다.
      setExplanation({ result, priority });
      track({ name: "ai_explanation_completed", status: "success", latencyMs, promptVersion: result.promptVersion, model: result.model });
    } else {
      setFailure(result);
      track({ name: "ai_response_failed", mode: "explain", status: result.status, latencyMs });
    }
  };

  return (
    <section className="card no-print flex flex-col gap-4" aria-labelledby="ai-title">
      <div>
        <h2 id="ai-title" className="text-2xl font-bold tracking-tight">
          내 조건으로 설명 보기
        </h2>
        <p className="hint">무엇을 가장 중요하게 보는지 고르면 그 기준으로 비교를 풀어 드려요. 금액은 모두 위 계산 결과에서 가져옵니다.</p>
      </div>

      <fieldset>
        <legend className="field-label">가장 중요한 기준</legend>
        <div className="flex flex-wrap gap-2">
          {priorities.map((p) => (
            <label key={p} className={`btn btn-sm ${priority === p ? "is-on" : ""}`}>
              <input
                type="radio"
                name="ai-priority"
                className="sr-only"
                checked={priority === p}
                onChange={() => updateComparison((c) => ({ ...c, priority: p }))}
              />
              {priorityLabels[p]}
            </label>
          ))}
        </div>
        {priority === "totalCost" && (
          <p className="hint mt-1">
            지금 ‘기간 총비용’은 {metricLabels[totalCostMetric(comparison.opportunityCostEnabled)]}
            {comparison.opportunityCostEnabled ? "(실제 지출 + 기회비용)" : "(기회비용 미포함)"}을 뜻해요.
          </p>
        )}
      </fieldset>

      <div className="grid gap-3 sm:grid-cols-2">
        <WonInput
          id="ai-budget-initial"
          label="초기 자기자금 예산 (선택)"
          value={comparison.initialCashBudgetWon ?? null}
          onCommit={(v) => updateComparison((c) => ({ ...c, initialCashBudgetWon: v }))}
        />
        <WonInput
          id="ai-budget-monthly"
          label="월 예산 (선택)"
          value={comparison.monthlyBudgetWon ?? null}
          onCommit={(v) => updateComparison((c) => ({ ...c, monthlyBudgetWon: v }))}
        />
      </div>

      <div>
        <h3 className="text-sm font-bold">계산 기반 요약</h3>
        <ul className="mt-1 flex flex-col gap-1 text-sm">
          {summary.map((line, i) => (
            <li key={i}>{line.text}</li>
          ))}
        </ul>
        <p className="hint mt-1">이 요약은 AI 없이 계산 결과로만 만든 문장이에요.</p>
      </div>

      <div className="border-t border-line pt-4">
        <h3 className="text-sm font-bold">AI 맞춤 설명</h3>
        {configured === false ? (
          <p className="mt-1 text-sm text-muted" role="status">
            AI 기능이 아직 설정되지 않았어요(설정 전). 비용 비교, 체크리스트, 인쇄는 그대로 쓸 수 있어요.
          </p>
        ) : (
          <>
            {askConsent && !consented ? (
              <div className="mt-2">
                <ConsentGate
                  onAccept={() => {
                    setConsented(true);
                    setAskConsent(false);
                  }}
                  onCancel={() => setAskConsent(false)}
                />
              </div>
            ) : (
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={loading || !hasOk || blocked || configured === null}
                  onClick={() => void request(false)}
                >
                  {loading ? "설명을 만들고 있어요…" : explanation && !stale ? "설명 다시 보기" : "내 조건으로 설명 보기"}
                </button>
                {loading && (
                  <button type="button" className="btn" onClick={() => abortRef.current?.abort()}>
                    중단
                  </button>
                )}
                {explanation && !loading && (
                  <button type="button" className="btn btn-sm" onClick={() => void request(true)} disabled={!hasOk || blocked}>
                    새로 받기
                  </button>
                )}
              </div>
            )}
            {!hasOk && <p className="hint mt-1">계산할 수 있는 후보가 생기면 설명을 받을 수 있어요.</p>}
            {blocked && <p className="error-text mt-1">입력 오류를 먼저 고쳐 주세요.</p>}
            <p className="hint mt-1">버튼을 누를 때만 AI를 호출해요. 입력할 때마다 호출하지 않습니다.</p>
          </>
        )}

        <div aria-live="polite">
          {loading && (
            <p className="mt-2 text-sm text-muted" role="status">
              답변을 검증한 뒤 한 번에 보여 드려요. 최대 25초쯤 걸릴 수 있어요.
            </p>
          )}
          {notice && <p className="mt-2 text-sm text-muted">{notice}</p>}
          {failure && (
            <div className="mt-2 rounded-lg bg-warn-soft p-3 text-sm" role="alert">
              <p>{failure.message}</p>
              {failure.status === "invalidResponse" && <p className="mt-1">위의 계산 기반 요약은 그대로 믿고 보셔도 돼요.</p>}
              {failure.retryable && (
                <button type="button" className="btn btn-sm mt-2" onClick={() => void request(true)}>
                  다시 시도
                </button>
              )}
            </div>
          )}
        </div>

        {explanation && (
          <div className={`mt-3 rounded-xl border p-3 ${stale ? "border-warn bg-warn-soft" : "border-line"}`}>
            <p className="mb-2 text-xs text-muted">
              {stale && <span className="badge mr-2 text-warn">이전 입력 기준</span>}
              {priorityLabels[explanation.priority]} 기준 · {formatKst(explanation.result.generatedAt)} 생성
              {stale ? " · 입력이나 기준이 바뀌었어요. ‘새로 받기’를 눌러 주세요." : ""}
            </p>
            <ExplanationBlocks result={explanation.result} />
            {summary.some((l) => l.text.startsWith("입력된 비용 기준")) && (
              <p className="mt-2 text-sm font-medium text-warn">입력된 비용 기준입니다. 미입력 비용은 0원으로 추정하지 않았어요.</p>
            )}
            <p className="hint mt-2">AI가 쓴 문장이며, 금액은 계산 엔진의 값을 그대로 넣었어요. 안전 여부를 판정하지 않습니다.</p>
          </div>
        )}
      </div>

      <p className="hint">더 궁금한 점은 화면 오른쪽 아래의 ‘AI 챗봇’에 물어보세요.</p>
    </section>
  );
}
