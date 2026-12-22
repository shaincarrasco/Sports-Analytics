import { describe, expect, it } from "vitest";
import { daysOf, matchLeg, mergeShots, parseShot, startOf, type Slate } from "./bet-shot";
import { legText, type Event } from "./my-parlays";

// What the on-device reader returned for a real Polymarket slip, stray icon characters included.
const TEXT = `10:49 \\ TRC 824
(IP Combo - 10 Markets 2
Cost To win 77.22X
$9.80 $756.75
& Crystal Palace vs. Sunderland AFC Today, 1:30 PM
~~ Crystal Palace To advance 61%
& Liverpool FC vs. AFC Bournemouth ~~ Today, 2:00 PM
3 Liverpool FC To advance 67%
S$ Miami (OH) vs. Bowling Green Today, 6:00 PM
A Miami (OH) To win 55%
Alabama vs. South Florida Today, 6:00 PM
en Alabama -5.5 Full Game Spread 58%
$* Mercyhurst vs. Northwestern Today, 7:00 PM
m Mercyhurst +20.5 Full Game Spread 67%
$* San Francisco vs. Texas State Today, 7:30PM
m- San Francisco +12.5 Full Game Spread 65%
S$» Memphis vs. Texas Today, 8:00 PM
- Texas To win 92%
- Memphis +19.5 Full Game Spread 66%
`;
const at = (h: number, m = 0) => new Date(2026, 11, 16, h, m).toISOString();
const ev = (id: string, start: string, away: [string, string, string], home: [string, string, string]): Event => {
  const side = ([name, short, place]: [string, string, string]) => ({ id: name, name, short, place, score: 0 });
  return { id, start, state: "pre", done: false, void: false, detail: "", home: side(home), away: side(away) };
};
const taken = new Date(2026, 11, 16, 10, 49);
const slates: Slate[] = [
  { league: "cbb", day: "2026-12-16", events: [
    ev("1", at(18), ["Miami (OH) RedHawks", "Miami OH", "Miami (OH)"], ["Bowling Green Falcons", "Bowling Green", "Bowling Green"]),
    ev("2", at(18), ["Alabama Crimson Tide", "Alabama", "Alabama"], ["South Florida Bulls", "South Florida", "South Florida"]),
    ev("3", at(19), ["Mercyhurst Lakers", "Mercyhurst", "Mercyhurst"], ["Northwestern Wildcats", "Northwestern", "Northwestern"]),
    ev("4", at(19, 30), ["San Francisco Dons", "San Francisco", "San Francisco"], ["Texas State Bobcats", "Texas St", "Texas State"]),
    ev("5", at(20), ["Memphis Tigers", "Memphis", "Memphis"], ["Texas Longhorns", "Texas", "Texas"]),
    ev("6", at(18), ["Alcorn State Braves", "Alcorn St", "Alcorn State"], ["Miami Hurricanes", "Miami", "Miami"]),
  ] },
  { league: "wcbb", day: "2026-12-16", events: [ev("9", at(13), ["Memphis Tigers", "Memphis", "Memphis"], ["Texas Longhorns", "Texas", "Texas"])] },
  { league: "efl", day: "2026-12-16", events: [
    ev("7", at(13, 30), ["Sunderland", "Sunderland", "Sunderland"], ["Crystal Palace", "C Palace", "Crystal Palace"]),
    ev("8", at(14), ["AFC Bournemouth", "Bournemouth", "AFC Bournemouth"], ["Liverpool", "Liverpool", "Liverpool"]),
  ] },
];

describe("reading a Polymarket slip", () => {
  const shot = parseShot(TEXT);
  it("gets the header and every leg's market, line and price", () => {
    expect(shot).toMatchObject({ markets: 10, stake: 9.8, pays: 756.75, multiple: 77.22 });
    expect(shot.legs.map(l => [l.market, l.line, l.price, l.time])).toEqual([
      ["advance", null, 0.61, "13:30"], ["advance", null, 0.67, "14:00"], ["ml", null, 0.55, "18:00"], ["spread", -5.5, 0.58, "18:00"],
      ["spread", 20.5, 0.67, "19:00"], ["spread", 12.5, 0.65, "19:30"], ["ml", null, 0.92, "20:00"], ["spread", 19.5, 0.66, "20:00"],
    ]);
  });
  it("finds each game and side on the schedule", () => {
    const m = shot.legs.map(l => matchLeg(l, slates, taken));
    expect(m.every(x => x.found)).toBe(true);
    expect(m.map(x => `${x.leg.league}${x.leg.event} ${legText(x.leg)}`)).toEqual([
      "efl7 C Palace to advance", "efl8 Liverpool to advance", "cbb1 Miami OH to win", "cbb2 Alabama −5.5",
      "cbb3 Mercyhurst +20.5", "cbb4 San Francisco +12.5", "cbb5 Texas to win", "cbb5 Memphis +19.5",
    ]);
  });
  it("keeps a leg it can't find, without guessing a game", () => {
    const x = matchLeg(shot.legs[2], slates.slice(2), taken);
    expect(x).toMatchObject({ found: false, leg: { event: "0", away: "Miami (OH)", home: "Bowling Green", pick: "away", price: 0.55 } });
  });
  it("reads totals, restores a dropped decimal point and fills in a missing payout", () => {
    const s = parseShot("Cost To win 2.5x\n$10.00\nDuke vs. Florida Tomorrow, 7:00 PM\nOver 145.5 Full Game Total 52%\nDuke -45 Spread 50%\nFlorida +205 Full Game Spread 60¢");
    expect(s).toMatchObject({ stake: 10, pays: 25 });
    expect(s.legs.map(l => [l.market, l.line, l.over, l.price])).toEqual([["total", 145.5, true, 0.52], ["spread", -45, null, 0.5], ["spread", 20.5, null, 0.6]]);
  });
  it("joins screenshots of one long slip without repeating a leg", () => expect(mergeShots([shot, shot]).legs).toHaveLength(8));
  it("works out start times from the day words", () => {
    expect(startOf({ time: "19:00", dayWord: "tomorrow" }, taken)).toEqual(new Date(2026, 11, 17, 19));
    expect(startOf({ time: "19:00", dayWord: "fri" }, taken)).toEqual(new Date(2026, 11, 18, 19));
    expect(startOf({ time: "19:00", dayWord: "dec 20" }, taken)).toEqual(new Date(2026, 11, 20, 19));
    expect(daysOf(shot.legs, taken)).toHaveLength(1);
  });
  it("finds nothing in a picture that isn't a slip", () => expect(parseShot("hello\nworld 50%").legs).toEqual([]));
});
