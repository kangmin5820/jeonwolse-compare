import { reconcileChecklist } from "@/domain/checklist/state";
import { SCHEMA_VERSION, comparisonSchema, newId, type Comparison } from "@/domain/cost/schema";

export const EXPORT_APP_ID = "jeonwolse-compare";
export const MAX_IMPORT_BYTES = 1024 * 1024;

export type ExportFile = {
  app: typeof EXPORT_APP_ID;
  schemaVersion: number;
  exportedAt: string;
  comparison: Comparison;
};

/** AI 대화 원문은 내보내기에 포함하지 않는다(명세 16.3). */
export function buildExport(comparison: Comparison, now: string = new Date().toISOString()): ExportFile {
  return { app: EXPORT_APP_ID, schemaVersion: SCHEMA_VERSION, exportedAt: now, comparison };
}

export type ImportResult =
  | { ok: true; comparison: Comparison }
  | { ok: false; code: "tooLarge" | "notJson" | "notOurFile" | "newerVersion" | "invalid"; message: string };

/**
 * 스키마 버전별 변환. 현재는 버전 1뿐이라 그대로 통과시킨다.
 * 버전을 올리면 여기에 이전 버전 → 새 버전 변환을 순서대로 추가한다.
 */
export function migrate(raw: unknown, fromVersion: number): unknown {
  if (fromVersion === SCHEMA_VERSION) return raw;
  return raw;
}

/** 검증된 가져오기. 항상 새 비교로 만들며 기존 저장값을 건드리지 않는다. */
export function parseImport(text: string, now: string = new Date().toISOString()): ImportResult {
  if (new TextEncoder().encode(text).length > MAX_IMPORT_BYTES) {
    return { ok: false, code: "tooLarge", message: "파일이 1MB를 넘어 가져올 수 없어요." };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, code: "notJson", message: "JSON 형식이 아니어서 가져올 수 없어요." };
  }
  if (typeof parsed !== "object" || parsed === null || (parsed as { app?: unknown }).app !== EXPORT_APP_ID) {
    return { ok: false, code: "notOurFile", message: "전월세 비교에서 내보낸 파일이 아니에요." };
  }
  const file = parsed as { schemaVersion?: unknown; comparison?: unknown };
  if (typeof file.schemaVersion !== "number" || !Number.isInteger(file.schemaVersion) || file.schemaVersion < 1) {
    return { ok: false, code: "invalid", message: "파일의 버전 정보를 읽을 수 없어요." };
  }
  if (file.schemaVersion > SCHEMA_VERSION) {
    return {
      ok: false,
      code: "newerVersion",
      message: "더 새로운 버전에서 만든 파일이에요. 앱을 최신 버전으로 연 뒤 다시 가져와 주세요.",
    };
  }
  const result = comparisonSchema.safeParse(migrate(file.comparison, file.schemaVersion));
  if (!result.success) {
    const first = result.error.issues[0];
    const where = first?.path.length ? ` (${first.path.join(".")})` : "";
    return { ok: false, code: "invalid", message: `파일 내용이 올바르지 않아 가져올 수 없어요${where}.` };
  }
  return {
    ok: true,
    comparison: {
      ...result.data,
      id: newId(),
      revision: 0,
      isSample: false,
      candidates: result.data.candidates.map(reconcileChecklist),
      updatedAt: now,
    },
  };
}
