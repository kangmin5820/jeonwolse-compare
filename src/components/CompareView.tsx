"use client";

import { Skeleton } from "./Skeleton";
import { useEffect, useMemo, useRef, useState } from "react";
import { calculateComparison } from "@/domain/cost/calc";
import { MAX_CANDIDATES, MAX_MONTHS, MIN_MONTHS } from "@/domain/cost/schema";
import { track } from "@/lib/analytics";
import {
  addCandidate,
  setDisplayUnit,
  startNewComparison,
  updateComparison,
  useAppState,
} from "@/lib/storage/store";
import { CandidateForm, fieldDomId } from "./CandidateForm";
import { DataTools } from "./DataTools";
import { RateInput } from "./fields";
import { ResultsPanel } from "./ResultsPanel";
import { AiSection } from "./ai/AiSection";
import { MarketLookup } from "./MarketLookup";

const monthPresets = [12, 24, 36, 48];

export function CompareView() {
  const { ready, comparison, displayUnit } = useAppState();
  const [activeId, setActiveId] = useState<string | null>(null);
  const [monthsText, setMonthsText] = useState<string | null>(null);
  const completedRef = useRef<string | null>(null);

  useEffect(() => {
    if (ready && !comparison) void startNewComparison();
  }, [ready, comparison]);

  const results = useMemo(() => (comparison ? calculateComparison(comparison) : []), [comparison]);

  useEffect(() => {
    if (!comparison) return;
    const okCount = results.filter((r) => r.status === "ok").length;
    if (okCount >= 2 && completedRef.current !== comparison.id) {
      completedRef.current = comparison.id;
      track({ name: "comparison_completed", candidateCount: okCount });
    }
  }, [comparison, results]);

  if (!ready || !comparison) {
    return (
      <Skeleton />
    );
  }

  const candidates = comparison.candidates;
  const active = candidates.find((c) => c.id === activeId) ?? candidates[0];
  const monthsInvalid = monthsText !== null;

  const goToField = (candidateId: string, field: string) => {
    setActiveId(candidateId);
    const domId =
      field === "months" ? "common-months" : field === "opportunityRateBp" ? "common-oppo" : fieldDomId(candidateId, field);
    requestAnimationFrame(() => {
      const el = document.getElementById(domId);
      el?.scrollIntoView({ block: "center" });
      el?.focus();
    });
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold">후보 비교</h1>
          <p className="hint">금액은 만 원 단위로 입력해요. 주소나 회원가입 없이 비교할 수 있어요.</p>
        </div>
      </div>

      <section className="card grid gap-4 md:grid-cols-3" aria-label="공통 조건">
        <div>
          <label htmlFor="common-months" className="field-label">
            비교 기간 (개월)
          </label>
          <input
            id="common-months"
            className="input max-w-[9rem]"
            type="text"
            inputMode="numeric"
            value={monthsText ?? String(comparison.months)}
            aria-invalid={monthsInvalid ? true : undefined}
            aria-describedby="common-months-hint"
            onChange={(e) => {
              const text = e.target.value.trim();
              const n = Number(text);
              if (/^\d+$/.test(text) && n >= MIN_MONTHS && n <= MAX_MONTHS) {
                setMonthsText(null);
                updateComparison((c) => ({ ...c, months: n }));
              } else {
                setMonthsText(e.target.value);
              }
            }}
            onBlur={() => setMonthsText(null)}
          />
          <p id="common-months-hint" className={monthsInvalid ? "error-text mt-1" : "hint mt-1"}>
            {monthsInvalid ? `${MIN_MONTHS}~${MAX_MONTHS} 사이의 정수로 입력해 주세요.` : "모든 후보에 같은 기간을 적용해요."}
          </p>
          <div className="mt-2 flex flex-wrap gap-1" role="group" aria-label="기간 빠른 선택">
            {monthPresets.map((m) => (
              <button
                key={m}
                type="button"
                className={`btn btn-sm ${comparison.months === m ? "is-on" : ""}`}
                aria-pressed={comparison.months === m}
                onClick={() => {
                  setMonthsText(null);
                  updateComparison((c) => ({ ...c, months: m }));
                }}
              >
                {m}개월
              </button>
            ))}
          </div>
        </div>

        <div>
          <label className="flex min-h-[44px] items-center gap-2 text-sm font-medium">
            <input
              type="checkbox"
              className="size-5"
              checked={comparison.opportunityCostEnabled}
              onChange={(e) => updateComparison((c) => ({ ...c, opportunityCostEnabled: e.target.checked }))}
            />
            자기자금 기회비용 포함
          </label>
          <p className="hint">보증금에 묶인 내 돈을 다른 곳에 뒀다면 얻었을 수익이에요. 실제 지출 금액은 바뀌지 않습니다.</p>
          {comparison.opportunityCostEnabled && (
            <div className="mt-2">
              <RateInput
                id="common-oppo"
                label="자기자금 연 수익률 가정"
                value={comparison.opportunityRateBp}
                onCommit={(v) => v !== null && updateComparison((c) => ({ ...c, opportunityRateBp: v }))}
                hint="예금 금리 등 직접 정한 가정값이에요."
                compact
              />
            </div>
          )}
        </div>

        <div>
          <p className="field-label" id="unit-label">
            금액 표시 단위
          </p>
          <div className="flex gap-1" role="group" aria-labelledby="unit-label">
            {(
              [
                ["won", "원"],
                ["manwon", "만 원"],
              ] as const
            ).map(([value, text]) => (
              <button
                key={value}
                type="button"
                className={`btn btn-sm ${displayUnit === value ? "is-on" : ""}`}
                aria-pressed={displayUnit === value}
                onClick={() => setDisplayUnit(value)}
              >
                {text}
              </button>
            ))}
          </div>
          <p className="hint mt-1">순위는 표시 단위와 관계없이 원 단위 결과로 정해요.</p>
        </div>
      </section>

      <section aria-label="후보 입력">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap gap-1 md:hidden" role="tablist" aria-label="후보 선택">
            {candidates.map((c) => (
              <button
                key={c.id}
                type="button"
                role="tab"
                id={`tab-${c.id}`}
                aria-selected={c.id === active.id}
                aria-controls={`panel-${c.id}`}
                className={`btn btn-sm ${c.id === active.id ? "is-on" : ""}`}
                onClick={() => setActiveId(c.id)}
              >
                {c.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="btn btn-sm ml-auto"
            disabled={candidates.length >= MAX_CANDIDATES}
            onClick={() => {
              const id = addCandidate();
              if (id) setActiveId(id);
            }}
          >
            + 후보 추가 ({candidates.length}/{MAX_CANDIDATES})
          </button>
        </div>
        <div className={`grid gap-4 ${candidates.length === 3 ? "md:grid-cols-3" : candidates.length === 2 ? "md:grid-cols-2" : "md:max-w-xl"}`}>
          {candidates.map((c) => (
            <div
              key={c.id}
              id={`panel-${c.id}`}
              role="tabpanel"
              aria-labelledby={`tab-${c.id}`}
              className={`min-w-0 ${c.id === active.id ? "" : "hidden md:block"}`}
            >
              <CandidateForm
                candidate={c}
                result={results.find((r) => r.candidateId === c.id)}
                canAdd={candidates.length < MAX_CANDIDATES}
                canRemove={candidates.length > 1}
                onCloned={setActiveId}
              />
            </div>
          ))}
        </div>
      </section>

      <section aria-labelledby="results-title">
        <h2 id="results-title" className="mb-3 text-lg font-bold">
          비교 결과
        </h2>
        <ResultsPanel comparison={comparison} results={results} unit={displayUnit} onGoToField={goToField} />
      </section>

      <AiSection comparison={comparison} results={results} />

      <MarketLookup />

      <DataTools />
    </div>
  );
}
