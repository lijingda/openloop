import { describe, expect, test } from "vitest";
import { makeReadableKey } from "../../../src/domain/key.js";

describe("domain readable keys", () => {
  test("creates date-prefixed lowercase slugs from summaries", () => {
    expect(
      makeReadableKey(
        "loop",
        " Reply Target Drift after Thread Steer! ",
        new Date("2026-06-15T12:00:00.000Z"),
      ),
    ).toBe("loop-20260615-reply-target-drift-after-thread-steer");
  });

  test("collapses unsupported characters and falls back to untitled", () => {
    expect(
      makeReadableKey(
        "signal",
        "Regression: profile/user endpoint fails",
        new Date("2026-06-15T00:00:00.000Z"),
      ),
    ).toBe("signal-20260615-regression-profile-user-endpoint-fails");
    expect(
      makeReadableKey("loop", "!!!", new Date("2026-06-15T00:00:00.000Z")),
    ).toBe("loop-20260615-untitled");
  });

  test("trims long slugs deterministically", () => {
    expect(
      makeReadableKey(
        "loop",
        "This summary is deliberately long enough to cross the readable slug boundary",
        new Date("2026-06-15T00:00:00.000Z"),
      ),
    ).toBe("loop-20260615-this-summary-is-deliberately-long-enough-to-cros");
  });
});
