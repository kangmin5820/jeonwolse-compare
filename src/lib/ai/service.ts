import { getSource } from "@/content/checklists/sources";
import { buildContext, type AiContext } from "@/domain/ai/context";
import { PROMPT_VERSION, chatRequestSchema, explainRequestSchema } from "@/domain/ai/input";
import {
  modelOutputJsonSchema,
  parseTemplate,
  validateModelOutput,
  type ModelOutput,
  type ValidationFailure,
} from "@/domain/ai/output";
import { failureMessages, type AiFailure, type AiResult, type AiStatus, type AiSuccess } from "@/domain/ai/result";
import type { KvStore } from "@/lib/kv";
import { recordUsage, reserve } from "./limits";
import { buildChatPrompt, buildExplainPrompt } from "./prompt";
import type { AiProvider, ProviderResponse } from "./provider";

export type AiConfig = {
  enabled: boolean;
  dailyLimit: number;
  sessionHourlyLimit: number;
  maxOutputTokens: number;
  /** 전체 제한 시간(ms). 기본 25초 */
  totalTimeoutMs: number;
};

export type AiDeps = {
  provider: AiProvider | null;
  /** 주 모델이 일시 오류·시간 초과일 때 한 번 대신 호출할 예비 모델 */
  fallbackProvider?: AiProvider | null;
  kv: KvStore;
  config: AiConfig;
  now: () => Date;
  /** 개인정보 없는 운영 로그. 질문·답변 원문, 금액, 주소는 넘기지 않는다 */
  log: (entry: {
    mode: "explain" | "chat";
    status: AiStatus | "invalidRequest";
    latencyMs: number;
    promptVersion: string;
    model?: string;
    totalTokens?: number;
    detail?: string;
  }) => void;
  sleep?: (ms: number) => Promise<void>;
};

export type AiMeta = { sessionId: string; ipHash: string; signal: AbortSignal };

export type ServiceResponse = { http: number; body: AiResult | { status: "invalidRequest"; message: string } };

const RETRY_MIN_REMAINING_MS = 6000;
const CORRECTION_MIN_REMAINING_MS = 9000;
const FIRST_ATTEMPT_MAX_MS = 12_000;

const correctionHints: Record<ValidationFailure["reason"], string> = {
  schema: "지정된 JSON 구조(blocks, followUpQuestions)만 출력해야 합니다.",
  unknownFact: "CONTEXT의 facts에 있는 token만 글자 그대로 쓰고, factIds에는 그 id만 넣어야 합니다. 없는 id를 만들면 안 됩니다.",
  unknownCandidate: "후보는 CONTEXT의 candidates에 있는 {{cand:...}} 토큰만 써야 합니다.",
  unknownSource: "sourceIds에는 CONTEXT의 sources에 있는 id만 넣어야 합니다.",
  unknownChecklistItem: "checklistItemIds에는 CONTEXT의 checklist 항목 id만 넣어야 합니다.",
  brokenToken: "토큰은 {{fact:id}} 또는 {{cand:c1}} 형태를 정확히 지켜야 합니다.",
  unverifiedNumber: "본문에 숫자, 퍼센트, 한글로 풀어 쓴 금액·기간을 직접 쓰면 안 됩니다. 금액·기간·비율은 {{fact:...}} 토큰으로만 적고, 개수도 숫자로 쓰지 않습니다.",
  metricMismatch:
    "금액 토큰이 있는 문장마다 그 금액의 지표 이름을 CONTEXT의 meaning에 나온 말 그대로(입주 초기 필요 자기자금, 월 반복 현금지출, 실제 지출, 경제적 총비용, 기회비용, 예산, 이자) 넣어야 합니다. '실제 지출' 금액과 '경제적 총비용' 금액은 서로 다른 문장에 써야 합니다.",
  safetyClaim: "주택·계약의 안전, 보증 가입, 대출 승인, 권리관계 이상 유무를 판정하거나 확정하는 표현을 쓰면 안 됩니다.",
  containsUrl: "본문에 URL이나 사이트 주소를 쓰면 안 됩니다. 출처는 sourceIds에만 넣습니다.",
  checklistState: "다음에 할 일에는 checklist에서 stillToDo가 true인 항목만 넣어야 합니다.",
};

function failure(
  status: Exclude<AiStatus, "success">,
  requestId: string,
  ctx: AiContext,
  now: Date,
  override?: Partial<Pick<AiFailure, "message" | "retryable">>,
): AiFailure {
  return {
    status,
    requestId,
    contextFingerprint: ctx.fingerprint,
    calculationVersion: ctx.calculationVersion,
    promptVersion: PROMPT_VERSION,
    generatedAt: now.toISOString(),
    ...failureMessages[status],
    ...override,
  };
}

const httpFor: Record<AiStatus, number> = {
  success: 200,
  notConfigured: 503,
  rateLimited: 429,
  unavailable: 502,
  blocked: 200,
  invalidResponse: 200,
  cancelled: 499,
};

function toSuccess(output: ModelOutput, requestId: string, ctx: AiContext, model: string, now: Date): AiSuccess {
  const usedFacts = new Set<string>();
  const usedSources = new Set<string>();
  for (const block of output.blocks) {
    for (const id of block.factIds) usedFacts.add(id);
    for (const id of block.sourceIds) usedSources.add(id);
    for (const segment of parseTemplate(block.textTemplate)) if (segment.type === "fact") usedFacts.add(segment.id);
  }
  return {
    status: "success",
    requestId,
    contextFingerprint: ctx.fingerprint,
    calculationVersion: ctx.calculationVersion,
    promptVersion: PROMPT_VERSION,
    generatedAt: now.toISOString(),
    model,
    blocks: output.blocks,
    followUpQuestions: output.followUpQuestions,
    facts: ctx.facts.filter((f) => usedFacts.has(f.id)).map((f) => ({ id: f.id, display: f.display })),
    aliases: ctx.candidates.map((c) => ({ alias: c.alias, candidateId: c.candidateId })),
    sources: [...usedSources].flatMap((id) => {
      const source = getSource(id);
      return source ? [{ id: source.id, name: source.name, url: source.url }] : [];
    }),
  };
}

async function callModel(
  mode: "explain" | "chat",
  requestId: string,
  ctx: AiContext,
  prompt: { system: string; contents: { role: "user" | "model"; text: string }[] },
  meta: AiMeta,
  deps: AiDeps,
): Promise<ServiceResponse> {
  const started = Date.now();
  const done = (result: AiResult, extra: { totalTokens?: number; detail?: string } = {}): ServiceResponse => {
    deps.log({
      mode,
      status: result.status,
      latencyMs: Date.now() - started,
      promptVersion: PROMPT_VERSION,
      model: deps.provider?.model,
      ...extra,
    });
    return { http: httpFor[result.status], body: result };
  };

  if (!deps.config.enabled || !deps.provider) return done(failure("notConfigured", requestId, ctx, deps.now()));
  const provider = deps.provider;

  let reservation;
  try {
    reservation = await reserve(
      deps.kv,
      { sessionId: meta.sessionId, ipHash: meta.ipHash, requestId },
      { sessionHourlyLimit: deps.config.sessionHourlyLimit, dailyLimit: deps.config.dailyLimit },
      deps.now(),
    );
  } catch {
    // 한도 저장소를 쓸 수 없으면 한도 없이 호출하지 않는다.
    return done(failure("unavailable", requestId, ctx, deps.now()), { detail: "limitStore" });
  }
  if (!reservation.ok) {
    const message =
      reservation.reason === "duplicate" || reservation.reason === "inFlight"
        ? "같은 요청을 이미 처리하고 있어요. 답변이 도착할 때까지 잠시 기다려 주세요."
        : reservation.reason === "daily"
          ? "오늘 서비스 전체의 AI 요청 한도에 도달했어요. 내일 다시 이용해 주세요. 비용 비교와 체크리스트는 계속 쓸 수 있어요."
          : "한 시간 동안 보낼 수 있는 AI 요청을 모두 썼어요. 잠시 뒤에 다시 시도해 주세요.";
    return done(failure("rateLimited", requestId, ctx, deps.now(), { message, retryable: reservation.reason !== "daily" }), {
      detail: reservation.reason,
    });
  }

  const controller = new AbortController();
  const onClientAbort = () => controller.abort();
  meta.signal.addEventListener("abort", onClientAbort);
  if (meta.signal.aborted) controller.abort();
  const deadline = started + deps.config.totalTimeoutMs;
  const timer = setTimeout(() => controller.abort(), deps.config.totalTimeoutMs);
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));

  try {
    let response: ProviderResponse | null = null;
    let active: AiProvider = provider;
    let totalTokens = 0;
    // 일시적 429·5xx만, 남은 시간이 충분할 때 최대 1회 재시도한다. SDK 자동 재시도는 꺼 두었다.
    for (let attempt = 0; attempt < 2; attempt++) {
      const remaining = deadline - Date.now();
      if (attempt > 0) {
        if (remaining < RETRY_MIN_REMAINING_MS || controller.signal.aborted) break;
        await sleep(response?.status === "transient" && response.rateLimited ? 1500 : 500);
      }
      // 재시도는 예비 모델이 있으면 예비 모델로 한다. 첫 시도는 예비 모델에 쓸 시간을 남겨 둔다.
      active = attempt > 0 && deps.fallbackProvider ? deps.fallbackProvider : provider;
      const budget = Math.max(1000, deadline - Date.now());
      response = await active.generate({
        system: prompt.system,
        contents: prompt.contents,
        jsonSchema: modelOutputJsonSchema,
        maxOutputTokens: deps.config.maxOutputTokens,
        signal: controller.signal,
        timeoutMs: attempt === 0 && deps.fallbackProvider ? Math.min(budget, FIRST_ATTEMPT_MAX_MS) : budget,
      });
      if ("usage" in response) totalTokens += response.usage.totalTokens ?? 0;
      if (response.status !== "transient") break;
    }
    await recordUsage(deps.kv, totalTokens, deps.now()).catch(() => {});
    const usage: { totalTokens?: number } = { totalTokens: totalTokens || undefined };

    if (!response || response.status === "aborted" || (controller.signal.aborted && response.status !== "ok")) {
      return meta.signal.aborted
        ? done(failure("cancelled", requestId, ctx, deps.now()), usage)
        : done(failure("unavailable", requestId, ctx, deps.now(), { message: "AI 응답이 제한 시간 안에 오지 않았어요. 다시 시도해 주세요." }), {
            ...usage,
            detail: "timeout",
          });
    }
    switch (response.status) {
      case "blocked":
        return done(failure("blocked", requestId, ctx, deps.now()), usage);
      case "empty":
        return done(failure("unavailable", requestId, ctx, deps.now(), { message: "AI가 빈 답변을 보냈어요. 다시 시도해 주세요." }), {
          ...usage,
          detail: "empty",
        });
      case "fatal":
        return done(
          failure("unavailable", requestId, ctx, deps.now(), {
            message: "AI 서비스 설정에 문제가 있어 답변을 받지 못했어요. 비용 비교와 체크리스트는 계속 쓸 수 있어요.",
            retryable: false,
          }),
          { ...usage, detail: `fatal:${response.httpStatus ?? ""}` },
        );
      case "transient":
        return done(failure(response.rateLimited ? "rateLimited" : "unavailable", requestId, ctx, deps.now()), {
          ...usage,
          detail: `transient:${response.httpStatus ?? ""}`,
        });
    }

    let json: unknown;
    try {
      json = JSON.parse(response.text);
    } catch {
      return done(failure("invalidResponse", requestId, ctx, deps.now()), { ...usage, detail: "notJson" });
    }
    let validated = validateModelOutput(json, ctx);
    if (!validated.ok && deadline - Date.now() >= CORRECTION_MIN_REMAINING_MS && !controller.signal.aborted) {
      // 검증에 걸리면 어긴 규칙을 알려 주고 한 번만 다시 쓰게 한다. 다시 쓴 답도 같은 검증을 거친다.
      const firstReason = validated.reason;
      const second = await active.generate({
        system: prompt.system,
        contents: [
          ...prompt.contents,
          { role: "model", text: response.text.slice(0, 6000) },
          { role: "user", text: `방금 답변은 형식 규칙을 어겨 사용할 수 없습니다. ${correctionHints[firstReason]} 같은 내용을 규칙에 맞게 처음부터 다시 작성해 주세요.` },
        ],
        jsonSchema: modelOutputJsonSchema,
        maxOutputTokens: deps.config.maxOutputTokens,
        signal: controller.signal,
        timeoutMs: Math.max(1000, deadline - Date.now()),
      });
      if ("usage" in second) {
        usage.totalTokens = (usage.totalTokens ?? 0) + (second.usage.totalTokens ?? 0);
        await recordUsage(deps.kv, second.usage.totalTokens, deps.now()).catch(() => {});
      }
      if (second.status === "ok") {
        try {
          validated = validateModelOutput(JSON.parse(second.text), ctx);
        } catch {
          // 다시 쓴 답이 JSON이 아니면 첫 검증 결과를 그대로 둔다.
        }
      }
    }
    if (!validated.ok) {
      // 두 번 모두 검증에 걸리면 답변을 버리고 코드 기반 요약·안내로 넘긴다.
      return done(failure("invalidResponse", requestId, ctx, deps.now()), {
        ...usage,
        // 상세는 블록 위치와 참조 ID뿐이다. 답변 본문은 남기지 않는다.
        detail: `${validated.reason}:${validated.detail}`.slice(0, 120),
      });
    }
    return done(toSuccess(validated.output, requestId, ctx, active.model, deps.now()), usage);
  } finally {
    clearTimeout(timer);
    meta.signal.removeEventListener("abort", onClientAbort);
    await reservation.release().catch(() => {});
  }
}

function invalidRequest(mode: "explain" | "chat", deps: AiDeps, detail: string): ServiceResponse {
  deps.log({ mode, status: "invalidRequest", latencyMs: 0, promptVersion: PROMPT_VERSION, detail });
  return { http: 400, body: { status: "invalidRequest", message: "요청 형식이 올바르지 않아요." } };
}

export async function runExplain(body: unknown, meta: AiMeta, deps: AiDeps): Promise<ServiceResponse> {
  const parsed = explainRequestSchema.safeParse(body);
  if (!parsed.success) return invalidRequest("explain", deps, parsed.error.issues[0]?.path.join(".") ?? "");
  const request = parsed.data;
  const ctx = buildContext(request.comparison, {
    priority: request.priority,
    initialCashBudgetWon: request.initialCashBudgetWon,
    monthlyBudgetWon: request.monthlyBudgetWon,
  });
  return callModel("explain", request.requestId, ctx, buildExplainPrompt(ctx), meta, deps);
}

export async function runChat(body: unknown, meta: AiMeta, deps: AiDeps): Promise<ServiceResponse> {
  const parsed = chatRequestSchema.safeParse(body);
  if (!parsed.success) return invalidRequest("chat", deps, parsed.error.issues[0]?.path.join(".") ?? "");
  const request = parsed.data;
  if (request.selectedCandidateId && !request.comparison.candidates.some((c) => c.id === request.selectedCandidateId)) {
    return invalidRequest("chat", deps, "selectedCandidateId");
  }
  const ctx = buildContext(request.comparison, { selectedCandidateId: request.selectedCandidateId });
  return callModel("chat", request.requestId, ctx, buildChatPrompt(ctx, request.history, request.question), meta, deps);
}
