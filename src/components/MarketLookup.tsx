"use client";

import { useMemo, useState } from "react";
import { getSource } from "@/content/checklists/sources";
import { formatKoreanAmount } from "@/domain/cost/money";
import type { LookupResult, RentTrade } from "@/lib/providers/aptRent";
import { importTradeAsCandidate } from "@/lib/storage/store";
import { formatKst } from "@/lib/time";

const AREA_TOLERANCE = 0.05;

function complexKey(t: RentTrade): string {
  // 같은 이름의 다른 단지를 합치지 않도록 단지 고유번호로 구분하고, 없으면 법정동·이름·지번으로 묶는다.
  return t.aptSeq ? `${t.legalDong}|${t.aptSeq}` : `${t.legalDong}|${t.aptName}|${t.jibun}`;
}

function monthLabel(month: string): string {
  return `${month.slice(0, 4)}.${month.slice(4)}`;
}

export function MarketLookup() {
  const [lawdCd, setLawdCd] = useState("");
  const [months, setMonths] = useState<6 | 12>(6);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<LookupResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dong, setDong] = useState("");
  const [complex, setComplex] = useState("");
  const [area, setArea] = useState("");
  const [imported, setImported] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const molit = getSource("molit-rt");

  const lookup = async (count: 6 | 12) => {
    if (!/^\d{5}$/.test(lawdCd) || loading) {
      setError("지역코드는 숫자 5자리예요.");
      return;
    }
    setError(null);
    setLoading(true);
    setMonths(count);
    try {
      const response = await fetch("/api/public-data/apt-rent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lawdCd, months: count }),
      });
      const data = (await response.json()) as LookupResult | { status: "invalidRequest" };
      if (data.status === "invalidRequest") setError("조회 요청이 올바르지 않아요.");
      else {
        setResult(data);
        setDong("");
        setComplex("");
      }
    } catch {
      setError("네트워크 문제로 조회하지 못했어요. 비교는 직접 입력으로 계속할 수 있어요.");
    } finally {
      setLoading(false);
    }
  };

  const all = useMemo(() => result?.months.flatMap((m) => m.trades) ?? [], [result]);
  const dongs = useMemo(() => [...new Set(all.map((t) => t.legalDong))].sort(), [all]);
  const complexes = useMemo(() => {
    const map = new Map<string, RentTrade>();
    for (const t of all) if (t.legalDong === dong) map.set(complexKey(t), t);
    return [...map.entries()].sort((a, b) => a[1].aptName.localeCompare(b[1].aptName, "ko"));
  }, [all, dong]);
  const areaNumber = Number(area);
  const areaValid = area !== "" && Number.isFinite(areaNumber) && areaNumber > 0;
  const trades = useMemo(
    () =>
      all
        .filter((t) => complex !== "" && complexKey(t) === complex)
        .filter((t) => !areaValid || (t.areaM2 !== null && Math.abs(t.areaM2 - areaNumber) <= areaNumber * AREA_TOLERANCE))
        .sort((a, b) => (a.contractDate < b.contractDate ? 1 : -1)),
    [all, complex, areaValid, areaNumber],
  );
  const failedMonths = result?.months.filter((m) => m.status === "unavailable") ?? [];
  const fetchedTimes = result?.months.map((m) => m.fetchedAt).filter((v): v is string => v !== null) ?? [];
  const oldest = fetchedTimes.sort()[0];

  return (
    <section className="card no-print" aria-labelledby="market-title">
      <details>
        <summary id="market-title" className="cursor-pointer font-bold">
          주변 아파트 전월세 실거래 조회 (선택)
        </summary>
        <div className="mt-3 flex flex-col gap-3 text-sm">
          <p className="hint">
            아파트만 자동 조회를 지원해요. 다른 주택 유형은{" "}
            {molit && (
              <a href={molit.url} target="_blank" rel="noopener noreferrer" className="underline">
                {molit.name}
              </a>
            )}
            에서 직접 확인해 주세요. 조회에는 지역코드만 서버로 전송되고, 조회 결과는 비교 입력값을 바꾸지 않습니다.
          </p>
          <div className="flex flex-wrap items-end gap-2">
            <div>
              <label htmlFor="market-lawd" className="field-label">
                지역코드 (시군구 5자리)
              </label>
              <input
                id="market-lawd"
                className="input max-w-[10rem]"
                inputMode="numeric"
                maxLength={5}
                value={lawdCd}
                aria-describedby="market-lawd-hint"
                aria-invalid={error ? true : undefined}
                onChange={(e) => setLawdCd(e.target.value.replace(/\D/g, ""))}
              />
            </div>
            <button type="button" className="btn" disabled={loading} onClick={() => void lookup(6)}>
              {loading ? "조회 중…" : "최근 6개월 조회"}
            </button>
          </div>
          <p id="market-lawd-hint" className="hint">
            법정동코드 10자리 중 앞 5자리예요.{" "}
            <a href="https://www.code.go.kr/" target="_blank" rel="noopener noreferrer" className="underline">
              행정표준코드관리시스템
            </a>
            에서 법정동코드를 찾을 수 있어요.
          </p>
          {error && (
            <p className="error-text" role="alert">
              {error}
            </p>
          )}

          {result && (
            <div className="flex flex-col gap-3" aria-live="polite">
              {result.message && (
                <p className={`rounded-lg p-2 ${result.status === "notConfigured" ? "bg-bg text-muted" : "bg-warn-soft text-warn"}`} role="status">
                  {result.message}
                </p>
              )}
              {result.status === "empty" && (
                <p role="status">최근 {months}개월 동안 이 지역에서 신고된 아파트 전월세 거래가 없어요.</p>
              )}
              {result.status !== "notConfigured" && (
                <p className="hint">
                  출처: {result.source} · 조회 범위: 지역코드 {result.lawdCd}, 계약월 {monthLabel(result.months[result.months.length - 1]?.month ?? "")}~
                  {monthLabel(result.months[0]?.month ?? "")} · 조회 시각 {formatKst(result.requestedAt)}
                  {result.months.some((m) => m.fromCache) && oldest ? ` · 일부는 ${formatKst(oldest)}에 받아 둔 자료(최대 24시간 보관)` : ""}
                  {failedMonths.length > 0 ? ` · 불러오지 못한 월: ${failedMonths.map((m) => monthLabel(m.month)).join(", ")}` : ""}
                  {result.months.some((m) => m.truncated) ? " · 건수가 많아 일부 월은 앞부분만 가져왔어요" : ""}
                </p>
              )}

              {all.length > 0 && (
                <>
                  <div className="grid gap-2 sm:grid-cols-3">
                    <div>
                      <label htmlFor="market-dong" className="field-label">
                        법정동
                      </label>
                      <select
                        id="market-dong"
                        className="input"
                        value={dong}
                        onChange={(e) => {
                          setDong(e.target.value);
                          setComplex("");
                        }}
                      >
                        <option value="">선택</option>
                        {dongs.map((d) => (
                          <option key={d} value={d}>
                            {d}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="market-complex" className="field-label">
                        단지
                      </label>
                      <select id="market-complex" className="input" value={complex} disabled={!dong} onChange={(e) => setComplex(e.target.value)}>
                        <option value="">선택</option>
                        {complexes.map(([key, t]) => (
                          <option key={key} value={key}>
                            {t.aptName} ({t.jibun || "지번 없음"})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="market-area" className="field-label">
                        전용면적 ㎡ (±5%)
                      </label>
                      <input
                        id="market-area"
                        className="input"
                        inputMode="decimal"
                        value={area}
                        placeholder="비우면 전체"
                        onChange={(e) => setArea(e.target.value.replace(/[^\d.]/g, ""))}
                      />
                    </div>
                  </div>

                  {complex && (
                    <>
                      {trades.length === 0 ? (
                        <p role="status">조건에 맞는 거래가 없어요. 면적을 비우거나 조회 기간을 늘려 보세요.</p>
                      ) : (
                        <div className="flex flex-col gap-3">
                          {(["jeonse", "monthly"] as const).map((kind) => {
                            const list = trades.filter((t) => t.kind === kind);
                            if (list.length === 0) return null;
                            return (
                              <div key={kind}>
                                <h3 className="font-bold">
                                  {kind === "jeonse" ? "전세" : "월세·반전세"} {list.length}건
                                </h3>
                                <ul className="mt-1 flex flex-col">
                                  {list.map((t, i) => (
                                    <li key={i} className="flex flex-wrap gap-x-3 border-t border-line py-1 tabular-nums">
                                      <span>{t.contractDate}</span>
                                      <span>{t.areaM2 === null ? "면적 미제공" : `${t.areaM2}㎡`}</span>
                                      <span>{t.floor ? `${t.floor}층` : "층 미제공"}</span>
                                      <span className="font-medium">
                                        보증금 {t.depositWon === null ? "미제공" : formatKoreanAmount(t.depositWon)}
                                        {kind === "monthly" && ` / 월세 ${t.monthlyRentWon === null ? "미제공" : formatKoreanAmount(t.monthlyRentWon)}`}
                                      </span>
                                      {t.contractType && <span className="text-muted">{t.contractType}</span>}
                                      <button
                                        type="button"
                                        className="btn btn-sm ml-auto"
                                        disabled={t.depositWon === null}
                                        onClick={async () => {
                                          const r = await importTradeAsCandidate(t, result?.lawdCd ?? "");
                                          setImported(
                                            r.ok
                                              ? {
                                                  kind: "ok",
                                                  text: `‘${r.label}’ 후보를 이 거래의 보증금·월세·면적으로 만들었어요. 관리비와 일회성 비용은 실거래 자료에 없으니 위 입력란에서 직접 채워 주세요.`,
                                                }
                                              : { kind: "error", text: r.message },
                                          );
                                        }}
                                      >
                                        이 조건으로 후보 만들기
                                      </button>
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            );
                          })}
                        </div>
                      )}
                      {imported && (
                        <p className={`rounded-lg p-2 ${imported.kind === "ok" ? "bg-accent-soft" : "bg-danger-soft"}`} role="status">
                          {imported.text}
                        </p>
                      )}
                      <ul className="hint list-disc pl-5">
                        <li>‘이 조건으로 후보 만들기’는 과거에 신고된 거래 조건을 가져오는 것이에요. 지금 나와 있는 매물의 가격은 중개사에게 받은 값으로 고쳐 주세요.</li>
                        <li>신고된 원거래 목록이에요. 보증금 조건이 다른 월세를 평균 내어 적정 금액으로 보여 주지 않아요.</li>
                        <li>공개 자료에는 동·호 정보가 없어 특정 세대의 거래인지 알 수 없어요.</li>
                        <li>취소·정정된 거래를 가려낼 식별값을 확인하지 못해 중복이나 정정 전 거래가 섞여 있을 수 있어요.</li>
                        <li>이 조회만으로 체크리스트 항목이 완료되지 않아요. 직접 확인한 뒤 체크해 주세요.</li>
                      </ul>
                    </>
                  )}
                  {months === 6 && (
                    <div>
                      <button type="button" className="btn btn-sm" disabled={loading} onClick={() => void lookup(12)}>
                        거래가 적으면 최근 12개월로 늘려 조회
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      </details>
    </section>
  );
}
