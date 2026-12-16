import { describe, expect, it } from "vitest";
import { calculateCandidate, rankCandidates, rankingBasisText, type CandidateOk } from "./calc";
import { formatKoreanAmount, formatMoney, parseManwon, parsePercentToBp } from "./money";
import { comparisonSchema, duplicateCandidate, newCandidate, newComparison } from "./schema";
import { caseA, caseB } from "./testCases";

const s24 = { months: 24, opportunityRateBp: 300 };

function ok(result: ReturnType<typeof calculateCandidate>): CandidateOk {
  if (result.status !== "ok") throw new Error(`expected ok: ${JSON.stringify(result.issues)}`);
  return result;
}

describe("명세 4.5 검산 사례", () => {
  it("A 전세", () => {
    const r = ok(calculateCandidate(caseA(), s24));
    expect(r.equityWon).toBe(100_000_000);
    expect(r.monthlyOutflowExact).toBe("533333.333333");
    expect(r.monthlyOutflowWon).toBe(533_333);
    expect(r.periodCostWon).toBe(13_800_000);
    expect(r.opportunityCostWon).toBe(6_000_000);
    expect(r.economicTotalWon).toBe(19_800_000);
    expect(r.complete).toBe(true);
  });

  it("B 월세", () => {
    const r = ok(calculateCandidate(caseB(), s24));
    expect(r.equityWon).toBe(30_000_000);
    expect(r.monthlyOutflowWon).toBe(950_000);
    expect(r.periodCostWon).toBe(23_800_000);
    expect(r.opportunityCostWon).toBe(1_800_000);
    expect(r.economicTotalWon).toBe(25_600_000);
  });

  it("A·B 차이: 실제 지출 10,000,000원, 경제적 총비용 5,800,000원, 초기 자기자금 70,000,000원", () => {
    const a = ok(calculateCandidate(caseA(), s24));
    const b = ok(calculateCandidate(caseB(), s24));
    expect(b.periodCostWon - a.periodCostWon).toBe(10_000_000);
    expect(b.economicTotalWon - a.economicTotalWon).toBe(5_800_000);
    expect(a.equityWon - b.equityWon).toBe(70_000_000);
  });

  it("C 무비용", () => {
    const c = newCandidate("C");
    c.depositWon = 10_000_000;
    c.managementWon = 0;
    c.utilitiesWon = 0;
    c.oneTimeCosts = c.oneTimeCosts.map((o) => ({ ...o, amountWon: 0 }));
    const r = ok(calculateCandidate(c, { months: 24, opportunityRateBp: 0 }));
    expect(r.periodCostWon).toBe(0);
    expect(r.economicTotalWon).toBe(0);
    expect(r.initialCashWon).toBe(10_000_000);
    expect(r.complete).toBe(true);
  });

  it("D 대출 한도 오류: 필드 오류, 계산 불가", () => {
    const c = newCandidate("D");
    c.depositWon = 30_000_000;
    c.loanEnabled = true;
    c.loanPrincipalWon = 40_000_000;
    c.loanAnnualRateBp = 400;
    const r = calculateCandidate(c, s24);
    expect(r.status).toBe("error");
    if (r.status === "error") {
      expect(r.issues).toEqual([expect.objectContaining({ field: "loanPrincipalWon", code: "loanExceedsDeposit" })]);
    }
  });

  it("E 미입력: 부분 합계와 미입력 표시", () => {
    const c = caseB();
    c.managementWon = null;
    const r = ok(calculateCandidate(c, s24));
    expect(r.complete).toBe(false);
    expect(r.incompleteFields).toEqual(["managementWon"]);
    expect(r.breakdown.managementTotalWon).toBeNull();
    expect(r.periodCostWon).toBe(23_800_000 - 100_000 * 24);
    const ranking = rankCandidates([r], "periodCost");
    expect(ranking.basis).toBe("enteredOnly");
    expect(rankingBasisText(ranking)).toContain("입력된 비용 기준");
  });

  it("F 초기 비용: 초기 자기자금 101,000,000원, 입주 월 예산 101,533,333원", () => {
    const r = ok(calculateCandidate(caseA(), s24));
    expect(r.initialCashWon).toBe(101_000_000);
    expect(r.moveInMonthBudgetWon).toBe(101_533_333);
    // 첫 달 H는 입주 월 예산에만 들어가고 기간 총비용에 다시 더해지지 않는다.
    expect(r.periodCostWon).toBe(13_800_000);
  });
});

describe("계산 규칙", () => {
  it("미입력(null)과 0원을 구분한다", () => {
    const zero = caseB();
    zero.managementWon = 0;
    const empty = caseB();
    empty.managementWon = null;
    const rz = ok(calculateCandidate(zero, s24));
    const re = ok(calculateCandidate(empty, s24));
    expect(rz.complete).toBe(true);
    expect(re.complete).toBe(false);
    expect(rz.periodCostWon).toBe(re.periodCostWon);
    expect(rz.breakdown.managementTotalWon).toBe(0);
  });

  it("자기자금 수익률을 바꿔도 실제 지출 C는 바뀌지 않는다", () => {
    const a = ok(calculateCandidate(caseA(), { months: 24, opportunityRateBp: 0 }));
    const b = ok(calculateCandidate(caseA(), { months: 24, opportunityRateBp: 1000 }));
    expect(a.periodCostWon).toBe(b.periodCostWon);
    expect(a.economicTotalWon).not.toBe(b.economicTotalWon);
  });

  it("보증금 원금은 기간 비용에 더하지 않는다", () => {
    const c = caseB();
    const base = ok(calculateCandidate(c, s24)).periodCostWon;
    c.depositWon = 300_000_000;
    expect(ok(calculateCandidate(c, s24)).periodCostWon).toBe(base);
  });

  it("월 이자를 반올림한 뒤 개월 수를 곱하지 않는다", () => {
    const c = newCandidate("X");
    c.depositWon = 100_000_000;
    c.loanEnabled = true;
    c.loanPrincipalWon = 100_000_000;
    c.loanAnnualRateBp = 425;
    c.managementWon = 0;
    c.utilitiesWon = 0;
    c.oneTimeCosts = [];
    const r = ok(calculateCandidate(c, { months: 7, opportunityRateBp: 0 }));
    // 100,000,000 × 0.0425 ÷ 12 × 7 = 2,479,166.67 → 2,479,167 (354,167 × 7 = 2,479,169가 아니다)
    expect(r.monthlyInterestWon).toBe(354_167);
    expect(r.periodCostWon).toBe(2_479_167);
  });

  it("입주 후 지급 비용은 초기 자기자금에서 빠지고 기간 비용에는 들어간다", () => {
    const c = caseA();
    c.oneTimeCosts = c.oneTimeCosts.map((o) => (o.kind === "moving" ? { ...o, timing: "later" as const } : o));
    const r = ok(calculateCandidate(c, s24));
    expect(r.initialCashWon).toBe(100_600_000);
    expect(r.periodCostWon).toBe(13_800_000);
  });

  it("전세는 저장된 월세 값을 계산에 쓰지 않는다", () => {
    const c = caseA();
    c.monthlyRentWon = 500_000;
    expect(ok(calculateCandidate(c, s24)).periodCostWon).toBe(13_800_000);
  });

  it("대출을 끄면 저장된 대출액을 계산에 쓰지 않는다", () => {
    const c = caseA();
    c.loanEnabled = false;
    const r = ok(calculateCandidate(c, s24));
    expect(r.equityWon).toBe(200_000_000);
    expect(r.monthlyInterestWon).toBe(0);
  });

  it("대출을 켰는데 금리가 비어 있으면 계산을 보류한다", () => {
    const c = caseA();
    c.loanAnnualRateBp = null;
    const r = calculateCandidate(c, s24);
    expect(r.status).toBe("error");
    if (r.status === "error") expect(r.issues[0]).toMatchObject({ field: "loanAnnualRateBp", code: "loanRateMissing" });
  });

  it("보증금 미입력, 기간 경계값, 비정상 수치를 거부한다", () => {
    expect(calculateCandidate(newCandidate("N"), s24).status).toBe("error");
    expect(calculateCandidate(caseA(), { months: 0, opportunityRateBp: 300 }).status).toBe("error");
    expect(calculateCandidate(caseA(), { months: 121, opportunityRateBp: 300 }).status).toBe("error");
    expect(calculateCandidate(caseA(), { months: 1, opportunityRateBp: 300 }).status).toBe("ok");
    expect(calculateCandidate(caseA(), { months: 120, opportunityRateBp: 300 }).status).toBe("ok");
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, -1, 1.5, 1_000_000_000_001]) {
      const c = caseA();
      c.managementWon = bad;
      expect(calculateCandidate(c, s24).status).toBe("error");
    }
  });

  it("같은 금액은 공동 최저로 처리한다", () => {
    const a = caseB();
    const b = caseB();
    const ranking = rankCandidates([calculateCandidate(a, s24), calculateCandidate(b, s24)], "periodCost");
    expect(ranking.tie).toBe(true);
    expect(ranking.lowestIds).toHaveLength(2);
    expect(rankingBasisText(ranking)).toContain("공동 최저");
  });

  it("지표별로 최저 후보가 다르다", () => {
    const a = caseA();
    const b = caseB();
    const results = [calculateCandidate(a, s24), calculateCandidate(b, s24)];
    expect(rankCandidates(results, "initialCash").lowestIds).toEqual([b.id]);
    expect(rankCandidates(results, "monthlyOutflow").lowestIds).toEqual([a.id]);
    expect(rankCandidates(results, "economicTotal").lowestIds).toEqual([a.id]);
  });
});

describe("금액 입력과 표기", () => {
  it("만 원 입력을 원 단위 정수로 바꾼다", () => {
    expect(parseManwon("12,000")).toEqual({ ok: true, value: 120_000_000 });
    expect(parseManwon("15.5")).toEqual({ ok: true, value: 155_000 });
    expect(parseManwon("0")).toEqual({ ok: true, value: 0 });
    expect(parseManwon("")).toEqual({ ok: false, reason: "empty" });
    expect(parseManwon("-1").ok).toBe(false);
    expect(parseManwon("abc").ok).toBe(false);
    expect(parseManwon("Infinity").ok).toBe(false);
    expect(parseManwon("1e5").ok).toBe(false);
    expect(parseManwon("0.00001")).toEqual({ ok: false, reason: "precision" });
    expect(parseManwon("100000001")).toEqual({ ok: false, reason: "range" });
  });

  it("퍼센트 입력을 bp로 바꾼다", () => {
    expect(parsePercentToBp("4.25")).toEqual({ ok: true, value: 425 });
    expect(parsePercentToBp("100")).toEqual({ ok: true, value: 10_000 });
    expect(parsePercentToBp("100.01").ok).toBe(false);
    expect(parsePercentToBp("4.255").ok).toBe(false);
  });

  it("보조 표기", () => {
    expect(formatKoreanAmount(120_000_000)).toBe("1억 2,000만 원");
    expect(formatKoreanAmount(533_333)).toBe("53만 3,333 원");
    expect(formatMoney(533_333, "manwon")).toBe("53.3만 원");
    expect(formatMoney(13_800_000, "won")).toBe("13,800,000원");
  });
});

describe("스키마와 복제", () => {
  it("새 비교는 스키마를 통과한다", () => {
    expect(comparisonSchema.safeParse(newComparison()).success).toBe(true);
  });

  it("복제하면 새 ID를 발급하고 체크리스트 기록을 가져오지 않는다", () => {
    const a = caseA();
    a.checklist = [
      {
        itemId: "pre-registry",
        templateVersion: 1,
        status: "done",
        note: "확인",
        notApplicableReason: "",
        checkedAt: "2026-12-15T00:00:00.000Z",
        needsReview: false,
        reviewedInputFingerprint: "x",
        history: [],
      },
    ];
    const copy = duplicateCandidate(a, "A집 복사본");
    expect(copy.id).not.toBe(a.id);
    expect(copy.checklist).toEqual([]);
    expect(copy.oneTimeCosts.map((o) => o.id)).not.toEqual(a.oneTimeCosts.map((o) => o.id));
    expect(copy.depositWon).toBe(a.depositWon);
  });
});
