import { XMLParser } from "fast-xml-parser";
import type { KvStore } from "@/lib/kv";

/**
 * 국토교통부 아파트 전월세 실거래가 어댑터(명세 6.2·6.5).
 *
 * 확인 상태(2026-12-15, 개발계정 키로 실제 호출):
 * - 엔드포인트와 응답 필드명을 실응답으로 확인했다. 한 item의 필드:
 *   aptNm, aptSeq, buildYear, contractTerm, contractType, dealYear/dealMonth/dealDay, deposit(만 원, 쉼표),
 *   excluUseAr, floor, jibun, monthlyRent(만 원), preDeposit, preMonthlyRent, roadnm…, sggCd, umdNm, useRRRight.
 *   값이 없는 필드는 공백 한 칸으로 온다. 정상 resultCode는 "000"이다.
 * - 취소·정정을 나타내는 필드는 응답에 없다. 그래서 중복 제거를 하지 않고 원거래를 그대로 보여 준다.
 * - 인증 오류·한도 초과 응답은 실제로 발생시키지 못해 fixture 테스트로만 확인했다.
 */
export const APT_RENT_HOST = "https://apis.data.go.kr";
export const APT_RENT_PATH = "/1613000/RTMSDataSvcAptRent/getRTMSDataSvcAptRent";
export const APT_RENT_SOURCE = "국토교통부 아파트 전월세 실거래가 자료(공공데이터포털)";
const SCHEMA_VERSION = "v2";
const TIMEOUT_MS = 8000;
const MAX_RESPONSE_BYTES = 5 * 1024 * 1024;
const PAGE_SIZE = 1000;
const MAX_PAGES = 5;
const CACHE_TTL_SECONDS = 24 * 3600;
const CONCURRENCY = 2;

export type RentTrade = {
  aptName: string;
  /** 단지 고유번호(시군구-일련번호). 같은 이름의 다른 단지를 구분한다 */
  aptSeq: string;
  legalDong: string;
  jibun: string;
  areaM2: number | null;
  floor: string;
  /** YYYY-MM-DD */
  contractDate: string;
  depositWon: number | null;
  monthlyRentWon: number | null;
  kind: "jeonse" | "monthly";
  buildYear: string;
  /** 신규·갱신 등 제공되는 경우에만 */
  contractType: string;
};

export type MonthStatus = "success" | "empty" | "unavailable";

export type MonthResult = {
  /** YYYYMM */
  month: string;
  status: MonthStatus;
  trades: RentTrade[];
  fromCache: boolean;
  /** 원천에서 받아 온 시각(UTC ISO). 캐시면 캐시에 넣은 시각 */
  fetchedAt: string | null;
  /** 건수가 많아 일부만 가져왔으면 true */
  truncated: boolean;
};

export type LookupStatus = "success" | "empty" | "partial" | "unavailable" | "notConfigured";

export type LookupResult = {
  status: LookupStatus;
  source: string;
  lawdCd: string;
  months: MonthResult[];
  requestedAt: string;
  message?: string;
};

export type FetchLike = (url: string, init: { signal: AbortSignal; headers: Record<string, string> }) => Promise<{
  ok: boolean;
  status: number;
  text: () => Promise<string>;
}>;

export type AptRentDeps = {
  serviceKey: string | null;
  mode: "disabled" | "live";
  kv: KvStore;
  fetch: FetchLike;
  now: () => Date;
  sleep?: (ms: number) => Promise<void>;
};

const parser = new XMLParser({
  ignoreAttributes: true,
  parseTagValue: false,
  trimValues: true,
  // 외부 엔티티·DOCTYPE 엔티티를 풀지 않는다.
  processEntities: false,
});

type Outcome =
  | { kind: "ok"; items: Record<string, unknown>[]; totalCount: number }
  | { kind: "auth" }
  | { kind: "retryable" }
  | { kind: "failed" };

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : typeof value === "number" ? String(value) : "";
}

/** "12,000" 같은 만 원 단위 문자열을 원으로 바꾼다. 읽을 수 없으면 null */
function manwonToWon(value: unknown): number | null {
  const cleaned = text(value).replace(/,/g, "");
  if (!/^\d+$/.test(cleaned)) return null;
  const won = Number(cleaned) * 10_000;
  return Number.isSafeInteger(won) ? won : null;
}

export function normalizeTrade(item: Record<string, unknown>): RentTrade | null {
  const year = text(item.dealYear);
  const month = text(item.dealMonth).padStart(2, "0");
  const day = text(item.dealDay).padStart(2, "0");
  const aptName = text(item.aptNm);
  if (!/^\d{4}$/.test(year) || !/^\d{2}$/.test(month) || !/^\d{2}$/.test(day) || !aptName) return null;
  const area = Number(text(item.excluUseAr));
  const monthlyRentWon = manwonToWon(item.monthlyRent);
  return {
    aptName,
    aptSeq: text(item.aptSeq),
    legalDong: text(item.umdNm),
    jibun: text(item.jibun),
    areaM2: Number.isFinite(area) && area > 0 ? area : null,
    floor: text(item.floor),
    contractDate: `${year}-${month}-${day}`,
    depositWon: manwonToWon(item.deposit),
    monthlyRentWon,
    kind: monthlyRentWon !== null && monthlyRentWon > 0 ? "monthly" : "jeonse",
    buildYear: text(item.buildYear),
    contractType: text(item.contractType),
  };
}

/** HTTP 200 안의 서비스 오류, 단일 item·배열·빈 결과를 모두 처리한다. */
export function parseAptRentXml(xml: string): Outcome {
  let doc: Record<string, unknown>;
  try {
    doc = parser.parse(xml) as Record<string, unknown>;
  } catch {
    return { kind: "failed" };
  }
  const gateway = doc.OpenAPI_ServiceResponse as { cmmMsgHeader?: Record<string, unknown> } | undefined;
  if (gateway?.cmmMsgHeader) {
    const code = text(gateway.cmmMsgHeader.returnReasonCode);
    // 20·30·31·32: 접근 거부·미등록 키·기한 만료·미등록 IP → 재시도하지 않는다.
    if (["20", "30", "31", "32"].includes(code)) return { kind: "auth" };
    // 22: 요청 한도 초과, 04·05: 게이트웨이 오류·시간 초과
    if (["22", "04", "05", "01"].includes(code)) return { kind: "retryable" };
    return { kind: "failed" };
  }
  const response = doc.response as { header?: Record<string, unknown>; body?: Record<string, unknown> } | undefined;
  if (!response?.header) return { kind: "failed" };
  const resultCode = text(response.header.resultCode);
  if (resultCode !== "000" && resultCode !== "00") {
    if (["20", "30", "31", "32"].includes(resultCode)) return { kind: "auth" };
    if (resultCode === "03") return { kind: "ok", items: [], totalCount: 0 };
    return { kind: ["22", "04", "05", "01"].includes(resultCode) ? "retryable" : "failed" };
  }
  const body = response.body ?? {};
  const itemsNode = body.items;
  const rawItems = typeof itemsNode === "object" && itemsNode !== null ? (itemsNode as { item?: unknown }).item : undefined;
  const items = rawItems === undefined ? [] : Array.isArray(rawItems) ? rawItems : [rawItems];
  const totalCount = Number(text(body.totalCount)) || items.length;
  return { kind: "ok", items: items.filter((i): i is Record<string, unknown> => typeof i === "object" && i !== null), totalCount };
}

/** 포털이 주는 인코딩된 키와 디코딩된 키 어느 쪽을 넣어도 한 번만 인코딩되게 한다. */
export function normalizeServiceKey(key: string): string {
  if (/%[0-9A-Fa-f]{2}/.test(key)) {
    try {
      return decodeURIComponent(key);
    } catch {
      return key;
    }
  }
  return key;
}

export function buildAptRentUrl(serviceKey: string, lawdCd: string, month: string, pageNo: number): string {
  const params = new URLSearchParams({
    serviceKey: normalizeServiceKey(serviceKey),
    LAWD_CD: lawdCd,
    DEAL_YMD: month,
    pageNo: String(pageNo),
    numOfRows: String(PAGE_SIZE),
  });
  return `${APT_RENT_HOST}${APT_RENT_PATH}?${params.toString()}`;
}

async function fetchPage(deps: AptRentDeps, lawdCd: string, month: string, pageNo: number): Promise<Outcome> {
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  // 네트워크·429·5xx와 재시도 가능한 서비스 오류에 한해 최대 1회 재시도한다. 인증 오류는 재시도하지 않는다.
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt > 0) await sleep(400);
    let outcome: Outcome;
    try {
      const response = await deps.fetch(buildAptRentUrl(deps.serviceKey as string, lawdCd, month, pageNo), {
        signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: { Accept: "application/xml" },
      });
      if (response.status === 401 || response.status === 403) return { kind: "auth" };
      if (response.status === 429 || response.status >= 500) outcome = { kind: "retryable" };
      else if (!response.ok) return { kind: "failed" };
      else {
        const xml = await response.text();
        outcome = xml.length > MAX_RESPONSE_BYTES ? { kind: "failed" } : parseAptRentXml(xml);
      }
    } catch {
      // 오류 원문에는 인증키가 든 URL이 섞일 수 있어 남기지 않는다.
      outcome = { kind: "retryable" };
    }
    if (outcome.kind !== "retryable") return outcome;
  }
  return { kind: "retryable" };
}

type Cached = { trades: RentTrade[]; fetchedAt: string; truncated: boolean };

async function fetchMonth(deps: AptRentDeps, lawdCd: string, month: string): Promise<MonthResult & { auth?: boolean }> {
  // 캐시 키: 공급자·지역코드·계약월·스키마 버전
  const cacheKey = `pd:aptRent:${SCHEMA_VERSION}:${lawdCd}:${month}`;
  try {
    const cached = await deps.kv.get(cacheKey);
    if (cached) {
      const value = JSON.parse(cached) as Cached;
      return {
        month,
        status: value.trades.length ? "success" : "empty",
        trades: value.trades,
        fromCache: true,
        fetchedAt: value.fetchedAt,
        truncated: value.truncated,
      };
    }
  } catch {
    // 캐시를 못 읽으면 원천에서 받는다.
  }

  const trades: RentTrade[] = [];
  let truncated = false;
  for (let page = 1; page <= MAX_PAGES; page++) {
    const outcome = await fetchPage(deps, lawdCd, month, page);
    if (outcome.kind !== "ok") {
      // 오류를 거래 0건으로 바꾸지 않는다.
      return { month, status: "unavailable", trades: [], fromCache: false, fetchedAt: null, truncated: false, auth: outcome.kind === "auth" };
    }
    for (const item of outcome.items) {
      const trade = normalizeTrade(item);
      if (trade) trades.push(trade);
    }
    if (page * PAGE_SIZE >= outcome.totalCount || outcome.items.length === 0) break;
    if (page === MAX_PAGES) truncated = true;
  }
  const fetchedAt = deps.now().toISOString();
  await deps.kv.set(cacheKey, JSON.stringify({ trades, fetchedAt, truncated } satisfies Cached), CACHE_TTL_SECONDS).catch(() => {});
  return { month, status: trades.length ? "success" : "empty", trades, fromCache: false, fetchedAt, truncated };
}

/** 한국 시각 기준 최근 N개 계약월(YYYYMM), 최신 순 */
export function recentMonths(now: Date, count: number): string[] {
  const kst = new Date(now.getTime() + 9 * 3600 * 1000);
  const months: string[] = [];
  let year = kst.getUTCFullYear();
  let month = kst.getUTCMonth() + 1;
  for (let i = 0; i < count; i++) {
    months.push(`${year}${String(month).padStart(2, "0")}`);
    month -= 1;
    if (month === 0) {
      month = 12;
      year -= 1;
    }
  }
  return months;
}

export async function lookupAptRent(lawdCd: string, monthCount: number, deps: AptRentDeps): Promise<LookupResult> {
  const requestedAt = deps.now().toISOString();
  const base = { source: APT_RENT_SOURCE, lawdCd, requestedAt };
  if (deps.mode !== "live" || !deps.serviceKey) {
    return {
      ...base,
      status: "notConfigured",
      months: [],
      message: "실거래 자동 조회가 아직 설정되지 않았어요. 금액은 직접 입력해서 비교할 수 있어요.",
    };
  }
  const months = recentMonths(deps.now(), monthCount);
  const results: (MonthResult & { auth?: boolean })[] = new Array(months.length);
  let cursor = 0;
  let authFailed = false;
  // 공급자별 동시 호출 2개 이하
  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, months.length) }, async () => {
      while (cursor < months.length) {
        const index = cursor++;
        if (authFailed) {
          results[index] = { month: months[index], status: "unavailable", trades: [], fromCache: false, fetchedAt: null, truncated: false };
          continue;
        }
        results[index] = await fetchMonth(deps, lawdCd, months[index]);
        if (results[index].auth) authFailed = true;
      }
    }),
  );
  const clean: MonthResult[] = results.map(({ month, status, trades, fromCache, fetchedAt, truncated }) => ({
    month,
    status,
    trades,
    fromCache,
    fetchedAt,
    truncated,
  }));
  const failed = clean.filter((m) => m.status === "unavailable").length;
  const total = clean.reduce((sum, m) => sum + m.trades.length, 0);
  if (authFailed) {
    return { ...base, status: "unavailable", months: clean, message: "공공데이터 인증에 실패했어요. 운영자가 인증키를 확인해야 해요. 금액은 직접 입력해서 비교할 수 있어요." };
  }
  if (failed === clean.length) {
    return { ...base, status: "unavailable", months: clean, message: "실거래 자료를 불러오지 못했어요. 잠시 뒤 다시 시도해 주세요. 비교는 직접 입력으로 계속할 수 있어요." };
  }
  if (failed > 0) {
    return { ...base, status: "partial", months: clean, message: "일부 계약월을 불러오지 못했어요. 아래 목록은 전체 자료가 아니에요." };
  }
  return { ...base, status: total > 0 ? "success" : "empty", months: clean };
}
