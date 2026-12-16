"use client";

import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { startNewComparison, startSampleComparison, useAppState } from "@/lib/storage/store";
import { ChatPanel } from "./ChatLauncher";
import { useAiConfigured } from "./useAiStore";

/**
 * 모든 화면에서 열 수 있는 Gemini 챗봇 버튼.
 * 챗봇은 입력한 후보의 비용을 바탕으로 답하므로, 아직 보증금을 입력한 후보가 없으면
 * 대화창 대신 후보 입력으로 이어지는 안내를 보여 준다.
 * 체크리스트 화면에서는 보고 있는 후보를 대화에 연결한다.
 */
export function ChatDock() {
  const pathname = usePathname();
  const router = useRouter();
  const { comparison } = useAppState();
  const configured = useAiConfigured();
  const [open, setOpen] = useState(false);
  const match = pathname.match(/^\/checklist\/([^/]+)/);
  const selectedCandidateId = match ? decodeURIComponent(match[1]) : null;
  const hasData = comparison?.candidates.some((c) => c.depositWon !== null) ?? false;

  const goToInput = async () => {
    setOpen(false);
    if (!comparison) await startNewComparison();
    router.push("/compare");
    // 비교 화면이 열리면 첫 후보의 보증금 입력란으로 바로 이동한다.
    let tries = 0;
    const timer = setInterval(() => {
      const input = document.querySelector<HTMLInputElement>('input[id$="-depositWon"]');
      if (input && input.offsetParent !== null) {
        clearInterval(timer);
        input.scrollIntoView({ block: "center" });
        input.focus();
      } else if (++tries > 40) {
        clearInterval(timer);
      }
    }, 100);
  };

  const trySample = async () => {
    setOpen(false);
    await startSampleComparison();
    router.push("/compare");
  };

  return (
    <>
      <button
        type="button"
        className="btn no-print fixed bottom-20 right-5 z-30 bg-surface-2 font-bold md:bottom-6 md:right-6"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        <span aria-hidden="true" className="inline-block size-2 rounded-full bg-accent" />
        AI 챗봇
      </button>
      {open &&
        (comparison && hasData ? (
          <ChatPanel
            comparison={comparison}
            selectedCandidateId={selectedCandidateId}
            configured={configured}
            onClose={() => setOpen(false)}
          />
        ) : (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="chat-guide-title"
            className="fixed inset-0 z-50 flex flex-col bg-surface md:inset-y-0 md:left-auto md:right-0 md:w-[26rem] md:border-l md:border-line"
          >
            <header className="flex items-center gap-2 border-b border-line px-5 py-3">
              <h2 id="chat-guide-title" className="flex-1 font-bold">
                AI 챗봇
              </h2>
              <button type="button" className="btn btn-sm" onClick={() => setOpen(false)}>
                닫기
              </button>
            </header>
            <div className="flex flex-col gap-6 px-5 py-8">
              <div>
                <p className="eyebrow">시작하기 전에</p>
                <p className="mt-3 text-2xl font-bold leading-snug tracking-tight">
                  후보 집을 먼저 입력하면
                  <br />
                  챗봇이 내 조건으로 답해요
                </p>
                <p className="mt-3 text-sm text-muted">
                  챗봇은 입력한 보증금·월세·관리비로 계산한 결과와 체크리스트를 바탕으로 답합니다. 금액은 계산 엔진이 만들고 AI는 설명만 해요.
                </p>
              </div>
              <ol className="flex flex-col gap-4 text-sm">
                {[
                  ["후보 입력", "집 한 곳의 보증금만 넣어도 시작할 수 있어요."],
                  ["결과 확인", "입주 초기 자금, 월 지출, 기간 총비용이 바로 계산돼요."],
                  ["챗봇에 질문", "“왜 A집이 더 저렴해?”, “잔금 전에 뭘 확인해?”처럼 물어보세요."],
                ].map(([title, text], i) => (
                  <li key={title} className="flex gap-3">
                    <span className="badge h-6 shrink-0 text-muted">{i + 1}</span>
                    <span>
                      <span className="font-bold">{title}</span>
                      <span className="block text-muted">{text}</span>
                    </span>
                  </li>
                ))}
              </ol>
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                <button type="button" className="btn btn-primary" onClick={() => void goToInput()}>
                  후보 입력하러 가기
                </button>
                <button type="button" className="btn-text" onClick={() => void trySample()}>
                  예시로 먼저 써 보기
                </button>
              </div>
            </div>
          </div>
        ))}
    </>
  );
}
