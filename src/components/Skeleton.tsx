/** 로딩 중 자리 표시. 실제 화면의 블록 배치를 닮게 그린다. */
export function Skeleton({ lines = 3, label = "불러오는 중" }: { lines?: number; label?: string }) {
  return (
    <div role="status" aria-label={label} className="flex flex-col gap-6 py-4">
      <div className="skeleton h-7 w-2/5" />
      <div className="grid gap-6 md:grid-cols-2">
        {Array.from({ length: lines }, (_, i) => (
          <div key={i} className="flex flex-col gap-3 border-t border-line pt-5">
            <div className="skeleton h-4 w-1/3" />
            <div className="skeleton h-8 w-2/3" />
            <div className="skeleton h-2 w-full" />
          </div>
        ))}
      </div>
      <span className="sr-only">{label}</span>
    </div>
  );
}
