"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, useEffect, type ReactNode } from "react";
import {
  dismissUndo,
  flushSave,
  initStore,
  reloadLatest,
  retrySave,
  undoRemoveCandidate,
  useAppState,
} from "@/lib/storage/store";
import { formatKst } from "@/lib/time";
import { ChatDock } from "./ai/ChatDock";

const nav = [
  { href: "/", label: "홈" },
  { href: "/compare", label: "비교" },
  { href: "/report", label: "리포트" },
];

function SaveStatus() {
  const { save, storageError, comparison } = useAppState();
  if (storageError) return <span className="text-warn">저장 불가</span>;
  if (!comparison) return null;
  switch (save.status) {
    case "pending":
    case "saving":
      return <span className="text-muted">저장 중…</span>;
    case "saved":
      return <span className="text-muted">저장됨{save.savedAt ? ` ${formatKst(save.savedAt, "time")}` : ""}</span>;
    case "blocked":
      return <span className="text-danger font-medium">저장 보류</span>;
    case "error":
      return <span className="text-danger font-medium">저장 실패</span>;
    case "conflict":
      return <span className="text-danger font-medium">다른 탭과 충돌</span>;
    default:
      return <span className="text-muted">아직 저장 전</span>;
  }
}

function NavLinks({ pathname, bottom = false }: { pathname: string | null; bottom?: boolean }) {
  return (
    <nav aria-label="주요 메뉴" className={bottom ? "no-print fixed inset-x-0 bottom-0 z-30 grid grid-cols-3 border-t border-line bg-bg/90 backdrop-blur md:hidden" : "hidden gap-1 md:flex"}>
      {nav.map((item) => {
        const active = pathname !== null && (item.href === "/" ? pathname === "/" : pathname.startsWith(item.href));
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={`flex min-h-[48px] items-center justify-center px-3 text-sm ${active ? "font-bold text-ink" : "text-muted hover:text-ink"} ${bottom ? "min-h-[56px]" : ""}`}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}

/** 현재 경로는 요청 시점에만 알 수 있어 Suspense 안에서 읽는다. */
function ActiveNav({ bottom = false }: { bottom?: boolean }) {
  return <NavLinks pathname={usePathname()} bottom={bottom} />;
}

export function AppShell({ children }: { children: ReactNode }) {
  const { save, storageError, comparison, undo } = useAppState();

  useEffect(() => {
    void initStore();
    const onHide = () => void flushSave();
    window.addEventListener("pagehide", onHide);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      window.removeEventListener("pagehide", onHide);
      document.removeEventListener("visibilitychange", onHide);
    };
  }, []);

  useEffect(() => {
    if (!undo) return;
    const timer = setTimeout(dismissUndo, 10_000);
    return () => clearTimeout(timer);
  }, [undo]);

  return (
    <>
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-surface focus:p-2">
        본문으로 건너뛰기
      </a>
      <header className="no-print sticky top-0 z-20 border-b border-line bg-bg/80 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3">
          <Link href="/" className="flex min-h-[48px] items-center gap-2 text-base font-bold tracking-tight">
            <span aria-hidden="true" className="inline-block size-2 rounded-full bg-accent" />
            전월세 비교
          </Link>
          <Suspense fallback={<NavLinks pathname={null} />}>
            <ActiveNav />
          </Suspense>
          <p className="ml-auto text-xs" role="status" aria-live="polite">
            <SaveStatus />
          </p>
        </div>
      </header>

      {comparison?.isSample && (
        <p className="border-b border-line bg-warn-soft px-5 py-2 text-center text-sm text-warn" role="note">
          예시 데이터입니다. 실제 매물이나 조회 결과가 아니에요.
        </p>
      )}

      {(storageError || save.status === "blocked" || save.status === "error" || save.status === "conflict") && (
        <div className="no-print border-b border-line bg-danger-soft px-4 py-2 text-sm" role="alert">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-2">
            <span>{storageError ?? save.message}</span>
            {save.status === "error" && (
              <button type="button" className="btn btn-sm" onClick={retrySave}>
                다시 저장
              </button>
            )}
            {save.status === "conflict" && (
              <button type="button" className="btn btn-sm" onClick={() => void reloadLatest()}>
                최신 내용 불러오기
              </button>
            )}
          </div>
        </div>
      )}

      <main id="main" className="mx-auto w-full max-w-6xl flex-1 px-5 py-8 md:px-8 md:py-12">
        {children}
      </main>

      <Suspense fallback={<NavLinks pathname={null} bottom />}>
        <ActiveNav bottom />
      </Suspense>
      <Suspense fallback={null}>
        <ChatDock />
      </Suspense>

      <footer className="no-print mt-16 border-t border-line">
        <div className="mx-auto grid max-w-6xl gap-10 px-5 pb-28 pt-12 text-sm md:grid-cols-[1.4fr_1fr_1fr_1fr] md:px-8 md:pb-12">
          <div>
            <p className="font-bold">전월세 비교</p>
            <p className="mt-2 max-w-xs text-muted">입력한 내용은 이 기기의 브라우저에만 저장됩니다. 주택이나 계약의 안전 여부를 판정하지 않습니다.</p>
          </div>
          <nav aria-label="서비스" className="flex flex-col gap-2">
            <p className="font-bold">서비스</p>
            <Link href="/compare" className="text-muted hover:text-ink">후보 비교</Link>
            <Link href="/report" className="text-muted hover:text-ink">리포트</Link>
            <Link href="/guide" className="text-muted hover:text-ink">사용 가이드</Link>
          </nav>
          <nav aria-label="데이터 출처" className="flex flex-col gap-2">
            <p className="font-bold">데이터 출처</p>
            <a href="https://rt.molit.go.kr/" target="_blank" rel="noopener noreferrer" className="text-muted hover:text-ink">국토교통부 실거래가</a>
            <a href="https://www.iros.go.kr/" target="_blank" rel="noopener noreferrer" className="text-muted hover:text-ink">인터넷등기소</a>
            <a href="https://www.eais.go.kr/" target="_blank" rel="noopener noreferrer" className="text-muted hover:text-ink">세움터</a>
          </nav>
          <nav aria-label="안내" className="flex flex-col gap-2">
            <p className="font-bold">안내</p>
            <Link href="/guide#ai" className="text-muted hover:text-ink">AI 기능과 전송 범위</Link>
            <Link href="/guide" className="text-muted hover:text-ink">개인정보 안내</Link>
          </nav>
        </div>
      </footer>

      {undo && (
        <div
          role="status"
          aria-live="polite"
          className="no-print fixed inset-x-5 bottom-20 z-40 mx-auto flex max-w-md items-center gap-3 rounded-lg border border-line bg-surface-2 px-4 py-3 text-sm md:bottom-6"
        >
          <span className="min-w-0 flex-1">‘{undo.candidate.label}’을 삭제했어요.</span>
          <button type="button" className="btn btn-sm" onClick={undoRemoveCandidate}>
            실행 취소
          </button>
          <button type="button" className="px-2 py-1 underline" onClick={dismissUndo} aria-label="알림 닫기">
            닫기
          </button>
        </div>
      )}
    </>
  );
}
