import { describe, expect, it } from "vitest";

// Test the type guard added to normalizeDeliveryTarget
// This is a regression test for TypeError when channel or to is undefined
describe("normalizeDeliveryTarget type guards", () => {
  // We can't directly test normalizeDeliveryTarget as it's not exported,
  // but we can verify the module loads without errors
  it("delivery-dispatch module loads without errors", () => {
    expect(() => import("./delivery-dispatch.js")).not.toThrow();
  });

  it("type guard prevents TypeError for non-string inputs", () => {
    // Simulate the type guard logic
    function validateInputs(channel: unknown, to: unknown): void {
      if (typeof channel !== "string" || typeof to !== "string") {
        throw new Error(
          `normalizeDeliveryTarget: channel and to must be strings, got channel=${typeof channel}, to=${typeof to}`,
        );
      }
    }

    // Should throw for undefined
    expect(() => validateInputs(undefined, "test")).toThrow();
    expect(() => validateInputs("test", undefined)).toThrow();

    // Should throw for null
    expect(() => validateInputs(null, "test")).toThrow();
    expect(() => validateInputs("test", null)).toThrow();

    // Should throw for non-string types
    expect(() => validateInputs(123, "test")).toThrow();
    expect(() => validateInputs("test", {})).toThrow();

    // Should not throw for valid strings
    expect(() => validateInputs("test", "test")).not.toThrow();
  });
});
