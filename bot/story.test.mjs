import { describe, expect, it } from "vitest";
import { sourcesOf, story } from "./story.mjs";

const base = { away: "Army", home: "Duke", final: [70, 75], result: "away", f: { pm: 0.9, espn: 0.88, book: 0.9, dhr: null }, lp: 0.89, spent: 2, pnl: -2 };
const fill = (side, price, strat = "picks", cost = 2) => ({ strat, side, price, cost, pnl: -cost });

describe("why a game went the way it did", () => {
  it("calls a lost heavy favourite an upset and says nobody saw it coming when every forecaster agreed", () => {
    const s = story({ ...base, fills: [fill("home", 0.9)] });
    expect(s.tag).toBe("Upset");
    expect(s.tone).toBe("loss");
    expect(s.headline).toBe("Lost $2.00 backing Duke at 90¢.");
    expect(s.lines.join(" ")).toMatch(/still lose about 10% of the time/);
    expect(s.lines.join(" ")).toMatch(/Nobody saw it coming/);
    expect(s.lines[0]).toBe("The bot backed Duke at 90¢: the market was saying Duke wins 90% of the time.");
  });
  it("names the forecaster that warned when one had the winner favoured", () => {
    const s = story({ ...base, f: { pm: 0.7, espn: 0.45, book: 0.68 }, lp: null, fills: [fill("home", 0.7)] });
    expect(s.lines.join(" ")).toMatch(/Warning signs: ESPN's model had Army at 55%/);
    expect(s.lines.join(" ")).toMatch(/Closest call: ESPN's model/);
  });
  it("spots a blown lead from the price during the game", () => {
    const path = [[1, 0.6, null], [2, 0.65, 3], [3, 0.92, 12], [4, 0.3, -2], [5, 0.05, -6]];
    const s = story({ ...base, f: { pm: 0.6 }, lp: null, path, fills: [fill("home", 0.6)] });
    expect(s.tag).toBe("Blown lead");
    expect(s.lines.join(" ")).toMatch(/Duke got to 92% to win \(up 12\), then lost it/);
  });
  it("explains a lost longshot by how often such bets lose", () => {
    const s = story({ ...base, result: "home", f: { pm: 0.8 }, lp: null, fills: [fill("away", 0.2, "maker_join", 1)], pnl: -1 });
    expect(s.tag).toBe("Longshot");
    expect(s.lines.join(" ")).toMatch(/loses about 80% of the time/);
    expect(s.lines.join(" ")).toMatch(/coin flip on purpose/);
  });
  it("tells a win, an untraded game and a void apart", () => {
    expect(story({ ...base, result: "home", pnl: 0.2, fills: [{ ...fill("home", 0.9), pnl: 0.2 }] })).toMatchObject({ tag: "Favourite held", tone: "win" });
    expect(story({ ...base, fills: [] })).toMatchObject({ tag: "Upset", tone: "none" });
    expect(story({ ...base, result: "void", fills: [] }).tone).toBe("void");
  });
  it("lists only the forecasters a game has", () => {
    expect(sourcesOf(base).map(s => s.key)).toEqual(["pm", "espn", "book", "lp"]);
  });
});
