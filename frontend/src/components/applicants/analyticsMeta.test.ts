import { describe, expect, it } from "vitest";
import { noShowInsight, percent } from "./analyticsMeta";

const meetings = (confirmed: [number, number], unconfirmed: [number, number]) => ({
  held: 0, noShow: 0, cancelled: 0, moved: 0, noResult: 0,
  confirmed: { held: confirmed[0], noShow: confirmed[1] }, unconfirmed: { held: unconfirmed[0], noShow: unconfirmed[1] },
});

describe("сводка по подбору", () => {
  it("не делит на ноль", () => expect([percent(1, 3), percent(0, 0)]).toEqual(["33%", "—"]));
  it("сравнивает подтверждения, только когда данных хватает", () => {
    expect(noShowInsight(meetings([10, 2], [1, 1]))).toBeNull();
    expect(noShowInsight(meetings([9, 1], [3, 3]))).toContain("в 10% случаев, кто не подтвердил — в 50%");
  });
});
