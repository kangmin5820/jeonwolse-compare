"use client";

import {
  CALCULATION_VERSION,
  incompleteFieldLabel,
  metricLabels,
  metricValue,
  rankCandidates,
  rankingBasisText,
  type CandidateOk,
  type CandidateResult,
  type Metric,
} from "@/domain/cost/calc";
import { formatMoney, formatPercent, type DisplayUnit } from "@/domain/cost/money";
import type { Comparison } from "@/domain/cost/schema";

type Props = {
  comparison: Comparison;
  results: CandidateResult[];
  unit: DisplayUnit;
  /** 오류 필드로 이동(화면에서만 사용) */
  onGoToField?: (candidateId: string, field: string) => void;
  print?: boolean;
};

const metricNotes: Record<Metric, string> = {
  initialCash: "보증금 중 내 돈 + 입주일까지 내는 일회성 비용",
  monthlyOutflow: "월세 + 관리비 + 공과금 + 대출이자",
  periodCost: "월 지출 × 개월 수 + 일회성 비용. 돌려받는 보증금은 뺀 금액",
  economicTotal: "실제 지출 + 자기자금 기회비용. 기회비용은 실제로 나가는 돈이 아니에요",
};

/** 비용 구성 막대: 항목 간 크기 비교라 수평 막대를 쓰고 금액을 막대 옆에 바로 적는다. */
function compositionRows(r: CandidateOk, withOpportunity: boolean): { label: string; value: number | null; soft?: boolean }[] {
  const rows: { label: string; value: number | null; soft?: boolean }[] = [
    { label: "월세", value: r.breakdown.rentTotalWon },
    { label: "관리비", value: r.breakdown.managementTotalWon },
    { label: "공과금", value: r.breakdown.utilitiesTotalWon },
    { label: "대출이자", value: r.breakdown.interestTotalWon },
    { label: "일회성 비용", value: r.breakdown.oneTimeTotalWon },
  ];
  if (withOpportunity) rows.push({ label: "기회비용 (실제 지출 아님)", value: r.opportunityCostWon, soft: true });
  return rows;
}

export function ResultsPanel({ comparison, results, unit, onGoToField, print }: Props) {
  const labelOf = (id: string) => comparison.candidates.find((c) => c.id === id)?.label ?? "";
  const ok = results.filter((r): r is CandidateOk => r.status === "ok");
  const errors = results.filter((r) => r.status === "error");
  const metrics: Metric[] = comparison.opportunityCostEnabled
    ? ["initialCash", "monthlyOutflow", "periodCost", "economicTotal"]
    : ["initialCash", "monthlyOutflow", "periodCost"];
  const money = (won: number) => formatMoney(won, unit);
  const compositionMax = Math.max(
    1,
    ...ok.flatMap((r) => compositionRows(r, comparison.opportunityCostEnabled).map((row) => row.value ?? 0)),
  );

  return (
    <div className="flex flex-col">
      {errors.map((r) => (
        <div key={r.candidateId} className="mb-4 border-l-4 border-danger bg-danger-soft p-4 print-break-avoid" role="alert">
          <h3 className="font-bold">{labelOf(r.candidateId)}: 아직 계산할 수 없어요</h3>
          <ul className="mt-1 flex flex-col gap-1 text-sm">
            {r.issues.map((issue) => (
              <li key={issue.field} className="flex flex-wrap items-center gap-x-3">
                <span>{issue.message}</span>
                {onGoToField && (
                  <button type="button" className="btn-text no-print" onClick={() => onGoToField(r.candidateId, issue.field)}>
                    입력하러 가기
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      ))}

      {ok.length === 0 && errors.length === 0 && (
        <p className="card text-sm text-muted">후보의 보증금을 입력하면 여기에 결과가 나와요.</p>
      )}

      {ok.length > 0 && (
        <>
          <div className={`grid gap-x-10 ${print ? "grid-cols-2" : "md:grid-cols-2"}`}>
            {metrics.map((metric) => {
              const ranking = rankCandidates(results, metric);
              const max = Math.max(1, ...ok.map((r) => metricValue(r, metric)));
              return (
                <section key={metric} className="card print-break-avoid" aria-label={metricLabels[metric]}>
                  <h3 className="font-bold">
                    {metricLabels[metric]}
                    {metric === "periodCost" || metric === "economicTotal" ? ` · ${comparison.months}개월` : ""}
                  </h3>
                  <p className="hint">{metricNotes[metric]}</p>
                  <ul className="mt-4 flex flex-col gap-4">
                    {ok.map((r) => {
                      const value = metricValue(r, metric);
                      const lowest = ok.length > 1 && ranking.lowestIds.includes(r.candidateId);
                      return (
                        <li key={r.candidateId}>
                          <p className="text-sm">
                            {labelOf(r.candidateId)}
                            {lowest && <span className="ml-2 font-bold">{ranking.tie ? "공동 최저" : "최저"}</span>}
                            {!r.complete && metric !== "initialCash" && <span className="ml-2 text-warn">부분 합계</span>}
                          </p>
                          <p className={`figure ${lowest ? "figure-key" : ""}`}>{money(value)}</p>
                          <div className="mt-1 h-1.5 bg-accent-soft" aria-hidden="true">
                            <div
                              className={`h-1.5 ${lowest ? "bg-accent" : "bg-[#8a8a84]"}`}
                              style={{ width: `${Math.max(1, (value / max) * 100)}%` }}
                            />
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                  {ok.length > 1 && <p className="hint mt-4">{rankingBasisText(ranking)}</p>}
                </section>
              );
            })}
          </div>

          <section className="card print-allow-break" aria-label="비용 구성">
            <h3 className="font-bold">{comparison.months}개월 비용 구성</h3>
            <p className="hint">막대 길이는 모든 후보에 같은 눈금을 써요. 금액이 클수록 길어요.</p>
            <div className={`mt-4 grid gap-x-10 gap-y-8 ${print ? "grid-cols-2" : ok.length > 1 ? "md:grid-cols-2 lg:grid-cols-3" : ""}`}>
              {ok.map((r) => (
                <div key={r.candidateId} className="min-w-0 print-break-avoid">
                  <p className="text-sm font-bold">{labelOf(r.candidateId)}</p>
                  <ul className="mt-2 flex flex-col gap-2">
                    {compositionRows(r, comparison.opportunityCostEnabled).map((row) => (
                      <li key={row.label} className="text-sm">
                        <div className="flex items-baseline justify-between gap-2">
                          <span className={row.soft ? "text-muted" : ""}>{row.label}</span>
                          <span className="tabular-nums">{row.value === null ? "미입력" : money(row.value)}</span>
                        </div>
                        <div className="mt-0.5 h-1.5 bg-accent-soft" aria-hidden="true">
                          {row.value !== null && row.value > 0 && (
                            <div
                              className={`h-1.5 ${row.soft ? "bg-[#b9b9b3]" : "bg-ink"}`}
                              style={{ width: `${Math.max(1, (row.value / compositionMax) * 100)}%` }}
                            />
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </section>

          <section className="card print-allow-break" aria-label="상세 금액">
            <h3 className="font-bold">상세 금액</h3>
            <div className={`mt-2 grid gap-x-10 gap-y-6 ${print ? "grid-cols-3" : "md:grid-cols-2 lg:grid-cols-3"}`}>
              {ok.map((r) => {
                const rows: [string, string][] = [
                  ["보증금", money(r.depositWon)],
                  ["보증금 대출", money(r.loanWon)],
                  ["묶이는 자기자금", money(r.equityWon)],
                  ["입주일까지 일회성 비용", money(r.oneTimeUpfrontWon)],
                  ["입주 월 예산(초기 자금 + 첫 달 지출)", money(r.moveInMonthBudgetWon)],
                  ["월 대출이자", money(r.monthlyInterestWon)],
                  ["기간 실제 지출", money(r.periodCostWon)],
                ];
                if (comparison.opportunityCostEnabled) {
                  rows.push(["자기자금 기회비용", money(r.opportunityCostWon)], ["경제적 총비용", money(r.economicTotalWon)]);
                }
                rows.push(["기간 말 돌려받는 자기자금", money(r.recoveredEquityWon)]);
                return (
                  <table key={r.candidateId} className="w-full table-fixed text-sm [overflow-wrap:anywhere] print-break-avoid">
                    <caption className="pb-1 text-left font-bold">{labelOf(r.candidateId)}</caption>
                    <tbody>
                      {rows.map(([name, value]) => (
                        <tr key={name} className="border-t border-line">
                          <th scope="row" className="w-1/2 py-1.5 pr-2 text-left font-normal text-muted">
                            {name}
                          </th>
                          <td className="py-1.5 text-right tabular-nums">{value}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                );
              })}
            </div>
            <p className="hint mt-3">항목별 합계는 각각 원 단위로 반올림해 총액과 1원 안팎 차이가 날 수 있어요.</p>
          </section>

          {ok.some((r) => !r.complete) && (
            <section className="my-4 border-l-4 border-warn bg-warn-soft p-4 print-break-avoid" aria-label="미입력 비용">
              <h3 className="font-bold">아직 입력하지 않은 비용</h3>
              <p className="text-sm">아래 항목은 0원으로 추정하지 않고 합계에서 뺐어요. 해당 후보의 금액은 입력된 비용 기준 부분 합계입니다.</p>
              <ul className="mt-1 list-disc pl-5 text-sm">
                {ok
                  .filter((r) => !r.complete)
                  .map((r) => (
                    <li key={r.candidateId}>
                      {labelOf(r.candidateId)}: {r.incompleteFields.map(incompleteFieldLabel).join(", ")}
                    </li>
                  ))}
              </ul>
            </section>
          )}

          <section className="card print-break-avoid" aria-label="계산 가정">
            <h3 className="font-bold">계산에 사용한 가정</h3>
            <ul className="mt-1 list-disc pl-5 text-sm text-muted">
              <li>비교 기간 {comparison.months}개월 동안 한 번의 계약을 유지하고, 금리·월세·관리비가 변하지 않는다고 봤어요.</li>
              <li>기간이 끝나면 보증금을 전액 돌려받고 대출 원금을 갚는다고 가정해, 보증금 원금은 비용에 넣지 않았어요.</li>
              <li>대출은 입주 시점에 정상 실행되는 만기일시상환으로 계산했어요.</li>
              <li>
                {comparison.opportunityCostEnabled
                  ? `자기자금 기회비용은 연 ${formatPercent(comparison.opportunityRateBp)} 단리로 계산했어요. 직접 정한 가정값입니다.`
                  : "자기자금 기회비용은 적용하지 않았어요."}
              </li>
              <li>대출 금리와 수익률은 직접 입력한 가정이며, 중개보수와 보증료는 받은 견적을 그대로 사용했어요.</li>
              <li>계산 버전 {CALCULATION_VERSION}</li>
            </ul>
          </section>
        </>
      )}
    </div>
  );
}
