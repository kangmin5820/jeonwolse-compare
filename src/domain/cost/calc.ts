import Decimal from "decimal.js";
import { fingerprint } from "./fingerprint";
import {
  MAX_MONTHS,
  MAX_RATE_BP,
  MAX_WON,
  MIN_MONTHS,
  oneTimeKindLabels,
  type Candidate,
  type Comparison,
} from "./schema";

/** 계산식이 바뀌면 올린다. 저장된 결과가 아니라 현재 입력에서 항상 재계산한다. */
export const CALCULATION_VERSION = "1.0.0";

const D = Decimal.clone({ precision: 40, rounding: Decimal.ROUND_HALF_UP });

export type CalcIssueCode = "required" | "outOfRange" | "loanExceedsDeposit" | "loanRateMissing";

export type CalcIssue = {
  /** 화면에서 포커스를 옮길 입력 필드 키 */
  field: string;
  code: CalcIssueCode;
  message: string;
};

export type CalcSettings = {
  months: number;
  /** 자기자금 연 기회비용률 q (bp). 사용자 가정이다. */
  opportunityRateBp: number;
};

export type CandidateOk = {
  status: "ok";
  candidateId: string;
  calculationVersion: string;
  inputFingerprint: string;
  /** 미입력(null) 비용이 없으면 true */
  complete: boolean;
  /** 미입력 필드 키: managementWon, utilitiesWon, oneTime:<kind> */
  incompleteFields: string[];
  months: number;
  depositWon: number;
  loanWon: number;
  /** E = D - L. 묶이는 자기자금 */
  equityWon: number;
  /** I = L × r ÷ 12 (표시용 반올림) */
  monthlyInterestWon: number;
  /** H = R + M + U + I (표시용 반올림) */
  monthlyOutflowWon: number;
  /** H의 반올림 전 값 */
  monthlyOutflowExact: string;
  /** F 중 입력된 항목 합계 */
  oneTimeTotalWon: number;
  /** 입주일까지 지급하는 일회성 비용 */
  oneTimeUpfrontWon: number;
  /** C = H × T + F. 보증금 원금은 포함하지 않는다 */
  periodCostWon: number;
  /** O = E × q × T ÷ 12. 실제 출금이 아니다 */
  opportunityCostWon: number;
  /** A = C + O */
  economicTotalWon: number;
  /** E + 입주일까지 지급하는 일회성 비용 */
  initialCashWon: number;
  /** 입주 초기 필요 자기자금 + 첫 달 H */
  moveInMonthBudgetWon: number;
  /** 기간 말 대출 상환 후 회수 자기자금 = D - L */
  recoveredEquityWon: number;
  breakdown: {
    rentTotalWon: number;
    managementTotalWon: number | null;
    utilitiesTotalWon: number | null;
    interestTotalWon: number;
    oneTimeTotalWon: number;
  };
};

export type CandidateError = {
  status: "error";
  candidateId: string;
  issues: CalcIssue[];
};

export type CandidateResult = CandidateOk | CandidateError;

function validWon(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= MAX_WON;
}

function toWon(value: Decimal): number {
  return value.toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber();
}

export function incompleteFieldLabel(field: string): string {
  if (field === "managementWon") return "월 관리비";
  if (field === "utilitiesWon") return "별도 공과금";
  if (field.startsWith("oneTime:")) {
    const kind = field.slice("oneTime:".length) as keyof typeof oneTimeKindLabels;
    return oneTimeKindLabels[kind] ?? "일회성 비용";
  }
  return field;
}

/** 계산에 영향을 주는 입력만 모은 지문. 이름·메모가 바뀌어도 값이 같으면 같은 지문이다. */
export function calcInputFingerprint(c: Candidate, s: CalcSettings): string {
  return fingerprint({
    v: CALCULATION_VERSION,
    months: s.months,
    q: s.opportunityRateBp,
    lease: c.leaseType,
    D: c.depositWon,
    R: c.leaseType === "jeonse" ? 0 : c.monthlyRentWon,
    M: c.managementWon,
    U: c.utilitiesWon,
    loan: c.loanEnabled ? [c.loanPrincipalWon, c.loanAnnualRateBp] : null,
    F: c.oneTimeCosts.map((o) => [o.kind, o.amountWon, o.timing]),
  });
}

export function validateCandidate(c: Candidate, s: CalcSettings): CalcIssue[] {
  const issues: CalcIssue[] = [];
  if (!Number.isInteger(s.months) || s.months < MIN_MONTHS || s.months > MAX_MONTHS) {
    issues.push({ field: "months", code: "outOfRange", message: `비교 기간은 ${MIN_MONTHS}~${MAX_MONTHS}개월로 입력해 주세요.` });
  }
  if (!Number.isInteger(s.opportunityRateBp) || s.opportunityRateBp < 0 || s.opportunityRateBp > MAX_RATE_BP) {
    issues.push({ field: "opportunityRateBp", code: "outOfRange", message: "자기자금 수익률은 0~100%로 입력해 주세요." });
  }
  if (c.depositWon === null) {
    issues.push({ field: "depositWon", code: "required", message: "보증금을 입력해 주세요." });
  } else if (!validWon(c.depositWon)) {
    issues.push({ field: "depositWon", code: "outOfRange", message: "보증금은 0원 이상 1조 원 이하로 입력해 주세요." });
  }
  if (c.leaseType === "monthly") {
    if (c.monthlyRentWon === null) {
      issues.push({ field: "monthlyRentWon", code: "required", message: "월세를 입력해 주세요." });
    } else if (!validWon(c.monthlyRentWon)) {
      issues.push({ field: "monthlyRentWon", code: "outOfRange", message: "월세는 0원 이상 1조 원 이하로 입력해 주세요." });
    }
  }
  for (const [field, value, label] of [
    ["managementWon", c.managementWon, "월 관리비"],
    ["utilitiesWon", c.utilitiesWon, "별도 공과금"],
  ] as const) {
    if (value !== null && !validWon(value)) {
      issues.push({ field, code: "outOfRange", message: `${label}는 0원 이상 1조 원 이하로 입력해 주세요.` });
    }
  }
  for (const cost of c.oneTimeCosts) {
    if (cost.amountWon !== null && !validWon(cost.amountWon)) {
      issues.push({
        field: `oneTime:${cost.id}`,
        code: "outOfRange",
        message: `${oneTimeKindLabels[cost.kind]}은 0원 이상 1조 원 이하로 입력해 주세요.`,
      });
    }
  }
  if (c.loanEnabled) {
    if (c.loanPrincipalWon === null) {
      issues.push({ field: "loanPrincipalWon", code: "required", message: "대출액을 입력해 주세요." });
    } else if (!validWon(c.loanPrincipalWon)) {
      issues.push({ field: "loanPrincipalWon", code: "outOfRange", message: "대출액은 0원 이상 1조 원 이하로 입력해 주세요." });
    } else if (validWon(c.depositWon) && c.loanPrincipalWon > c.depositWon) {
      issues.push({
        field: "loanPrincipalWon",
        code: "loanExceedsDeposit",
        message: "대출액이 보증금보다 큽니다. 대출액을 보증금 이하로 고쳐 주세요.",
      });
    }
    if (c.loanAnnualRateBp === null) {
      issues.push({ field: "loanAnnualRateBp", code: "loanRateMissing", message: "대출 연이율을 입력하면 결과를 계산합니다." });
    } else if (!Number.isInteger(c.loanAnnualRateBp) || c.loanAnnualRateBp < 0 || c.loanAnnualRateBp > MAX_RATE_BP) {
      issues.push({ field: "loanAnnualRateBp", code: "outOfRange", message: "대출 연이율은 0~100%로 입력해 주세요." });
    }
  }
  return issues;
}

/**
 * 후보 한 곳의 비용을 계산한다(명세 4.2·4.3).
 * 내부 정밀도를 유지하고 최종 결과만 원 단위로 반올림한다.
 */
export function calculateCandidate(c: Candidate, s: CalcSettings): CandidateResult {
  const issues = validateCandidate(c, s);
  if (issues.length > 0) return { status: "error", candidateId: c.id, issues };

  const T = new D(s.months);
  const deposit = new D(c.depositWon as number);
  const loan = c.loanEnabled ? new D(c.loanPrincipalWon as number) : new D(0);
  const r = c.loanEnabled ? new D(c.loanAnnualRateBp as number).div(10_000) : new D(0);
  const q = new D(s.opportunityRateBp).div(10_000);
  const rent = c.leaseType === "jeonse" ? new D(0) : new D(c.monthlyRentWon as number);
  const management = new D(c.managementWon ?? 0);
  const utilities = new D(c.utilitiesWon ?? 0);

  const incompleteFields: string[] = [];
  if (c.managementWon === null) incompleteFields.push("managementWon");
  if (c.utilitiesWon === null) incompleteFields.push("utilitiesWon");

  let oneTimeTotal = new D(0);
  let oneTimeUpfront = new D(0);
  for (const cost of c.oneTimeCosts) {
    if (cost.amountWon === null) {
      incompleteFields.push(`oneTime:${cost.kind}`);
      continue;
    }
    oneTimeTotal = oneTimeTotal.plus(cost.amountWon);
    if (cost.timing !== "later") oneTimeUpfront = oneTimeUpfront.plus(cost.amountWon);
  }

  const equity = deposit.minus(loan);
  const monthlyInterest = loan.times(r).div(12);
  const monthlyOutflow = rent.plus(management).plus(utilities).plus(monthlyInterest);
  const periodCost = monthlyOutflow.times(T).plus(oneTimeTotal);
  const opportunityCost = equity.times(q).times(T).div(12);
  const initialCash = equity.plus(oneTimeUpfront);

  return {
    status: "ok",
    candidateId: c.id,
    calculationVersion: CALCULATION_VERSION,
    inputFingerprint: calcInputFingerprint(c, s),
    complete: incompleteFields.length === 0,
    incompleteFields,
    months: s.months,
    depositWon: toWon(deposit),
    loanWon: toWon(loan),
    equityWon: toWon(equity),
    monthlyInterestWon: toWon(monthlyInterest),
    monthlyOutflowWon: toWon(monthlyOutflow),
    monthlyOutflowExact: monthlyOutflow.toDecimalPlaces(6).toString(),
    oneTimeTotalWon: toWon(oneTimeTotal),
    oneTimeUpfrontWon: toWon(oneTimeUpfront),
    periodCostWon: toWon(periodCost),
    opportunityCostWon: toWon(opportunityCost),
    economicTotalWon: toWon(periodCost.plus(opportunityCost)),
    initialCashWon: toWon(initialCash),
    moveInMonthBudgetWon: toWon(initialCash.plus(monthlyOutflow)),
    recoveredEquityWon: toWon(equity),
    breakdown: {
      rentTotalWon: toWon(rent.times(T)),
      managementTotalWon: c.managementWon === null ? null : toWon(management.times(T)),
      utilitiesTotalWon: c.utilitiesWon === null ? null : toWon(utilities.times(T)),
      interestTotalWon: toWon(monthlyInterest.times(T)),
      oneTimeTotalWon: toWon(oneTimeTotal),
    },
  };
}

export function calculateComparison(comparison: Pick<Comparison, "months" | "opportunityRateBp" | "candidates">): CandidateResult[] {
  const settings = { months: comparison.months, opportunityRateBp: comparison.opportunityRateBp };
  return comparison.candidates.map((c) => calculateCandidate(c, settings));
}

export type Metric = "initialCash" | "monthlyOutflow" | "periodCost" | "economicTotal";

export const metricLabels: Record<Metric, string> = {
  initialCash: "입주 초기 필요 자기자금",
  monthlyOutflow: "월 반복 현금지출",
  periodCost: "기간 실제 지출",
  economicTotal: "경제적 총비용",
};

export function metricValue(result: CandidateOk, metric: Metric): number {
  switch (metric) {
    case "initialCash":
      return result.initialCashWon;
    case "monthlyOutflow":
      return result.monthlyOutflowWon;
    case "periodCost":
      return result.periodCostWon;
    case "economicTotal":
      return result.economicTotalWon;
  }
}

export type Ranking = {
  metric: Metric;
  /** 계산 가능한 후보가 없으면 null */
  lowestWon: number | null;
  /** 최저 금액인 후보. 2개 이상이면 공동 최저 */
  lowestIds: string[];
  tie: boolean;
  /** 미입력 비용이 있는 후보가 섞여 있으면 '입력된 비용 기준'으로 표시한다 */
  basis: "complete" | "enteredOnly";
  rankedIds: string[];
};

/** 순위는 원 단위 결과로 매긴다. 같은 금액은 공동 최저로 처리한다. */
export function rankCandidates(results: CandidateResult[], metric: Metric): Ranking {
  const ok = results.filter((r): r is CandidateOk => r.status === "ok");
  const basis = ok.every((r) => r.complete) ? "complete" : "enteredOnly";
  if (ok.length === 0) return { metric, lowestWon: null, lowestIds: [], tie: false, basis, rankedIds: [] };
  const sorted = [...ok].sort((a, b) => metricValue(a, metric) - metricValue(b, metric));
  const lowestWon = metricValue(sorted[0], metric);
  const lowestIds = sorted.filter((r) => metricValue(r, metric) === lowestWon).map((r) => r.candidateId);
  return {
    metric,
    lowestWon,
    lowestIds,
    tie: lowestIds.length > 1,
    basis,
    rankedIds: sorted.map((r) => r.candidateId),
  };
}

export function rankingBasisText(ranking: Ranking, metric: Metric = ranking.metric): string {
  const what = metricLabels[metric];
  const head = ranking.basis === "complete" ? "전체 비용 항목이 입력된 후보 중" : "입력된 비용 기준";
  return `${head} ${what}${ranking.tie ? " 공동 최저" : "이 가장 낮음"}`;
}

/** 우선순위 '기간 총비용'이 가리키는 실제 지표(명세 16.2). */
export function totalCostMetric(opportunityCostEnabled: boolean): Metric {
  return opportunityCostEnabled ? "economicTotal" : "periodCost";
}
