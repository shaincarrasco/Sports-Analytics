import { describe, expect, it } from "vitest";
import { homeIdxByNames } from "./team-match";
import { orderTokens } from "./book-data";
import { homeIdxByName } from "@/components/book/game-data";

describe("homeIdxByNames", () => {
  it("matches the same name exactly, and the bot's short names to Polymarket's full ones", () => {
    expect(homeIdxByNames(["LSU Tigers", "Houston Cougars"], "Houston", "LSU")).toBe(1);
    expect(homeIdxByNames(["Joanna Garland", "Lucie Nguyen Tan"], "Joanna Garland", "Lucie Nguyen Tan")).toBe(0);
    expect(homeIdxByNames(["Florida", "Florida St"], "Florida St", "Florida")).toBe(1);
  });

  it("never puts Michigan St on the Wolverines (the prefix collision)", () => {
    const o = ["Michigan State Spartans", "Michigan Wolverines"];
    expect(homeIdxByNames(o, "Michigan St", "Michigan")).toBe(0);
    expect(homeIdxByNames(o, "Michigan", "Michigan St")).toBe(1);
    expect(homeIdxByNames([...o].reverse(), "Michigan St", "Michigan")).toBe(1);
  });

  it("tells Ohio from Ohio St, Florida from Florida St, Texas from Texas A&M", () => {
    const ohio = ["Ohio Bobcats", "Ohio State Buckeyes"];
    expect(homeIdxByNames(ohio, "Ohio St", "Ohio")).toBe(1);
    expect(homeIdxByNames(ohio, "Ohio", "Ohio St")).toBe(0);
    const fl = ["Florida State Seminoles", "Florida Gators"];
    expect(homeIdxByNames(fl, "Florida", "Florida St")).toBe(1);
    expect(homeIdxByNames(fl, "Florida St", "Florida")).toBe(0);
    const tx = ["Texas Longhorns", "Texas A&M Aggies"];
    expect(homeIdxByNames(tx, "Texas A&M", "Texas")).toBe(1);
    expect(homeIdxByNames(tx, "Texas", "Texas A&M")).toBe(0);
    expect(homeIdxByNames(["Texas", "Texas A&M"], "Texas A&M", "Texas")).toBe(1);
  });

  it("tells Miami from Miami (OH) when Polymarket says so, and refuses when it doesn't", () => {
    expect(homeIdxByNames(["Miami Hurricanes", "Miami (OH) RedHawks"], "Miami (OH)", "Miami")).toBe(1);
    expect(homeIdxByNames(["Miami Hurricanes", "Miami (OH) RedHawks"], "Miami", "Miami (OH)")).toBe(0);
    // "Miami" fits both and "Miami OH" fits neither: no safe answer.
    expect(homeIdxByNames(["Miami Hurricanes", "Miami RedHawks"], "Miami OH", "Miami")).toBeNull();
  });

  it("matches tennis players by full name, surname or initial", () => {
    expect(homeIdxByNames(["Carlos Alcaraz", "Jannik Sinner"], "Sinner", "Alcaraz")).toBe(1);
    expect(homeIdxByNames(["Carlos Alcaraz", "Jannik Sinner"], "J. Sinner", "C. Alcaraz")).toBe(1);
    expect(homeIdxByNames(["Iga Świątek", "Aryna Sabalenka"], "Iga Swiatek", "Aryna Sabalenka")).toBe(0);
    expect(homeIdxByNames(["Alexander Zverev", "Mischa Zverev"], "Mischa Zverev", "Alexander Zverev")).toBe(1);
    // "Zverev" fits both, but "A. Zverev" only Alexander: so the home Zverev is Mischa.
    expect(homeIdxByNames(["Alexander Zverev", "Mischa Zverev"], "Zverev", "A. Zverev")).toBe(1);
    // Surnames alone, shared: no safe answer.
    expect(homeIdxByNames(["Alexander Zverev", "Mischa Zverev"], "Zverev", "Zverev Jr")).toBeNull();
  });

  it("returns null whenever the names don't settle it", () => {
    expect(homeIdxByNames(["A", "B"], "C", "D")).toBeNull();
    expect(homeIdxByNames(["Michigan State Spartans", "Michigan Wolverines"], "Michigan", "Michigan")).toBeNull();
    expect(homeIdxByNames(["Michigan State Spartans", "Michigan Wolverines"], "Michigan", "Wisconsin")).toBeNull();
    expect(homeIdxByNames(["Houston Cougars"], "Houston", "LSU")).toBeNull();
    expect(homeIdxByNames(["Florida Gators", "FAU Owls"], "Florida Atlantic", "Florida")).toBeNull();
    expect(homeIdxByNames(["Houston Cougars", "LSU Tigers"], "", "LSU")).toBeNull();
  });

  it("is what the lobby (orderTokens) and the game page (homeIdxByName) use", () => {
    const r = { tokens: ["T0", "T1"] as [string, string], outcomes: ["Michigan State Spartans", "Michigan Wolverines"] as [string, string] };
    expect(orderTokens({ home: "Michigan St", away: "Michigan", homeIdx: null }, r)).toEqual({ tokens: ["T0", "T1"], homeIdx: 0 });
    expect(orderTokens({ home: "Miami OH", away: "Miami", homeIdx: null }, { ...r, outcomes: ["Miami Hurricanes", "Miami RedHawks"] })).toBeNull();
    // The bot's homeIdx always wins over names.
    expect(orderTokens({ home: "Michigan St", away: "Michigan", homeIdx: 1 }, r)).toEqual({ tokens: ["T1", "T0"], homeIdx: 1 });
    expect(homeIdxByName(r.outcomes, "Michigan St", "Michigan")).toBe(0);
    expect(homeIdxByName(r.outcomes, "Ohio", "Ohio St")).toBeNull();
  });
});
