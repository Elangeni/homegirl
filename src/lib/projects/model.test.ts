import { describe, expect, it } from "vitest";
import { celebrationFor, goalKey, goalProgress, parseGoalSlots } from "./model";

describe("shopping goal slots", () => {
  it("reads one slot per line, with alternatives, crafts and statuses", () => {
    const { slots, problems } = parseGoalSlots(`
      1. Discovery Jacket for me (sewing)
      2. Trousers, pair 1 (sewing) OR Corduroy jeans for me (sewing)
      Cardigan (knitting) [Not started]
      Movie CAL (crochet) [in progress]
      Navy leather tote (leatherwork) [Completed]
      Socks
    `);
    expect(problems).toEqual([]);
    expect(slots.map((s) => s.position)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(slots[1].options).toEqual([
      { name: "Trousers, pair 1", craft: "sewing", status: "planned" },
      { name: "Corduroy jeans for me", craft: "sewing", status: "planned" },
    ]);
    expect(slots[3].options[0]).toEqual({ name: "Movie CAL", craft: "crochet", status: "in_progress" });
    expect(slots[4].options[0].status).toBe("completed");
    expect(slots[5].options[0]).toEqual({ name: "Socks", craft: "other", status: "planned" });
  });

  it("refuses unknown statuses instead of guessing", () => {
    expect(parseGoalSlots("Hat [almost done]").problems).toHaveLength(1);
  });
});

describe("shopping goal progress", () => {
  const slot = (...statuses: ("planned" | "in_progress" | "paused" | "completed")[]) => ({ projects: statuses.map((status) => ({ status })) });

  it("counts a slot once even when both alternatives are completed", () => {
    expect(goalProgress([slot("completed", "completed"), slot("planned")], 9)).toEqual({
      total: 2,
      required: 9,
      completed: 1,
      remaining: 8,
      reached: false,
    });
  });

  it("matches the original backlog: 1 of 9 done, 8 to go", () => {
    const backlog = [slot("completed"), slot("in_progress"), ...Array.from({ length: 13 }, () => slot("planned"))];
    expect(goalProgress(backlog, 9)).toMatchObject({ total: 15, completed: 1, remaining: 8, reached: false });
  });

  it("drops the credit when a completed project is reopened", () => {
    expect(goalProgress([slot("in_progress")], 1).completed).toBe(0);
  });

  it("is reached at the required count and never goes below zero remaining", () => {
    const done = Array.from({ length: 10 }, () => slot("completed"));
    expect(goalProgress(done, 9)).toMatchObject({ completed: 10, remaining: 0, reached: true });
  });

  it("keys goals by name", () => {
    expect(goalKey("Fabric & yarn: 60% of my backlog")).toBe("fabric-yarn-60-of-my-backlog");
  });
});

describe("celebrationFor", () => {
  const goal = (completed: number, required = 9, closedAt: string | null = null) => ({
    id: "g1",
    name: "Backlog",
    closedAt,
    progress: { total: 15, required, completed, remaining: Math.max(0, required - completed), reached: completed >= required },
  });

  it("celebrates a newly satisfied slot", () => {
    expect(celebrationFor([goal(1)], [goal(2)])).toEqual({ kind: "slot", goalName: "Backlog", completed: 2, required: 9 });
  });

  it("celebrates more when the goal is reached", () => {
    expect(celebrationFor([goal(8)], [goal(9)])).toEqual({ kind: "goal", goalName: "Backlog", completed: 9, required: 9 });
  });

  it("stays quiet when nothing in a goal changed (second alternative, unrelated project, reopening)", () => {
    expect(celebrationFor([goal(3)], [goal(3)])).toBeNull();
    expect(celebrationFor([goal(3)], [goal(2)])).toBeNull();
  });

  it("doesn't celebrate again past the goal, or for a closed goal", () => {
    expect(celebrationFor([goal(9)], [goal(10)])).toEqual({ kind: "slot", goalName: "Backlog", completed: 9, required: 9 });
    expect(celebrationFor([goal(1, 9, "2026-01-01")], [goal(2, 9, "2026-01-01")])).toBeNull();
  });
});
