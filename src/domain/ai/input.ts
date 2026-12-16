import { z } from "zod";
import { fingerprint } from "@/domain/cost/fingerprint";
import {
  MAX_CANDIDATES,
  MAX_MONTHS,
  MAX_RATE_BP,
  MAX_WON,
  MIN_MONTHS,
  checklistStatuses,
  housingTypes,
  leaseTypes,
  oneTimeKinds,
  oneTimeTimings,
  priorities,
  type Candidate,
  type Comparison,
} from "@/domain/cost/schema";

/** 프롬프트·검증 규칙이 바뀌면 올린다. */
export const PROMPT_VERSION = "2026-12-16.1";

export const MAX_REQUEST_BYTES = 64 * 1024;
export const MAX_QUESTION_CHARS = 2000;
export const MAX_MESSAGE_CHARS = 4000;
export const MAX_HISTORY_MESSAGES = 10;

const won = z.number().int().min(0).max(MAX_WON);
const id = z.string().min(1).max(64);

/**
 * 서버로 보내는 최소 비교 컨텍스트(명세 16.5).
 * 주소·후보 이름·메모·날짜는 스키마에 자리가 없어 보낼 수 없다(strict).
 */
export const aiCandidateSchema = z.strictObject({
  id,
  housingType: z.enum(housingTypes),
  leaseType: z.enum(leaseTypes),
  depositWon: won.nullable(),
  monthlyRentWon: won.nullable(),
  managementWon: won.nullable(),
  utilitiesWon: won.nullable(),
  loanEnabled: z.boolean(),
  loanPrincipalWon: won.nullable(),
  loanAnnualRateBp: z.number().int().min(0).max(MAX_RATE_BP).nullable(),
  oneTimeCosts: z
    .array(z.strictObject({ kind: z.enum(oneTimeKinds), amountWon: won.nullable(), timing: z.enum(oneTimeTimings) }))
    .max(12),
  checklist: z
    .array(z.strictObject({ itemId: id, status: z.enum(checklistStatuses), needsReview: z.boolean() }))
    .max(100),
});

export const aiComparisonSchema = z.strictObject({
  months: z.number().int().min(MIN_MONTHS).max(MAX_MONTHS),
  opportunityCostEnabled: z.boolean(),
  opportunityRateBp: z.number().int().min(0).max(MAX_RATE_BP),
  candidates: z.array(aiCandidateSchema).min(1).max(MAX_CANDIDATES),
});

const requestBase = {
  requestId: z.uuid(),
  /** 성인 이용 확인과 전송 범위 안내에 동의했는지 */
  adultConfirmed: z.literal(true),
  comparison: aiComparisonSchema,
};

export const explainRequestSchema = z.strictObject({
  ...requestBase,
  priority: z.enum(priorities),
  initialCashBudgetWon: won.nullable(),
  monthlyBudgetWon: won.nullable(),
});

/** role은 user/assistant만 허용한다. system 역할 입력은 스키마에서 거부된다. */
export const chatMessageSchema = z.strictObject({
  role: z.enum(["user", "assistant"]),
  text: z.string().min(1).max(MAX_MESSAGE_CHARS),
});

export const chatRequestSchema = z.strictObject({
  ...requestBase,
  selectedCandidateId: id.nullable(),
  history: z.array(chatMessageSchema).max(MAX_HISTORY_MESSAGES),
  question: z.string().trim().min(1).max(MAX_QUESTION_CHARS),
});

export type AiCandidateInput = z.infer<typeof aiCandidateSchema>;
export type AiComparisonInput = z.infer<typeof aiComparisonSchema>;
export type ExplainRequest = z.infer<typeof explainRequestSchema>;
export type ChatRequest = z.infer<typeof chatRequestSchema>;
export type ChatHistoryMessage = z.infer<typeof chatMessageSchema>;

/** 브라우저의 비교 원본에서 AI에 필요한 필드만 골라낸다. */
export function toAiInput(comparison: Comparison): AiComparisonInput {
  return {
    months: comparison.months,
    opportunityCostEnabled: comparison.opportunityCostEnabled,
    opportunityRateBp: comparison.opportunityRateBp,
    candidates: comparison.candidates.map((c) => ({
      id: c.id,
      housingType: c.housingType,
      leaseType: c.leaseType,
      depositWon: c.depositWon,
      monthlyRentWon: c.leaseType === "jeonse" ? 0 : c.monthlyRentWon,
      managementWon: c.managementWon,
      utilitiesWon: c.utilitiesWon,
      loanEnabled: c.loanEnabled,
      loanPrincipalWon: c.loanEnabled ? c.loanPrincipalWon : null,
      loanAnnualRateBp: c.loanEnabled ? c.loanAnnualRateBp : null,
      oneTimeCosts: c.oneTimeCosts.map((o) => ({ kind: o.kind, amountWon: o.amountWon, timing: o.timing })),
      checklist: c.checklist.map((s) => ({ itemId: s.itemId, status: s.status, needsReview: s.needsReview })),
    })),
  };
}

/** 서버 재계산용 후보로 되돌린다. 이름은 익명 표시명만 쓴다. */
export function toCalcCandidate(input: AiCandidateInput, label: string): Candidate {
  return {
    id: input.id,
    label,
    housingType: input.housingType,
    leaseType: input.leaseType,
    depositWon: input.depositWon,
    monthlyRentWon: input.monthlyRentWon,
    managementWon: input.managementWon,
    utilitiesWon: input.utilitiesWon,
    managementIncludes: [],
    loanEnabled: input.loanEnabled,
    loanPrincipalWon: input.loanPrincipalWon,
    loanAnnualRateBp: input.loanAnnualRateBp,
    oneTimeCosts: input.oneTimeCosts.map((o, i) => ({ id: `o${i}`, ...o })),
    checklist: [],
  };
}

export type ContextExtras = {
  priority?: string | null;
  initialCashBudgetWon?: number | null;
  monthlyBudgetWon?: number | null;
};

/**
 * 답변이 어떤 입력을 기준으로 만들어졌는지 나타내는 지문.
 * 브라우저가 현재 상태로 같은 값을 계산해 일치할 때만 최신 답변으로 표시한다.
 */
export function contextFingerprint(input: AiComparisonInput, extras: ContextExtras = {}): string {
  return fingerprint({
    input,
    priority: extras.priority ?? null,
    initialCashBudgetWon: extras.initialCashBudgetWon ?? null,
    monthlyBudgetWon: extras.monthlyBudgetWon ?? null,
  });
}
