import { describe, expect, it } from "vitest";
import { MemoryKv } from "@/lib/kv";
import {
  buildAptRentUrl,
  lookupAptRent,
  normalizeServiceKey,
  normalizeTrade,
  parseAptRentXml,
  recentMonths,
  type AptRentDeps,
  type FetchLike,
} from "./aptRent";

/** 테스트 전용 fixture. 실제 조회 결과가 아니다. */
const item = (name: string, deposit: string, rent: string, day = "5") =>
  `<item><aptNm>${name}</aptNm><buildYear>2005</buildYear><dealYear>2026</dealYear><dealMonth>11</dealMonth><dealDay>${day}</dealDay><deposit>${deposit}</deposit><excluUseAr>84.97</excluUseAr><floor>7</floor><jibun>123</jibun><monthlyRent>${rent}</monthlyRent><umdNm>예시동</umdNm></item>`;

const ok = (items: string, total = 2) =>
  `<?xml version="1.0" encoding="UTF-8"?><response><header><resultCode>000</resultCode><resultMsg>OK</resultMsg></header><body><items>${items}</items><numOfRows>1000</numOfRows><pageNo>1</pageNo><totalCount>${total}</totalCount></body></response>`;

const authError =
  "<OpenAPI_ServiceResponse><cmmMsgHeader><errMsg>SERVICE ERROR</errMsg><returnAuthMsg>SERVICE_KEY_IS_NOT_REGISTERED_ERROR</returnAuthMsg><returnReasonCode>30</returnReasonCode></cmmMsgHeader></OpenAPI_ServiceResponse>";

const now = () => new Date("2026-12-15T03:00:00.000Z");

function deps(fetch: FetchLike, overrides: Partial<AptRentDeps> = {}): AptRentDeps {
  return { serviceKey: "abc+def/ghi==", mode: "live", kv: new MemoryKv(), fetch, now, sleep: async () => {}, ...overrides };
}

const respond = (body: string, status = 200) => ({ ok: status >= 200 && status < 300, status, text: async () => body });

describe("XML 정규화", () => {
  it("배열·단일 item·빈 결과를 처리한다", () => {
    const many = parseAptRentXml(ok(item("가", "30,000", "0") + item("나", "5,000", "80")));
    expect(many.kind === "ok" && many.items).toHaveLength(2);
    const single = parseAptRentXml(ok(item("가", "30,000", "0"), 1));
    expect(single.kind === "ok" && single.items).toHaveLength(1);
    const empty = parseAptRentXml(ok("", 0));
    expect(empty).toMatchObject({ kind: "ok", items: [], totalCount: 0 });
  });

  it("HTTP 200 안의 서비스 오류를 감지한다", () => {
    expect(parseAptRentXml(authError).kind).toBe("auth");
    expect(parseAptRentXml("<response><header><resultCode>99</resultCode></header></response>").kind).toBe("failed");
    expect(parseAptRentXml("<response><header><resultCode>22</resultCode></header></response>").kind).toBe("retryable");
    expect(parseAptRentXml("not xml at all").kind).toBe("failed");
  });

  it("외부 엔티티를 풀지 않는다", () => {
    const xxe = `<?xml version="1.0"?><!DOCTYPE r [<!ENTITY x SYSTEM "file:///etc/passwd">]>${ok(item("&x;", "1,000", "0"), 1).replace('<?xml version="1.0" encoding="UTF-8"?>', "")}`;
    const parsed = parseAptRentXml(xxe);
    expect(JSON.stringify(parsed)).not.toContain("root:");
  });
});

describe("실응답 형태", () => {
  it("2026-12-15 실제 응답과 같은 구조(공백 필드, aptSeq 포함)를 정규화한다", () => {
    // 구조만 실응답을 따랐고 값은 꾸민 것이다.
    const xml =
      '<?xml version="1.0" encoding="utf-8" standalone="yes"?><response><header><resultCode>000</resultCode><resultMsg>OK</resultMsg></header><body><items><item><aptNm>예시단지</aptNm><aptSeq>11680-1</aptSeq><buildYear>1990</buildYear><contractTerm> </contractTerm><contractType> </contractType><dealDay>4</dealDay><dealMonth>11</dealMonth><dealYear>2026</dealYear><deposit>87,000</deposit><excluUseAr>83</excluUseAr><floor>13</floor><jibun>615</jibun><monthlyRent>18</monthlyRent><preDeposit> </preDeposit><preMonthlyRent> </preMonthlyRent><roadnm>예시로 1</roadnm><sggCd>11680</sggCd><umdNm>예시동</umdNm><useRRRight> </useRRRight></item></items><numOfRows>3</numOfRows><pageNo>1</pageNo><totalCount>1</totalCount></body></response>';
    const parsed = parseAptRentXml(xml);
    if (parsed.kind !== "ok") throw new Error("expected ok");
    expect(normalizeTrade(parsed.items[0])).toEqual({
      aptName: "예시단지",
      aptSeq: "11680-1",
      legalDong: "예시동",
      jibun: "615",
      areaM2: 83,
      floor: "13",
      contractDate: "2026-11-04",
      depositWon: 870_000_000,
      monthlyRentWon: 180_000,
      kind: "monthly",
      buildYear: "1990",
      contractType: "",
    });
  });
});

describe("인증키와 URL", () => {
  it("인코딩된 키와 디코딩된 키 모두 한 번만 인코딩한다", () => {
    expect(normalizeServiceKey("abc%2Bdef%2Fghi%3D%3D")).toBe("abc+def/ghi==");
    const a = buildAptRentUrl("abc%2Bdef%2Fghi%3D%3D", "11680", "202611", 1);
    const b = buildAptRentUrl("abc+def/ghi==", "11680", "202611", 1);
    expect(a).toBe(b);
    expect(a).toContain("serviceKey=abc%2Bdef%2Fghi%3D%3D");
    expect(a).not.toContain("%252B");
    expect(a.startsWith("https://apis.data.go.kr/1613000/RTMSDataSvcAptRent/getRTMSDataSvcAptRent?")).toBe(true);
  });

  it("최근 계약월을 한국 시각 기준으로 만든다", () => {
    expect(recentMonths(now(), 6)).toEqual(["202612", "202611", "202610", "202609", "202608", "202607"]);
    expect(recentMonths(new Date("2026-12-31T16:00:00.000Z"), 2)).toEqual(["202701", "202612"]);
  });
});

describe("조회", () => {
  it("키가 없거나 비활성이면 notConfigured이고 호출하지 않는다", async () => {
    let calls = 0;
    const fetch: FetchLike = async () => (calls++, respond(ok("")));
    expect((await lookupAptRent("11680", 6, deps(fetch, { serviceKey: null }))).status).toBe("notConfigured");
    expect((await lookupAptRent("11680", 6, deps(fetch, { mode: "disabled" }))).status).toBe("notConfigured");
    expect(calls).toBe(0);
  });

  it("정상 조회: 전세·월세를 구분하고 금액을 원으로 바꾼다", async () => {
    const fetch: FetchLike = async () => respond(ok(item("가", "30,000", "0") + item("나", "5,000", "80")));
    const result = await lookupAptRent("11680", 6, deps(fetch));
    expect(result.status).toBe("success");
    expect(result.months).toHaveLength(6);
    const trades = result.months[0].trades;
    expect(trades[0]).toMatchObject({ aptName: "가", kind: "jeonse", depositWon: 300_000_000, monthlyRentWon: 0, areaM2: 84.97, contractDate: "2026-11-05" });
    expect(trades[1]).toMatchObject({ kind: "monthly", depositWon: 50_000_000, monthlyRentWon: 800_000 });
  });

  it("빈 응답은 empty, 오류는 거래 0건으로 바꾸지 않는다", async () => {
    expect((await lookupAptRent("11680", 6, deps(async () => respond(ok("", 0))))).status).toBe("empty");
    const failing = await lookupAptRent("11680", 6, deps(async () => respond("", 500)));
    expect(failing.status).toBe("unavailable");
    expect(failing.months.every((m) => m.status === "unavailable")).toBe(true);
  });

  it("일부 월만 실패하면 partial이고 실패한 월을 표시한다", async () => {
    const fetch: FetchLike = async (url) => (url.includes("DEAL_YMD=202610") ? respond("", 503) : respond(ok(item("가", "30,000", "0"), 1)));
    const result = await lookupAptRent("11680", 6, deps(fetch));
    expect(result.status).toBe("partial");
    expect(result.months.find((m) => m.month === "202610")?.status).toBe("unavailable");
    expect(result.message).toContain("전체 자료가 아니에요");
  });

  it("네트워크·5xx는 한 번만 재시도하고 인증 오류는 재시도하지 않는다", async () => {
    const calls: string[] = [];
    let first = true;
    const flaky: FetchLike = async (url) => {
      calls.push(url);
      if (first) {
        first = false;
        throw new Error("timeout");
      }
      return respond(ok(item("가", "30,000", "0"), 1));
    };
    const result = await lookupAptRent("11680", 1, deps(flaky));
    expect(result.status).toBe("success");
    expect(calls).toHaveLength(2);

    let authCalls = 0;
    const auth: FetchLike = async () => (authCalls++, respond(authError));
    const denied = await lookupAptRent("11680", 6, deps(auth));
    expect(denied.status).toBe("unavailable");
    expect(denied.message).toContain("인증");
    expect(authCalls).toBeLessThanOrEqual(2);
  });

  it("24시간 캐시를 쓰고 캐시 여부와 시각을 알려 준다", async () => {
    let calls = 0;
    const fetch: FetchLike = async () => (calls++, respond(ok(item("가", "30,000", "0"), 1)));
    const d = deps(fetch);
    await lookupAptRent("11680", 2, d);
    const again = await lookupAptRent("11680", 2, d);
    expect(calls).toBe(2);
    expect(again.months.every((m) => m.fromCache && m.fetchedAt === "2026-12-15T03:00:00.000Z")).toBe(true);
  });

  it("동시 호출은 2개 이하다", async () => {
    let active = 0;
    let peak = 0;
    const fetch: FetchLike = async () => {
      active++;
      peak = Math.max(peak, active);
      await new Promise((r) => setTimeout(r, 5));
      active--;
      return respond(ok("", 0));
    };
    await lookupAptRent("11680", 6, deps(fetch));
    expect(peak).toBeLessThanOrEqual(2);
  });
});
