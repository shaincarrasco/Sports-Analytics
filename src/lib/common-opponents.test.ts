// Common opponents: matching, the head-to-head split, both comparison bases, totals and the film pick.
import { describe, expect, it } from "vitest";
import { commonHeadline, commonOpponents, EVEN_MARGIN, EVEN_PERF, filmSearch } from "./common-opponents";
import type { TeamGame, Venue } from "./types";

let n = 0;
/** A completed game from one team's side; perf null = the efficiency feed hasn't filled it in. */
function game(opp: string, pts: number, oppPts: number, venue: Venue = "H", perf: number | null = null, over: Partial<TeamGame> = {}): TeamGame {
  n++;
  return {
    id: `g${n}`, date: "2026-11-20T23:00:00.000Z", day: "2026-11-20", status: "final", venue,
    opp: opp.toUpperCase(), oppId: null, oppSlug: opp, oppRank: null, oppConf: null, d1: true, conf: false,
    pts, oppPts, result: pts > oppPts ? "W" : "L", wp: null, projPts: null, projOppPts: null,
    offEff: null, defEff: null, pace: null, perf, quad: null, ...over,
  };
}
const upcoming = (opp: string): TeamGame => ({ ...game(opp, 0, 0), status: "scheduled", pts: null, oppPts: null, result: null });
const run = (a: TeamGame[], b: TeamGame[], edge = 0) => commonOpponents(a, b, ["duke", "id:1"], ["kansas", "id:2"], edge);

describe("commonOpponents", () => {
  it("keeps only teams both sides have played, and only completed games", () => {
    const r = run([game("unc", 80, 70), game("army", 90, 50), upcoming("uconn")], [game("unc", 75, 70), upcoming("army"), game("uconn", 70, 60)]);
    expect(r.opponents.map(o => o.key)).toEqual(["unc"]);
  });

  it("matches by provider id when a slug is missing, and by name as a last resort", () => {
    const a = [game("x", 70, 60, "H", null, { oppSlug: null, oppId: "77" }), game("y", 70, 60, "H", null, { oppSlug: null, opp: "Tiny College" })];
    const b = [game("x", 70, 65, "H", null, { oppSlug: null, oppId: "77" }), game("y", 70, 65, "H", null, { oppSlug: null, opp: "tiny college" })];
    expect(run(a, b).opponents.map(o => o.key).sort()).toEqual(["id:77", "name:tiny college"]);
  });

  it("pulls games between the two teams out as meetings, never as a common opponent", () => {
    const r = run([game("kansas", 80, 75, "N"), game("unc", 70, 60)], [game("duke", 75, 80, "N"), game("unc", 70, 60)]);
    expect(r.opponents.map(o => o.key)).toEqual(["unc"]);
    expect(r.meetings).toHaveLength(1);
    expect(r.meetings[0]).toMatchObject({ pts: 80, oppPts: 75, result: "W" });
  });

  it("compares adjusted ratings when both sides have them", () => {
    const r = run([game("unc", 70, 68, "A", 20)], [game("unc", 90, 60, "H", 10)]);
    const o = r.opponents[0];
    // Kansas won by more, but Duke's road win rates better once opponent and site are accounted for.
    expect(o).toMatchObject({ basis: "perf", aPerf: 20, bPerf: 10, gap: 10, edge: "a" });
  });

  it("falls back to site-adjusted margin when a rating is missing", () => {
    // Duke +11 at UNC (+3.84 for the road) vs Kansas +10 at home (−3.84): 14.8 − 6.2 = 8.6.
    const o = run([game("unc", 74, 63, "A", null)], [game("unc", 80, 70, "H", 44)], 3.84).opponents[0];
    expect(o.basis).toBe("margin");
    expect(o.aSite).toBeCloseTo(14.8, 5);
    expect(o.bSite).toBeCloseTo(6.2, 5);
    expect(o.gap).toBeCloseTo(8.6, 5);
    expect(o.edge).toBe("a");
  });

  it("calls a comparison even inside the threshold", () => {
    expect(run([game("unc", 70, 60, "H", 10)], [game("unc", 70, 60, "H", 10 + EVEN_PERF - 0.1)]).opponents[0].edge).toBeNull();
    expect(run([game("unc", 70, 60, "N")], [game("unc", 70, 60 + EVEN_MARGIN - 1, "N")]).opponents[0].edge).toBeNull();
  });

  it("averages repeat meetings with the same opponent", () => {
    const o = run([game("unc", 80, 70, "H", 20), game("unc", 70, 72, "A", 8)], [game("unc", 75, 70, "N", 9)]).opponents[0];
    expect(o.a).toHaveLength(2);
    expect(o).toMatchObject({ aPerf: 14, aMargin: 4, edge: "a", sameSite: false });
  });

  it("flags same-site comparisons", () => {
    expect(run([game("unc", 70, 60, "A")], [game("unc", 70, 60, "A")]).opponents[0].sameSite).toBe(true);
  });

  it("sorts strongest opponent first, unranked last", () => {
    const r = run(
      [game("a", 70, 60, "H", null, { oppRank: 200 }), game("b", 70, 60, "H", null, { oppRank: null }), game("c", 70, 60, "H", null, { oppRank: 5 })],
      [game("a", 70, 60), game("b", 70, 60), game("c", 70, 60)],
    );
    expect(r.opponents.map(o => o.key)).toEqual(["c", "a", "b"]);
  });

  it("totals records once per game and averages once per opponent", () => {
    const r = run(
      [game("unc", 80, 70, "H", 20), game("unc", 60, 70, "A", 0), game("army", 90, 50, "H", 30)],
      [game("unc", 70, 75, "N", -5), game("army", 70, 60, "H", 35)],
    );
    expect(r.a).toMatchObject({ w: 2, l: 1, perf: 20, better: 1 }); // unc avg 10, army 30
    expect(r.b).toMatchObject({ w: 1, l: 1, perf: 15, better: 1 }); // unc −5, army 35
    expect(r.even).toBe(0);
  });

  it("leaves the totals' rating out unless every common opponent is rated", () => {
    expect(run([game("unc", 70, 60, "H", 10), game("army", 70, 60)], [game("unc", 70, 60, "H", 5), game("army", 70, 60)]).a.perf).toBeNull();
  });

  it("picks the biggest gap as the film to watch first, and none when everything is even", () => {
    const r = run([game("unc", 70, 60, "H", 30), game("army", 70, 60, "H", 10)], [game("unc", 70, 60, "H", 5), game("army", 70, 60, "H", 4)]);
    expect(r.watchFirst).toBe("unc");
    expect(run([game("unc", 70, 60, "H", 10)], [game("unc", 70, 60, "H", 11)]).watchFirst).toBeNull();
  });

  it("prefers a quality opponent for the film pick over a bigger gap against a bottom team", () => {
    const r = run(
      [game("good", 70, 60, "N", 30, { oppRank: 33 }), game("bad", 100, 55, "H", 27, { oppRank: 347 })],
      [game("good", 70, 60, "N", 20, { oppRank: 33 }), game("bad", 93, 32, "H", 66, { oppRank: 347 })],
    );
    expect(r.watchFirst).toBe("good");
    // With no ranked opponent that differs, it falls back to the biggest gap anywhere.
    expect(run([game("bad", 70, 60, "H", 30, { oppRank: 347 })], [game("bad", 70, 60, "H", 5, { oppRank: 347 })]).watchFirst).toBe("bad");
  });

  it("returns an empty report when nothing overlaps", () => {
    const r = run([game("unc", 70, 60)], [game("army", 70, 60)]);
    expect(r.opponents).toEqual([]);
    expect(commonHeadline(r, "Duke", "Kansas")).toBeNull();
  });
});

describe("commonHeadline", () => {
  it("names the opponent when there is only one", () => {
    expect(commonHeadline(run([game("unc", 70, 60, "H", 30)], [game("unc", 70, 60, "H", 5)]), "Duke", "Kansas")).toBe("Both have played UNC. Duke had the better showing.");
    expect(commonHeadline(run([game("unc", 70, 60, "H", 10)], [game("unc", 70, 60, "H", 11)]), "Duke", "Kansas")).toBe("Both have played UNC. The two showings were about even.");
  });

  it("counts better showings for each side, leader first", () => {
    const r = run(
      [game("unc", 70, 60, "H", 5), game("army", 70, 60, "H", 5), game("navy", 70, 60, "H", 30), game("yale", 70, 60, "H", 10)],
      [game("unc", 70, 60, "H", 20), game("army", 70, 60, "H", 20), game("navy", 70, 60, "H", 5), game("yale", 70, 60, "H", 11)],
    );
    expect(commonHeadline(r, "Duke", "Kansas")).toBe("Both have played 4 teams. Kansas had the better showing against 2, Duke against 1, about even against 1.");
  });

  it("says when it's a split or all even", () => {
    const split = run([game("unc", 70, 60, "H", 30), game("army", 70, 60, "H", 10)], [game("unc", 70, 60, "H", 5), game("army", 70, 60, "H", 20)]);
    expect(commonHeadline(split, "Duke", "Kansas")).toBe("Both have played 2 teams. Each had the better showing against 1.");
    const even = run([game("unc", 70, 60, "H", 10), game("army", 70, 60, "H", 10)], [game("unc", 70, 60, "H", 11), game("army", 70, 60, "H", 9)]);
    expect(commonHeadline(even, "Duke", "Kansas")).toBe("Both have played 2 teams. The showings were about even against all of them.");
  });
});

describe("filmSearch", () => {
  it("builds a dated YouTube search", () => {
    expect(filmSearch("Duke", "UConn", "2026-11-25")).toBe("https://www.youtube.com/results?search_query=Duke%20vs%20UConn%20Nov%2025%2C%202026%20basketball");
  });
});
