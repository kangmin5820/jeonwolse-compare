import { newCandidate, type Candidate } from "./schema";

/** 명세 4.5의 검산 사례 입력. 테스트와 '예시 체험'에서만 사용한다. */
export function caseA(): Candidate {
  const c = newCandidate("A집");
  c.leaseType = "jeonse";
  c.depositWon = 200_000_000;
  c.monthlyRentWon = 0;
  c.loanEnabled = true;
  c.loanPrincipalWon = 100_000_000;
  c.loanAnnualRateBp = 400;
  c.managementWon = 150_000;
  c.utilitiesWon = 50_000;
  c.oneTimeCosts = c.oneTimeCosts.map((o) => ({
    ...o,
    amountWon: o.kind === "brokerage" ? 600_000 : o.kind === "moving" ? 400_000 : 0,
  }));
  return c;
}

export function caseB(): Candidate {
  const c = newCandidate("B집");
  c.leaseType = "monthly";
  c.depositWon = 30_000_000;
  c.monthlyRentWon = 800_000;
  c.managementWon = 100_000;
  c.utilitiesWon = 50_000;
  c.oneTimeCosts = c.oneTimeCosts.map((o) => ({
    ...o,
    amountWon: o.kind === "brokerage" ? 600_000 : o.kind === "moving" ? 400_000 : 0,
  }));
  return c;
}
