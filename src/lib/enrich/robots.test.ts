import { describe, expect, it } from "vitest";
import { isAllowed, parseRobots } from "./robots";

const ROBOTS = `
User-agent: *
Disallow: /search.php
Disallow: /*?add-to-cart=
Disallow: /wp-admin/
Allow: /wp-admin/admin-ajax.php

User-agent: GPTBot
User-agent: ClaudeBot
Disallow: /
`;

describe("robots", () => {
  const rules = parseRobots(ROBOTS, "HomegirlEnricher/0.1");
  it("uses the * group for an unlisted agent", () => {
    expect(isAllowed(rules, "/simplicity/s9946")).toBe(true);
    expect(isAllowed(rules, "/search.php?q=dress")).toBe(false);
    expect(isAllowed(rules, "/shop?add-to-cart=12")).toBe(false);
    expect(isAllowed(rules, "/wp-admin/options.php")).toBe(false);
    expect(isAllowed(rules, "/wp-admin/admin-ajax.php")).toBe(true);
  });
  it("uses a named group when the agent is listed", () => {
    expect(isAllowed(parseRobots(ROBOTS, "ClaudeBot"), "/simplicity/s9946")).toBe(false);
  });
  it("allows everything with no robots rules", () => {
    expect(isAllowed(parseRobots("", "x"), "/anything")).toBe(true);
  });
});
