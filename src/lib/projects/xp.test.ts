import { describe, expect, it } from "vitest";
import { affordability, cleanUrl, DEFAULT_TIERS, filterShelf, momentFor, moveItem, parseXp, windowProgress, windowSummary, type LedgerEntry } from "./xp";

describe("window summary", () => {
  const commitments = [
    { xp: 10, fulfilled: true },
    { xp: 20, fulfilled: false },
    { xp: 40, fulfilled: true },
  ];

  it("counts finished commitments and the XP earned and still to come", () => {
    expect(windowSummary(commitments, 50, null)).toEqual({
      total: 3,
      fulfilled: 2,
      remaining: 1,
      earned: 50,
      available: 70,
      bonus: 50,
      complete: false,
    });
  });

  it("adds the bonus to earned once the window is complete", () => {
    const all = commitments.map((c) => ({ ...c, fulfilled: true }));
    expect(windowSummary(all, 50, "2026-12-09T10:00:00Z")).toMatchObject({ fulfilled: 3, earned: 120, available: 0, complete: true });
  });

  it("handles an empty window", () => {
    expect(windowSummary([], 50, null)).toMatchObject({ total: 0, earned: 0, available: 50, complete: false });
  });
});

describe("inputs", () => {
  it("says how far a window has come, without a numbered name", () => {
    expect(windowProgress(3, 9)).toBe("3 of 9 projects completed");
    expect(windowProgress(0, 1)).toBe("0 of 1 project completed");
    expect(windowProgress(0, 0)).toBe("No projects yet");
  });

  it("moves a project up or down, staying inside the list", () => {
    expect(moveItem(["a", "b", "c"], 2, -1)).toEqual(["a", "c", "b"]);
    expect(moveItem(["a", "b", "c"], 0, 1)).toEqual(["b", "a", "c"]);
    expect(moveItem(["a", "b"], 0, -1)).toEqual(["a", "b"]);
  });

  it("reads whole-number XP within bounds", () => {
    expect(parseXp("20")).toBe(20);
    expect(parseXp(" 40 ")).toBe(40);
    expect(parseXp("0")).toBeNull();
    expect(parseXp("0", { allowZero: true })).toBe(0);
    expect(parseXp("2.5")).toBeNull();
    expect(parseXp("-5")).toBeNull();
    expect(parseXp("100001")).toBeNull();
    expect(parseXp(null)).toBeNull();
  });

  it("accepts only web links", () => {
    expect(cleanUrl("")).toBeNull();
    expect(cleanUrl("https://example.com/embosser")).toBe("https://example.com/embosser");
    expect(cleanUrl("http://example.com/")).toBe("http://example.com/");
    expect(cleanUrl("http://example.com/", { httpsOnly: true })).toBeUndefined();
    expect(cleanUrl("javascript:alert(1)")).toBeUndefined();
    expect(cleanUrl("not a url")).toBeUndefined();
  });

  it("says how far a reward is", () => {
    expect(affordability(80, 70)).toEqual({ affordable: true, short: 0 });
    expect(affordability(70, 70)).toEqual({ affordable: true, short: 0 });
    expect(affordability(52, 70)).toEqual({ affordable: false, short: 18 });
  });
});

describe("celebrations", () => {
  const entry = (kind: LedgerEntry["kind"], amount: number, label: string): LedgerEntry => ({
    id: label,
    kind,
    amount,
    label,
    windowId: "w1",
    createdAt: "2026-12-09T10:00:00Z",
  });
  const windows = [
    {
      id: "w1",
      name: "Winter",
      summary: windowSummary(
        [
          { xp: 20, fulfilled: true },
          { xp: 10, fulfilled: false },
        ],
        50,
        null,
      ),
    },
  ];

  it("celebrates XP earned for a project with a toast", () => {
    expect(momentFor([entry("project", 20, "Jacket")], windows, 20)).toEqual({
      kind: "xp",
      amount: 20,
      label: "Jacket",
      windowName: "Winter",
      fulfilled: 1,
      total: 2,
    });
  });

  it("celebrates a finished window over the project that finished it", () => {
    const done = [{ ...windows[0], summary: windowSummary([{ xp: 20, fulfilled: true }], 50, "2026-12-09T10:00:00Z") }];
    expect(momentFor([entry("project", 20, "Jacket"), entry("window", 50, "Winter complete")], done, 70)).toEqual({
      kind: "window",
      windowName: "Winter",
      bonus: 50,
      earned: 70,
      balance: 70,
    });
  });

  it("leaves the name out for an unnamed window", () => {
    const unnamed = [{ ...windows[0], name: null }];
    expect(momentFor([entry("project", 20, "Jacket")], unnamed, 20)).toMatchObject({ windowName: null, fulfilled: 1, total: 2 });
    expect(momentFor([entry("window", 50, "Commitment window complete")], unnamed, 70)).toMatchObject({ windowName: null });
  });

  it("celebrates nothing for reversals or spending", () => {
    expect(momentFor([entry("correction", -20, "Reopened: Jacket")], windows, 0)).toBeNull();
    expect(momentFor([entry("redemption", -70, "Embosser")], windows, 0)).toBeNull();
    expect(momentFor([], windows, 0)).toBeNull();
  });
});

describe("reward tiers", () => {
  it("start with the five tiers, cheapest first", () => {
    expect(DEFAULT_TIERS.map((t) => `${t.name} ${t.xpCost}`)).toEqual([
      "Little Indulgence 30",
      "Lovely Treat 60",
      "Special Treasure 100",
      "Luxury Reward 200",
      "Grand Reward 400",
    ]);
  });

  it("filter the shelf by tier and by what the balance covers", () => {
    const shelf = [
      { id: "a", tierKey: "lovely" as const, xpCost: 60 },
      { id: "b", tierKey: "lovely" as const, xpCost: 60 },
      { id: "c", tierKey: "special" as const, xpCost: 100 },
    ];
    expect(filterShelf(shelf, 80, { tier: "all", affordable: false }).map((r) => r.id)).toEqual(["a", "b", "c"]);
    expect(filterShelf(shelf, 80, { tier: "special", affordable: false }).map((r) => r.id)).toEqual(["c"]);
    expect(filterShelf(shelf, 80, { tier: "all", affordable: true }).map((r) => r.id)).toEqual(["a", "b"]);
    expect(filterShelf(shelf, 80, { tier: "special", affordable: true })).toEqual([]);
  });
});
