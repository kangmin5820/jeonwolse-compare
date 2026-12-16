/**
 * 채팅 입력에서 개인정보로 보이는 부분을 찾아 가린 문장을 제안한다(명세 16.5).
 * 패턴 기반이라 놓치는 경우가 있다. 화면에서 이 한계를 함께 안내한다.
 */
const patterns: { label: string; regex: RegExp; mask: string }[] = [
  { label: "주민등록번호", regex: /\d{6}\s*-\s*[1-4]\d{6}/g, mask: "[주민등록번호]" },
  { label: "전화번호", regex: /01[016789][-\s.]?\d{3,4}[-\s.]?\d{4}/g, mask: "[전화번호]" },
  { label: "이메일", regex: /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, mask: "[이메일]" },
  { label: "계좌·카드번호", regex: /\d{2,6}(?:[-\s]\d{2,6}){2,4}/g, mask: "[계좌번호]" },
  { label: "긴 숫자", regex: /\d{10,}/g, mask: "[번호]" },
  { label: "동·호수", regex: /\d{1,4}\s*동\s*\d{1,4}\s*호/g, mask: "[동·호수]" },
];

export type PiiScan = { found: string[]; masked: string };

export function scanPii(text: string): PiiScan {
  const found: string[] = [];
  let masked = text;
  for (const { label, regex, mask } of patterns) {
    const next = masked.replace(regex, mask);
    if (next !== masked) {
      found.push(label);
      masked = next;
    }
  }
  return { found, masked };
}
