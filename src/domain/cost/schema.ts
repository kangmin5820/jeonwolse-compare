import { z } from "zod";

/** 저장 데이터 스키마 버전. 구조가 바뀌면 올리고 src/lib/storage/migrate.ts에 변환을 추가한다. */
export const SCHEMA_VERSION = 1;

/** 입력 오류 방지용 제품 한계(명세 4.4). 법정 한도가 아니다. */
export const MAX_WON = 1_000_000_000_000;
export const MAX_RATE_BP = 10_000;
export const MIN_MONTHS = 1;
export const MAX_MONTHS = 120;
export const MAX_CANDIDATES = 3;

const won = z.number().int().min(0).max(MAX_WON);
const rateBp = z.number().int().min(0).max(MAX_RATE_BP);
const isoString = z.string().max(40);
const id = z.string().min(1).max(64);

export const housingTypes = ["apartment", "officetel", "multiFamily", "detached", "other"] as const;
export const leaseTypes = ["jeonse", "monthly"] as const;
export const oneTimeKinds = ["brokerage", "moving", "guarantee", "other"] as const;
export const oneTimeTimings = ["beforeMoveIn", "moveIn", "later"] as const;
export const checklistStatuses = ["unchecked", "inProgress", "done", "notApplicable"] as const;
export const priorities = ["initialCash", "monthlyOutflow", "totalCost"] as const;

export const oneTimeCostSchema = z.object({
  id,
  kind: z.enum(oneTimeKinds),
  amountWon: won.nullable(),
  timing: z.enum(oneTimeTimings),
});

export const checklistHistorySchema = z.object({
  from: z.enum(checklistStatuses),
  to: z.enum(checklistStatuses),
  at: isoString,
  templateVersion: z.number().int().min(1),
});

export const checklistStateSchema = z.object({
  itemId: id,
  templateVersion: z.number().int().min(1),
  status: z.enum(checklistStatuses),
  note: z.string().max(2000),
  notApplicableReason: z.string().max(500),
  checkedAt: isoString.nullable(),
  needsReview: z.boolean(),
  reviewedInputFingerprint: z.string().max(64).nullable(),
  history: z.array(checklistHistorySchema).max(200),
});

export const candidateSchema = z.object({
  id,
  label: z.string().min(1).max(40),
  housingType: z.enum(housingTypes),
  leaseType: z.enum(leaseTypes),
  address: z
    .object({
      display: z.string().max(200),
      lawdCode: z.string().regex(/^\d{5}$/).optional(),
      legalDongCode: z.string().regex(/^\d{10}$/).optional(),
    })
    .optional(),
  areaM2: z.number().positive().max(10_000).optional(),
  /** 명세의 최소 계약에서 확장: 아직 입력하지 않은 상태(null)를 0원과 구분한다. */
  depositWon: won.nullable(),
  monthlyRentWon: won.nullable(),
  managementWon: won.nullable(),
  utilitiesWon: won.nullable(),
  managementIncludes: z.array(z.string().max(30)).max(20),
  loanEnabled: z.boolean(),
  loanPrincipalWon: won.nullable(),
  loanAnnualRateBp: rateBp.nullable(),
  oneTimeCosts: z.array(oneTimeCostSchema).max(12),
  contractDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  moveInDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  checklist: z.array(checklistStateSchema).max(100),
});

/** 저장·가져오기용 검증: 대출액이 보증금을 넘는 상태는 저장하지 않는다. */
export const storedCandidateSchema = candidateSchema.refine(
  (c) => !c.loanEnabled || c.loanPrincipalWon === null || c.depositWon === null || c.loanPrincipalWon <= c.depositWon,
  { message: "대출액이 보증금보다 큽니다.", path: ["loanPrincipalWon"] },
);

export const comparisonSchema = z.object({
  id,
  schemaVersion: z.literal(SCHEMA_VERSION),
  /** 다중 탭 충돌 감지용 저장 회차. */
  revision: z.number().int().min(0),
  /** 예시 체험 데이터 여부. 화면 전체에 예시 표시를 유지한다. */
  isSample: z.boolean(),
  months: z.number().int().min(MIN_MONTHS).max(MAX_MONTHS),
  opportunityCostEnabled: z.boolean(),
  opportunityRateBp: rateBp,
  priority: z.enum(priorities).optional(),
  initialCashBudgetWon: won.nullable().optional(),
  monthlyBudgetWon: won.nullable().optional(),
  candidates: z.array(storedCandidateSchema).min(1).max(MAX_CANDIDATES),
  createdAt: isoString,
  updatedAt: isoString,
});

export type OneTimeCost = z.infer<typeof oneTimeCostSchema>;
export type ChecklistStatus = (typeof checklistStatuses)[number];
export type ChecklistState = z.infer<typeof checklistStateSchema>;
export type Candidate = z.infer<typeof candidateSchema>;
export type Comparison = z.infer<typeof comparisonSchema>;
export type Priority = (typeof priorities)[number];
export type HousingType = (typeof housingTypes)[number];
export type OneTimeKind = (typeof oneTimeKinds)[number];
export type OneTimeTiming = (typeof oneTimeTimings)[number];

export const housingTypeLabels: Record<HousingType, string> = {
  apartment: "아파트",
  officetel: "오피스텔",
  multiFamily: "연립·다세대",
  detached: "단독·다가구",
  other: "기타",
};

export const oneTimeKindLabels: Record<OneTimeKind, string> = {
  brokerage: "중개보수",
  moving: "이사비",
  guarantee: "보증료",
  other: "기타 비용",
};

export const oneTimeTimingLabels: Record<OneTimeTiming, string> = {
  beforeMoveIn: "입주 전",
  moveIn: "입주일",
  later: "입주 후",
};

export const managementIncludeOptions = ["수도", "전기", "가스", "난방", "인터넷", "TV"] as const;

export function newId(): string {
  return globalThis.crypto.randomUUID();
}

export function newOneTimeCosts(): OneTimeCost[] {
  return oneTimeKinds.map((kind) => ({ id: newId(), kind, amountWon: null, timing: "moveIn" }));
}

export function newCandidate(label: string): Candidate {
  return {
    id: newId(),
    label,
    housingType: "apartment",
    leaseType: "jeonse",
    depositWon: null,
    monthlyRentWon: 0,
    managementWon: null,
    utilitiesWon: null,
    managementIncludes: [],
    loanEnabled: false,
    loanPrincipalWon: null,
    loanAnnualRateBp: null,
    oneTimeCosts: newOneTimeCosts(),
    checklist: [],
  };
}

export function newComparison(now: string = new Date().toISOString()): Comparison {
  return {
    id: newId(),
    schemaVersion: SCHEMA_VERSION,
    revision: 0,
    isSample: false,
    months: 24,
    opportunityCostEnabled: false,
    opportunityRateBp: 300,
    candidates: [newCandidate("A집"), newCandidate("B집")],
    createdAt: now,
    updatedAt: now,
  };
}

/** 복제: 새 ID를 발급하고 체크리스트 기록은 가져오지 않는다(명세 11장 3단계). */
export function duplicateCandidate(source: Candidate, label: string): Candidate {
  return {
    ...structuredClone(source),
    id: newId(),
    label,
    oneTimeCosts: source.oneTimeCosts.map((c) => ({ ...c, id: newId() })),
    checklist: [],
  };
}
