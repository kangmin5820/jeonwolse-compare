import Decimal from "decimal.js";
import { MAX_RATE_BP, MAX_WON } from "./schema";

export type DisplayUnit = "won" | "manwon";

export function formatWon(won: number): string {
  return `${won.toLocaleString("ko-KR")}원`;
}

/** 1억 2,000만 원 형태의 보조 표기 */
export function formatKoreanAmount(won: number): string {
  if (won === 0) return "0원";
  const sign = won < 0 ? "-" : "";
  let rest = Math.abs(won);
  const jo = Math.floor(rest / 1_000_000_000_000);
  rest %= 1_000_000_000_000;
  const eok = Math.floor(rest / 100_000_000);
  rest %= 100_000_000;
  const man = Math.floor(rest / 10_000);
  const one = rest % 10_000;
  const parts: string[] = [];
  if (jo) parts.push(`${jo.toLocaleString("ko-KR")}조`);
  if (eok) parts.push(`${eok.toLocaleString("ko-KR")}억`);
  if (man) parts.push(`${man.toLocaleString("ko-KR")}만`);
  if (one) parts.push(one.toLocaleString("ko-KR"));
  return `${sign}${parts.join(" ")} 원`;
}

export function formatMoney(won: number, unit: DisplayUnit): string {
  if (unit === "won") return formatWon(won);
  const man = new Decimal(won).div(10_000).toDecimalPlaces(1, Decimal.ROUND_HALF_UP).toNumber();
  return `${man.toLocaleString("ko-KR", { maximumFractionDigits: 1 })}만 원`;
}

export function wonToManwonText(won: number | null): string {
  if (won === null) return "";
  return new Decimal(won).div(10_000).toString();
}

export type ParseResult<T> = { ok: true; value: T } | { ok: false; reason: "empty" | "invalid" | "range" | "precision" };

/** 만 원 단위 입력 문자열을 원 단위 정수로 바꾼다. 빈칸·NaN·Infinity·음수를 거부한다. */
export function parseManwon(text: string): ParseResult<number> {
  const cleaned = text.replace(/[,\s]/g, "");
  if (cleaned === "") return { ok: false, reason: "empty" };
  if (!/^\d+(\.\d+)?$/.test(cleaned)) return { ok: false, reason: "invalid" };
  const won = new Decimal(cleaned).times(10_000);
  if (!won.isInteger()) return { ok: false, reason: "precision" };
  if (won.gt(MAX_WON)) return { ok: false, reason: "range" };
  return { ok: true, value: won.toNumber() };
}

/** 퍼센트 입력을 bp 정수로 바꾼다. 4.25 → 425 */
export function parsePercentToBp(text: string): ParseResult<number> {
  const cleaned = text.replace(/[%\s]/g, "");
  if (cleaned === "") return { ok: false, reason: "empty" };
  if (!/^\d+(\.\d+)?$/.test(cleaned)) return { ok: false, reason: "invalid" };
  const bp = new Decimal(cleaned).times(100);
  if (!bp.isInteger()) return { ok: false, reason: "precision" };
  if (bp.gt(MAX_RATE_BP)) return { ok: false, reason: "range" };
  return { ok: true, value: bp.toNumber() };
}

export function bpToPercentText(bp: number | null): string {
  if (bp === null) return "";
  return new Decimal(bp).div(100).toString();
}

export function formatPercent(bp: number): string {
  return `${bpToPercentText(bp)}%`;
}
