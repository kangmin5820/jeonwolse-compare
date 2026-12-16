"use client";

import { useState, type ReactNode } from "react";
import {
  bpToPercentText,
  formatKoreanAmount,
  parseManwon,
  parsePercentToBp,
  wonToManwonText,
  type ParseResult,
} from "@/domain/cost/money";

type NumericProps = {
  id: string;
  label: string;
  value: number | null;
  /** 유효한 값 또는 비움(null)만 올린다. 편집 중인 잘못된 문자열은 올리지 않는다. */
  onCommit: (value: number | null) => void;
  hint?: ReactNode;
  /** 계산 엔진이 알려준 필드 오류 */
  error?: string;
  placeholder?: string;
  compact?: boolean;
};

const reasonText: Record<"invalid" | "range" | "precision", { won: string; rate: string }> = {
  invalid: { won: "0 이상의 숫자만 입력해 주세요.", rate: "0 이상의 숫자만 입력해 주세요." },
  range: { won: "1조 원 이하로 입력해 주세요.", rate: "0~100% 사이로 입력해 주세요." },
  precision: { won: "원 단위 미만은 입력할 수 없어요.", rate: "소수 둘째 자리까지 입력해 주세요." },
};

function NumericInput({
  id,
  label,
  value,
  onCommit,
  hint,
  error,
  placeholder,
  compact,
  kind,
}: NumericProps & { kind: "won" | "rate" }) {
  const toText = kind === "won" ? wonToManwonText : bpToPercentText;
  const parse: (t: string) => ParseResult<number> = kind === "won" ? parseManwon : parsePercentToBp;
  const [text, setText] = useState(() => toText(value));
  const [focused, setFocused] = useState(false);
  const [seen, setSeen] = useState(value);
  const [localError, setLocalError] = useState<string | null>(null);

  // 바깥에서 값이 바뀌면(불러오기·실행 취소 등) 편집 중이 아닐 때만 화면 문자열을 맞춘다.
  if (value !== seen) {
    setSeen(value);
    if (!focused) {
      setText(toText(value));
      setLocalError(null);
    }
  }

  const shownError = localError ?? error ?? null;
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const describedBy = [hint || (kind === "won" && value !== null) ? hintId : null, shownError ? errorId : null]
    .filter(Boolean)
    .join(" ");

  return (
    <div>
      <label htmlFor={id} className="field-label">
        {label}
      </label>
      <div className="flex items-center gap-2">
        <input
          id={id}
          className={`input ${compact ? "max-w-[9rem]" : ""}`}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          value={text}
          placeholder={placeholder}
          aria-invalid={shownError ? true : undefined}
          aria-describedby={describedBy || undefined}
          onFocus={() => setFocused(true)}
          onChange={(e) => {
            const next = e.target.value;
            setText(next);
            const result = parse(next);
            if (result.ok) {
              setLocalError(null);
              setSeen(result.value);
              onCommit(result.value);
            } else if (result.reason === "empty") {
              // 지우는 도중에는 결과를 건드리지 않고, 포커스를 떠날 때 비움으로 확정한다.
              setLocalError(null);
            } else {
              setLocalError(reasonText[result.reason][kind]);
            }
          }}
          onBlur={() => {
            setFocused(false);
            const result = parse(text);
            if (result.ok) {
              setText(toText(result.value));
            } else if (result.reason === "empty") {
              setSeen(null);
              if (value !== null) onCommit(null);
            }
          }}
        />
        <span className="shrink-0 text-sm text-muted" aria-hidden="true">
          {kind === "won" ? "만 원" : "%"}
        </span>
      </div>
      {(hint || (kind === "won" && value !== null)) && (
        <p id={hintId} className="hint mt-1">
          {kind === "won" && value !== null && <span className="font-medium text-ink">{formatKoreanAmount(value)}</span>}
          {kind === "won" && value !== null && hint ? " · " : ""}
          {hint}
        </p>
      )}
      {shownError && (
        <p id={errorId} className="error-text mt-1">
          {shownError}
        </p>
      )}
    </div>
  );
}

/** 만 원 단위로 입력받아 원 단위 정수로 올린다. */
export function WonInput(props: NumericProps) {
  return <NumericInput {...props} kind="won" />;
}

/** 퍼센트로 입력받아 bp 정수로 올린다. */
export function RateInput(props: NumericProps) {
  return <NumericInput {...props} kind="rate" />;
}
