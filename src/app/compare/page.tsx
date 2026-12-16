import type { Metadata } from "next";
import { CompareView } from "@/components/CompareView";

// 개인 비교 화면은 검색엔진에 노출하지 않는다.
export const metadata: Metadata = { title: "후보 비교", robots: { index: false, follow: false } };

export default function ComparePage() {
  return <CompareView />;
}
