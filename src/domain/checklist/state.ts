import { checklistItems, getChecklistItem, type ChecklistItem, type RelatedField } from "@/content/checklists/template";
import { fingerprint } from "@/domain/cost/fingerprint";
import type { Candidate, ChecklistState, ChecklistStatus } from "@/domain/cost/schema";

export const statusLabels: Record<ChecklistStatus, string> = {
  unchecked: "미확인",
  inProgress: "확인 중",
  done: "확인 완료",
  notApplicable: "해당 없음",
};

const MAX_HISTORY = 200;

function fieldValue(c: Candidate, field: RelatedField): unknown {
  switch (field) {
    case "address":
      return c.address?.display.trim() ?? "";
    case "monthlyRentWon":
      return c.leaseType === "jeonse" ? 0 : c.monthlyRentWon;
    case "areaM2":
      return c.areaM2 ?? null;
    case "contractDate":
      return c.contractDate ?? null;
    case "moveInDate":
      return c.moveInDate ?? null;
    default:
      return c[field];
  }
}

/** 항목과 관련된 입력만 모은 지문. 확인 당시 값과 비교해 재확인 여부를 정한다. */
export function reviewFingerprint(c: Candidate, item: ChecklistItem): string {
  return fingerprint(item.relatedFields.map((f) => [f, fieldValue(c, f)]));
}

export function emptyState(item: ChecklistItem): ChecklistState {
  return {
    itemId: item.id,
    templateVersion: item.version,
    status: "unchecked",
    note: "",
    notApplicableReason: "",
    checkedAt: null,
    needsReview: false,
    reviewedInputFingerprint: null,
    history: [],
  };
}

export function getState(c: Candidate, item: ChecklistItem): ChecklistState {
  return c.checklist.find((s) => s.itemId === item.id) ?? emptyState(item);
}

function isResolved(status: ChecklistStatus): boolean {
  return status === "done" || status === "notApplicable";
}

function upsert(c: Candidate, next: ChecklistState): Candidate {
  const exists = c.checklist.some((s) => s.itemId === next.itemId);
  return {
    ...c,
    checklist: exists ? c.checklist.map((s) => (s.itemId === next.itemId ? next : s)) : [...c.checklist, next],
  };
}

/**
 * 상태를 바꾸고 이전 상태·새 상태·시각·항목 버전을 기록한다.
 * 같은 상태를 다시 고르면 재확인으로 기록한다.
 */
export function setStatus(
  c: Candidate,
  itemId: string,
  status: ChecklistStatus,
  now: string,
  notApplicableReason = "",
): Candidate {
  const item = getChecklistItem(itemId);
  if (!item) return c;
  if (status === "notApplicable" && notApplicableReason.trim() === "") {
    throw new Error("해당 없음에는 이유가 필요합니다.");
  }
  const prev = getState(c, item);
  const resolved = isResolved(status);
  return upsert(c, {
    ...prev,
    status,
    templateVersion: item.version,
    notApplicableReason: status === "notApplicable" ? notApplicableReason.trim().slice(0, 500) : "",
    checkedAt: resolved ? now : null,
    needsReview: false,
    reviewedInputFingerprint: resolved ? reviewFingerprint(c, item) : null,
    history: [...prev.history, { from: prev.status, to: status, at: now, templateVersion: item.version }].slice(-MAX_HISTORY),
  });
}

export function setNote(c: Candidate, itemId: string, note: string): Candidate {
  const item = getChecklistItem(itemId);
  if (!item) return c;
  return upsert(c, { ...getState(c, item), note: note.slice(0, 2000) });
}

/**
 * 후보 입력이나 템플릿 버전이 확인 당시와 달라졌으면 재확인 표시를 붙인다.
 * 상태·메모·이력은 그대로 두고, 값을 되돌리면 표시도 사라진다.
 * 사용자가 직접 확인해야만 완료가 되며 여기서 완료로 바꾸는 경로는 없다.
 */
export function reconcileChecklist(c: Candidate): Candidate {
  let changed = false;
  const checklist = c.checklist.map((state) => {
    const item = getChecklistItem(state.itemId);
    if (!item || !isResolved(state.status)) return state;
    const needsReview =
      state.templateVersion !== item.version || state.reviewedInputFingerprint !== reviewFingerprint(c, item);
    if (needsReview === state.needsReview) return state;
    changed = true;
    return { ...state, needsReview };
  });
  return changed ? { ...c, checklist } : c;
}

/** 재확인이 필요한 이유: 확인 뒤 값이 바뀐 관련 입력을 알 수는 없으므로 관련 입력 전체를 안내한다. */
export function reviewReason(c: Candidate, item: ChecklistItem): "template" | "input" | null {
  const state = getState(c, item);
  if (!state.needsReview) return null;
  return state.templateVersion !== item.version ? "template" : "input";
}

export type ChecklistProgress = {
  requiredTotal: number;
  requiredDone: number;
  total: number;
  resolved: number;
  needsReview: number;
  /** 모든 항목이 확인 완료 또는 해당 없음이고 재확인 대기가 없을 때만 true. 안전 판정이 아니다. */
  allChecked: boolean;
  text: string;
};

export function getProgress(c: Candidate): ChecklistProgress {
  let requiredTotal = 0;
  let requiredDone = 0;
  let resolved = 0;
  let needsReview = 0;
  for (const item of checklistItems) {
    const state = getState(c, item);
    const settled = isResolved(state.status) && !state.needsReview;
    if (state.needsReview) needsReview += 1;
    if (settled) resolved += 1;
    if (item.required && state.status !== "notApplicable") {
      requiredTotal += 1;
      if (state.status === "done" && !state.needsReview) requiredDone += 1;
    }
  }
  return {
    requiredTotal,
    requiredDone,
    total: checklistItems.length,
    resolved,
    needsReview,
    allChecked: resolved === checklistItems.length,
    text: `필수 확인 ${requiredTotal}개 중 ${requiredDone}개 완료`,
  };
}

/** 필수 미확인 → 재확인 필요 → 나머지 순서로 다음에 볼 항목을 고른다. */
export function nextItems(c: Candidate, limit = 3): ChecklistItem[] {
  const score = (item: ChecklistItem) => {
    const state = getState(c, item);
    if (state.needsReview) return 0;
    if (isResolved(state.status)) return 9;
    return item.required ? 1 : 2;
  };
  return checklistItems
    .map((item, index) => ({ item, index, s: score(item) }))
    .filter((x) => x.s < 9)
    .sort((a, b) => a.s - b.s || a.index - b.index)
    .slice(0, limit)
    .map((x) => x.item);
}
