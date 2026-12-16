"use client";

import { Skeleton } from "./Skeleton";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { getSource } from "@/content/checklists/sources";
import {
  checklistItems,
  relatedFieldLabels,
  stageLabels,
  stageOrder,
  type ChecklistItem,
} from "@/content/checklists/template";
import { getProgress, getState, reviewReason, setNote, setStatus, statusLabels } from "@/domain/checklist/state";
import { formatKoreanAmount } from "@/domain/cost/money";
import { checklistStatuses, type Candidate, type ChecklistStatus } from "@/domain/cost/schema";
import { track } from "@/lib/analytics";
import { updateCandidate, useAppState } from "@/lib/storage/store";
import { formatKst } from "@/lib/time";

const statusMark: Record<ChecklistStatus, string> = {
  unchecked: "○",
  inProgress: "◐",
  done: "✓",
  notApplicable: "—",
};

function ItemCard({ candidate, item }: { candidate: Candidate; item: ChecklistItem }) {
  const state = getState(candidate, item);
  const review = reviewReason(candidate, item);
  const [naOpen, setNaOpen] = useState(false);
  const [naReason, setNaReason] = useState(state.notApplicableReason);
  const [naError, setNaError] = useState(false);
  const base = `item-${item.id}`;

  const change = (status: ChecklistStatus, reason = "") => {
    updateCandidate(candidate.id, (c) => setStatus(c, item.id, status, new Date().toISOString(), reason));
    track({ name: "checklist_item_updated", status });
  };

  return (
    <li id={base} className={`card scroll-mt-4 ${review ? "border-warn" : ""}`}>
      <div className="flex flex-wrap items-start gap-2">
        <h3 className="min-w-0 flex-1 font-bold">
          <span aria-hidden="true" className="mr-1">
            {statusMark[state.status]}
          </span>
          {item.title}
        </h3>
        <span className="badge text-muted">{item.required ? "필수" : "선택"}</span>
        <span className={`badge ${state.status === "done" ? "text-accent-ink" : "text-muted"}`}>
          {statusLabels[state.status]}
        </span>
      </div>

      {review && (
        <div className="mt-2 rounded-lg bg-warn-soft p-2 text-sm text-warn" role="status">
          <p className="font-bold">다시 확인이 필요해요</p>
          <p>
            {review === "template"
              ? "확인 뒤에 이 항목의 안내 내용이 바뀌었어요."
              : `확인 뒤에 관련 입력(${item.relatedFields.map((f) => relatedFieldLabels[f]).join(", ")})이 바뀌었어요.`}{" "}
            이전 확인 기록은 그대로 남아 있습니다.
          </p>
          <button
            type="button"
            className="btn btn-sm mt-2"
            onClick={() => change(state.status, state.notApplicableReason)}
          >
            바뀐 내용으로 다시 확인했어요
          </button>
        </div>
      )}

      <dl className="mt-2 flex flex-col gap-1 text-sm">
        <div>
          <dt className="inline font-medium">왜 확인하나요 </dt>
          <dd className="inline text-muted">{item.reason}</dd>
        </div>
        <div>
          <dt className="inline font-medium">할 일 </dt>
          <dd className="inline">{item.action}</dd>
        </div>
        <div>
          <dt className="inline font-medium">공식 출처 </dt>
          <dd className="inline">
            {item.sourceIds.map((id, i) => {
              const source = getSource(id);
              if (!source) return null;
              return (
                <span key={id}>
                  {i > 0 && ", "}
                  <a href={source.url} target="_blank" rel="noopener noreferrer" className="text-accent-ink underline">
                    {source.name}
                  </a>
                </span>
              );
            })}
            <span className="text-muted"> (검토일 {item.reviewedAt})</span>
          </dd>
        </div>
      </dl>

      <div className="mt-3 flex flex-wrap gap-1" role="group" aria-label={`${item.title} 상태`}>
        {checklistStatuses.map((status) => (
          <button
            key={status}
            type="button"
            aria-pressed={state.status === status}
            className={`btn btn-sm ${state.status === status ? "is-on" : ""}`}
            onClick={() => {
              if (status === "notApplicable") {
                setNaOpen(true);
                return;
              }
              setNaOpen(false);
              if (status !== state.status) change(status);
            }}
          >
            <span aria-hidden="true">{statusMark[status]}</span> {statusLabels[status]}
          </button>
        ))}
      </div>

      {naOpen && (
        <div className="mt-2">
          <label htmlFor={`${base}-na`} className="field-label">
            해당 없는 이유
          </label>
          <input
            id={`${base}-na`}
            className="input"
            maxLength={500}
            value={naReason}
            aria-invalid={naError ? true : undefined}
            aria-describedby={naError ? `${base}-na-error` : undefined}
            onChange={(e) => {
              setNaReason(e.target.value);
              setNaError(false);
            }}
          />
          {naError && (
            <p id={`${base}-na-error`} className="error-text mt-1">
              이유를 적어 주세요.
            </p>
          )}
          <div className="mt-2 flex gap-2">
            <button
              type="button"
              className="btn btn-sm is-on"
              onClick={() => {
                if (naReason.trim() === "") {
                  setNaError(true);
                  document.getElementById(`${base}-na`)?.focus();
                  return;
                }
                change("notApplicable", naReason);
                setNaOpen(false);
              }}
            >
              해당 없음으로 저장
            </button>
            <button type="button" className="btn btn-sm" onClick={() => setNaOpen(false)}>
              취소
            </button>
          </div>
        </div>
      )}

      {state.status === "notApplicable" && !naOpen && (
        <p className="mt-2 text-sm text-muted">해당 없는 이유: {state.notApplicableReason}</p>
      )}

      <div className="mt-3">
        <label htmlFor={`${base}-note`} className="field-label">
          메모
        </label>
        <textarea
          id={`${base}-note`}
          className="input min-h-[4.5rem]"
          maxLength={2000}
          value={state.note}
          placeholder="확인한 내용을 적어 두세요. 주민등록번호·계좌번호는 적지 마세요."
          onChange={(e) => updateCandidate(candidate.id, (c) => setNote(c, item.id, e.target.value))}
        />
      </div>
      {state.checkedAt && <p className="hint mt-1">확인 시각 {formatKst(state.checkedAt)}</p>}
    </li>
  );
}

export function ChecklistView() {
  const params = useParams<{ candidateId: string }>();
  const { ready, comparison } = useAppState();
  const [onlyOpen, setOnlyOpen] = useState(false);

  if (!ready) {
    return (
      <Skeleton />
    );
  }
  const candidate = comparison?.candidates.find((c) => c.id === params.candidateId);
  if (!comparison || !candidate) {
    return (
      <div className="card">
        <h1 className="text-lg font-bold">이 후보를 찾을 수 없어요</h1>
        <p className="mt-1 text-sm text-muted">후보가 삭제됐거나 다른 비교의 주소일 수 있어요.</p>
        <Link href="/compare" className="btn btn-primary mt-3">
          비교로 돌아가기
        </Link>
      </div>
    );
  }

  const progress = getProgress(candidate);
  const required = checklistItems.filter((i) => i.required);
  const pendingRequired = required.filter((i) => {
    const s = getState(candidate, i);
    return s.needsReview || (s.status !== "done" && s.status !== "notApplicable");
  });

  return (
    <div className="flex flex-col gap-5">
      <div>
        <Link href="/compare" className="text-sm text-accent-ink underline">
          ← 비교로 돌아가기
        </Link>
        <h1 className="mt-1 text-xl font-bold">{candidate.label} 계약 체크리스트</h1>
        <p className="text-sm text-muted">
          보증금 {candidate.depositWon === null ? "미입력" : formatKoreanAmount(candidate.depositWon)} ·{" "}
          {candidate.leaseType === "jeonse"
            ? "전세"
            : `월세 ${candidate.monthlyRentWon === null ? "미입력" : formatKoreanAmount(candidate.monthlyRentWon)}`}
          {candidate.address?.display ? ` · ${candidate.address.display}` : ""}
        </p>
      </div>

      <section className="card" aria-label="진행 상황">
        <p className="font-bold" role="status">
          {progress.text}
        </p>
        <div
          className="mt-2 h-3 rounded bg-accent-soft"
          role="progressbar"
          aria-label="필수 확인 진행률"
          aria-valuemin={0}
          aria-valuemax={progress.requiredTotal}
          aria-valuenow={progress.requiredDone}
          aria-valuetext={progress.text}
        >
          <div
            className="h-3 bg-ink"
            style={{ width: `${progress.requiredTotal ? (progress.requiredDone / progress.requiredTotal) * 100 : 0}%` }}
          />
        </div>
        <p className="hint mt-2">
          전체 {progress.total}개 중 {progress.resolved}개 점검
          {progress.needsReview > 0 ? ` · 재확인 필요 ${progress.needsReview}개` : ""}
        </p>
        {progress.allChecked && <p className="mt-2 font-medium text-accent-ink">입력한 확인사항을 모두 점검했어요</p>}
        <p className="hint mt-1">이 목록은 직접 확인한 내용을 기록하는 도구예요. 모두 점검해도 주택이나 계약이 안전하다는 뜻은 아닙니다.</p>
        {pendingRequired.length > 0 && (
          <div className="mt-3">
            <p className="text-sm font-medium">먼저 볼 필수 항목</p>
            <ul className="mt-1 flex flex-wrap gap-1">
              {pendingRequired.map((item) => (
                <li key={item.id}>
                  <a href={`#item-${item.id}`} className="btn btn-sm">
                    {stageLabels[item.stage]} · {item.title}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      <div className="no-print flex flex-wrap items-center gap-2">
        <label className="flex min-h-[44px] items-center gap-2 text-sm">
          <input type="checkbox" className="size-5" checked={onlyOpen} onChange={(e) => setOnlyOpen(e.target.checked)} />
          아직 점검하지 않은 항목만 보기
        </label>
        <Link href="/report" className="btn btn-primary ml-auto">
          리포트로 인쇄하기
        </Link>
      </div>

      {stageOrder.map((stage) => {
        const items = checklistItems.filter((i) => i.stage === stage);
        const visible = items.filter((i) => {
          if (!onlyOpen) return true;
          const s = getState(candidate, i);
          return s.needsReview || (s.status !== "done" && s.status !== "notApplicable");
        });
        return (
          <section key={stage} aria-labelledby={`stage-${stage}`}>
            <h2 id={`stage-${stage}`} className="mb-2 text-lg font-bold">
              {stageLabels[stage]}
            </h2>
            {visible.length === 0 ? (
              <p className="text-sm text-muted">이 단계에서 남은 항목이 없어요.</p>
            ) : (
              <ul className="flex flex-col gap-3">
                {visible.map((item) => (
                  <ItemCard key={item.id} candidate={candidate} item={item} />
                ))}
              </ul>
            )}
          </section>
        );
      })}

    </div>
  );
}
