"use client";

import { useCallback, useEffect, useState } from "react";
import type { AiSuccess } from "@/domain/ai/result";
import type { Priority } from "@/domain/cost/schema";
import { deleteAi, loadAi, saveAi } from "@/lib/storage/db";
import { getDb, useAppState } from "@/lib/storage/store";

export const MAX_STORED_MESSAGES = 50;

export type ChatMessage =
  | { id: string; role: "user"; text: string; createdAt: string }
  | { id: string; role: "assistant"; result: AiSuccess; createdAt: string }
  | { id: string; role: "error"; message: string; retryable: boolean; question: string; createdAt: string };

export type StoredExplanation = {
  result: AiSuccess;
  priority: Priority;
};

type AiData = { messages: ChatMessage[]; explanation: StoredExplanation | null };

const empty: AiData = { messages: [], explanation: null };
const cache = new Map<string, AiData>();
const listeners = new Set<() => void>();

function emit() {
  for (const l of listeners) l();
}

async function persist(comparisonId: string): Promise<void> {
  const db = getDb();
  const data = cache.get(comparisonId);
  if (!db || !data) return;
  try {
    await saveAi(db, { comparisonId, messages: data.messages, explanation: data.explanation });
  } catch {
    // 대화 저장 실패는 비교 기능을 막지 않는다.
  }
}

function update(comparisonId: string, mutate: (data: AiData) => AiData): void {
  cache.set(comparisonId, mutate(cache.get(comparisonId) ?? empty));
  emit();
  void persist(comparisonId);
}

/** 비교별로 분리된 AI 대화·설명 저장소. 다른 비교의 대화와 섞이지 않는다. */
export function useAiData(comparisonId: string | null) {
  const { ready } = useAppState();
  const [, force] = useState(0);

  useEffect(() => {
    const listener = () => force((n) => n + 1);
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);

  useEffect(() => {
    if (!ready || !comparisonId || cache.has(comparisonId)) return;
    const db = getDb();
    if (!db) {
      cache.set(comparisonId, empty);
      emit();
      return;
    }
    let cancelled = false;
    void loadAi(db, comparisonId).then((stored) => {
      if (cancelled || cache.has(comparisonId)) return;
      cache.set(comparisonId, {
        messages: (stored?.messages as ChatMessage[] | undefined) ?? [],
        explanation: (stored?.explanation as StoredExplanation | null | undefined) ?? null,
      });
      emit();
    });
    return () => {
      cancelled = true;
    };
  }, [ready, comparisonId]);

  const data = (comparisonId && cache.get(comparisonId)) || empty;

  const addMessage = useCallback(
    (message: ChatMessage) => {
      if (!comparisonId) return;
      update(comparisonId, (d) => ({ ...d, messages: [...d.messages, message].slice(-MAX_STORED_MESSAGES) }));
    },
    [comparisonId],
  );

  const removeMessage = useCallback(
    (id: string) => {
      if (!comparisonId) return;
      update(comparisonId, (d) => ({ ...d, messages: d.messages.filter((m) => m.id !== id) }));
    },
    [comparisonId],
  );

  const setExplanation = useCallback(
    (explanation: StoredExplanation | null) => {
      if (!comparisonId) return;
      update(comparisonId, (d) => ({ ...d, explanation }));
    },
    [comparisonId],
  );

  const clearChat = useCallback(() => {
    if (!comparisonId) return;
    const explanation = cache.get(comparisonId)?.explanation ?? null;
    cache.set(comparisonId, { messages: [], explanation });
    emit();
    const db = getDb();
    if (!db) return;
    void (explanation ? saveAi(db, { comparisonId, messages: [], explanation }) : deleteAi(db, comparisonId)).catch(() => {});
  }, [comparisonId]);

  return { ...data, addMessage, removeMessage, setExplanation, clearChat };
}

export function useStoredExplanation(comparisonId: string | null): StoredExplanation | null {
  return useAiData(comparisonId).explanation;
}

/** 저장소 전체 삭제·비교 삭제 뒤 메모리에 남은 대화를 비운다. */
export function dropAiCache(comparisonId?: string): void {
  if (comparisonId) cache.delete(comparisonId);
  else cache.clear();
  emit();
}

const CONSENT_KEY = "jw-ai-consent-v1";

/** 성인 이용 확인과 전송 범위 안내 동의. 이 브라우저에만 저장한다. */
export function useAiConsent(): [boolean, (value: boolean) => void] {
  const [consented, setConsented] = useState(false);
  useEffect(() => {
    try {
      // 마운트 뒤 브라우저 저장소에서만 읽을 수 있는 값이다.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setConsented(window.localStorage.getItem(CONSENT_KEY) === "yes");
    } catch {
      // 저장소를 못 쓰면 매번 다시 묻는다.
    }
  }, []);
  const set = useCallback((value: boolean) => {
    setConsented(value);
    try {
      if (value) window.localStorage.setItem(CONSENT_KEY, "yes");
      else window.localStorage.removeItem(CONSENT_KEY);
    } catch {
      // 무시
    }
  }, []);
  return [consented, set];
}

let configuredPromise: Promise<boolean> | null = null;

function fetchConfigured(): Promise<boolean> {
  configuredPromise ??= fetch("/api/ai/status", { cache: "no-store" })
    .then((r) => r.json() as Promise<{ configured?: boolean }>)
    .then((data) => data.configured === true)
    .catch(() => {
      configuredPromise = null;
      return false;
    });
  return configuredPromise;
}

/** AI 설정 여부. 키가 없으면 '설정 전' 상태를 보여 준다. 페이지당 한 번만 묻는다. */
export function useAiConfigured(): boolean | null {
  const [configured, setConfigured] = useState<boolean | null>(null);
  useEffect(() => {
    let cancelled = false;
    void fetchConfigured().then((value) => !cancelled && setConfigured(value));
    return () => {
      cancelled = true;
    };
  }, []);
  return configured;
}
