"use client";

import Link from "next/link";
import { useState } from "react";

/** AI를 처음 쓸 때 성인 이용 확인과 전송 범위 안내를 받는다(명세 16.7). */
export function ConsentGate({ onAccept, onCancel }: { onAccept: () => void; onCancel?: () => void }) {
  const [checked, setChecked] = useState(false);
  return (
    <div className="rounded-xl border border-line bg-bg p-3 text-sm" role="group" aria-label="AI 사용 안내">
      <p className="font-bold">AI 기능을 쓰기 전에 확인해 주세요</p>
      <ul className="mt-1 list-disc pl-5">
        <li>보증금·월세·관리비·대출 조건 같은 금액 입력과 체크리스트 확인 상태, 직접 쓴 질문과 최근 대화가 서비스 서버를 거쳐 Google Gemini API로 전송됩니다.</li>
        <li>주소, 후보 이름, 체크리스트 메모는 전송하지 않습니다.</li>
        <li>금액과 순위는 계산 엔진이 만들고, AI는 설명만 합니다. AI는 주택이나 계약의 안전 여부를 판정하지 않습니다.</li>
        <li>AI 기능은 만 18세 이상만 사용할 수 있어요.</li>
      </ul>
      <label className="mt-2 flex min-h-[44px] items-center gap-2 font-medium">
        <input type="checkbox" className="size-5" checked={checked} onChange={(e) => setChecked(e.target.checked)} />
        만 18세 이상이며 위 전송 범위를 확인했어요
      </label>
      <div className="mt-1 flex flex-wrap items-center gap-2">
        <button type="button" className="btn btn-sm btn-primary" disabled={!checked} onClick={onAccept}>
          동의하고 계속
        </button>
        {onCancel && (
          <button type="button" className="btn btn-sm" onClick={onCancel}>
            취소
          </button>
        )}
        <Link href="/guide#ai" className="text-xs underline">
          자세한 안내
        </Link>
      </div>
    </div>
  );
}
