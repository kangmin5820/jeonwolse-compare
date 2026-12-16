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
    <div className="flex flex-col gap-6">
      <section className="py-6 md:py-10">
        <p className="eyebrow">전월세 비용 비교 · 계약 체크리스트</p>
        <h1 className="mt-3 max-w-2xl text-3xl font-bold leading-tight md:text-4xl">전세와 월세, 내 조건으로 비교해 보세요</h1>
        <p className="mt-4 max-w-xl text-muted">
          입주할 때 필요한 돈, 매달 나가는 돈, 사는 동안 드는 총비용을 같은 기준으로 나란히 보고, 고른 집의 계약 확인사항까지 챙깁니다.
        </p>
        <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-2">
          <button type="button" className="btn btn-primary" onClick={() => void start()}>
            집 두 곳 비교하기
          </button>
          {latest && (
            <button type="button" className="btn" onClick={() => void open(latest.id)}>
              이어서 비교하기
            </button>
          )}
          <button type="button" className="btn-text" onClick={() => void sample()}>
            예시로 체험하기
          </button>
        </div>
        <p className="hint mt-4">회원가입 없이 바로 시작해요. 입력한 내용은 이 기기의 브라우저에만 저장됩니다.</p>
      </section>

      <section aria-labelledby="saved-title">
        <h2 id="saved-title" className="mb-2 text-lg font-bold">
          저장한 비교
        </h2>
        {!ready ? (
<Skeleton lines={2} />
        ) : storageError ? (
          <div className="border-l-4 border-warn bg-warn-soft p-4 text-sm" role="alert">
            <p className="font-bold">저장소를 쓸 수 없어요</p>
            <p>{storageError} 사생활 보호 모드를 끄거나 다른 브라우저에서 열어 보세요.</p>
          </div>
        ) : summaries.length === 0 ? (
          <div className="card">
            <p className="font-bold">아직 저장한 비교가 없어요</p>
            <p className="mt-1 text-sm text-muted">후보 두 곳의 보증금과 월세만 넣어도 바로 비교할 수 있어요. 입력하면 자동으로 저장됩니다.</p>
            <button type="button" className="btn mt-3" onClick={() => void start()}>
              첫 비교 시작하기
            </button>
          </div>
        ) : (
          <ul className="flex flex-col">
            {summaries.map((s) => (
              <li key={s.id} className="card flex flex-wrap items-center gap-2">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">
                    {s.labels.join(" · ")}
                    {s.isSample && <span className="badge ml-2 text-warn">예시</span>}
                  </p>
                  <p className="hint">마지막 수정 {formatKst(s.updatedAt)}</p>
                </div>
                <button type="button" className="btn btn-sm" onClick={() => void open(s.id)}>
                  열기
                </button>
                {deleteId === s.id ? (
                  <div className="flex w-full flex-wrap items-center gap-2 rounded-lg bg-danger-soft p-2 text-sm" role="alertdialog" aria-label="비교 삭제 확인">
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
                  <button type="button" className="btn btn-sm btn-danger" onClick={() => setDeleteId(s.id)}>
                    삭제
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
        {summaries.length > 0 && (
          <div className="mt-3">
            {confirmClear ? (
              <div className="border-l-4 border-danger bg-danger-soft p-4" role="alertdialog" aria-labelledby="clear-title">
                <p id="clear-title" className="text-sm font-medium">
                  이 브라우저에 저장된 비교, 체크리스트 기록, AI 대화를 모두 지웁니다. 되돌릴 수 없어요.
                </p>
                <div className="mt-2 flex gap-2">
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
              <button type="button" className="text-sm text-muted underline" onClick={() => setConfirmClear(true)}>
                저장된 데이터 전체 삭제
              </button>
            )}
          </div>
        )}
      </section>

      <section className="grid gap-3 md:grid-cols-3" aria-label="사용 순서">
        {[
          ["1. 비용 비교", "보증금·월세·관리비·대출·일회성 비용을 넣으면 입주 현금, 월 지출, 기간 총비용을 계산해요."],
          ["2. 계약 확인", "고른 집의 계약 전·당일·잔금 전·입주 후 확인사항을 상태와 메모로 관리해요."],
          ["3. 보관", "비교표와 체크리스트를 인쇄하거나 PDF로 저장해요."],
        ].map(([title, text]) => (
          <div key={title} className="card">
            <h3 className="font-bold">{title}</h3>
            <p className="mt-1 text-sm text-muted">{text}</p>
          </div>
        ))}
      </section>
      <p className="hint">
        이 서비스는 비용 계산과 확인 목록 관리를 돕습니다. 주택이나 계약의 안전 여부를 판정하지 않아요.{" "}
        <Link href="/guide" className="underline">
          사용 가이드 보기
        </Link>
      </p>
    </div>
  );
}
