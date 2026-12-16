import type { MetadataRoute } from "next";

/** 홈과 사용 가이드만 색인하고, 개인 비교·리포트·API 경로는 막는다. */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: "*", allow: ["/$", "/guide"], disallow: ["/compare", "/report", "/checklist/", "/api/"] }],
  };
}
