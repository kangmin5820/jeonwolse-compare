/**
 * 계약 체크리스트 콘텐츠(명세 5장). 문구는 이 파일에서만 관리한다.
 * 구체적인 신고 기한·금액 기준·보증 요건은 최신 공식 원문 확인 전이라 싣지 않고,
 * 일반 행동 안내와 원문 링크를 제공한다. 항목 문구를 바꾸면 version을 올린다.
 */
export type ChecklistStage = "beforeContract" | "contractDay" | "beforeBalance" | "afterMoveIn";

/** 값이 바뀌면 재확인이 필요한 후보 입력 */
export type RelatedField =
  | "address"
  | "housingType"
  | "areaM2"
  | "depositWon"
  | "monthlyRentWon"
  | "managementWon"
  | "contractDate"
  | "moveInDate";

export type ChecklistItem = {
  id: string;
  stage: ChecklistStage;
  title: string;
  reason: string;
  action: string;
  relatedFields: RelatedField[];
  sourceIds: string[];
  reviewedAt: string;
  version: number;
  required: boolean;
};

export const CHECKLIST_TEMPLATE_VERSION = 1;

export const stageOrder: ChecklistStage[] = ["beforeContract", "contractDay", "beforeBalance", "afterMoveIn"];

export const stageLabels: Record<ChecklistStage, string> = {
  beforeContract: "계약 전",
  contractDay: "계약 당일",
  beforeBalance: "잔금 전",
  afterMoveIn: "입주 후",
};

export const relatedFieldLabels: Record<RelatedField, string> = {
  address: "주소",
  housingType: "주택 유형",
  areaM2: "전용면적",
  depositWon: "보증금",
  monthlyRentWon: "월세",
  managementWon: "관리비",
  contractDate: "계약일",
  moveInDate: "입주일",
};

const reviewedAt = "2026-12-15";

export const checklistItems: ChecklistItem[] = [
  {
    id: "pre-market",
    stage: "beforeContract",
    title: "주변 임대차 거래",
    reason: "안내받은 보증금·월세가 주변 거래와 얼마나 다른지 알면 조건을 물어볼 근거가 생깁니다.",
    action: "같은 주택 유형과 비슷한 면적의 최근 거래를 보고, 차이가 있으면 중개사에게 이유를 물어보세요.",
    relatedFields: ["address", "housingType", "areaM2", "depositWon", "monthlyRentWon"],
    sourceIds: ["molit-rt"],
    reviewedAt,
    version: 1,
    required: false,
  },
  {
    id: "pre-building",
    stage: "beforeContract",
    title: "건축물 정보",
    reason: "공부상 용도와 면적이 안내받은 내용과 다르면 대출·보증·전입에 영향을 줄 수 있습니다.",
    action: "건축물대장의 용도·면적·주소를 안내받은 물건과 대조하세요.",
    relatedFields: ["address", "housingType", "areaM2"],
    sourceIds: ["eais"],
    reviewedAt,
    version: 1,
    required: true,
  },
  {
    id: "pre-registry",
    stage: "beforeContract",
    title: "소유자와 권리관계",
    reason: "계약 상대방이 실제 소유자인지, 보증금보다 앞서는 권리가 있는지는 등기사항증명서로 확인합니다.",
    action: "최신 등기사항증명서를 발급해 소유자와 권리관계를 확인하세요. 이해하기 어려운 내용은 전문가에게 물어보세요.",
    relatedFields: ["address", "depositWon"],
    sourceIds: ["iros", "molit-checklist"],
    reviewedAt,
    version: 1,
    required: true,
  },
  {
    id: "pre-landlord",
    stage: "beforeContract",
    title: "임대인 관련 확인",
    reason: "임대인의 세금 체납 등은 보증금 회수 순서에 영향을 줄 수 있습니다.",
    action: "체납 등 확인할 수 있는 정보와 열람 절차를 공식 안내에서 확인하고 필요한 서류를 요청하세요.",
    relatedFields: ["address", "depositWon"],
    sourceIds: ["hometax", "molit-checklist"],
    reviewedAt,
    version: 1,
    required: true,
  },
  {
    id: "pre-guarantee",
    stage: "beforeContract",
    title: "보증상품 확인",
    reason: "보증 가입 가능 여부와 조건은 물건과 계약 내용에 따라 달라지며, 보증기관만 확정할 수 있습니다.",
    action: "보증 가입을 원하면 계약 전에 보증기관에 이 물건과 계약 조건으로 가입할 수 있는지 문의하세요.",
    relatedFields: ["address", "housingType", "depositWon", "monthlyRentWon"],
    sourceIds: ["hug-checklist"],
    reviewedAt,
    version: 1,
    required: false,
  },
  {
    id: "pre-broker",
    stage: "beforeContract",
    title: "중개사 정보",
    reason: "등록된 중개사무소와 계약해야 중개 사고가 났을 때 정해진 절차를 이용할 수 있습니다.",
    action: "관할 기관 등 공식 조회 경로에서 중개사무소 등록 정보를 확인하세요.",
    relatedFields: [],
    sourceIds: ["junggu-checklist", "molit-checklist"],
    reviewedAt,
    version: 1,
    required: true,
  },
  {
    id: "day-parties",
    stage: "contractDay",
    title: "당사자·주소·금액",
    reason: "계약서 내용이 지금까지 확인한 내용과 한 글자라도 다르면 서명 전에 바로잡아야 합니다.",
    action: "신분증과 계약 상대방, 목적물 주소, 보증금, 월세, 계약 기간을 계약서와 대조하세요.",
    relatedFields: ["address", "depositWon", "monthlyRentWon", "contractDate"],
    sourceIds: ["molit-checklist", "junggu-checklist"],
    reviewedAt,
    version: 1,
    required: true,
  },
  {
    id: "day-proxy",
    stage: "contractDay",
    title: "대리 계약",
    reason: "소유자 본인이 아닌 사람과 계약하면 대리권이 있는지가 계약 효력과 연결됩니다.",
    action: "대리 계약이면 대리권을 증명하는 서류를 확인하세요. 본인과 직접 계약하면 '해당 없음'으로 표시하세요.",
    relatedFields: ["contractDate"],
    sourceIds: ["junggu-checklist"],
    reviewedAt,
    version: 1,
    required: false,
  },
  {
    id: "day-terms",
    stage: "contractDay",
    title: "관리비와 특약",
    reason: "말로 합의한 내용은 나중에 확인하기 어렵습니다.",
    action: "항목별 관리비, 수리 책임, 그 밖의 합의사항을 계약서에 적었는지 확인하세요.",
    relatedFields: ["managementWon", "contractDate"],
    sourceIds: ["molit-checklist"],
    reviewedAt,
    version: 1,
    required: true,
  },
  {
    id: "balance-registry",
    stage: "beforeBalance",
    title: "권리관계 재확인",
    reason: "계약 후 잔금 전 사이에 권리관계가 바뀔 수 있습니다.",
    action: "잔금 지급 직전에 등기사항증명서를 다시 발급해 계약 때와 달라진 점이 있는지 확인하세요.",
    relatedFields: ["address", "depositWon", "moveInDate"],
    sourceIds: ["iros"],
    reviewedAt,
    version: 1,
    required: true,
  },
  {
    id: "balance-handover",
    stage: "beforeBalance",
    title: "지급과 인도 준비",
    reason: "잔금 지급과 집 인도는 같은 날 이뤄지므로 미리 정해 두어야 차질이 없습니다.",
    action: "지급 계좌의 예금주, 인도 시각, 열쇠, 하자와 설비 상태를 확인하세요.",
    relatedFields: ["depositWon", "moveInDate"],
    sourceIds: ["junggu-checklist"],
    reviewedAt,
    version: 1,
    required: true,
  },
  {
    id: "after-report",
    stage: "afterMoveIn",
    title: "전입·확정일자·신고",
    reason: "전입신고와 확정일자, 임대차 신고는 요건과 기한이 정해져 있습니다.",
    action: "적용 요건과 기한, 절차를 공식 안내에서 확인한 뒤 진행하세요.",
    relatedFields: ["address", "depositWon", "monthlyRentWon", "moveInDate"],
    sourceIds: ["gov24", "rtms", "iros"],
    reviewedAt,
    version: 1,
    required: true,
  },
  {
    id: "after-guarantee",
    stage: "afterMoveIn",
    title: "보증 신청 진행",
    reason: "보증상품마다 신청 기한과 필요 서류가 다릅니다.",
    action: "선택한 보증상품의 신청 기한과 필요 서류를 보증기관에서 확인하고 신청하세요.",
    relatedFields: ["depositWon", "moveInDate"],
    sourceIds: ["hug-checklist"],
    reviewedAt,
    version: 1,
    required: false,
  },
  {
    id: "after-condition",
    stage: "afterMoveIn",
    title: "상태 기록",
    reason: "입주 시점의 상태를 남겨 두면 퇴거할 때 원상복구 범위를 정하기 쉽습니다.",
    action: "사진과 계량기 수치는 개인 기기에 보관하고, 여기에는 확인 여부와 메모만 남기세요.",
    relatedFields: ["moveInDate"],
    sourceIds: ["molit-checklist"],
    reviewedAt,
    version: 1,
    required: false,
  },
];

const byId = new Map(checklistItems.map((i) => [i.id, i]));

export function getChecklistItem(id: string): ChecklistItem | undefined {
  return byId.get(id);
}
