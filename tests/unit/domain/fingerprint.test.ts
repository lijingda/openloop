import { describe, expect, test } from "vitest";
import { requestFingerprint } from "../../../src/domain/fingerprint.js";

describe("domain request fingerprints", () => {
  test("is stable for object key order", () => {
    expect(
      requestFingerprint({
        summary: "Retry-safe ingest",
        source: { ref: "ci/123", kind: "ci" },
      }),
    ).toBe(
      requestFingerprint({
        source: { kind: "ci", ref: "ci/123" },
        summary: "Retry-safe ingest",
      }),
    );
  });

  test("preserves array order as request meaning", () => {
    expect(requestFingerprint(["diagnosing", "verifying"])).not.toBe(
      requestFingerprint(["verifying", "diagnosing"]),
    );
  });

  test("distinguishes absent fields from explicit null fields", () => {
    expect(requestFingerprint({ key: "signal-a" })).not.toBe(
      requestFingerprint({ key: "signal-a", dedupe_key: null }),
    );
  });
});
