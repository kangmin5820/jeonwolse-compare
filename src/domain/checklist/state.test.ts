import { describe, expect, it } from "vitest";
import { checklistItems, getChecklistItem } from "@/content/checklists/template";
import { isAllowedSourceId } from "@/content/checklists/sources";
import { caseA } from "@/domain/cost/testCases";
import { getProgress, getState, nextItems, reconcileChecklist, setNote, setStatus } from "./state";

const t1 = "2026-12-15T01:00:00.000Z";
const t2 = "2026-12-15T02:00:00.000Z";
const registry = getChecklistItem("pre-registry")!;

describe("체크리스트 콘텐츠", () => {
  it("모든 항목이 허용된 출처와 검토일·버전을 가진다", () => {
    expect(checklistItems).toHaveLength(14);
    for (const item of checklistItems) {
      expect(item.sourceIds.length).toBeGreaterThan(0);
      expect(item.sourceIds.every(isAllowedSourceId)).toBe(true);
      expect(item.reviewedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(item.version).toBeGreaterThanOrEqual(1);
    }
    expect(new Set(checklistItems.map((i) => i.id)).size).toBe(14);
  });
});

describe("상태 전이", () => {
  it("상태 변경에 이전 상태·새 상태·시각·항목 버전을 기록한다", () => {
    let c = caseA();
    c = setStatus(c, "pre-registry", "inProgress", t1);
    c = setStatus(c, "pre-registry", "done", t2);
    const state = getState(c, registry);
    expect(state.status).toBe("done");
    expect(state.checkedAt).toBe(t2);
    expect(state.history).toEqual([
      { from: "unchecked", to: "inProgress", at: t1, templateVersion: 1 },
      { from: "inProgress", to: "done", at: t2, templateVersion: 1 },
    ]);
  });

  it("해당 없음에는 이유가 필요하다", () => {
    const c = caseA();
    expect(() => setStatus(c, "day-proxy", "notApplicable", t1)).toThrow();
    const next = setStatus(c, "day-proxy", "notApplicable", t1, "임대인 본인과 계약");
    expect(getState(next, getChecklistItem("day-proxy")!).notApplicableReason).toBe("임대인 본인과 계약");
  });

  it("보증금을 바꾸면 관련 항목만 재확인 상태가 되고 기록은 남는다", () => {
    let c = caseA();
    c = setStatus(c, "pre-registry", "done", t1);
    c = setStatus(c, "pre-broker", "done", t1);
    c = setNote(c, "pre-registry", "근저당 없음");
    c = reconcileChecklist({ ...c, depositWon: 210_000_000 });
    const state = getState(c, registry);
    expect(state.needsReview).toBe(true);
    expect(state.status).toBe("done");
    expect(state.note).toBe("근저당 없음");
    expect(state.checkedAt).toBe(t1);
    expect(getState(c, getChecklistItem("pre-broker")!).needsReview).toBe(false);
    expect(getProgress(c).requiredDone).toBe(1);
  });

  it("다시 확인하면 재확인 표시가 풀리고 이력이 쌓인다", () => {
    let c = setStatus(caseA(), "pre-registry", "done", t1);
    c = reconcileChecklist({ ...c, depositWon: 210_000_000 });
    c = setStatus(c, "pre-registry", "done", t2);
    const state = getState(c, registry);
    expect(state.needsReview).toBe(false);
    expect(state.checkedAt).toBe(t2);
    expect(state.history).toHaveLength(2);
    expect(reconcileChecklist(c)).toBe(c);
  });

  it("계산과 무관한 이름 변경은 재확인을 만들지 않는다", () => {
    const c = setStatus(caseA(), "pre-registry", "done", t1);
    expect(reconcileChecklist({ ...c, label: "새 이름" }).checklist[0].needsReview).toBe(false);
  });

  it("템플릿 버전이 달라지면 완료를 덮어쓰지 않고 재확인만 요구한다", () => {
    let c = setStatus(caseA(), "pre-registry", "done", t1);
    c = { ...c, checklist: c.checklist.map((s) => ({ ...s, templateVersion: 0 + 99 })) };
    c = reconcileChecklist(c);
    expect(c.checklist[0].status).toBe("done");
    expect(c.checklist[0].needsReview).toBe(true);
  });

  it("진행률은 실제 상태를 반영한다", () => {
    let c = caseA();
    const required = checklistItems.filter((i) => i.required);
    expect(getProgress(c).text).toBe(`필수 확인 ${required.length}개 중 0개 완료`);
    expect(getProgress(c).allChecked).toBe(false);
    for (const item of checklistItems) c = setStatus(c, item.id, "done", t1);
    expect(getProgress(c).allChecked).toBe(true);
    c = reconcileChecklist({ ...c, depositWon: 1 });
    expect(getProgress(c).allChecked).toBe(false);
    expect(nextItems(c)[0].id).toBe("pre-market");
  });

  it("다음 확인 항목은 필수 미확인이 먼저다", () => {
    expect(nextItems(caseA(), 3).map((i) => i.id)).toEqual(["pre-building", "pre-registry", "pre-landlord"]);
  });
});
