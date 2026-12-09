import { describe, it, expect } from "vitest";
import {
  consequenceOf, assertCapable, RefusedDegradation,
  HIGH, MEDIUM, LOW,
} from "../consequenceGate.js";

describe("consequenceGate", () => {
  it("maps transaction deciders to HIGH", () => {
    expect(consequenceOf("s180-borrowing-limit")).toBe(HIGH);
    expect(consequenceOf("s185-loans-to-directors")).toBe(HIGH);
    expect(consequenceOf("s186-investment-ceiling")).toBe(HIGH);
    expect(consequenceOf("s184-director-interest")).toBe(HIGH);
  });

  it("maps compliance matrix to MEDIUM", () => {
    expect(consequenceOf("compliance-matrix")).toBe(MEDIUM);
  });

  it("maps intake tasks to LOW", () => {
    expect(consequenceOf("company-profile-intake")).toBe(LOW);
  });

  it("defaults unknown tasks to MEDIUM", () => {
    expect(consequenceOf("some-unknown-task")).toBe(MEDIUM);
  });

  it("assertCapable passes for HIGH + capable", () => {
    expect(() => assertCapable("s180-borrowing-limit", true)).not.toThrow();
  });

  it("assertCapable throws RefusedDegradation for HIGH + incapable", () => {
    expect(() => assertCapable("s180-borrowing-limit", false))
      .toThrow(RefusedDegradation);
  });

  it("assertCapable passes for MEDIUM + incapable (degradation allowed)", () => {
    expect(() => assertCapable("compliance-matrix", false)).not.toThrow();
  });

  it("assertCapable passes for LOW + incapable", () => {
    expect(() => assertCapable("company-profile-intake", false)).not.toThrow();
  });

  it("RefusedDegradation carries task and consequence", () => {
    try {
      assertCapable("s185-loans-to-directors", false);
    } catch (e) {
      expect(e).toBeInstanceOf(RefusedDegradation);
      expect((e as RefusedDegradation).task).toBe("s185-loans-to-directors");
      expect((e as RefusedDegradation).consequence).toBe(HIGH);
      return;
    }
    expect.unreachable("should have thrown");
  });
});
