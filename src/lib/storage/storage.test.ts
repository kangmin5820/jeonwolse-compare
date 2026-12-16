import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { SCHEMA_VERSION, newComparison } from "@/domain/cost/schema";
import { caseA, caseB } from "@/domain/cost/testCases";
import { setStatus } from "@/domain/checklist/state";
import { clearAll, deleteComparison, listComparisons, loadComparison, openAppDb, saveComparison } from "./db";
import { MAX_IMPORT_BYTES, buildExport, parseImport } from "./transfer";

function sample() {
  const c = newComparison("2026-12-15T00:00:00.000Z");
  c.candidates = [caseA(), caseB()];
  return c;
}

let n = 0;
const freshDb = () => openAppDb(`test-${++n}`);

describe("IndexedDB 저장", () => {
  it("저장 후 다시 읽으면 값이 복원되고 회차가 오른다", async () => {
    const db = await freshDb();
    const c = sample();
    expect(await saveComparison(db, c, 0)).toEqual({ status: "saved", revision: 1 });
    const loaded = await loadComparison(db, c.id);
    expect(loaded?.revision).toBe(1);
    expect(loaded?.candidates[0].depositWon).toBe(200_000_000);
    expect(await listComparisons(db)).toHaveLength(1);
  });

  it("다른 탭이 먼저 저장했으면 덮어쓰지 않고 충돌을 알린다", async () => {
    const db = await freshDb();
    const c = sample();
    await saveComparison(db, c, 0);
    // 탭 1이 다시 저장(회차 2), 탭 2는 여전히 회차 1 기준
    await saveComparison(db, { ...c, months: 36 }, 1);
    const result = await saveComparison(db, { ...c, months: 12 }, 1);
    expect(result).toEqual({ status: "conflict", storedRevision: 2 });
    expect((await loadComparison(db, c.id))?.months).toBe(36);
  });

  it("대출액이 보증금을 넘으면 저장하지 않는다", async () => {
    const db = await freshDb();
    const c = sample();
    await saveComparison(db, c, 0);
    const bad = structuredClone(c);
    bad.candidates[0].loanPrincipalWon = 300_000_000;
    expect((await saveComparison(db, bad, 1)).status).toBe("invalid");
    expect((await loadComparison(db, c.id))?.candidates[0].loanPrincipalWon).toBe(100_000_000);
  });

  it("비교별 삭제와 전체 삭제", async () => {
    const db = await freshDb();
    const a = sample();
    const b = sample();
    await saveComparison(db, a, 0);
    await saveComparison(db, b, 0);
    await deleteComparison(db, a.id);
    expect((await listComparisons(db)).map((s) => s.id)).toEqual([b.id]);
    await clearAll(db);
    expect(await listComparisons(db)).toHaveLength(0);
  });
});

describe("JSON 내보내기·가져오기", () => {
  it("내보낸 파일을 새 비교로 가져온다", () => {
    const c = sample();
    c.candidates[0] = setStatus(c.candidates[0], "pre-registry", "done", "2026-12-15T01:00:00.000Z");
    const result = parseImport(JSON.stringify(buildExport(c)));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.comparison.id).not.toBe(c.id);
      expect(result.comparison.revision).toBe(0);
      expect(result.comparison.candidates[0].checklist[0].status).toBe("done");
    }
  });

  it("손상된 파일·다른 파일·상위 버전·초과 용량을 거부한다", () => {
    const c = sample();
    expect(parseImport("{not json")).toMatchObject({ ok: false, code: "notJson" });
    expect(parseImport(JSON.stringify({ hello: 1 }))).toMatchObject({ ok: false, code: "notOurFile" });
    expect(parseImport(JSON.stringify({ ...buildExport(c), schemaVersion: SCHEMA_VERSION + 1 }))).toMatchObject({
      ok: false,
      code: "newerVersion",
    });
    expect(parseImport(" ".repeat(MAX_IMPORT_BYTES + 1))).toMatchObject({ ok: false, code: "tooLarge" });
  });

  it("비정상 값과 한도 초과를 거부한다", () => {
    const tamper = (fn: (x: ReturnType<typeof sample>) => void) => {
      const c = sample();
      fn(c);
      return parseImport(JSON.stringify(buildExport(c)));
    };
    expect(tamper((c) => (c.candidates[0].depositWon = -1))).toMatchObject({ ok: false, code: "invalid" });
    expect(tamper((c) => (c.candidates[0].depositWon = 1.5))).toMatchObject({ ok: false, code: "invalid" });
    expect(tamper((c) => (c.candidates[0].loanPrincipalWon = 900_000_000))).toMatchObject({ ok: false, code: "invalid" });
    expect(tamper((c) => (c.candidates[0].label = "x".repeat(41)))).toMatchObject({ ok: false, code: "invalid" });
    expect(tamper((c) => (c.months = 121))).toMatchObject({ ok: false, code: "invalid" });
    expect(tamper((c) => c.candidates.push(caseA(), caseB()))).toMatchObject({ ok: false, code: "invalid" });
    // JSON에서 NaN·Infinity는 null이 되고, 필수 정수 자리의 null은 스키마가 걸러낸다.
    expect(tamper((c) => (c.months = Number.NaN))).toMatchObject({ ok: false, code: "invalid" });
  });

  it("가져오기 실패는 기존 저장값을 건드리지 않는다", async () => {
    const db = await freshDb();
    const c = sample();
    await saveComparison(db, c, 0);
    expect(parseImport("{broken").ok).toBe(false);
    expect((await loadComparison(db, c.id))?.candidates).toHaveLength(2);
  });
});
