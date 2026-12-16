"use client";

import { useSyncExternalStore } from "react";
import { reconcileChecklist } from "@/domain/checklist/state";
import type { DisplayUnit } from "@/domain/cost/money";
import {
  MAX_CANDIDATES,
  comparisonSchema,
  duplicateCandidate,
  newCandidate,
  newComparison,
  type Candidate,
  type Comparison,
} from "@/domain/cost/schema";
import { caseA, caseB } from "@/domain/cost/testCases";
import { track } from "@/lib/analytics";
import {
  clearAll,
  deleteComparison,
  getCurrentId,
  listComparisons,
  loadComparison,
  openAppDb,
  saveComparison,
  setCurrentId,
  type ComparisonSummary,
  type Db,
} from "./db";
import { buildExport, parseImport } from "./transfer";

export type SaveStatus = "idle" | "pending" | "saving" | "saved" | "error" | "blocked" | "conflict";

export type AppState = {
  ready: boolean;
  /** IndexedDB를 쓸 수 없을 때의 안내. 이 경우에도 계산은 동작한다. */
  storageError: string | null;
  comparison: Comparison | null;
  summaries: ComparisonSummary[];
  save: { status: SaveStatus; message?: string; savedAt?: string };
  undo: { candidate: Candidate; index: number; comparisonId: string } | null;
  displayUnit: DisplayUnit;
};

const initialState: AppState = {
  ready: false,
  storageError: null,
  comparison: null,
  summaries: [],
  save: { status: "idle" },
  undo: null,
  displayUnit: "won",
};

const SAVE_DEBOUNCE_MS = 500;
const CHANNEL = "jeonwolse-compare";

let state = initialState;
const listeners = new Set<() => void>();
let db: Db | null = null;
let initPromise: Promise<void> | null = null;
let saveTimer: ReturnType<typeof setTimeout> | null = null;
let saving = false;
let dirty = false;
let channel: BroadcastChannel | null = null;

function set(patch: Partial<AppState>): void {
  state = { ...state, ...patch };
  for (const l of listeners) l();
}

export function getAppState(): AppState {
  return state;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useAppState(): AppState {
  return useSyncExternalStore(subscribe, getAppState, () => initialState);
}

async function refreshSummaries(): Promise<void> {
  if (!db) return;
  set({ summaries: await listComparisons(db) });
}

export function initStore(): Promise<void> {
  if (initPromise) return initPromise;
  initPromise = (async () => {
    try {
      db = await openAppDb();
      const currentId = await getCurrentId(db);
      const comparison = currentId ? await loadComparison(db, currentId) : null;
      set({
        ready: true,
        comparison: comparison ? { ...comparison, candidates: comparison.candidates.map(reconcileChecklist) } : null,
        summaries: await listComparisons(db),
        save: comparison ? { status: "saved", savedAt: comparison.updatedAt } : { status: "idle" },
      });
      if (typeof BroadcastChannel !== "undefined") {
        channel = new BroadcastChannel(CHANNEL);
        channel.onmessage = (event: MessageEvent<{ id: string; revision: number }>) => {
          void onRemoteSave(event.data);
        };
      }
    } catch {
      set({
        ready: true,
        storageError: "이 브라우저에서는 저장소를 쓸 수 없어요. 계산은 할 수 있지만 창을 닫으면 내용이 사라집니다.",
      });
    }
  })();
  return initPromise;
}

async function onRemoteSave(message: { id: string; revision: number }): Promise<void> {
  await refreshSummaries();
  const current = state.comparison;
  if (!current || current.id !== message.id || message.revision <= current.revision) return;
  if (state.save.status === "pending" || state.save.status === "saving" || state.save.status === "blocked") {
    set({ save: { status: "conflict", message: "다른 탭에서 이 비교를 수정했어요." } });
  } else {
    await reloadLatest();
  }
}

function scheduleSave(): void {
  dirty = true;
  if (state.save.status !== "conflict") set({ save: { ...state.save, status: "pending", message: undefined } });
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => void flushSave(), SAVE_DEBOUNCE_MS);
}

/**
 * 항상 실행 시점의 최신 상태를 저장한다. 저장이 겹치면 끝난 뒤 한 번 더 돌려
 * 이전 비동기 저장이 최신 상태를 덮어쓰지 않게 한다.
 */
export async function flushSave(): Promise<void> {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  if (saving || !dirty) return;
  if (state.save.status === "conflict") return;
  saving = true;
  try {
    while (dirty) {
      dirty = false;
      const snapshot = state.comparison;
      if (!snapshot) break;
      const parsed = comparisonSchema.safeParse(snapshot);
      if (!parsed.success) {
        set({
          save: {
            status: "blocked",
            message: "입력 오류를 고치면 저장돼요. 마지막으로 저장된 내용은 그대로 있어요.",
            savedAt: state.save.savedAt,
          },
        });
        break;
      }
      if (!db) {
        set({ save: { status: "error", message: "저장소를 쓸 수 없어 저장하지 못했어요." } });
        break;
      }
      set({ save: { ...state.save, status: "saving", message: undefined } });
      const result = await saveComparison(db, snapshot, snapshot.revision);
      if (result.status === "saved") {
        await setCurrentId(db, snapshot.id);
        if (state.comparison?.id === snapshot.id) {
          state = { ...state, comparison: { ...state.comparison, revision: result.revision } };
        }
        set({ save: { status: dirty ? "pending" : "saved", savedAt: snapshot.updatedAt } });
        channel?.postMessage({ id: snapshot.id, revision: result.revision });
      } else if (result.status === "conflict") {
        dirty = false;
        set({
          save: {
            status: "conflict",
            message: "다른 탭에서 이 비교를 먼저 저장했어요. 최신 내용을 불러온 뒤 다시 수정해 주세요.",
          },
        });
        break;
      } else {
        set({ save: { status: "blocked", message: "입력 오류를 고치면 저장돼요.", savedAt: state.save.savedAt } });
        break;
      }
    }
    await refreshSummaries();
  } catch {
    set({ save: { status: "error", message: "저장하지 못했어요. 저장 공간이나 브라우저 설정을 확인해 주세요." } });
  } finally {
    saving = false;
  }
}

export function retrySave(): void {
  dirty = true;
  void flushSave();
}

/** 다른 탭의 최신 내용을 다시 불러온다. 이 탭의 저장되지 않은 수정은 버려진다. */
export async function reloadLatest(): Promise<void> {
  const current = state.comparison;
  if (!db || !current) return;
  dirty = false;
  const latest = await loadComparison(db, current.id);
  set({
    comparison: latest ? { ...latest, candidates: latest.candidates.map(reconcileChecklist) } : null,
    save: latest ? { status: "saved", savedAt: latest.updatedAt } : { status: "idle" },
    undo: null,
  });
}

/** 현재 비교를 수정한다. 유효성 검사는 저장 직전에 하며, 화면은 즉시 반영한다. */
export function updateComparison(mutate: (c: Comparison) => Comparison): void {
  const current = state.comparison;
  if (!current) return;
  const next = mutate(current);
  if (next === current) return;
  set({
    comparison: {
      ...next,
      candidates: next.candidates.map(reconcileChecklist),
      updatedAt: new Date().toISOString(),
    },
  });
  scheduleSave();
}

export function updateCandidate(id: string, mutate: (c: Candidate) => Candidate): void {
  updateComparison((c) => ({ ...c, candidates: c.candidates.map((x) => (x.id === id ? mutate(x) : x)) }));
}

function nextLabel(existing: string[]): string {
  for (const letter of ["A", "B", "C", "D", "E", "F"]) {
    const label = `${letter}집`;
    if (!existing.includes(label)) return label;
  }
  return `후보 ${existing.length + 1}`;
}

export function addCandidate(): string | null {
  const current = state.comparison;
  if (!current || current.candidates.length >= MAX_CANDIDATES) return null;
  const candidate = newCandidate(nextLabel(current.candidates.map((c) => c.label)));
  updateComparison((c) => ({ ...c, candidates: [...c.candidates, candidate] }));
  return candidate.id;
}

export type TradeForImport = {
  aptName: string;
  legalDong: string;
  areaM2: number | null;
  depositWon: number | null;
  monthlyRentWon: number | null;
  kind: "jeonse" | "monthly";
};

/**
 * 조회한 실거래 한 건의 조건으로 후보를 만든다. 사용자가 버튼을 눌렀을 때만 실행한다.
 * 이미 값을 넣은 후보는 덮어쓰지 않고, 아직 비어 있는 후보 자리를 먼저 채운다.
 * 예시 비교가 열려 있으면 예시와 실제 자료가 섞이지 않게 새 비교를 먼저 연다.
 * 관리비·공과금·일회성 비용은 실거래 자료에 없으므로 비워 둔다.
 */
export async function importTradeAsCandidate(
  trade: TradeForImport,
  lawdCd: string,
): Promise<{ ok: true; label: string; candidateId: string } | { ok: false; message: string }> {
  if (!state.comparison || state.comparison.isSample) await startNewComparison();
  const current = state.comparison;
  if (!current) return { ok: false, message: "비교를 열지 못했어요." };
  const isBlank = (c: Candidate) =>
    c.depositWon === null && c.managementWon === null && c.utilitiesWon === null && !c.loanEnabled && c.checklist.length === 0;
  const blank = current.candidates.find(isBlank);
  if (!blank && current.candidates.length >= MAX_CANDIDATES) {
    return { ok: false, message: `후보는 최대 ${MAX_CANDIDATES}개예요. 후보 하나를 지운 뒤 다시 가져와 주세요.` };
  }
  const others = current.candidates.filter((c) => c !== blank).map((c) => c.label);
  let label = trade.aptName.slice(0, 36);
  for (let n = 2; others.includes(label); n++) label = `${trade.aptName.slice(0, 36)} ${n}`;
  const base = blank ?? newCandidate(label);
  const candidate: Candidate = {
    ...base,
    label,
    housingType: "apartment",
    leaseType: trade.kind,
    depositWon: trade.depositWon,
    monthlyRentWon: trade.kind === "jeonse" ? 0 : trade.monthlyRentWon,
    areaM2: trade.areaM2 ?? undefined,
    address: { display: `${trade.legalDong} ${trade.aptName}`.trim().slice(0, 200), lawdCode: /^\d{5}$/.test(lawdCd) ? lawdCd : undefined },
  };
  updateComparison((c) => ({
    ...c,
    candidates: blank ? c.candidates.map((x) => (x.id === blank.id ? candidate : x)) : [...c.candidates, candidate],
  }));
  return { ok: true, label, candidateId: candidate.id };
}

export function cloneCandidate(id: string): string | null {
  const current = state.comparison;
  const source = current?.candidates.find((c) => c.id === id);
  if (!current || !source || current.candidates.length >= MAX_CANDIDATES) return null;
  const copy = duplicateCandidate(source, `${source.label} 복사본`.slice(0, 40));
  updateComparison((c) => ({ ...c, candidates: [...c.candidates, copy] }));
  return copy.id;
}

export function removeCandidate(id: string): void {
  const current = state.comparison;
  if (!current || current.candidates.length <= 1) return;
  const index = current.candidates.findIndex((c) => c.id === id);
  if (index < 0) return;
  const candidate = current.candidates[index];
  updateComparison((c) => ({ ...c, candidates: c.candidates.filter((x) => x.id !== id) }));
  set({ undo: { candidate, index, comparisonId: current.id } });
}

/** 삭제한 후보와 체크리스트 기록을 원래 자리에 되돌린다. */
export function undoRemoveCandidate(): void {
  const undo = state.undo;
  const current = state.comparison;
  if (!undo || !current || current.id !== undo.comparisonId || current.candidates.length >= MAX_CANDIDATES) return;
  updateComparison((c) => {
    const candidates = [...c.candidates];
    candidates.splice(Math.min(undo.index, candidates.length), 0, undo.candidate);
    return { ...c, candidates };
  });
  set({ undo: null });
}

export function dismissUndo(): void {
  if (state.undo) set({ undo: null });
}

export function setDisplayUnit(displayUnit: DisplayUnit): void {
  set({ displayUnit });
}

async function switchTo(comparison: Comparison, persisted: boolean): Promise<void> {
  await flushSave();
  dirty = false;
  set({
    comparison,
    undo: null,
    save: persisted ? { status: "saved", savedAt: comparison.updatedAt } : { status: "idle" },
  });
  if (persisted && db) await setCurrentId(db, comparison.id);
}

/** 새 비교를 연다. 첫 입력 전에는 저장하지 않아 빈 비교가 쌓이지 않는다. */
export async function startNewComparison(): Promise<void> {
  await switchTo(newComparison(), false);
  track({ name: "comparison_started" });
}

/** 예시 체험: 별도 비교로 만들며 기존 비교는 그대로 남는다. */
export async function startSampleComparison(): Promise<void> {
  const sample = newComparison();
  sample.isSample = true;
  sample.opportunityCostEnabled = true;
  sample.candidates = [caseA(), caseB()];
  await switchTo(sample, false);
  dirty = true;
  await flushSave();
}

export async function openComparison(id: string): Promise<boolean> {
  if (!db) return false;
  await flushSave();
  const loaded = await loadComparison(db, id);
  if (!loaded) return false;
  await switchTo({ ...loaded, candidates: loaded.candidates.map(reconcileChecklist) }, true);
  track({ name: "saved_comparison_reopened" });
  return true;
}

export async function removeComparison(id: string): Promise<void> {
  if (!db) return;
  if (state.comparison?.id === id) {
    if (saveTimer) clearTimeout(saveTimer);
    dirty = false;
    set({ comparison: null, undo: null, save: { status: "idle" } });
    await setCurrentId(db, null);
  }
  await deleteComparison(db, id);
  await refreshSummaries();
}

export async function clearEverything(): Promise<void> {
  if (saveTimer) clearTimeout(saveTimer);
  dirty = false;
  if (db) await clearAll(db);
  set({ comparison: null, summaries: [], undo: null, save: { status: "idle" } });
}

export function exportCurrent(): string | null {
  const current = state.comparison;
  if (!current) return null;
  return JSON.stringify(buildExport(current), null, 2);
}

/** 검증된 가져오기. 성공하면 새 비교로 저장하고 연다. 실패하면 아무것도 바꾸지 않는다. */
export async function importFromText(text: string): Promise<{ ok: true } | { ok: false; message: string }> {
  const result = parseImport(text);
  if (!result.ok) return { ok: false, message: result.message };
  if (!db) return { ok: false, message: "저장소를 쓸 수 없어 가져오지 못했어요." };
  await flushSave();
  const saved = await saveComparison(db, result.comparison, 0);
  if (saved.status !== "saved") return { ok: false, message: "가져온 내용을 저장하지 못했어요." };
  await switchTo({ ...result.comparison, revision: saved.revision }, true);
  await refreshSummaries();
  return { ok: true };
}

export function getDb(): Db | null {
  return db;
}
