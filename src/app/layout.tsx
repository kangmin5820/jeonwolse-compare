import type { Metadata, Viewport } from "next";
import { AppShell } from "@/components/AppShell";
import "./globals.css";


export const metadata: Metadata = {
  title: { default: "전월세 비교", template: "%s · 전월세 비교" },
  description: "전세와 월세 후보의 입주 현금, 월 지출, 기간 총비용을 같은 기준으로 비교하고 계약 전 확인사항을 관리합니다.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ko" className="h-full antialiased">
      <body className="min-h-full flex flex-col">
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
