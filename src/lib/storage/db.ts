import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import { comparisonSchema, type Comparison } from "@/domain/cost/schema";

export type StoredAi = {
  comparisonId: string;
  messages: unknown[];
  explanation: unknown | null;
};

interface AppDb extends DBSchema {
  comparisons: { key: string; value: Comparison };
  meta: { key: string; value: unknown };
  ai: { key: string; value: StoredAi };
}

export type Db = IDBPDatabase<AppDb>;

export const DB_NAME = "jeonwolse-compare";

export function openAppDb(name: string = DB_NAME): Promise<Db> {
  return openDB<AppDb>(name, 1, {
    upgrade(db) {
      db.createObjectStore("comparisons", { keyPath: "id" });
      db.createObjectStore("meta");
      db.createObjectStore("ai", { keyPath: "comparisonId" });
    },
  });
}

export type SaveResult =
  | { status: "saved"; revision: number }
  | { status: "conflict"; storedRevision: number }
  | { status: "invalid"; message: string };

/**
 * 한 트랜잭션 안에서 저장된 회차를 확인한 뒤 쓴다.
 * 다른 탭이 먼저 저장했으면 덮어쓰지 않고 충돌을 돌려준다.
 */
export async function saveComparison(db: Db, comparison: Comparison, baseRevision: number): Promise<SaveResult> {
  const parsed = comparisonSchema.safeParse(comparison);
  if (!parsed.success) {
    return { status: "invalid", message: parsed.error.issues[0]?.message ?? "입력 오류" };
  }
  const tx = db.transaction("comparisons", "readwrite");
  const stored = await tx.store.get(comparison.id);
  if (stored && stored.revision !== baseRevision) {
    await tx.done;
    return { status: "conflict", storedRevision: stored.revision };
  }
  const revision = baseRevision + 1;
  await tx.store.put({ ...parsed.data, revision });
  await tx.done;
  return { status: "saved", revision };
}

export async function loadComparison(db: Db, id: string): Promise<Comparison | null> {
  const raw = await db.get("comparisons", id);
  if (!raw) return null;
  const parsed = comparisonSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

export type ComparisonSummary = {
  id: string;
  labels: string[];
  updatedAt: string;
  isSample: boolean;
};

export async function listComparisons(db: Db): Promise<ComparisonSummary[]> {
  const all = await db.getAll("comparisons");
  return all
    .map((c) => ({ id: c.id, labels: c.candidates.map((x) => x.label), updatedAt: c.updatedAt, isSample: c.isSample }))
    .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
}

export async function deleteComparison(db: Db, id: string): Promise<void> {
  const tx = db.transaction(["comparisons", "ai"], "readwrite");
  await tx.objectStore("comparisons").delete(id);
  await tx.objectStore("ai").delete(id);
  await tx.done;
}

export async function clearAll(db: Db): Promise<void> {
  const tx = db.transaction(["comparisons", "ai", "meta"], "readwrite");
  await tx.objectStore("comparisons").clear();
  await tx.objectStore("ai").clear();
  await tx.objectStore("meta").clear();
  await tx.done;
}

export async function getCurrentId(db: Db): Promise<string | null> {
  const value = await db.get("meta", "currentId");
  return typeof value === "string" ? value : null;
}

export async function setCurrentId(db: Db, id: string | null): Promise<void> {
  if (id === null) await db.delete("meta", "currentId");
  else await db.put("meta", id, "currentId");
}

export async function loadAi(db: Db, comparisonId: string): Promise<StoredAi | null> {
  return (await db.get("ai", comparisonId)) ?? null;
}

export async function saveAi(db: Db, value: StoredAi): Promise<void> {
  await db.put("ai", value);
}

export async function deleteAi(db: Db, comparisonId: string): Promise<void> {
  await db.delete("ai", comparisonId);
}
