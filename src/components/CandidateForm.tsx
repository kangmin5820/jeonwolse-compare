"use client";

import Link from "next/link";
import { useState } from "react";
import type { CandidateResult } from "@/domain/cost/calc";
import {
  housingTypeLabels,
  housingTypes,
  managementIncludeOptions,
  oneTimeKindLabels,
  oneTimeTimingLabels,
  oneTimeTimings,
  type Candidate,
  type HousingType,
  type OneTimeTiming,
} from "@/domain/cost/schema";
import { track } from "@/lib/analytics";
import { cloneCandidate, removeCandidate, updateCandidate } from "@/lib/storage/store";
import { RateInput, WonInput } from "./fields";

type Props = {
  candidate: Candidate;
  result: CandidateResult | undefined;
  canAdd: boolean;
  canRemove: boolean;
  onCloned?: (id: string) => void;
};

export function fieldDomId(candidateId: string, field: string): string {
  return `c-${candidateId}-${field.replace(":", "-")}`;
}

export function CandidateForm({ candidate: c, result, canAdd, canRemove, onCloned }: Props) {
  const [label, setLabel] = useState(c.label);
  const [seenLabel, setSeenLabel] = useState(c.label);
  if (c.label !== seenLabel) {
    setSeenLabel(c.label);
    setLabel(c.label);
  }

  const patch = (p: Partial<Candidate>) => updateCandidate(c.id, (x) => ({ ...x, ...p }));
  const issue = (field: string) =>
    result?.status === "error" ? result.issues.find((i) => i.field === field)?.message : undefined;
  const fid = (field: string) => fieldDomId(c.id, field);
  const labelEmpty = label.trim() === "";

  return (
    <section className="panel flex flex-col gap-5" aria-label={`${c.label} 입력`}>
      <div>
        <label htmlFor={fid("label")} className="field-label">
          후보 이름
        </label>
        <input
          id={fid("label")}
          className="input"
          value={label}
          maxLength={40}
          aria-invalid={labelEmpty ? true : undefined}
          aria-describedby={labelEmpty ? `${fid("label")}-error` : undefined}
          onChange={(e) => {
            setLabel(e.target.value);
            const trimmed = e.target.value.trim();
            if (trimmed) {
              setSeenLabel(trimmed);
              patch({ label: trimmed });
            }
          }}
          onBlur={() => labelEmpty && setLabel(c.label)}
        />
        {labelEmpty && (
          <p id={`${fid("label")}-error`} className="error-text mt-1">
            이름을 입력해 주세요.
          </p>
        )}
      </div>

      <fieldset className="flex flex-col gap-3">
        <legend className="mb-2 text-sm font-bold">1. 집과 계약 조건</legend>
        <div>
          <label htmlFor={fid("housingType")} className="field-label">
            주택 유형
          </label>
          <select
            id={fid("housingType")}
            className="input"
            value={c.housingType}
            onChange={(e) => patch({ housingType: e.target.value as HousingType })}
          >
            {housingTypes.map((t) => (
              <option key={t} value={t}>
                {housingTypeLabels[t]}
              </option>
            ))}
          </select>
        </div>
        <div role="radiogroup" aria-label="계약 형태" className="grid grid-cols-2 gap-2">
          {(
            [
              ["jeonse", "전세"],
              ["monthly", "월세·반전세"],
            ] as const
          ).map(([value, text]) => (
            <label
              key={value}
              className={`btn ${c.leaseType === value ? "is-on" : ""}`}
            >
              <input
                type="radio"
                className="sr-only"
                name={fid("leaseType")}
                checked={c.leaseType === value}
                onChange={() =>
                  patch(
                    value === "jeonse"
                      ? { leaseType: "jeonse", monthlyRentWon: 0 }
                      : { leaseType: "monthly", monthlyRentWon: c.monthlyRentWon === 0 ? null : c.monthlyRentWon },
                  )
                }
              />
              {text}
            </label>
          ))}
        </div>
        <WonInput
          id={fid("depositWon")}
          label="보증금"
          value={c.depositWon}
          onCommit={(v) => patch({ depositWon: v })}
          error={issue("depositWon")}
          hint="계약금은 보증금에 포함돼요. 따로 더하지 마세요."
        />
        {c.leaseType === "monthly" && (
          <WonInput
            id={fid("monthlyRentWon")}
            label="월세"
            value={c.monthlyRentWon}
            onCommit={(v) => patch({ monthlyRentWon: v })}
            error={issue("monthlyRentWon")}
          />
        )}
      </fieldset>

      <fieldset className="flex flex-col gap-3">
        <legend className="mb-2 text-sm font-bold">2. 관리비와 공과금</legend>
        <WonInput
          id={fid("managementWon")}
          label="월 관리비"
          value={c.managementWon}
          onCommit={(v) => patch({ managementWon: v })}
          error={issue("managementWon")}
          hint="없으면 0, 아직 모르면 비워 두세요."
        />
        <div>
          <p className="field-label" id={`${fid("includes")}-label`}>
            관리비에 포함된 항목
          </p>
          <div className="flex flex-wrap gap-2" role="group" aria-labelledby={`${fid("includes")}-label`}>
            {managementIncludeOptions.map((option) => {
              const checked = c.managementIncludes.includes(option);
              return (
                <label
                  key={option}
                  className={`btn btn-sm ${checked ? "is-on" : ""}`}
                >
                  <input
                    type="checkbox"
                    className="sr-only"
                    checked={checked}
                    onChange={() =>
                      patch({
                        managementIncludes: checked
                          ? c.managementIncludes.filter((x) => x !== option)
                          : [...c.managementIncludes, option],
                      })
                    }
                  />
                  <span aria-hidden="true">{checked ? "✓ " : ""}</span>
                  {option}
                </label>
              );
            })}
          </div>
        </div>
        <WonInput
          id={fid("utilitiesWon")}
          label="별도 공과금 (월)"
          value={c.utilitiesWon}
          onCommit={(v) => patch({ utilitiesWon: v })}
          error={issue("utilitiesWon")}
          hint={
            c.managementIncludes.length > 0
              ? `관리비에 포함된 ${c.managementIncludes.join("·")}은 빼고 입력하세요.`
              : "관리비에 포함된 항목은 여기에 다시 넣지 마세요."
          }
        />
      </fieldset>

      <fieldset className="flex flex-col gap-3">
        <legend className="mb-2 text-sm font-bold">3. 보증금 대출</legend>
        <label className="flex min-h-[44px] items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="size-5"
            checked={c.loanEnabled}
            onChange={(e) => patch({ loanEnabled: e.target.checked })}
          />
          보증금 대출을 사용해요
        </label>
        <p className="hint">만기에 원금을 한 번에 갚는 방식(만기일시상환)만 계산해요. 다른 상환 방식은 아직 지원하지 않습니다.</p>
        {c.loanEnabled && (
          <>
            <WonInput
              id={fid("loanPrincipalWon")}
              label="대출액"
              value={c.loanPrincipalWon}
              onCommit={(v) => patch({ loanPrincipalWon: v })}
              error={issue("loanPrincipalWon")}
            />
            <RateInput
              id={fid("loanAnnualRateBp")}
              label="대출 연이율"
              value={c.loanAnnualRateBp}
              onCommit={(v) => patch({ loanAnnualRateBp: v })}
              error={issue("loanAnnualRateBp")}
              hint="직접 넣는 가정값이에요. 은행 승인 금리가 아닙니다."
              compact
            />
          </>
        )}
      </fieldset>

      <fieldset className="flex flex-col gap-3">
        <legend className="mb-2 text-sm font-bold">4. 한 번만 내는 비용</legend>
        <p className="hint">받은 견적을 그대로 입력하세요. 없으면 0, 모르면 비워 두세요.</p>
        {c.oneTimeCosts.map((cost) => (
          <div key={cost.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
            <WonInput
              id={fid(`oneTime:${cost.id}`)}
              label={oneTimeKindLabels[cost.kind]}
              value={cost.amountWon}
              onCommit={(v) =>
                patch({ oneTimeCosts: c.oneTimeCosts.map((x) => (x.id === cost.id ? { ...x, amountWon: v } : x)) })
              }
              error={issue(`oneTime:${cost.id}`)}
            />
            <div>
              <label htmlFor={`${fid(`oneTime:${cost.id}`)}-timing`} className="field-label">
                지급 시점
              </label>
              <select
                id={`${fid(`oneTime:${cost.id}`)}-timing`}
                className="input"
                value={cost.timing}
                onChange={(e) =>
                  patch({
                    oneTimeCosts: c.oneTimeCosts.map((x) =>
                      x.id === cost.id ? { ...x, timing: e.target.value as OneTimeTiming } : x,
                    ),
                  })
                }
              >
                {oneTimeTimings.map((t) => (
                  <option key={t} value={t}>
                    {oneTimeTimingLabels[t]}
                  </option>
                ))}
              </select>
            </div>
          </div>
        ))}
      </fieldset>

      <details>
        <summary className="cursor-pointer py-2 text-sm font-bold">선택 정보 (주소·면적·날짜)</summary>
        <div className="mt-2 flex flex-col gap-3">
          <p className="hint">비용 계산에는 쓰지 않아요. 체크리스트에서 값이 바뀌면 다시 확인하도록 알려 주는 데 씁니다.</p>
          <div>
            <label htmlFor={fid("address")} className="field-label">
              주소
            </label>
            <input
              id={fid("address")}
              className="input"
              maxLength={200}
              autoComplete="off"
              value={c.address?.display ?? ""}
              onChange={(e) =>
                patch({ address: e.target.value ? { ...c.address, display: e.target.value } : undefined })
              }
            />
          </div>
          <div>
            <label htmlFor={fid("areaM2")} className="field-label">
              전용면적 (㎡)
            </label>
            <input
              id={fid("areaM2")}
              className="input max-w-[9rem]"
              type="number"
              inputMode="decimal"
              min={1}
              max={10000}
              step="0.01"
              value={c.areaM2 ?? ""}
              onChange={(e) => {
                const n = e.target.valueAsNumber;
                patch({ areaM2: Number.isFinite(n) && n > 0 && n <= 10000 ? n : undefined });
              }}
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor={fid("contractDate")} className="field-label">
                계약일
              </label>
              <input
                id={fid("contractDate")}
                className="input"
                type="date"
                value={c.contractDate ?? ""}
                onChange={(e) => patch({ contractDate: e.target.value || undefined })}
              />
            </div>
            <div>
              <label htmlFor={fid("moveInDate")} className="field-label">
                입주일
              </label>
              <input
                id={fid("moveInDate")}
                className="input"
                type="date"
                value={c.moveInDate ?? ""}
                onChange={(e) => patch({ moveInDate: e.target.value || undefined })}
              />
            </div>
          </div>
        </div>
      </details>

      <div className="flex flex-wrap gap-2 border-t border-line pt-4">
        <Link
          href={`/checklist/${c.id}`}
          className="btn flex-1 font-bold"
          onClick={() => track({ name: "checklist_opened" })}
        >
          이 집 계약 확인하기
        </Link>
        <button
          type="button"
          className="btn"
          disabled={!canAdd}
          onClick={() => {
            const id = cloneCandidate(c.id);
            if (id) onCloned?.(id);
          }}
        >
          복제
        </button>
        <button type="button" className="btn btn-danger" disabled={!canRemove} onClick={() => removeCandidate(c.id)}>
          삭제
        </button>
      </div>
    </section>
  );
}
