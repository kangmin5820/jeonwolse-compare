"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  clearEverything,
  openComparison,
  removeComparison,
  startNewComparison,
  startSampleComparison,
  useAppState,
} from "@/lib/storage/store";
import { formatKst } from "@/lib/time";
import { dropAiCache } from "./ai/useAiStore";
import { Skeleton } from "./Skeleton";

/** 홈의 미리보기 숫자는 명세의 검산 사례(예시)다. 실제 매물이 아니라는 표시를 함께 둔다. */
const preview = [
  { label: "입주 초기 자기자금", a: "1억 100만 원", b: "3,100만 원", low: "b", aw: 100, bw: 31 },
  { label: "월 반복 현금지출", a: "53만 원", b: "95만 원", low: "a", aw: 56, bw: 100 },
  { label: "24개월 실제 지출", a: "1,380만 원", b: "2,380만 원", low: "a", aw: 58, bw: 100 },
] as const;

const features = [
  {
    eyebrow: "비용 비교",
    title: "처음에 묶이는 돈과\n매달 나가는 돈을 따로 봅니다",
    body: "보증금에서 대출을 뺀 내 돈, 월세·관리비·이자, 일회성 비용을 나눠 계산해요. 돌려받는 보증금은 비용에 넣지 않습니다.",
  },
  {
    eyebrow: "계약 체크리스트",
    title: "계약 전부터 입주 후까지\n확인할 일을 놓치지 않게",
    body: "등기, 건축물대장, 특약, 전입·확정일자까지 단계별로 상태와 메모를 남겨요. 금액이 바뀌면 다시 확인하도록 알려 줍니다.",
  },
  {
    eyebrow: "실거래와 AI",
    title: "주변 실거래를 불러오고\n궁금한 점은 챗봇에게",
    body: "국토교통부 아파트 전월세 실거래를 조회해 후보로 가져올 수 있어요. 금액은 계산 엔진이 만들고 AI는 설명만 합니다.",
  },
];

export function HomeView() {
  const router = useRouter();
  const { ready, summaries, storageError } = useAppState();
  const [confirmClear, setConfirmClear] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const latest = summaries[0];

  const start = async () => {
    await startNewComparison();
    router.push("/compare");
  };

  const sample = async () => {
    // 예시는 별도 비교로 열리고 기존 비교는 목록에 그대로 남는다.
    await startSampleComparison();
    router.push("/compare");
  };

  const open = async (id: string) => {
    if (await openComparison(id)) router.push("/compare");
  };

  return (
    <div className="flex flex-col gap-24 md:gap-32">
      <section className="grid items-center gap-12 pt-8 md:grid-cols-[1.1fr_1fr] md:pt-16">
        <div>
          <p className="eyebrow">전월세 비용 비교 · 계약 체크리스트</p>
          <h1 className="display mt-5">
            전세와 월세,
            <br />내 조건으로 비교해 보세요
          </h1>
          <p className="mt-6 max-w-md text-lg text-muted">
            입주할 때 필요한 돈, 매달 나가는 돈, 사는 동안 드는 총비용을 같은 기준으로 나란히 봅니다.
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-2">
            <button type="button" className="btn btn-primary px-6" onClick={() => void start()}>
              집 두 곳 비교하기
            </button>
            {latest ? (
              <button type="button" className="btn-text" onClick={() => void open(latest.id)}>
                이어서 비교하기
              </button>
            ) : (
              <button type="button" className="btn-text" onClick={() => void sample()}>
                예시로 체험하기
              </button>
            )}
          </div>
          <p className="hint mt-5">회원가입 없이 바로 시작해요. 입력한 내용은 이 기기의 브라우저에만 저장됩니다.</p>
        </div>

        <figure className="card" aria-label="비교 결과 미리보기(예시)">
          <figcaption className="flex items-center justify-between">
            <span className="eyebrow">미리보기</span>
            <span className="badge text-muted">예시 숫자</span>
          </figcaption>
          <ul className="mt-6 flex flex-col gap-7">
            {preview.map((row) => (
              <li key={row.label}>
                <p className="text-sm text-muted">{row.label}</p>
                <div className="mt-2 grid grid-cols-2 gap-6">
                  {(["a", "b"] as const).map((key) => {
                    const lowest = row.low === key;
                    return (
                      <div key={key}>
                        <p className="text-xs text-muted">
                          {key === "a" ? "전세 A집" : "월세 B집"}
                          {lowest && <span className="ml-1.5 font-bold text-ink">최저</span>}
                        </p>
                        <p className={`figure mt-0.5 ${lowest ? "figure-key" : ""}`}>{row[key]}</p>
                        <div className="track mt-2" aria-hidden="true">
                          <div className={lowest ? "bg-accent" : "bg-bar"} style={{ width: `${key === "a" ? row.aw : row.bw}%` }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </li>
            ))}
          </ul>
        </figure>
      </section>

      <section aria-label="주요 기능" className="flex flex-col gap-20 md:gap-28">
        {features.map((f, i) => (
          <div key={f.eyebrow} className="grid gap-6 md:grid-cols-2 md:gap-16">
            <div>
              <p className="eyebrow">
                {String(i + 1).padStart(2, "0")} · {f.eyebrow}
              </p>
              <h2 className="headline mt-4 whitespace-pre-line">{f.title}</h2>
            </div>
            <p className="max-w-md self-end text-muted md:text-lg">{f.body}</p>
          </div>
        ))}
      </section>

      <section aria-labelledby="saved-title" className="rule">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 id="saved-title" className="headline">
            저장한 비교
          </h2>
          {summaries.length > 0 && (
            <button type="button" className="btn-text" onClick={() => void sample()}>
              예시로 체험하기
            </button>
          )}
        </div>

        <div className="mt-8">
          {!ready ? (
            <Skeleton lines={2} />
          ) : storageError ? (
            <div className="rounded-lg border-l-4 border-warn bg-warn-soft p-4 text-sm" role="alert">
              <p className="font-bold">저장소를 쓸 수 없어요</p>
              <p>{storageError} 사생활 보호 모드를 끄거나 다른 브라우저에서 열어 보세요.</p>
            </div>
          ) : summaries.length === 0 ? (
            <div className="card">
              <p className="text-lg font-bold">아직 저장한 비교가 없어요</p>
              <p className="mt-1 text-muted">후보 두 곳의 보증금과 월세만 넣어도 바로 비교할 수 있어요. 입력하면 자동으로 저장됩니다.</p>
              <button type="button" className="btn mt-5" onClick={() => void start()}>
                첫 비교 시작하기
              </button>
            </div>
          ) : (
            <ul className="flex flex-col gap-3">
              {summaries.map((s) => (
                <li key={s.id} className="card flex flex-wrap items-center gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-lg font-bold">
                      {s.labels.join(" · ")}
                      {s.isSample && <span className="badge ml-2 text-warn">예시</span>}
                    </p>
                    <p className="hint">마지막 수정 {formatKst(s.updatedAt)}</p>
                  </div>
                  {deleteId === s.id ? (
                    <div
                      className="flex w-full flex-wrap items-center gap-2 rounded-lg bg-danger-soft p-3 text-sm"
                      role="alertdialog"
                      aria-label="비교 삭제 확인"
                    >
                      <span className="min-w-0 flex-1">이 비교를 삭제할까요? 체크리스트 기록과 AI 대화도 함께 지워지고 되돌릴 수 없어요.</span>
                      <button
                        type="button"
                        className="btn btn-sm btn-danger"
                        onClick={() => {
                          setDeleteId(null);
                          void removeComparison(s.id).then(() => dropAiCache(s.id));
                        }}
                      >
                        삭제
                      </button>
                      <button type="button" className="btn btn-sm" onClick={() => setDeleteId(null)}>
                        취소
                      </button>
                    </div>
                  ) : (
                    <>
                      <button type="button" className="btn btn-sm" onClick={() => void open(s.id)}>
                        열기
                      </button>
                      <button type="button" className="btn-text btn-danger" onClick={() => setDeleteId(s.id)}>
                        삭제
                      </button>
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}

          {summaries.length > 0 && (
            <div className="mt-4">
              {confirmClear ? (
                <div className="rounded-lg border-l-4 border-danger bg-danger-soft p-4" role="alertdialog" aria-labelledby="clear-title">
                  <p id="clear-title" className="text-sm font-bold">
                    이 브라우저에 저장된 비교, 체크리스트 기록, AI 대화를 모두 지웁니다. 되돌릴 수 없어요.
                  </p>
                  <div className="mt-3 flex gap-2">
                    <button
                      type="button"
                      className="btn btn-sm btn-danger"
                      onClick={() => {
                        void clearEverything().then(() => dropAiCache());
                        setConfirmClear(false);
                      }}
                    >
                      모두 삭제
                    </button>
                    <button type="button" className="btn btn-sm" onClick={() => setConfirmClear(false)}>
                      취소
                    </button>
                  </div>
                </div>
              ) : (
                <button type="button" className="btn-text text-muted" onClick={() => setConfirmClear(true)}>
                  저장된 데이터 전체 삭제
                </button>
              )}
            </div>
          )}
        </div>
      </section>

      <p className="hint -mt-12">
        이 서비스는 비용 계산과 확인 목록 관리를 돕습니다. 주택이나 계약의 안전 여부를 판정하지 않아요.{" "}
        <Link href="/guide" className="underline underline-offset-4">
          사용 가이드 보기
        </Link>
      </p>
    </div>
  );
}
