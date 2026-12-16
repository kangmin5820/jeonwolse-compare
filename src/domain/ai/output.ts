import { z } from "zod";
import type { AiContext } from "./context";

export const blockKinds = ["comparison", "tradeoff", "missingInfo", "nextAction", "answer"] as const;

const refId = z.string().min(1).max(80);

const blockSchema = z.strictObject({
  kind: z.enum(blockKinds),
  textTemplate: z.string().min(1).max(700),
  factIds: z.array(refId).max(20),
  sourceIds: z.array(refId).max(10),
  checklistItemIds: z.array(refId).max(14),
});

/** Gemini에는 blocks와 followUpQuestions만 요청한다. 나머지 필드는 서버가 채운다. */
export const modelOutputSchema = z.strictObject({
  blocks: z.array(blockSchema).min(1).max(5),
  followUpQuestions: z.array(z.string().min(1).max(100)).max(3),
});

export type AiBlock = z.infer<typeof blockSchema>;
export type ModelOutput = z.infer<typeof modelOutputSchema>;

/** 구조화 출력 요청용 JSON Schema. 수신 후에는 위 Zod 스키마로 다시 검사한다. */
export const modelOutputJsonSchema = {
  type: "object",
  properties: {
    blocks: {
      type: "array",
      minItems: 1,
      maxItems: 5,
      items: {
        type: "object",
        properties: {
          kind: { type: "string", enum: [...blockKinds] },
          textTemplate: { type: "string" },
          factIds: { type: "array", items: { type: "string" } },
          sourceIds: { type: "array", items: { type: "string" } },
          checklistItemIds: { type: "array", items: { type: "string" } },
        },
        required: ["kind", "textTemplate", "factIds", "sourceIds", "checklistItemIds"],
        additionalProperties: false,
      },
    },
    followUpQuestions: { type: "array", maxItems: 3, items: { type: "string" } },
  },
  required: ["blocks", "followUpQuestions"],
  additionalProperties: false,
} as const;

export type Segment =
  | { type: "text"; value: string }
  | { type: "fact"; id: string }
  | { type: "cand"; alias: string };

const TOKEN = /\{\{(fact|cand):([A-Za-z0-9._-]+)\}\}/g;

export function parseTemplate(template: string): Segment[] {
  const segments: Segment[] = [];
  let last = 0;
  for (const match of template.matchAll(TOKEN)) {
    const index = match.index ?? 0;
    if (index > last) segments.push({ type: "text", value: template.slice(last, index) });
    segments.push(match[1] === "fact" ? { type: "fact", id: match[2] } : { type: "cand", alias: match[2] });
    last = index + match[0].length;
  }
  if (last < template.length) segments.push({ type: "text", value: template.slice(last) });
  return segments;
}

export type ValidationFailure = {
  ok: false;
  reason:
    | "schema"
    | "unknownFact"
    | "unknownCandidate"
    | "unknownSource"
    | "unknownChecklistItem"
    | "brokenToken"
    | "unverifiedNumber"
    | "metricMismatch"
    | "safetyClaim"
    | "containsUrl"
    | "checklistState";
  detail: string;
};

export type ValidationResult = { ok: true; output: ModelOutput } | ValidationFailure;

/** 토큰 밖 본문에 있어서는 안 되는 수치 표현: 숫자, 퍼센트 기호, 한글 수사로 쓴 금액·기간·비율 */
const DIGITS = /[0-9０-９]|%|％|퍼센트/;
const KOREAN_NUMERAL_AMOUNT =
  /[일이삼사오육칠팔구십백천수몇]+\s*(?:만|억|조)\s*원|[일이삼사오육칠팔구십]+\s*개월|[일이삼사오육칠팔구십]+\s*(?:일|주|년)\s*(?:이내|안에|안으로|까지)|(?:보름|한\s*달|두\s*달|석\s*달)\s*(?:이내|안에|안으로|까지)/;

/** 주택·계약의 안전을 판정하거나 미확인 사항을 확인됐다고 말하는 표현 */
const SAFETY_CLAIMS: RegExp[] = [
  /안전(?:합니다|해요|한\s*(?:집|매물|계약|편)|하다고|할\s*것|이\s*확인)/,
  /계약해도\s*(?:됩니다|돼요|되|괜찮|좋|문제)/,
  /사기(?:가|는)?\s*아닙|사기\s*(?:위험|가능성)(?:이|은)?\s*(?:없|낮)/,
  /(?:안전|위험)\s*(?:점수|등급|확률)/,
  /(?:가입|승인)(?:이|은)?\s*(?:가능합니다|가능해요|됩니다|확정)/,
  /(?:권리관계|등기|체납)(?:에|는|가|도)?\s*(?:문제|이상)(?:가|는)?\s*없/,
];

const URL_LIKE = /https?:\/\/|www\.|\.(?:go\.kr|or\.kr|co\.kr|com|net|kr)\b/i;

function stripTokens(template: string): string {
  return template.replace(TOKEN, " ");
}

function splitSentences(template: string): string[] {
  // 토큰 안의 마침표(c1.periodCost)에서 끊기지 않도록 토큰을 잠시 가린다.
  const masked: string[] = [];
  const safe = template.replace(TOKEN, (m) => {
    masked.push(m);
    return `\u0000${masked.length - 1}\u0000`;
  });
  return safe
    .split(/(?<=[.!?。])\s+|\n+/)
    .map((s) => s.replace(/\u0000(\d+)\u0000/g, (_, i: string) => masked[Number(i)]))
    .filter((s) => s.trim() !== "");
}

function checkText(text: string, where: string): ValidationFailure | null {
  const bare = stripTokens(text);
  if (/\{\{|\}\}/.test(bare)) return { ok: false, reason: "brokenToken", detail: where };
  if (URL_LIKE.test(bare)) return { ok: false, reason: "containsUrl", detail: where };
  if (DIGITS.test(bare) || KOREAN_NUMERAL_AMOUNT.test(bare)) return { ok: false, reason: "unverifiedNumber", detail: where };
  for (const pattern of SAFETY_CLAIMS) {
    if (pattern.test(bare)) return { ok: false, reason: "safetyClaim", detail: where };
  }
  return null;
}

/**
 * 모델 응답을 화면에 내보내기 전에 검증한다(명세 16.5·16.6).
 * 구조화 출력만으로는 사실 정확성이 보장되지 않으므로 참조와 수치 표현을 다시 본다.
 * 하나라도 어긋나면 답변 전체를 표시하지 않는다.
 */
export function validateModelOutput(raw: unknown, ctx: AiContext): ValidationResult {
  const parsed = modelOutputSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, reason: "schema", detail: parsed.error.issues[0]?.path.join(".") ?? "" };
  }
  const factById = new Map(ctx.facts.map((f) => [f.id, f]));

  const selected = ctx.candidates.find((c) => c.alias === ctx.selectedAlias);
  const settledForSelected = selected
    ? new Set(
        ctx.input.candidates[selected.index].checklist
          .filter((st) => (st.status === "done" || st.status === "notApplicable") && !st.needsReview)
          .map((st) => st.itemId),
      )
    : null;

  // 모델이 factIds에 토큰 모양("fact:ID", "{{fact:ID}}")을 그대로 넣는 경우가 있어 ID만 남긴다.
  // 남긴 ID는 아래에서 허용 목록과 그대로 대조하므로 검증이 느슨해지지 않는다.
  for (const block of parsed.data.blocks) {
    // {{cand:c1.periodCost}}처럼 금액 ID를 후보 토큰 자리에 쓴 경우, 실제 fact ID일 때만 금액 토큰으로 바로잡는다.
    block.textTemplate = block.textTemplate.replace(/\{\{cand:([A-Za-z0-9._-]+)\}\}/g, (whole, id: string) =>
      !ctx.aliases.has(id) && ctx.factIds.has(id) ? `{{fact:${id}}}` : whole,
    );
    block.factIds = block.factIds.map((id) => id.replace(/^\{\{/, "").replace(/\}\}$/, "").replace(/^fact:/, ""));
  }

  for (const [index, block] of parsed.data.blocks.entries()) {
    const where = `blocks.${index}`;
    for (const id of block.factIds) {
      if (!ctx.factIds.has(id)) return { ok: false, reason: "unknownFact", detail: `${where}:${id}` };
    }
    for (const id of block.sourceIds) {
      if (!ctx.allowedSourceIds.has(id)) return { ok: false, reason: "unknownSource", detail: `${where}:${id}` };
    }
    for (const id of block.checklistItemIds) {
      if (!ctx.allowedChecklistIds.has(id)) return { ok: false, reason: "unknownChecklistItem", detail: `${where}:${id}` };
    }
    for (const segment of parseTemplate(block.textTemplate)) {
      if (segment.type === "fact" && !ctx.factIds.has(segment.id)) {
        return { ok: false, reason: "unknownFact", detail: `${where}:${segment.id}` };
      }
      if (segment.type === "cand" && !ctx.aliases.has(segment.alias)) {
        return { ok: false, reason: "unknownCandidate", detail: `${where}:${segment.alias}` };
      }
    }
    // 사용자가 보고 있는 후보에서 이미 점검을 끝낸 항목을 '다음에 할 일'로 안내하면 기록과 어긋난다.
    if (block.kind === "nextAction" && settledForSelected) {
      const wrong = block.checklistItemIds.find((id) => settledForSelected.has(id));
      if (wrong) return { ok: false, reason: "checklistState", detail: `${where}:${wrong}` };
    }
    const textFailure = checkText(block.textTemplate, where);
    if (textFailure) return textFailure;

    // 금액이 어떤 지표인지 문장 안에서 밝혀야 하고, 다른 지표 이름과 섞이면 안 된다.
    for (const sentence of splitSentences(block.textTemplate)) {
      const used = parseTemplate(sentence)
        .filter((s): s is Extract<Segment, { type: "fact" }> => s.type === "fact")
        .map((s) => factById.get(s.id))
        .filter((f) => f !== undefined);
      const bare = stripTokens(sentence);
      const metrics = new Set(used.map((f) => f.metric).filter(Boolean));
      for (const fact of used) {
        if (fact.terms && !fact.terms.some((t) => bare.includes(t))) {
          return { ok: false, reason: "metricMismatch", detail: `${where}:${fact.id}` };
        }
      }
      if (metrics.has("periodCost") && !metrics.has("economicTotal") && /경제적\s*총비용/.test(bare)) {
        return { ok: false, reason: "metricMismatch", detail: `${where}:periodCost` };
      }
      if (metrics.has("economicTotal") && !metrics.has("periodCost") && /실제\s*지출/.test(bare)) {
        return { ok: false, reason: "metricMismatch", detail: `${where}:economicTotal` };
      }
    }
  }

  // 후속 질문은 부가 요소라 검증에 걸린 것만 버린다.
  const followUpQuestions = parsed.data.followUpQuestions.filter(
    (q) => !/\{\{|\}\}/.test(q) && checkText(q, "followUp") === null,
  );
  return { ok: true, output: { blocks: parsed.data.blocks, followUpQuestions } };
}
