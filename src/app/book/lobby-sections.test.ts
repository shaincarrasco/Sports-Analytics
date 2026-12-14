import { describe, expect, it } from "vitest";
import { board, sectionOf } from "./lobby-sections";

// 2026-12-13 3:00 PM Eastern.
const now = Date.parse("2026-12-13T20:00:00Z");
const ET = "America/New_York";
const at = (iso: string, status: "upcoming" | "live" | "final" = "upcoming") => ({ status, start: iso });

describe("lobby sections", () => {
  it("puts games under way in Live now, including a v1 upcoming game whose start has passed", () => {
    expect(sectionOf(at("2026-12-13T19:00:00Z", "live"), now, ET)).toBe("live");
    expect(sectionOf(at("2026-12-13T19:59:00Z"), now, ET)).toBe("live");
  });
  it("drops finals and games long past their start", () => {
    expect(sectionOf(at("2026-12-13T19:00:00Z", "final"), now, ET)).toBeNull();
    expect(sectionOf(at("2026-12-13T10:00:00Z", "live"), now, ET)).toBeNull();
  });
  it("splits the rest into the next 3 hours, later today, tomorrow and later, by the viewer's days", () => {
    expect(sectionOf(at("2026-12-13T22:59:00Z"), now, ET)).toBe("soon");
    expect(sectionOf(at("2026-12-14T03:30:00Z"), now, ET)).toBe("today"); // 10:30 PM Eastern
    expect(sectionOf(at("2026-12-14T05:30:00Z"), now, ET)).toBe("tomorrow"); // 12:30 AM Eastern on the 14th
    expect(sectionOf(at("2026-12-14T23:00:00Z"), now, ET)).toBe("tomorrow");
    expect(sectionOf(at("2026-12-16T23:00:00Z"), now, ET)).toBe("later");
    // 11:30 PM in Chicago is 12:30 AM in New York: today for one viewer, tomorrow for the other.
    expect(sectionOf(at("2026-12-14T05:30:00Z"), now, "America/Chicago")).toBe("today");
  });
  it("sorts each section by start", () => {
    const b = board([at("2026-12-13T22:00:00Z"), at("2026-12-13T21:00:00Z")], now, ET);
    expect(b.soon.map(g => g.start)).toEqual(["2026-12-13T21:00:00Z", "2026-12-13T22:00:00Z"]);
  });
});
