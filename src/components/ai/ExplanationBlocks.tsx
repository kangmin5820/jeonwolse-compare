"use client";

import Link from "next/link";
import { getChecklistItem } from "@/content/checklists/template";
import { parseTemplate, type AiBlock } from "@/domain/ai/output";
import { fixParticle } from "@/domain/ai/particle";
import type { AiSuccess } from "@/domain/ai/result";
import { useAppState } from "@/lib/storage/store";

const kindLabels: Record<AiBlock["kind"], string> = {
  comparison: "선택한 기준 비교",
  tradeoff: "초기 현금과 월 지출",
  missingInfo: "예산과 빠진 비용",
  nextAction: "다음에 확인할 일",
  answer: "답변",
};

type Props = {
  result: AiSuccess;
  /** 체크리스트 링크를 걸 후보. 없으면 첫 후보 */
  linkCandidateId?: string | null;
  showKind?: boolean;
};

/**
 * 검증된 블록을 그린다. 금액·기간·비율은 서버가 발급한 fact의 표시 문자열로,
 * 후보 이름은 브라우저에 있는 실제 이름으로 치환한다. 본문은 텍스트로만 넣는다(HTML 아님).
 */
export function ExplanationBlocks({ result, linkCandidateId, showKind = true }: Props) {
  const { comparison } = useAppState();
  const facts = new Map(result.facts.map((f) => [f.id, f.display]));
  const names = new Map(
    result.aliases.map((a) => [a.alias, comparison?.candidates.find((c) => c.id === a.candidateId)?.label ?? "삭제된 후보"]),
  );
  const sources = new Map(result.sources.map((s) => [s.id, s]));
  const targetId =
    linkCandidateId && comparison?.candidates.some((c) => c.id === linkCandidateId)
      ? linkCandidateId
      : comparison?.candidates.find((c) => result.aliases.some((a) => a.candidateId === c.id))?.id;

  return (
    <div className="flex flex-col gap-3">
      {result.blocks.map((block, index) => (
        <div key={index} className="print-break-avoid">
          {showKind && block.kind !== "answer" && <p className="text-xs font-bold text-muted">{kindLabels[block.kind]}</p>}
          <p className="whitespace-pre-wrap text-sm leading-relaxed">
            {parseTemplate(block.textTemplate).map((segment, i, all) => {
              if (segment.type === "text") {
                // 앞 토큰에 들어간 실제 이름·금액의 받침에 맞춰 조사를 고친다.
                const prev = all[i - 1];
                const word =
                  prev?.type === "cand" ? names.get(prev.alias) : prev?.type === "fact" ? facts.get(prev.id) : undefined;
                return <span key={i}>{word ? fixParticle(word, segment.value) : segment.value}</span>;
              }
              return segment.type === "fact" ? (
                <strong key={i} className="tabular-nums">
                  {facts.get(segment.id) ?? "(확인 불가)"}
                </strong>
              ) : (
                <span key={i} className="font-medium">
                  {names.get(segment.alias) ?? "후보"}
                </span>
              );
            })}
          </p>
          {(block.checklistItemIds.length > 0 || block.sourceIds.length > 0) && (
            <ul className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs">
              {targetId &&
                block.checklistItemIds.map((id) => {
                  const item = getChecklistItem(id);
                  if (!item) return null;
                  return (
                    <li key={`c-${id}`}>
                      <Link href={`/checklist/${targetId}#item-${id}`} className="text-accent-ink underline">
                        체크리스트: {item.title}
                      </Link>
                    </li>
                  );
                })}
              {block.sourceIds.map((id) => {
                const source = sources.get(id);
                if (!source) return null;
                return (
                  <li key={`s-${id}`}>
                    <a href={source.url} target="_blank" rel="noopener noreferrer" className="text-accent-ink underline">
                      출처: {source.name}
                    </a>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      ))}
    </div>
  );
}
