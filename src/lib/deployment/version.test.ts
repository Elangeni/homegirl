import { describe, expect, it } from "vitest";
import { isNewDeployment } from "./version";

describe("isNewDeployment", () => {
  it("reloads when the live deployment differs", () => {
    expect(isNewDeployment("dpl_old", "dpl_new")).toBe(true);
  });
  it("stays put on the same deployment", () => {
    expect(isNewDeployment("dpl_same", "dpl_same")).toBe(false);
  });
  it("never reloads when either side is unknown", () => {
    expect(isNewDeployment("", "dpl_new")).toBe(false);
    expect(isNewDeployment("dpl_old", "")).toBe(false);
    expect(isNewDeployment("dpl_old", undefined)).toBe(false);
    expect(isNewDeployment("dpl_old", { id: "x" })).toBe(false);
  });
});
