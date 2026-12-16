import { officialSources } from "@/content/checklists/sources";
import { checklistItems, stageLabels } from "@/content/checklists/template";
import { statusLabels } from "@/domain/checklist/state";
import {
  CALCULATION_VERSION,
  calculateCandidate,
  incompleteFieldLabel,
  metricLabels,
  metricValue,
  rankCandidates,
  totalCostMetric,
  type CandidateOk,
  type CandidateResult,
  type Metric,
  type Ranking,
} from "@/domain/cost/calc";
import { formatPercent, formatWon } from "@/domain/cost/money";
import { housingTypeLabels, type Priority } from "@/domain/cost/schema";
import { contextFingerprint, toCalcCandidate, type AiComparisonInput } from "./input";

export type Fact = {
  id: string;
  kind: "money" | "months" | "percent";
  value: number;
  /** 화면에 그대로 치환되는 문자열. 코드가 만든다. */
  display: string;
  /** 모델에게 알려 주는 의미 */
  meaning: string;
  metric?: Metric;
  /** 이 fact를 쓰는 문장에 반드시 있어야 하는 말(하나 이상) */
  terms?: string[];
};

export type ContextCandidate = {
  alias: string;
  candidateId: string;
  index: number;
  result: CandidateResult;
};

export type BudgetGap = {
  alias: string;
  kind: "initialCash" | "monthly";
  budgetWon: number;
  valueWon: number;
  over: boolean;
  gapWon: number;
};

export type AiContext = {
  input: AiComparisonInput;
  fingerprint: string;
  calculationVersion: string;
  priority: Priority | null;
  priorityMetric: Metric | null;
  candidates: ContextCandidate[];
  facts: Fact[];
  factIds: Set<string>;
  rankings: Record<Metric, Ranking>;
  budgetGaps: BudgetGap[];
  selectedAlias: string | null;
  allowedSourceIds: Set<string>;
  allowedChecklistIds: Set<string>;
  aliases: Set<string>;
};

export const priorityLabels: Record<Priority, string> = {
  initialCash: "초기 현금 최소화",
  monthlyOutflow: "매달 지출 최소화",
  totalCost: "기간 총비용 최소화",
};

const metricTerms: Record<Metric, string[]> = {
  initialCash: ["초기", "입주", "자기자금"],
  monthlyOutflow: ["월", "매달", "달마다"],
  periodCost: ["실제 지출"],
  economicTotal: ["경제적 총비용", "기회비용"],
};

export function priorityToMetric(priority: Priority, opportunityCostEnabled: boolean): Metric {
  if (priority === "initialCash") return "initialCash";
  if (priority === "monthlyOutflow") return "monthlyOutflow";
  return totalCostMetric(opportunityCostEnabled);
}

export function aliasName(alias: string): string {
  return `후보 ${alias.slice(1)}`;
}

type BuildOptions = {
  priority?: Priority | null;
  initialCashBudgetWon?: number | null;
  monthlyBudgetWon?: number | null;
  selectedCandidateId?: string | null;
};

/**
 * 서버에서 원본 입력으로 다시 계산해 facts를 만든다.
 * 브라우저가 보낸 계산 결과는 받지도 쓰지도 않는다.
 */
export function buildContext(input: AiComparisonInput, options: BuildOptions = {}): AiContext {
  const settings = { months: input.months, opportunityRateBp: input.opportunityRateBp };
  const candidates: ContextCandidate[] = input.candidates.map((c, index) => {
    const alias = `c${index + 1}`;
    return { alias, candidateId: c.id, index, result: calculateCandidate(toCalcCandidate(c, aliasName(alias)), settings) };
  });
  const results = candidates.map((c) => c.result);
  const facts: Fact[] = [];
  const money = (id: string, value: number, meaning: string, metric?: Metric, terms?: string[]) =>
    facts.push({ id, kind: "money", value, display: formatWon(value), meaning, metric, terms: terms ?? (metric ? metricTerms[metric] : undefined) });

  facts.push({ id: "months", kind: "months", value: input.months, display: `${input.months}개월`, meaning: "비교 기간" });
  if (input.opportunityCostEnabled) {
    facts.push({
      id: "opportunityRate",
      kind: "percent",
      value: input.opportunityRateBp,
      display: formatPercent(input.opportunityRateBp),
      meaning: "사용자가 가정한 자기자금 연 수익률",
    });
  }

  const metrics: Metric[] = input.opportunityCostEnabled
    ? ["initialCash", "monthlyOutflow", "periodCost", "economicTotal"]
    : ["initialCash", "monthlyOutflow", "periodCost"];
  const ok = candidates.filter((c): c is ContextCandidate & { result: CandidateOk } => c.result.status === "ok");

  for (const c of ok) {
    const r = c.result;
    const name = aliasName(c.alias);
    const source = input.candidates[c.index];
    money(`${c.alias}.deposit`, r.depositWon, `${name}의 보증금`);
    if (r.loanWon > 0) {
      money(`${c.alias}.loan`, r.loanWon, `${name}의 보증금 대출액`);
      money(`${c.alias}.monthlyInterest`, r.monthlyInterestWon, `${name}의 월 대출이자`, undefined, ["이자"]);
      if (source.loanAnnualRateBp !== null) {
        facts.push({
          id: `${c.alias}.loanRate`,
          kind: "percent",
          value: source.loanAnnualRateBp,
          display: formatPercent(source.loanAnnualRateBp),
          meaning: `${name}에 사용자가 입력한 대출 연이율 가정`,
        });
      }
    }
    money(`${c.alias}.equity`, r.equityWon, `${name}의 보증금에 묶이는 자기자금`);
    if (source.leaseType === "monthly") money(`${c.alias}.rent`, source.monthlyRentWon ?? 0, `${name}의 월세`);
    if (source.managementWon !== null) money(`${c.alias}.management`, source.managementWon, `${name}의 월 관리비`);
    if (source.utilitiesWon !== null) money(`${c.alias}.utilities`, source.utilitiesWon, `${name}의 별도 공과금(월)`);
    money(`${c.alias}.oneTime`, r.oneTimeTotalWon, `${name}의 입력된 일회성 비용 합계`);
    money(`${c.alias}.initialCash`, r.initialCashWon, `${name}의 입주 초기 필요 자기자금`, "initialCash");
    money(`${c.alias}.monthlyOutflow`, r.monthlyOutflowWon, `${name}의 월 반복 현금지출`, "monthlyOutflow");
    money(`${c.alias}.periodCost`, r.periodCostWon, `${name}의 비교 기간 실제 지출`, "periodCost");
    if (input.opportunityCostEnabled) {
      money(`${c.alias}.opportunityCost`, r.opportunityCostWon, `${name}의 자기자금 기회비용(실제 출금 아님)`, undefined, ["기회비용"]);
      money(`${c.alias}.economicTotal`, r.economicTotalWon, `${name}의 경제적 총비용(실제 지출 + 기회비용)`, "economicTotal");
    }
  }

  for (let i = 0; i < ok.length; i++) {
    for (let j = i + 1; j < ok.length; j++) {
      for (const metric of metrics) {
        const a = metricValue(ok[i].result, metric);
        const b = metricValue(ok[j].result, metric);
        const [low, high] = a <= b ? [ok[i], ok[j]] : [ok[j], ok[i]];
        const gap = Math.abs(a - b);
        money(
          `diff.${metric}.${ok[i].alias}-${ok[j].alias}`,
          gap,
          gap === 0
            ? `${aliasName(ok[i].alias)}와 ${aliasName(ok[j].alias)}의 ${metricLabels[metric]}이 같음`
            : `${aliasName(low.alias)}의 ${metricLabels[metric]}이 ${aliasName(high.alias)}보다 이만큼 적음`,
          metric,
        );
      }
    }
  }

  const budgetGaps: BudgetGap[] = [];
  const budgets = [
    ["initialCash", options.initialCashBudgetWon ?? null, "initialCash", "초기 자기자금 예산"],
    ["monthly", options.monthlyBudgetWon ?? null, "monthlyOutflow", "월 예산"],
  ] as const;
  for (const [kind, budget, metric, label] of budgets) {
    if (budget === null) continue;
    money(`budget.${kind}`, budget, `사용자가 정한 ${label}`, undefined, ["예산"]);
    for (const c of ok) {
      const value = metricValue(c.result, metric);
      const over = value > budget;
      const gapWon = Math.abs(value - budget);
      budgetGaps.push({ alias: c.alias, kind, budgetWon: budget, valueWon: value, over, gapWon });
      money(
        `gap.${kind}.${c.alias}`,
        gapWon,
        over ? `${aliasName(c.alias)}이 ${label}을 초과하는 금액` : `${aliasName(c.alias)}이 ${label}보다 적어 남는 금액`,
        undefined,
        ["예산"],
      );
    }
  }

  const rankings = Object.fromEntries(
    (["initialCash", "monthlyOutflow", "periodCost", "economicTotal"] as Metric[]).map((m) => [m, rankCandidates(results, m)]),
  ) as Record<Metric, Ranking>;

  const priority = options.priority ?? null;
  const selected = candidates.find((c) => c.candidateId === options.selectedCandidateId);

  return {
    input,
    fingerprint: contextFingerprint(input, {
      priority,
      initialCashBudgetWon: options.initialCashBudgetWon,
      monthlyBudgetWon: options.monthlyBudgetWon,
    }),
    calculationVersion: CALCULATION_VERSION,
    priority,
    priorityMetric: priority ? priorityToMetric(priority, input.opportunityCostEnabled) : null,
    candidates,
    facts,
    factIds: new Set(facts.map((f) => f.id)),
    rankings,
    budgetGaps,
    selectedAlias: selected?.alias ?? null,
    allowedSourceIds: new Set(officialSources.map((s) => s.id)),
    allowedChecklistIds: new Set(checklistItems.map((i) => i.id)),
    aliases: new Set(candidates.map((c) => c.alias)),
  };
}

/** 모델에 전달하는 JSON. 주소·이름·메모는 애초에 입력에 없다. */
export function toModelContext(ctx: AiContext): unknown {
  const ok = ctx.candidates.filter((c) => c.result.status === "ok");
  const metrics: Metric[] = ctx.input.opportunityCostEnabled
    ? ["initialCash", "monthlyOutflow", "periodCost", "economicTotal"]
    : ["initialCash", "monthlyOutflow", "periodCost"];
  return {
    howToReferCandidates: "후보는 반드시 {{cand:c1}} 같은 토큰으로만 부른다.",
    hasCalculableCandidate: ok.length > 0,
    serviceGuide: [
      "비교 화면에서 후보마다 보증금, 월세, 관리비, 공과금, 대출, 한 번만 내는 비용을 입력한다. 금액은 만 원 단위로 넣는다.",
      "입력하면 입주 초기 필요 자기자금, 월 반복 현금지출, 기간 실제 지출이 바로 계산되고 자동으로 저장된다.",
      "모르는 비용은 비워 두면 부분 합계로 표시되고, 없으면 영을 입력한다.",
      "비교 화면 아래의 실거래 조회에서 아파트 전월세 실거래를 불러와 후보로 가져올 수 있다.",
      "후보 카드의 '이 집 계약 확인하기'로 계약 체크리스트를 열어 상태와 메모를 남긴다.",
      "리포트 화면에서 비교표와 체크리스트를 인쇄하거나 파일로 저장한다.",
      "입력한 내용은 이 기기의 브라우저에만 저장된다.",
    ],
    priority: ctx.priority
      ? {
          label: priorityLabels[ctx.priority],
          comparedBy: metricLabels[ctx.priorityMetric as Metric],
          note:
            ctx.priority === "totalCost"
              ? ctx.input.opportunityCostEnabled
                ? "기회비용을 켰으므로 '기간 총비용'은 경제적 총비용(실제 지출 + 기회비용)을 뜻한다."
                : "기회비용을 껐으므로 '기간 총비용'은 실제 지출을 뜻한다."
              : undefined,
        }
      : null,
    candidates: ctx.candidates.map((c) => {
      const source = ctx.input.candidates[c.index];
      return {
        alias: c.alias,
        token: `{{cand:${c.alias}}}`,
        housingType: housingTypeLabels[source.housingType],
        leaseType: source.leaseType === "jeonse" ? "전세" : "월세·반전세",
        selectedByUser: c.alias === ctx.selectedAlias || undefined,
        calculable: c.result.status === "ok",
        cannotCalculateBecause: c.result.status === "error" ? c.result.issues.map((i) => i.message) : undefined,
        missingCosts: c.result.status === "ok" ? c.result.incompleteFields.map(incompleteFieldLabel) : undefined,
      };
    }),
    facts: ctx.facts.map((f) => ({ token: `{{fact:${f.id}}}`, meaning: f.meaning, value: f.display })),
    rankings:
      ok.length > 1
        ? metrics.map((m) => ({
            metric: metricLabels[m],
            lowest: ctx.rankings[m].lowestIds.map((id) => `{{cand:${ctx.candidates.find((c) => c.candidateId === id)?.alias}}}`),
            tie: ctx.rankings[m].tie,
            basis: ctx.rankings[m].basis === "complete" ? "전체 비용 항목 입력됨" : "입력된 비용 기준(미입력 비용 있음)",
          }))
        : "후보가 한 곳뿐이라 순위가 없다. 이 후보의 비용 구조를 설명한다.",
    budget: ctx.budgetGaps.map((g) => ({
      candidate: `{{cand:${g.alias}}}`,
      kind: g.kind === "initialCash" ? "초기 자기자금 예산" : "월 예산",
      status: g.over ? "예산 초과" : "예산 이내",
      amountToken: `{{fact:gap.${g.kind}.${g.alias}}}`,
    })),
    assumptions: [
      "비교 기간 동안 한 번의 계약을 유지하고 금리·월세·관리비는 고정",
      "기간 말 보증금 전액 반환과 대출 원금 상환을 가정해 보증금 원금은 비용에 넣지 않음",
      "대출은 만기일시상환이며 금리는 사용자가 입력한 가정",
      "미입력 비용은 0원으로 추정하지 않고 합계에서 제외",
    ],
    // 사용자가 한 후보의 체크리스트를 보고 있으면 그 후보의 상태만 보낸다(다른 후보 상태와 섞이지 않게).
    checklist: ctx.candidates
      .filter((c) => ctx.selectedAlias === null || c.alias === ctx.selectedAlias)
      .map((c) => {
      const states = new Map(ctx.input.candidates[c.index].checklist.map((s) => [s.itemId, s]));
      return {
        candidate: `{{cand:${c.alias}}}`,
        note: "상태는 사용자가 직접 기록한 것이며 외부에서 검증된 사실이 아니다. stillToDo가 false인 항목은 '아직 확인하지 않았다'고 말하지 않는다.",
        items: checklistItems.map((item) => {
          const state = states.get(item.id);
          const settled = state !== undefined && (state.status === "done" || state.status === "notApplicable") && !state.needsReview;
          return {
            stillToDo: !settled,
            id: item.id,
            stage: stageLabels[item.stage],
            title: item.title,
            action: item.action,
            required: item.required,
            userStatus: statusLabels[state?.status ?? "unchecked"],
            needsRecheck: state?.needsReview || undefined,
            sourceIds: item.sourceIds,
          };
        }),
      };
    }),
    sources: officialSources.map((s) => ({ id: s.id, name: s.name, covers: s.note })),
  };
}
