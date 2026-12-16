/**
 * 검토된 공식 출처 허용 목록. 화면과 AI 답변은 이 ID만 참조하고,
 * URL은 항상 이 파일에서 변환한다(모델이 URL을 직접 만들지 않는다).
 * reviewedAt은 주소 응답을 확인한 날짜다. 세부 기한·금액 기준은 싣지 않았다.
 */
export type OfficialSource = {
  id: string;
  name: string;
  url: string;
  note: string;
  reviewedAt: string;
};

export const SOURCES_REVIEWED_AT = "2026-12-15";

export const officialSources: OfficialSource[] = [
  {
    id: "molit-rt",
    name: "국토교통부 실거래가 공개시스템",
    url: "https://rt.molit.go.kr/",
    note: "주택 유형·지역별 전월세 실거래 조회",
    reviewedAt: SOURCES_REVIEWED_AT,
  },
  {
    id: "eais",
    name: "세움터(건축행정시스템)",
    url: "https://www.eais.go.kr/",
    note: "건축물대장 열람·발급",
    reviewedAt: SOURCES_REVIEWED_AT,
  },
  {
    id: "iros",
    name: "대법원 인터넷등기소",
    url: "https://www.iros.go.kr/",
    note: "등기사항증명서 열람·발급, 확정일자 관련 안내",
    reviewedAt: SOURCES_REVIEWED_AT,
  },
  {
    id: "gov24",
    name: "정부24",
    url: "https://www.gov.kr/",
    note: "전입신고 등 민원 신청과 안내",
    reviewedAt: SOURCES_REVIEWED_AT,
  },
  {
    id: "rtms",
    name: "국토교통부 부동산거래관리시스템",
    url: "https://rtms.molit.go.kr/",
    note: "주택 임대차 계약 신고 안내와 신청",
    reviewedAt: SOURCES_REVIEWED_AT,
  },
  {
    id: "hometax",
    name: "국세청 홈택스",
    url: "https://www.hometax.go.kr/",
    note: "임대인 미납국세 열람 등 절차 안내",
    reviewedAt: SOURCES_REVIEWED_AT,
  },
  {
    id: "hug-checklist",
    name: "HUG 주택도시보증공사 셀프 체크리스트 안내",
    url: "https://www.khug.or.kr/hug/web/ci/cc/cicc000021.jsp",
    note: "계약 단계별 확인 안내와 보증상품 문의 경로",
    reviewedAt: SOURCES_REVIEWED_AT,
  },
  {
    id: "molit-checklist",
    name: "국토교통부 전셋집 체크리스트 정책 안내",
    url: "https://www.korea.kr/news/policyNewsView.do?newsId=148958382",
    note: "계약 전후 확인 흐름",
    reviewedAt: SOURCES_REVIEWED_AT,
  },
  {
    id: "junggu-checklist",
    name: "부산 중구 전세계약 핵심체크",
    url: "https://www.bsjunggu.go.kr/index.junggu?menuCd=DOM_000000112003011002",
    note: "단계별 행동과 공식 조회 경로",
    reviewedAt: SOURCES_REVIEWED_AT,
  },
];

const byId = new Map(officialSources.map((s) => [s.id, s]));

export function getSource(id: string): OfficialSource | undefined {
  return byId.get(id);
}

export function isAllowedSourceId(id: string): boolean {
  return byId.has(id);
}
