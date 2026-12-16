"use client";

import { Skeleton } from "./Skeleton";
import Link from "next/link";
import { useMemo, useState } from "react";
import { officialSources } from "@/content/checklists/sources";
import { checklistItems, stageLabels, stageOrder } from "@/content/checklists/template";
import { contextFingerprint, toAiInput } from "@/domain/ai/input";
import { getProgress, getState, statusLabels } from "@/domain/checklist/state";
import { CALCULATION_VERSION, calculateComparison } from "@/domain/cost/calc";
import { formatMoney, formatPercent } from "@/domain/cost/money";
import {
  housingTypeLabels,
  oneTimeKindLabels,
  oneTimeTimingLabels,
  type Candidate,
} from "@/domain/cost/schema";
import { track } from "@/lib/analytics";
import { useAppState } from "@/lib/storage/store";
import { formatKst } from "@/lib/time";
import { ResultsPanel } from "./ResultsPanel";
import { useStoredExplanation } from "./ai/useAiStore";
import { ExplanationBlocks } from "./ai/ExplanationBlocks";

function InputTable({ c, unit }: { c: Candidate; unit: "won" | "manwon" }) {
  const money = (v: number | null) => (v === null ? "미입력" : formatMoney(v, unit));
  const rows: [string, string][] = [
    ["주택 유형", housingTypeLabels[c.housingType]],
    ["계약 형태", c.leaseType === "jeonse" ? "전세" : "월세·반전세"],
    ["보증금", money(c.depositWon)],
    ["월세", c.leaseType === "jeonse" ? "해당 없음" : money(c.monthlyRentWon)],
    ["월 관리비", money(c.managementWon)],
    ["관리비 포함 항목", c.managementIncludes.length ? c.managementIncludes.join(", ") : "선택 안 함"],
    ["별도 공과금", money(c.utilitiesWon)],
    [
      "보증금 대출",
      c.loanEnabled
        ? `${money(c.loanPrincipalWon)} · 연 ${c.loanAnnualRateBp === null ? "미입력" : formatPercent(c.loanAnnualRateBp)}`
        : "사용 안 함",
    ],
    ...c.oneTimeCosts.map(
      (o): [string, string] => [oneTimeKindLabels[o.kind], `${money(o.amountWon)} · ${oneTimeTimingLabels[o.timing]}`],
    ),
  ];
  if (c.address?.display) rows.push(["주소", c.address.display]);
  if (c.areaM2) rows.push(["전용면적", `${c.areaM2}㎡`]);
  if (c.contractDate) rows.push(["계약일", c.contractDate]);
  if (c.moveInDate) rows.push(["입주일", c.moveInDate]);
  return (
    <table className="w-full table-fixed text-sm">
      <caption className="pb-1 text-left font-bold">{c.label} 입력값</caption>
      <tbody>
        {rows.map(([name, value]) => (
          <tr key={name} className="border-t border-line align-top">
            <th scope="row" className="w-2/5 py-1 pr-2 text-left font-normal text-muted">
              {name}
            </th>
            <td className="py-1 [overflow-wrap:anywhere]">{value}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function ReportView() {
  const { ready, comparison, displayUnit } = useAppState();
  const [includeNotes, setIncludeNotes] = useState(false);
  const [includeAi, setIncludeAi] = useState(false);
  const results = useMemo(() => (comparison ? calculateComparison(comparison) : []), [comparison]);
  const explanation = useStoredExplanation(comparison?.id ?? null);
  const explainFingerprint = useMemo(
    () =>
      comparison && explanation
        ? contextFingerprint(toAiInput(comparison), {
            priority: explanation.priority,
            initialCashBudgetWon: comparison.initialCashBudgetWon ?? null,
            monthlyBudgetWon: comparison.monthlyBudgetWon ?? null,
          })
        : null,
    [comparison, explanation],
  );

  if (!ready) {
    return (
      <Skeleton />
    );
  }
  if (!comparison) {
    return (
      <div className="card">
        <h1 className="text-lg font-bold">인쇄할 비교가 없어요</h1>
        <p className="mt-1 text-sm text-muted">먼저 후보를 입력해 주세요.</p>
        <Link href="/compare" className="btn btn-primary mt-3">
          비교 시작하기
        </Link>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="no-print card flex flex-col gap-2">
        <h1 className="text-xl font-bold">리포트</h1>
        <p className="hint">인쇄 창에서 ‘PDF로 저장’을 고르면 파일로 보관할 수 있어요.</p>
        <label className="flex min-h-[44px] items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="size-5"
            checked={includeNotes}
            onChange={(e) => setIncludeNotes(e.target.checked)}
          />
          체크리스트 메모 포함 (민감한 내용이 있을 수 있어 기본은 제외)
        </label>
        {explanation && (
          <label className="flex min-h-[44px] items-center gap-2 text-sm">
            <input type="checkbox" className="size-5" checked={includeAi} onChange={(e) => setIncludeAi(e.target.checked)} />
            AI 맞춤 설명 포함 (대화 내용은 포함되지 않아요)
          </label>
        )}
        <div>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              track({ name: "report_printed" });
              window.print();
            }}
          >
            인쇄 / PDF로 저장
          </button>
        </div>
      </div>

      <header>
        <h2 className="text-xl font-bold">전월세 비교 리포트{comparison.isSample ? " (예시 데이터)" : ""}</h2>
        <p className="text-sm text-muted">
          비교 기간 {comparison.months}개월 · 후보 {comparison.candidates.map((c) => c.label).join(", ")} · 마지막 수정{" "}
          {formatKst(comparison.updatedAt)} (한국 시각) · 계산 버전 {CALCULATION_VERSION}
        </p>
      </header>

      <section aria-label="입력값" className="card print-allow-break">
        <div className="grid gap-4 md:grid-cols-3 print:grid-cols-1">
          {comparison.candidates.map((c) => (
            <div key={c.id} className="min-w-0 print-break-avoid">
              <InputTable c={c} unit={displayUnit} />
            </div>
          ))}
        </div>
      </section>

      <section aria-label="계산 결과">
        <h2 className="mb-2 text-lg font-bold">계산 결과</h2>
        <ResultsPanel comparison={comparison} results={results} unit={displayUnit} print />
      </section>

      {includeAi && explanation && (
        <section className="card print-allow-break" aria-label="AI 맞춤 설명">
          <h2 className="text-lg font-bold">AI 맞춤 설명</h2>
          <p className="hint">
            {formatKst(explanation.result.generatedAt)} 생성 · AI가 쓴 문장이며 금액은 계산 엔진의 값을 그대로 넣었습니다.
            {explanation.result.contextFingerprint !== explainFingerprint ? " · 이전 입력 기준으로 만든 설명입니다." : ""}
          </p>
          <ExplanationBlocks result={explanation.result} />
        </section>
      )}

      <section aria-label="체크리스트">
        <h2 className="mb-2 text-lg font-bold">계약 체크리스트</h2>
        <div className="flex flex-col gap-4">
          {comparison.candidates.map((c) => {
            const progress = getProgress(c);
            return (
              <div key={c.id} className="card print-allow-break">
                <h3 className="font-bold">{c.label}</h3>
                <p className="text-sm text-muted">
                  {progress.text} · 전체 {progress.total}개 중 {progress.resolved}개 점검
                  {progress.needsReview ? ` · 재확인 필요 ${progress.needsReview}개` : ""}
                </p>
                {stageOrder.map((stage) => (
                  <div key={stage} className="mt-2">
                    <h4 className="text-sm font-bold">{stageLabels[stage]}</h4>
                    <ul className="text-sm">
                      {checklistItems
                        .filter((i) => i.stage === stage)
                        .map((item) => {
                          const s = getState(c, item);
                          return (
                            <li key={item.id} className="border-t border-line py-1 print-break-avoid">
                              <span className="font-medium">{item.title}</span>
                              {item.required ? " (필수)" : ""} — {statusLabels[s.status]}
                              {s.needsReview ? " · 재확인 필요" : ""}
                              {s.checkedAt ? ` · ${formatKst(s.checkedAt)}` : ""}
                              {s.status === "notApplicable" && s.notApplicableReason ? ` · 이유: ${s.notApplicableReason}` : ""}
                              {includeNotes && s.note && (
                                <p className="whitespace-pre-wrap break-words text-muted">메모: {s.note}</p>
                              )}
                            </li>
                          );
                        })}
                    </ul>
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      </section>

      <section className="card print-allow-break" aria-label="출처">
        <h2 className="font-bold">확인에 참고한 공식 출처</h2>
        <ul className="mt-1 text-sm">
          {officialSources.map((s) => (
            <li key={s.id} className="break-all">
              {s.name} — {s.url} (검토일 {s.reviewedAt})
            </li>
          ))}
        </ul>
        <p className="hint mt-2">
          이 리포트는 직접 입력한 값과 확인 기록을 정리한 것으로, 주택이나 계약의 안전 여부를 판정하지 않습니다. 체크리스트의 확인 상태는 사용자가 기록한
          내용이며 외부 기관이 검증한 사실이 아닙니다.
        </p>
      </section>
    </div>
  );
}
