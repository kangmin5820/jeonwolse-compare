import { getChecklistItem, checklistItems, stageLabels } from "@/content/checklists/template";
import { incompleteFieldLabel, metricLabels, metricValue, type CandidateOk, type Metric } from "@/domain/cost/calc";
import { formatWon } from "@/domain/cost/money";
import type { AiContext, ContextCandidate } from "./context";
import { priorityLabels } from "./context";

export type SummaryLine = {
  kind: "comparison" | "tradeoff" | "missingInfo" | "nextAction";
  text: string;
  checklistItemIds?: string[];
};

type OkCandidate = ContextCandidate & { result: CandidateOk };

/**
 * AI 없이 코드만으로 만드는 비교 요약.
 * AI가 꺼져 있거나 실패·검증 탈락했을 때도 항상 제공한다(명세 16.8).
 * nameOf는 브라우저에서 실제 후보 이름을 붙이는 데 쓴다.
 */
export function buildCodeSummary(ctx: AiContext, nameOf: (candidateId: string) => string): SummaryLine[] {
  const lines: SummaryLine[] = [];
  const ok = ctx.candidates.filter((c): c is OkCandidate => c.result.status === "ok");
  const name = (c: ContextCandidate) => nameOf(c.candidateId);
  const failed = ctx.candidates.filter((c) => c.result.status === "error");

  if (ok.length === 0) {
    lines.push({ kind: "missingInfo", text: "아직 계산할 수 있는 후보가 없어요. 보증금과 월세부터 입력해 주세요." });
    return lines;
  }

  const metric: Metric = ctx.priorityMetric ?? (ctx.input.opportunityCostEnabled ? "economicTotal" : "periodCost");
  const head = ctx.priority ? `‘${priorityLabels[ctx.priority]}’ 기준(${metricLabels[metric]})` : metricLabels[metric];

  if (ok.length === 1) {
    const r = ok[0].result;
    lines.push({
      kind: "comparison",
      text: `${name(ok[0])}은 입주 초기 필요 자기자금 ${formatWon(r.initialCashWon)}, 월 반복 현금지출 ${formatWon(r.monthlyOutflowWon)}, ${r.months}개월 실제 지출 ${formatWon(r.periodCostWon)}입니다.`,
    });
  } else {
    const ranking = ctx.rankings[metric];
    const sorted = [...ok].sort((a, b) => metricValue(a.result, metric) - metricValue(b.result, metric));
    const list = sorted.map((c) => `${name(c)} ${formatWon(metricValue(c.result, metric))}`).join(", ");
    const basis = ranking.basis === "enteredOnly" ? "입력된 비용 기준으로 " : "";
    if (ranking.tie && ranking.lowestIds.length === ok.length) {
      lines.push({ kind: "comparison", text: `${head}에서 ${basis}후보들의 금액이 같아요: ${list}.` });
    } else {
      const lowest = sorted.filter((c) => ranking.lowestIds.includes(c.candidateId)).map(name).join("·");
      const gap = metricValue(sorted[sorted.length - 1].result, metric) - metricValue(sorted[0].result, metric);
      lines.push({
        kind: "comparison",
        text: `${head}에서 ${basis}${lowest}이 ${ranking.tie ? "공동으로 " : ""}가장 낮아요: ${list}. 가장 높은 후보와의 차이는 ${formatWon(gap)}입니다.`,
      });
    }

    const lowInitial = [...ok].sort((a, b) => a.result.initialCashWon - b.result.initialCashWon)[0];
    const lowMonthly = [...ok].sort((a, b) => a.result.monthlyOutflowWon - b.result.monthlyOutflowWon)[0];
    if (lowInitial.alias !== lowMonthly.alias) {
      lines.push({
        kind: "tradeoff",
        text: `입주 초기 필요 자기자금은 ${name(lowInitial)}이 ${formatWon(lowInitial.result.initialCashWon)}으로 가장 적고, 월 반복 현금지출은 ${name(lowMonthly)}이 ${formatWon(lowMonthly.result.monthlyOutflowWon)}으로 가장 적어요. 처음에 묶이는 돈과 매달 나가는 돈이 서로 반대로 움직입니다.`,
      });
    }
    if (ctx.input.opportunityCostEnabled && ok.length === 2) {
      const [a, b] = ok;
      const periodGap = Math.abs(a.result.periodCostWon - b.result.periodCostWon);
      const economicGap = Math.abs(a.result.economicTotalWon - b.result.economicTotalWon);
      lines.push({
        kind: "tradeoff",
        text: `두 후보의 실제 지출 차이는 ${formatWon(periodGap)}, 기회비용을 포함한 경제적 총비용 차이는 ${formatWon(economicGap)}입니다. 기회비용은 실제로 나가는 돈이 아니에요.`,
      });
    }
  }

  for (const kind of ["initialCash", "monthly"] as const) {
    const gaps = ctx.budgetGaps.filter((g) => g.kind === kind);
    if (gaps.length === 0) continue;
    const label = kind === "initialCash" ? "초기 자기자금 예산" : "월 예산";
    const parts = gaps.map((g) => {
      const c = ctx.candidates.find((x) => x.alias === g.alias) as ContextCandidate;
      return g.over ? `${name(c)}은 ${formatWon(g.gapWon)} 초과` : `${name(c)}은 예산 이내(여유 ${formatWon(g.gapWon)})`;
    });
    lines.push({ kind: "missingInfo", text: `${label} ${formatWon(gaps[0].budgetWon)} 기준으로 ${parts.join(", ")}입니다.` });
  }

  const incomplete = ok.filter((c) => !c.result.complete);
  if (incomplete.length > 0) {
    lines.push({
      kind: "missingInfo",
      text: `입력된 비용 기준입니다. 아직 입력하지 않은 비용은 0원으로 보지 않고 합계에서 뺐어요 — ${incomplete
        .map((c) => `${name(c)}: ${c.result.incompleteFields.map(incompleteFieldLabel).join(", ")}`)
        .join(" / ")}.`,
    });
  }
  if (failed.length > 0) {
    lines.push({
      kind: "missingInfo",
      text: `${failed.map(name).join(", ")}은 입력을 마치지 않아 비교에서 빠졌어요.`,
    });
  }

  const target = ctx.candidates.find((c) => c.alias === ctx.selectedAlias) ?? ok[0];
  const states = new Map(ctx.input.candidates[target.index].checklist.map((s) => [s.itemId, s]));
  const next = checklistItems
    .map((item, index) => {
      const s = states.get(item.id);
      const settled = s && (s.status === "done" || s.status === "notApplicable") && !s.needsReview;
      return { item, index, score: settled ? 9 : s?.needsReview ? 0 : item.required ? 1 : 2 };
    })
    .filter((x) => x.score < 9)
    .sort((a, b) => a.score - b.score || a.index - b.index)
    .slice(0, 3)
    .map((x) => x.item);
  if (next.length > 0) {
    lines.push({
      kind: "nextAction",
      text: `${name(target)}에서 다음으로 확인할 항목: ${next.map((i) => `${stageLabels[i.stage]} ‘${i.title}’`).join(", ")}.`,
      checklistItemIds: next.map((i) => i.id).filter((id) => getChecklistItem(id)),
    });
  }
  return lines;
}
