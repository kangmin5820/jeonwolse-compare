import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "사용 가이드·개인정보 안내",
  description: "전월세 비교의 계산 방식, 데이터 저장 위치, AI 기능 사용 시 전송 범위를 안내합니다.",
};

export default function GuidePage() {
  return (
    <article className="mx-auto flex max-w-3xl flex-col gap-6">
      <h1 className="text-2xl font-bold">사용 가이드·개인정보 안내</h1>

      <section className="card">
        <h2 className="text-lg font-bold">무엇을 계산하나요</h2>
        <ul className="mt-2 list-disc pl-5 text-sm">
          <li>
            <strong>입주 초기 필요 자기자금</strong>: 보증금에서 대출을 뺀 내 돈 + 입주일까지 내는 일회성 비용
          </li>
          <li>
            <strong>월 반복 현금지출</strong>: 월세 + 관리비 + 별도 공과금 + 대출이자(대출액 × 연이율 ÷ 12)
          </li>
          <li>
            <strong>기간 실제 지출</strong>: 월 지출 × 비교 개월 수 + 일회성 비용. 돌려받는 보증금 원금은 넣지 않습니다.
          </li>
          <li>
            <strong>경제적 총비용</strong>: 실제 지출 + 자기자금 기회비용(내 돈 × 가정 수익률 × 기간). 기회비용은 실제로 나가는 돈이 아닙니다.
          </li>
        </ul>
        <p className="mt-2 text-sm text-muted">
          금리, 월세, 관리비가 기간 내내 같고, 기간이 끝나면 보증금을 전액 돌려받아 대출을 갚는다고 가정합니다. 대출은 만기일시상환만 지원하며, 금리와
          수익률은 직접 넣는 가정값입니다. 법정 중개보수 상한, 보증 가입 가능 여부, 대출 승인 여부는 계산하지 않습니다.
        </p>
      </section>

      <section className="card">
        <h2 className="text-lg font-bold">이 서비스가 하지 않는 일</h2>
        <p className="mt-2 text-sm">
          주택이나 계약이 안전한지 판정하지 않습니다. 체크리스트는 직접 확인한 내용을 기록하는 도구이고, 모두 점검했다는 표시는 입력한 확인사항을 끝냈다는
          뜻일 뿐입니다. 등기, 체납, 보증 조건은 공식 기관에서 직접 확인해 주세요.
        </p>
      </section>

      <section className="card">
        <h2 className="text-lg font-bold">데이터는 어디에 저장되나요</h2>
        <ul className="mt-2 list-disc pl-5 text-sm">
          <li>비교, 체크리스트 기록, AI 대화는 지금 쓰는 기기의 이 브라우저(IndexedDB)에만 저장됩니다. 회원가입이 없고 서버에 보관하지 않습니다.</li>
          <li>다른 기기나 브라우저에서 이어 쓰려면 비교 화면에서 JSON으로 내보낸 뒤 가져와야 합니다. 브라우저 데이터를 지우면 함께 사라집니다.</li>
          <li>이름, 주민등록번호, 계좌번호, 계약서 원본은 받지 않습니다. 주소는 선택 입력이며 메모에 민감한 정보를 적지 않는 것을 권합니다.</li>
          <li>홈 화면에서 비교별 삭제와 저장된 데이터 전체 삭제를 할 수 있습니다.</li>
          <li>사용 통계 도구는 연결되어 있지 않습니다. 도입하더라도 주소, 금액, 메모, 질문 내용은 수집하지 않습니다.</li>
        </ul>
      </section>

      <section className="card">
        <h2 className="text-lg font-bold">실거래 조회를 쓸 때</h2>
        <p className="mt-2 text-sm">
          아파트 전월세 실거래 조회를 누르면 입력한 시군구 지역코드(5자리)와 조회 기간만 서버를 거쳐 공공데이터포털(국토교통부 자료)로 전송됩니다. 상세
          주소나 금액은 보내지 않습니다. 조회 결과는 신고된 원거래 목록이며 특정 세대의 거래를 뜻하지 않습니다.
        </p>
      </section>

      <section className="card" id="ai">
        <h2 className="text-lg font-bold">AI 기능을 쓸 때</h2>
        <ul className="mt-2 list-disc pl-5 text-sm">
          <li>‘내 조건으로 설명 보기’나 챗봇 전송을 누를 때만 AI를 호출합니다.</li>
          <li>
            전송되는 것: 보증금·월세·관리비·공과금·대출·일회성 비용 같은 금액 입력, 비교 기간과 우선순위·예산, 체크리스트 항목별 확인 상태, 직접 쓴 질문과
            최근 대화 10개.
          </li>
          <li>전송되지 않는 것: 주소, 직접 지은 후보 이름, 체크리스트 메모, 계약일·입주일.</li>
          <li>
            전송된 내용은 서비스 서버를 거쳐 Google Gemini API로 전달됩니다. Google의 데이터 처리 조건은 이용 방식(무료·유료 등)에 따라 다르며, 운영자는
            공개 전에{" "}
            <a href="https://ai.google.dev/gemini-api/terms" target="_blank" rel="noopener noreferrer" className="underline">
              Gemini API 추가 이용약관
            </a>
            의 조건을 확인합니다. 서버는 질문과 답변 원문을 저장하지 않습니다.
          </li>
          <li>질문에 개인정보로 보이는 내용이 있으면 보내기 전에 가린 문장을 제안합니다. 자동 탐지라 놓칠 수 있으니 직접 한 번 더 확인해 주세요.</li>
          <li>금액, 순위, 차액은 계산 엔진이 만들고 AI는 문장만 씁니다. 검증을 통과하지 못한 답변은 표시하지 않습니다.</li>
          <li>AI 기능은 만 18세 이상만 사용할 수 있습니다.</li>
          <li>AI가 꺼져 있거나 한도에 도달해도 비용 비교, 체크리스트, 인쇄는 그대로 쓸 수 있습니다.</li>
        </ul>
      </section>

      <p>
        <Link href="/compare" className="btn btn-primary">
          비교 시작하기
        </Link>
      </p>
    </article>
  );
}
