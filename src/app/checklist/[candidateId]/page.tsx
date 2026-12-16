import type { Metadata } from "next";
import { Suspense } from "react";
import { ChecklistView } from "@/components/ChecklistView";

export const metadata: Metadata = { title: "계약 체크리스트", robots: { index: false, follow: false } };

export default function ChecklistPage() {
  return (
    <Suspense fallback={<p className="py-10 text-center text-muted">불러오는 중…</p>}>
      <ChecklistView />
    </Suspense>
  );
}
