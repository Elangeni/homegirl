import { describe, expect, it } from "vitest";
import { cleanFieldValue, fieldsFor, parseNameList } from "./fields";

describe("hand edits", () => {
  it("treats blank as a real empty value, except where a value is required", () => {
    expect(cleanFieldValue("size_range", "   ")).toEqual({ ok: true, value: null });
    expect(cleanFieldValue("name", " ")).toEqual({ ok: false, error: "Name can't be blank." });
    expect(cleanFieldValue("designer", "")).toMatchObject({ ok: false });
  });
  it("tidies spacing but keeps paragraphs in long text", () => {
    expect(cleanFieldValue("name", "  Ginger   Jeans ")).toEqual({ ok: true, value: "Ginger Jeans" });
    expect(cleanFieldValue("description", " Line one.\r\n\r\nLine two. ")).toEqual({ ok: true, value: "Line one.\n\nLine two." });
  });
  it("accepts only listed choices and web links", () => {
    expect(cleanFieldValue("audience", "kids")).toEqual({ ok: true, value: "kids" });
    expect(cleanFieldValue("audience", "teens")).toMatchObject({ ok: false });
    expect(cleanFieldValue("product_url", "https://shop.example/p/a")).toEqual({ ok: true, value: "https://shop.example/p/a" });
    expect(cleanFieldValue("product_url", "javascript:alert(1)")).toMatchObject({ ok: false });
    expect(cleanFieldValue("product_url", "shop.example")).toMatchObject({ ok: false });
    expect(cleanFieldValue("favorite", "true")).toMatchObject({ ok: false });
  });
  it("shows only the fields for the pattern's craft", () => {
    const sewing = fieldsFor("sewing").map((f) => f.field);
    expect(sewing).toContain("fabric_type");
    expect(sewing).not.toContain("needle_sizes");
    expect(fieldsFor("crochet").map((f) => f.field)).toEqual(expect.arrayContaining(["hook_sizes", "yarn_weight"]));
  });
  it("reads bundle contents one per line, without list markers or repeats", () => {
    expect(parseNameList("- Ginger Jeans\n2. Morgan Jeans\n\n• morgan jeans\n")).toEqual(["Ginger Jeans", "Morgan Jeans"]);
    expect(parseNameList(null)).toEqual([]);
  });
});
