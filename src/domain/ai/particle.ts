/**
 * 토큰 자리에 실제 이름·금액이 들어간 뒤 바로 뒤따르는 조사를 받침에 맞게 고친다.
 * 모델은 토큰만 보고 쓰기 때문에 "A집와", "B집는" 같은 표기가 나올 수 있다.
 * 조사 뒤가 공백·문장부호일 때만 바꾸며, 한글로 끝나지 않는 말은 건드리지 않는다.
 */
const pairs: [withBatchim: string, withoutBatchim: string][] = [
  ["은", "는"],
  ["이", "가"],
  ["을", "를"],
  ["과", "와"],
  ["으로", "로"],
];

const PARTICLE = /^(으로|은|는|이|가|을|를|과|와|로)(?=[\s,.!?)]|$)/;

export function fixParticle(word: string, following: string): string {
  const last = word.charCodeAt(word.length - 1);
  if (Number.isNaN(last) || last < 0xac00 || last > 0xd7a3) return following;
  const jong = (last - 0xac00) % 28;
  const hasBatchim = jong !== 0;
  return following.replace(PARTICLE, (particle) => {
    const pair = pairs.find((p) => p.includes(particle));
    if (!pair) return particle;
    // 'ㄹ' 받침 뒤에는 '로'를 쓴다(서울로).
    if (pair[0] === "으로") return hasBatchim && jong !== 8 ? "으로" : "로";
    return hasBatchim ? pair[0] : pair[1];
  });
}
