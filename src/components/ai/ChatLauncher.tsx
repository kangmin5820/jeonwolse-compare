"use client";

import { useEffect, useRef, useState } from "react";
import {
  contextFingerprint,
  MAX_HISTORY_MESSAGES,
  MAX_QUESTION_CHARS,
  toAiInput,
  type ChatHistoryMessage,
} from "@/domain/ai/input";
import { scanPii } from "@/domain/ai/pii";
import type { Comparison } from "@/domain/cost/schema";
import { track } from "@/lib/analytics";
import { getAppState } from "@/lib/storage/store";
import { formatKst } from "@/lib/time";
import { postAi, startTimer } from "./aiClient";
import { ConsentGate } from "./ConsentGate";
import { ExplanationBlocks } from "./ExplanationBlocks";
import { useAiConfigured, useAiConsent, useAiData, type ChatMessage } from "./useAiStore";

type Props = { comparison: Comparison; selectedCandidateId: string | null };

const starters = ["두 집 비용 차이를 설명해줘", "관리비에서 뭘 확인해야 해?", "잔금 전에 할 일을 알려줘"];

function toHistory(messages: ChatMessage[]) {
  return messages
    .flatMap((m): ChatHistoryMessage[] => {
      if (m.role === "user") return [{ role: "user" as const, text: m.text }];
      if (m.role === "assistant") {
        // 모델에는 금액이 토큰으로 남아 있는 원문을 돌려준다.
        return [{ role: "assistant" as const, text: m.result.blocks.map((b) => b.textTemplate).join("\n").slice(0, 4000) }];
      }
      return [];
    })
    .slice(-MAX_HISTORY_MESSAGES);
}

export function ChatLauncher({ comparison, selectedCandidateId }: Props) {
  const [open, setOpen] = useState(false);
  const configured = useAiConfigured();
  return (
    <div className="no-print">
      <button type="button" className="btn" onClick={() => setOpen(true)} aria-haspopup="dialog">
        챗봇에 물어보기
      </button>
      {configured === false && <span className="hint ml-2">AI 설정 전에는 대화를 보낼 수 없어요.</span>}
      {open && (
        <ChatPanel
          comparison={comparison}
          selectedCandidateId={selectedCandidateId}
          configured={configured}
          onClose={() => setOpen(false)}
        />
      )}
    </div>
  );
}

export function ChatPanel({
  comparison,
  selectedCandidateId,
  configured,
  onClose,
}: Props & { configured: boolean | null; onClose: () => void }) {
  const { messages, addMessage, removeMessage, clearChat } = useAiData(comparison.id);
  const [consented, setConsented] = useAiConsent();
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [pii, setPii] = useState<{ original: string; masked: string; found: string[] } | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const inFlight = useRef(false);
  /** 대화를 지우면 올라가서, 그 전에 보낸 요청의 늦은 응답을 버린다. */
  const generation = useRef(0);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const currentFingerprint = contextFingerprint(toAiInput(comparison));
  const selected = comparison.candidates.find((c) => c.id === selectedCandidateId) ?? null;

  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  // 패널을 열 때 한 번만 포커스를 옮기고, 닫을 때만 진행 중인 요청을 중단한다.
  useEffect(() => {
    inputRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onCloseRef.current();
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      abortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [messages.length, sending]);

  const send = async (question: string, skipPiiCheck = false, baseMessages: ChatMessage[] = messages) => {
    const trimmed = question.trim();
    if (!trimmed || inFlight.current || configured !== true || !consented) return;
    if (!skipPiiCheck) {
      const scan = scanPii(trimmed);
      if (scan.found.length > 0) {
        setPii({ original: trimmed, masked: scan.masked, found: scan.found });
        return;
      }
    }
    setPii(null);
    setText("");
    inFlight.current = true;
    setSending(true);
    const myGeneration = generation.current;
    const sentComparisonId = comparison.id;
    const history = toHistory(baseMessages);
    addMessage({ id: crypto.randomUUID(), role: "user", text: trimmed, createdAt: new Date().toISOString() });
    const controller = new AbortController();
    abortRef.current = controller;
    const elapsed = startTimer();
    track({ name: "ai_chat_sent" });
    // 전송 시점의 최신 비교를 컨텍스트로 쓴다.
    const latest = getAppState().comparison ?? comparison;
    const result = await postAi(
      "/api/ai/chat",
      {
        requestId: crypto.randomUUID(),
        adultConfirmed: true,
        comparison: toAiInput(latest),
        selectedCandidateId: latest.candidates.some((c) => c.id === selectedCandidateId) ? selectedCandidateId : null,
        history,
        question: trimmed,
      } as { requestId: string },
      controller.signal,
    );
    inFlight.current = false;
    abortRef.current = null;
    setSending(false);
    // 대화를 지웠거나 다른 비교로 바뀐 뒤 도착한 답변은 버린다.
    if (generation.current !== myGeneration || getAppState().comparison?.id !== sentComparisonId) return;
    const createdAt = new Date().toISOString();
    if (result.status === "success") {
      addMessage({ id: crypto.randomUUID(), role: "assistant", result, createdAt });
    } else {
      addMessage({
        id: crypto.randomUUID(),
        role: "error",
        message:
          result.status === "invalidResponse"
            ? "AI 답변이 검증을 통과하지 못해 표시하지 않았어요. 질문을 조금 바꿔 다시 물어보거나, 비교 결과와 체크리스트에서 직접 확인해 주세요."
            : result.message,
        retryable: result.retryable,
        question: trimmed,
        createdAt,
      });
      track({ name: "ai_response_failed", mode: "chat", status: result.status, latencyMs: elapsed() });
    }
  };

  const retry = (message: Extract<ChatMessage, { role: "error" }>) => {
    // 실패한 질문과 오류 표시를 지우고 같은 질문을 다시 보낸다.
    const index = messages.findIndex((m) => m.id === message.id);
    const previous = messages[index - 1];
    const dropUser = previous?.role === "user" && previous.text === message.question;
    removeMessage(message.id);
    if (dropUser) removeMessage(previous.id);
    const base = messages.filter((m) => m.id !== message.id && !(dropUser && m.id === previous.id));
    void send(message.question, true, base);
  };

  const clear = () => {
    generation.current += 1;
    abortRef.current?.abort();
    inFlight.current = false;
    setSending(false);
    setPii(null);
    clearChat();
  };

  const disabledReason =
    configured === false ? "AI 기능이 아직 설정되지 않았어요(설정 전)." : configured === null ? "AI 상태를 확인하고 있어요…" : null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="chat-title"
      className="fixed inset-0 z-50 flex flex-col bg-surface md:inset-y-0 md:left-auto md:right-0 md:w-[26rem] md:border-l md:border-line"
    >
      <header className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
        <div className="min-w-0 flex-1">
          <h2 id="chat-title" className="font-bold">
            비교 챗봇
          </h2>
          <p className="hint truncate">
            연결된 비교: {comparison.candidates.map((c) => c.label).join(" · ")}
            {selected ? ` (지금 보는 집: ${selected.label})` : ""}
          </p>
        </div>
        <button type="button" className="btn btn-sm" onClick={clear} disabled={messages.length === 0 && !sending}>
          대화 삭제
        </button>
        <button type="button" className="btn btn-sm" onClick={onClose}>
          <span className="md:hidden">계산 화면으로</span>
          <span className="hidden md:inline">닫기</span>
        </button>
      </header>

      <div ref={listRef} className="flex-1 overflow-y-auto px-4 py-3" aria-live="polite">
        {messages.length === 0 && !sending && (
          <div className="text-sm text-muted">
            <p>지금 비교와 체크리스트를 바탕으로 답해요. 금액은 계산 결과를 그대로 쓰고, 조건을 바꾸려면 비교 화면에서 직접 고쳐 주세요.</p>
            <p className="mt-1">시세 전망, 보증 가입·대출 승인 여부, 계약 안전 여부는 답하지 않아요.</p>
          </div>
        )}
        <ul className="flex flex-col gap-3">
          {messages.map((m) => (
            <li key={m.id} className={m.role === "user" ? "self-end max-w-[85%]" : "max-w-full"}>
              {m.role === "user" ? (
                <p className="whitespace-pre-wrap break-words rounded-lg bg-surface-2 px-3 py-2 text-sm">{m.text}</p>
              ) : m.role === "assistant" ? (
                <div className="rounded-2xl border border-line bg-bg px-3 py-2">
                  {m.result.contextFingerprint !== currentFingerprint && (
                    <p className="mb-1">
                      <span className="badge text-warn">이전 입력 기준</span>
                    </p>
                  )}
                  <ExplanationBlocks result={m.result} linkCandidateId={selectedCandidateId} showKind={false} />
                  <p className="hint mt-1">{formatKst(m.createdAt)}</p>
                  {m.id === messages[messages.length - 1]?.id && m.result.followUpQuestions.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1">
                      {m.result.followUpQuestions.map((q) => (
                        <button key={q} type="button" className="btn btn-sm text-left" disabled={sending} onClick={() => void send(q)}>
                          {q}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <div className="rounded-2xl bg-warn-soft px-3 py-2 text-sm" role="alert">
                  <p>{m.message}</p>
                  {m.retryable && (
                    <button type="button" className="btn btn-sm mt-2" disabled={sending} onClick={() => retry(m)}>
                      다시 시도
                    </button>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
        {sending && (
          <div className="mt-3 flex items-center gap-2 text-sm text-muted" role="status">
            <span>전송됨 · 답변을 검증한 뒤 한 번에 보여 드려요…</span>
            <button type="button" className="btn btn-sm" onClick={() => abortRef.current?.abort()}>
              중단
            </button>
          </div>
        )}
      </div>

      <div className="border-t border-line px-4 py-3">
        {disabledReason ? (
          <p className="text-sm text-muted" role="status">
            {disabledReason} 비용 비교와 체크리스트는 그대로 쓸 수 있어요.
          </p>
        ) : !consented ? (
          <ConsentGate onAccept={() => setConsented(true)} />
        ) : (
          <>
            {messages.length === 0 && (
              <div className="mb-2 flex flex-wrap gap-1">
                {starters.map((q) => (
                  <button key={q} type="button" className="btn btn-sm text-left" disabled={sending} onClick={() => void send(q)}>
                    {q}
                  </button>
                ))}
              </div>
            )}
            {pii && (
              <div className="mb-2 rounded-lg bg-warn-soft p-2 text-sm" role="alert">
                <p className="font-bold">개인정보로 보이는 내용이 있어요 ({pii.found.join(", ")})</p>
                <p className="mt-1">가려서 보내면 이렇게 전송돼요:</p>
                <p className="mt-1 whitespace-pre-wrap break-words rounded bg-surface p-2">{pii.masked}</p>
                <p className="hint mt-1">자동으로 찾는 방식이라 놓치는 정보가 있을 수 있어요. 보내기 전에 직접 한 번 더 확인해 주세요.</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <button type="button" className="btn btn-sm is-on" onClick={() => void send(pii.masked, true)}>
                    가려서 보내기
                  </button>
                  <button type="button" className="btn btn-sm" onClick={() => void send(pii.original, true)}>
                    그대로 보내기
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => {
                      setText(pii.original);
                      setPii(null);
                    }}
                  >
                    고쳐 쓰기
                  </button>
                </div>
              </div>
            )}
            <label htmlFor="chat-input" className="sr-only">
              질문
            </label>
            <div className="flex items-end gap-2">
              <textarea
                id="chat-input"
                ref={inputRef}
                className="input max-h-40 min-h-[44px] flex-1"
                rows={2}
                maxLength={MAX_QUESTION_CHARS}
                value={text}
                placeholder="예: 왜 A집이 더 저렴해?"
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    void send(text);
                  }
                }}
              />
              <button type="button" className="btn btn-primary" disabled={sending || text.trim() === ""} onClick={() => void send(text)}>
                전송
              </button>
            </div>
            <details className="mt-1">
              <summary className="hint cursor-pointer">무엇이 전송되나요?</summary>
              <p className="hint mt-1">
                이 질문, 최근 대화 {MAX_HISTORY_MESSAGES}개, 금액 입력과 계산 결과, 체크리스트 확인 상태가 서버를 거쳐 Google Gemini API로 전송돼요. 주소, 후보
                이름, 메모는 보내지 않습니다. 대화는 이 브라우저에 최대 50개까지 저장돼요.
              </p>
            </details>
          </>
        )}
      </div>
    </div>
  );
}
