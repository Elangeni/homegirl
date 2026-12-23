import { describe, expect, it } from "vitest";
import { cleanReview, hasReview, NO_REVIEW, reviewChanges, type PatternReview } from "./review-model";

describe("pattern reviews", () => {
  it("takes 1 to 5 stars in halves, or none, and nothing else", () => {
    for (const rating of [1, 1.5, 4.5, 5, null]) expect(cleanReview({ rating })).toEqual({ ok: true, value: { rating } });
    for (const rating of [0, 0.5, 4.2, 5.5, "4", NaN]) expect(cleanReview({ rating })).toMatchObject({ ok: false });
    expect(cleanReview({ fit: 6 })).toMatchObject({ ok: false });
  });

  it("keeps to the parts it's given, tidies text, and refuses unknown ones", () => {
    expect(cleanReview({ review: "  Clear\r\nsteps ", futureNotes: "   ", makeAgain: "maybe" })).toEqual({
      ok: true,
      value: { review: "Clear\nsteps", futureNotes: null, makeAgain: "maybe" },
    });
    expect(cleanReview({ makeAgain: "perhaps" })).toMatchObject({ ok: false });
    expect(cleanReview({ review: "x".repeat(20001) })).toMatchObject({ ok: false });
    expect(cleanReview({ owner_id: "someone" })).toMatchObject({ ok: false });
    expect(cleanReview(null)).toMatchObject({ ok: false });
  });

  it("sends only what changed, so what was left alone is never written over", () => {
    const before: PatternReview = { ...NO_REVIEW, rating: 4, review: "Lovely" };
    expect(reviewChanges(before, before)).toEqual({});
    expect(reviewChanges(before, { ...before, futureNotes: " " })).toEqual({});
    expect(reviewChanges(before, { ...before, rating: null, futureNotes: "Size down" })).toEqual({ rating: null, futureNotes: "Size down" });
  });

  it("knows when there's nothing there", () => {
    expect(hasReview(NO_REVIEW)).toBe(false);
    expect(hasReview({ ...NO_REVIEW, makeAgain: "no" })).toBe(true);
  });
});
