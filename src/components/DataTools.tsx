"use client";

import { useRef, useState } from "react";
import { MAX_IMPORT_BYTES } from "@/lib/storage/transfer";
import { exportCurrent, importFromText, useAppState } from "@/lib/storage/store";

export function DataTools() {
  const { comparison, save } = useAppState();
  const fileRef = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  const onExport = () => {
    const json = exportCurrent();
    if (!json) return;
    if (save.status === "blocked") {
      setMessage({ kind: "error", text: "입력 오류를 고친 뒤 내보내 주세요." });
      return;
    }
    const url = URL.createObjectURL(new Blob([json], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "jeonwolse-compare.json";
    a.click();
    URL.revokeObjectURL(url);
    setMessage({ kind: "ok", text: "JSON 파일로 내보냈어요. AI 대화는 포함되지 않아요." });
  };

  const onImport = async (file: File) => {
    if (file.size > MAX_IMPORT_BYTES) {
      setMessage({ kind: "error", text: "파일이 1MB를 넘어 가져올 수 없어요. 기존 비교는 그대로예요." });
      return;
    }
    const result = await importFromText(await file.text());
    setMessage(
      result.ok
        ? { kind: "ok", text: "새 비교로 가져왔어요. 기존 비교는 홈의 목록에 그대로 있어요." }
        : { kind: "error", text: `${result.message} 기존 비교는 그대로예요.` },
    );
  };

  return (
    <section className="card no-print" aria-labelledby="data-tools-title">
      <h2 id="data-tools-title" className="font-bold">
        데이터 옮기기
      </h2>
      <p className="hint">비교는 이 기기의 이 브라우저에만 저장돼요. 다른 기기에서 쓰려면 JSON으로 내보낸 뒤 가져오세요.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className="btn" onClick={onExport} disabled={!comparison}>
          JSON 내보내기
        </button>
        <button type="button" className="btn" onClick={() => fileRef.current?.click()}>
          JSON 가져오기
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          className="sr-only"
          tabIndex={-1}
          aria-label="가져올 JSON 파일"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) void onImport(file);
          }}
        />
      </div>
      {message && (
        <p className={`mt-2 text-sm ${message.kind === "error" ? "error-text" : ""}`} role="status">
          {message.text}
        </p>
      )}
    </section>
  );
}
