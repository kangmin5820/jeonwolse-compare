import { describe, expect, it } from "vitest";
import { fixParticle } from "./particle";

describe("조사 보정", () => {
  it("받침에 맞게 고친다", () => {
    expect(fixParticle("A집", "와 비교하면")).toBe("과 비교하면");
    expect(fixParticle("A집", "는 더 낮아요")).toBe("은 더 낮아요");
    expect(fixParticle("역삼 오피스텔", "이 더 낮아요")).toBe("이 더 낮아요");
    expect(fixParticle("우리 아파트", "이 더 낮아요")).toBe("가 더 낮아요");
    expect(fixParticle("13,800,000원", "를 냅니다")).toBe("을 냅니다");
    expect(fixParticle("B집", "로 정하면")).toBe("으로 정하면");
    expect(fixParticle("서울", "으로 가면")).toBe("로 가면");
  });

  it("조사가 아니거나 한글로 끝나지 않으면 그대로 둔다", () => {
    expect(fixParticle("A집", "의 보증금")).toBe("의 보증금");
    expect(fixParticle("A집", "이며 다른")).toBe("이며 다른");
    expect(fixParticle("Apt 3", "는 더 낮아요")).toBe("는 더 낮아요");
    expect(fixParticle("4%", "로 계산")).toBe("로 계산");
  });
});
