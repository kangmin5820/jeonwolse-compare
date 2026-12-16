"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { useAppState } from "@/lib/storage/store";
import { ChatPanel } from "./ChatLauncher";
import { useAiConfigured } from "./useAiStore";

/**
 * 모든 화면에서 열 수 있는 Gemini 챗봇 버튼.
 * 체크리스트 화면에서는 보고 있는 후보를 대화에 연결한다.
 */
export function ChatDock() {
  const pathname = usePathname();
  const { ready, comparison } = useAppState();
  const configured = useAiConfigured();
  const [open, setOpen] = useState(false);
  const match = pathname.match(/^\/checklist\/([^/]+)/);
  const selectedCandidateId = match ? decodeURIComponent(match[1]) : null;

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
        (ready && comparison ? (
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
            aria-labelledby="chat-empty-title"
            className="fixed inset-0 z-50 flex flex-col bg-surface md:inset-y-0 md:left-auto md:right-0 md:w-[26rem] md:border-l md:border-line"
          >
            <header className="flex items-center gap-2 border-b border-line px-5 py-3">
              <h2 id="chat-empty-title" className="flex-1 font-bold">
                AI 챗봇
              </h2>
              <button type="button" className="btn btn-sm" onClick={() => setOpen(false)}>
                닫기
              </button>
            </header>
            <div className="flex flex-col gap-3 px-5 py-6">
              <p className="font-bold">아직 연결할 비교가 없어요</p>
              <p className="text-sm text-muted">
                챗봇은 입력한 후보의 비용과 체크리스트를 바탕으로 답해요. 먼저 후보 한 곳의 보증금을 입력해 주세요.
              </p>
              <Link href="/compare" className="btn btn-primary self-start" onClick={() => setOpen(false)}>
                후보 입력하러 가기
              </Link>
            </div>
          </div>
        ))}
    </>
  );
}
